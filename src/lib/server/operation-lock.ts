import { randomBytes } from "node:crypto";
import { getDb } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import {
  DEFAULT_OPERATION_LOCK_LEASE_MS,
  MAX_OPERATION_LOCK_LEASE_MS,
  getGeminiTimeoutMs,
  getOperationLockLeaseMs,
} from "@/lib/env";

/**
 * Shared PostgreSQL-backed operation lock for serverless deployments.
 *
 * Each lock is one row keyed by a unique key. Acquisition, release, renewal
 * and cleanup use single parameterized SQL statements, so no transaction or
 * connection session is held during long work such as a Gemini request.
 *
 * The owner token proves ownership. Only the current owner can release or
 * renew a lock. Expired locks can be taken over by another request.
 */

type LockDb = NonNullable<ReturnType<typeof getDb>>;

export const DEFAULT_OPERATION_LOCK_CLEANUP_BATCH = 100;
const MAX_OPERATION_LOCK_CLEANUP_BATCH = 1_000;
/** Extra time kept between the AI timeout and the lock expiry. */
export const OPERATION_LOCK_SAFETY_BUFFER_MS = 30_000;

export type OperationLockHandle = {
  key: string;
  ownerToken: string;
  purpose: string;
  expiresAt: Date;
};

export type AcquireOperationLockResult =
  | { acquired: true; handle: OperationLockHandle }
  | { acquired: false; reason: "LOCK_BUSY" };

export type RenewOperationLockResult =
  | { renewed: true; expiresAt: Date }
  | { renewed: false; reason: "LOCK_OWNERSHIP_LOST" };

export type OperationLockOptions = {
  /** Lease duration in milliseconds. Defaults to the configured lease. */
  leaseMs?: number;
  /** Optional database client, used by tests with independent clients. */
  db?: LockDb;
};

/** Safe error for lock storage failures. Routes map this to HTTP 503. */
export class OperationLockUnavailableError extends Error {
  readonly code = "LOCK_UNAVAILABLE";
  readonly status = 503;

  constructor() {
    super("The operation lock is temporarily unavailable. Try again later.");
    this.name = "OperationLockUnavailableError";
  }
}

/** Safe error when a request no longer owns the lock it started with. */
export class OperationLockOwnershipLostError extends Error {
  readonly code = "LOCK_OWNERSHIP_LOST";
  readonly status = 409;

  constructor() {
    super("This operation is no longer owned by this request. Try again.");
    this.name = "OperationLockOwnershipLostError";
  }
}

/** Safe error when the configured AI timeout cannot be protected by the lock. */
export class OperationLockConfigurationError extends Error {
  readonly code = "AI_OPERATION_CONFIGURATION_UNSUPPORTED";
  readonly status = 503;

  constructor(message: string) {
    super(message);
    this.name = "OperationLockConfigurationError";
  }
}

function resolveDb(options: OperationLockOptions): LockDb {
  const db = options.db ?? getDb();
  if (!db) throw new OperationLockUnavailableError();
  return db;
}

function resolveLeaseMs(leaseMs: number | undefined): number {
  if (leaseMs === undefined) return getOperationLockLeaseMs();
  if (
    !Number.isSafeInteger(leaseMs) ||
    leaseMs <= 0 ||
    leaseMs > MAX_OPERATION_LOCK_LEASE_MS
  ) {
    throw new RangeError(
      `leaseMs must be a whole number between 1 and ${MAX_OPERATION_LOCK_LEASE_MS}.`,
    );
  }
  return leaseMs;
}

function generateOwnerToken(): string {
  return randomBytes(32).toString("hex");
}

/**
 * Pick a lock lease that stays longer than the configured AI timeout.
 * Unsupported timeout configurations are rejected instead of allowing the
 * lock to expire while the operation is still running.
 */
export function getAiOperationLockLeaseMs(): number {
  const timeoutMs = getGeminiTimeoutMs();
  const requiredLease =
    timeoutMs + OPERATION_LOCK_SAFETY_BUFFER_MS + 5_000;
  if (requiredLease > MAX_OPERATION_LOCK_LEASE_MS) {
    throw new OperationLockConfigurationError(
      `GEMINI_TIMEOUT_MS must be ${MAX_OPERATION_LOCK_LEASE_MS - OPERATION_LOCK_SAFETY_BUFFER_MS - 5_000} ms or less for the operation lock lease.`,
    );
  }
  return Math.max(getOperationLockLeaseMs(), requiredLease);
}

function assertLockInput(key: string, purpose: string): void {
  if (typeof key !== "string" || key.trim().length === 0) {
    throw new Error("Operation lock key must not be empty.");
  }
  if (typeof purpose !== "string" || purpose.trim().length === 0) {
    throw new Error("Operation lock purpose must not be empty.");
  }
}

function toDate(value: unknown): Date {
  return value instanceof Date ? value : new Date(String(value));
}

/**
 * Acquire a lock in one atomic statement.
 *
 * The ON CONFLICT update runs only when the existing row is expired. An active
 * lock returns no row and its owner is not changed. Expiry uses PostgreSQL
 * time, not the client clock. The owner token is returned only on success.
 */
export async function acquireOperationLock(
  key: string,
  purpose: string,
  options: OperationLockOptions = {},
): Promise<AcquireOperationLockResult> {
  assertLockInput(key, purpose);
  const db = resolveDb(options);
  const leaseMs = resolveLeaseMs(options.leaseMs);
  const ownerToken = generateOwnerToken();

  try {
    const rows = await db.$queryRaw<
      { ownerToken: string; purpose: string; expiresAt: Date | string }[]
    >`
      INSERT INTO "public"."OperationLock"
        ("key", "ownerToken", "purpose", "expiresAt", "createdAt")
      VALUES
        (${key}, ${ownerToken}, ${purpose},
         clock_timestamp() + ${leaseMs}::int * INTERVAL '1 millisecond', clock_timestamp())
      ON CONFLICT ("key") DO UPDATE SET
        "ownerToken" = EXCLUDED."ownerToken",
        "purpose" = EXCLUDED."purpose",
        "expiresAt" = EXCLUDED."expiresAt",
        "createdAt" = EXCLUDED."createdAt"
      WHERE "OperationLock"."expiresAt" <= clock_timestamp()
      RETURNING "ownerToken", "purpose", "expiresAt"
    `;

    const row = rows[0];
    if (!row) {
      return { acquired: false, reason: "LOCK_BUSY" };
    }

    return {
      acquired: true,
      handle: {
        key,
        ownerToken: row.ownerToken,
        purpose: row.purpose,
        expiresAt: toDate(row.expiresAt),
      },
    };
  } catch (error) {
    if (error instanceof OperationLockUnavailableError) throw error;
    throw new OperationLockUnavailableError();
  }
}

/** Delete the lock only when both the key and owner token match. */
export async function releaseOperationLock(
  handle: Pick<OperationLockHandle, "key" | "ownerToken">,
  options: Pick<OperationLockOptions, "db"> = {},
): Promise<boolean> {
  const db = resolveDb(options);
  try {
    const count = await db.$executeRaw`
      DELETE FROM "public"."OperationLock"
      WHERE "key" = ${handle.key}
        AND "ownerToken" = ${handle.ownerToken}
    `;
    return count > 0;
  } catch (error) {
    if (error instanceof OperationLockUnavailableError) throw error;
    throw new OperationLockUnavailableError();
  }
}

/**
 * Run a short database write while atomically checking that the caller still
 * owns the lock. The ownership check locks the row until the transaction
 * commits, so an expired lock cannot take over before the write is stored.
 */
export async function withOperationLockFence<T>(
  handle: Pick<OperationLockHandle, "key" | "ownerToken">,
  task: (tx: Prisma.TransactionClient) => Promise<T>,
  options: Pick<OperationLockOptions, "db"> = {},
): Promise<T> {
  const db = resolveDb(options);
  try {
    return await db.$transaction(async (tx) => {
      let rows: { key: string }[];
      try {
        rows = await tx.$queryRaw<{ key: string }[]>`
          SELECT "key"
          FROM "public"."OperationLock"
          WHERE "key" = ${handle.key}
            AND "ownerToken" = ${handle.ownerToken}
            AND "expiresAt" > clock_timestamp()
          FOR UPDATE
        `;
      } catch {
        throw new OperationLockUnavailableError();
      }
      if (!rows[0]) {
        throw new OperationLockOwnershipLostError();
      }
      return await task(tx);
    });
  } catch (error) {
    if (error instanceof OperationLockUnavailableError) throw error;
    if (error instanceof OperationLockOwnershipLostError) throw error;
    throw error;
  }
}

/**
 * Extend the lease only when the key and owner token match and the lock has
 * not expired. An expired or replaced lock returns ownership loss.
 */
export async function renewOperationLock(
  handle: Pick<OperationLockHandle, "key" | "ownerToken">,
  options: OperationLockOptions = {},
): Promise<RenewOperationLockResult> {
  const db = resolveDb(options);
  const leaseMs = resolveLeaseMs(options.leaseMs);
  try {
    const rows = await db.$queryRaw<{ expiresAt: Date | string }[]>`
      UPDATE "public"."OperationLock"
      SET "expiresAt" = clock_timestamp() + ${leaseMs}::int * INTERVAL '1 millisecond'
      WHERE "key" = ${handle.key}
        AND "ownerToken" = ${handle.ownerToken}
        AND "expiresAt" > clock_timestamp()
      RETURNING "expiresAt"
    `;
    const row = rows[0];
    if (!row) {
      return { renewed: false, reason: "LOCK_OWNERSHIP_LOST" };
    }
    return { renewed: true, expiresAt: toDate(row.expiresAt) };
  } catch (error) {
    if (error instanceof OperationLockUnavailableError) throw error;
    throw new OperationLockUnavailableError();
  }
}

/** Return true only when the caller still owns an unexpired lock. */
export async function isOperationLockOwner(
  handle: Pick<OperationLockHandle, "key" | "ownerToken">,
  options: Pick<OperationLockOptions, "db"> = {},
): Promise<boolean> {
  const db = resolveDb(options);
  try {
    const rows = await db.$queryRaw<{ found: number }[]>`
      SELECT 1 AS "found"
      FROM "public"."OperationLock"
      WHERE "key" = ${handle.key}
        AND "ownerToken" = ${handle.ownerToken}
        AND "expiresAt" > clock_timestamp()
      LIMIT 1
    `;
    return rows.length > 0;
  } catch (error) {
    if (error instanceof OperationLockUnavailableError) throw error;
    throw new OperationLockUnavailableError();
  }
}

/**
 * Delete a bounded batch of expired locks. The CTE uses the expiresAt index
 * and LIMIT keeps each cleanup small.
 */
export async function cleanupExpiredOperationLocks(
  limit = DEFAULT_OPERATION_LOCK_CLEANUP_BATCH,
  options: Pick<OperationLockOptions, "db"> = {},
): Promise<number> {
  if (
    !Number.isSafeInteger(limit) ||
    limit <= 0 ||
    limit > MAX_OPERATION_LOCK_CLEANUP_BATCH
  ) {
    throw new RangeError(
      `limit must be a whole number between 1 and ${MAX_OPERATION_LOCK_CLEANUP_BATCH}.`,
    );
  }
  const db = resolveDb(options);
  try {
    return await db.$executeRaw`
      WITH expired AS (
        SELECT "key"
        FROM "public"."OperationLock"
        WHERE "expiresAt" <= clock_timestamp()
        ORDER BY "expiresAt" ASC
        LIMIT ${limit}::int
      )
      DELETE FROM "public"."OperationLock"
      WHERE "key" IN (SELECT "key" FROM expired)
    `;
  } catch (error) {
    if (error instanceof OperationLockUnavailableError) throw error;
    throw new OperationLockUnavailableError();
  }
}

export { DEFAULT_OPERATION_LOCK_LEASE_MS };
