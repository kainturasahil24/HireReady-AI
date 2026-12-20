import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../src/generated/prisma/client";
import { getDb } from "../src/lib/db";
import {
  DEFAULT_OPERATION_LOCK_LEASE_MS,
  getDatabaseUrl,
  getOperationLockLeaseMs,
} from "../src/lib/env";
import { handleRouteError } from "../src/lib/http";
import {
  OperationLockUnavailableError,
  acquireOperationLock,
  cleanupExpiredOperationLocks,
  isOperationLockOwner,
  releaseOperationLock,
  renewOperationLock,
} from "../src/lib/server/operation-lock";

const trackedKeys = new Set<string>();

function newKey(label: string): string {
  const key = `test:operation-lock:${label}:${randomUUID()}`;
  trackedKeys.add(key);
  return key;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

after(async () => {
  const db = getDb();
  if (!db) return;
  for (const key of trackedKeys) {
    await db.operationLock.deleteMany({ where: { key } });
  }
});

test("operation lock: successful acquisition returns an owner handle", async () => {
  const key = newKey("acquire");
  const result = await acquireOperationLock(key, "test:acquire", {
    leaseMs: 5_000,
  });
  assert.equal(result.acquired, true);
  if (!result.acquired) return;
  assert.equal(result.handle.key, key);
  assert.equal(result.handle.purpose, "test:acquire");
  assert.ok(result.handle.ownerToken.length >= 32);
  assert.ok(result.handle.expiresAt.getTime() > Date.now());
  assert.equal(await isOperationLockOwner(result.handle), true);
  assert.equal(await releaseOperationLock(result.handle), true);
});

test("operation lock: an active lock conflict does not overwrite the owner", async () => {
  const key = newKey("conflict");
  const first = await acquireOperationLock(key, "test:first", { leaseMs: 5_000 });
  assert.equal(first.acquired, true);
  if (!first.acquired) return;

  const second = await acquireOperationLock(key, "test:second", {
    leaseMs: 5_000,
  });
  assert.deepEqual(second, { acquired: false, reason: "LOCK_BUSY" });
  assert.equal(await isOperationLockOwner(first.handle), true);

  const db = getDb();
  assert.ok(db);
  const row = await db.operationLock.findUnique({
    where: { key },
    select: { purpose: true },
  });
  assert.equal(row?.purpose, "test:first");
  assert.equal(await releaseOperationLock(first.handle), true);
});

test("operation lock: an expired lock can be taken over by a new owner", async () => {
  const key = newKey("expired-takeover");
  const first = await acquireOperationLock(key, "test:first", { leaseMs: 60 });
  assert.equal(first.acquired, true);
  if (!first.acquired) return;

  await wait(120);
  const second = await acquireOperationLock(key, "test:second", {
    leaseMs: 5_000,
  });
  assert.equal(second.acquired, true);
  if (!second.acquired) return;
  assert.notEqual(second.handle.ownerToken, first.handle.ownerToken);
  assert.equal(await isOperationLockOwner(first.handle), false);
  assert.equal(await isOperationLockOwner(second.handle), true);
  assert.equal(await releaseOperationLock(second.handle), true);
});

test("operation lock: only the correct owner can release", async () => {
  const key = newKey("wrong-owner");
  const acquired = await acquireOperationLock(key, "test:owner", {
    leaseMs: 5_000,
  });
  assert.equal(acquired.acquired, true);
  if (!acquired.acquired) return;

  assert.equal(
    await releaseOperationLock({ key, ownerToken: "not-the-owner" }),
    false,
  );
  assert.equal(await isOperationLockOwner(acquired.handle), true);
  assert.equal(await releaseOperationLock(acquired.handle), true);
  assert.equal(await releaseOperationLock(acquired.handle), false);
});

test("operation lock: an old owner cannot release a newer owner's lock", async () => {
  const key = newKey("old-owner");
  const oldOwner = await acquireOperationLock(key, "test:old", { leaseMs: 60 });
  assert.equal(oldOwner.acquired, true);
  if (!oldOwner.acquired) return;

  await wait(120);
  const newOwner = await acquireOperationLock(key, "test:new", {
    leaseMs: 5_000,
  });
  assert.equal(newOwner.acquired, true);
  if (!newOwner.acquired) return;

  assert.equal(await releaseOperationLock(oldOwner.handle), false);
  assert.equal(await isOperationLockOwner(newOwner.handle), true);
  assert.equal(await releaseOperationLock(newOwner.handle), true);
});

test("operation lock: the owner can renew an active lock", async () => {
  const key = newKey("renew");
  const acquired = await acquireOperationLock(key, "test:renew", {
    leaseMs: 1_000,
  });
  assert.equal(acquired.acquired, true);
  if (!acquired.acquired) return;

  const renewed = await renewOperationLock(acquired.handle, { leaseMs: 5_000 });
  assert.equal(renewed.renewed, true);
  if (renewed.renewed) {
    assert.ok(renewed.expiresAt.getTime() > acquired.handle.expiresAt.getTime());
  }
  assert.equal(await releaseOperationLock(acquired.handle), true);
});

test("operation lock: renewal fails clearly after ownership is lost", async () => {
  const key = newKey("renew-lost");
  const oldOwner = await acquireOperationLock(key, "test:old", { leaseMs: 60 });
  assert.equal(oldOwner.acquired, true);
  if (!oldOwner.acquired) return;

  await wait(120);
  const newOwner = await acquireOperationLock(key, "test:new", {
    leaseMs: 5_000,
  });
  assert.equal(newOwner.acquired, true);
  if (!newOwner.acquired) return;

  assert.deepEqual(await renewOperationLock(oldOwner.handle, { leaseMs: 5_000 }), {
    renewed: false,
    reason: "LOCK_OWNERSHIP_LOST",
  });
  assert.equal(await releaseOperationLock(newOwner.handle), true);
});

test("operation lock: database unavailability fails closed with a safe 503", async () => {
  const originalUrl = process.env.DATABASE_URL;
  const key = newKey("db-unavailable");
  try {
    delete process.env.DATABASE_URL;
    await assert.rejects(
      () => acquireOperationLock(key, "test:unavailable"),
      (error: unknown) =>
        error instanceof OperationLockUnavailableError &&
        error.code === "LOCK_UNAVAILABLE",
    );

    const response = handleRouteError(new OperationLockUnavailableError());
    assert.equal(response.status, 503);
    const text = await response.text();
    const body = JSON.parse(text) as { error: { code: string; message: string } };
    assert.equal(body.error.code, "LOCK_UNAVAILABLE");
    assert.equal(text.includes("stack"), false);
    assert.equal(text.includes("ownerToken"), false);
  } finally {
    if (originalUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalUrl;
  }
});

test("operation lock: cleanup removes expired rows and keeps active locks", async () => {
  const expiredKey1 = newKey("cleanup-expired-1");
  const expiredKey2 = newKey("cleanup-expired-2");
  const activeKey = newKey("cleanup-active");

  const expired1 = await acquireOperationLock(expiredKey1, "test:cleanup", {
    leaseMs: 60,
  });
  const expired2 = await acquireOperationLock(expiredKey2, "test:cleanup", {
    leaseMs: 60,
  });
  const active = await acquireOperationLock(activeKey, "test:cleanup", {
    leaseMs: 5_000,
  });
  assert.equal(expired1.acquired, true);
  assert.equal(expired2.acquired, true);
  assert.equal(active.acquired, true);
  if (!active.acquired) return;

  await wait(120);
  const removed = await cleanupExpiredOperationLocks(1_000);
  assert.ok(removed >= 2);

  const db = getDb();
  assert.ok(db);
  const expiredRows = await db.operationLock.count({
    where: { key: { in: [expiredKey1, expiredKey2] } },
  });
  assert.equal(expiredRows, 0);
  assert.equal(await isOperationLockOwner(active.handle), true);
  assert.equal(await releaseOperationLock(active.handle), true);
});

test("operation lock: two independent PostgreSQL clients cannot acquire one key together", async () => {
  const key = newKey("independent-clients");
  const connectionString = getDatabaseUrl();
  assert.ok(connectionString, "DATABASE_URL must be configured for the integration test");

  const clientA = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });
  const clientB = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });

  try {
    const [resultA, resultB] = await Promise.all([
      acquireOperationLock(key, "test:client-a", {
        leaseMs: 5_000,
        db: clientA,
      }),
      acquireOperationLock(key, "test:client-b", {
        leaseMs: 5_000,
        db: clientB,
      }),
    ]);

    const winners = [resultA, resultB].filter((result) => result.acquired);
    assert.equal(winners.length, 1, "exactly one independent client must acquire the lock");

    const winner = resultA.acquired ? resultA : resultB;
    if (!winner.acquired) return;
    const winnerClient = resultA.acquired ? clientA : clientB;
    const loserClient = resultA.acquired ? clientB : clientA;

    assert.equal(await isOperationLockOwner(winner.handle, { db: winnerClient }), true);
    assert.equal(await isOperationLockOwner(winner.handle, { db: loserClient }), true);
    assert.equal(await releaseOperationLock(winner.handle, { db: winnerClient }), true);
  } finally {
    await clientA.$disconnect();
    await clientB.$disconnect();
  }
});

test("operation lock: lease configuration uses a safe default and env override", () => {
  const originalLease = process.env.OPERATION_LOCK_LEASE_MS;
  try {
    delete process.env.OPERATION_LOCK_LEASE_MS;
    assert.equal(getOperationLockLeaseMs(), DEFAULT_OPERATION_LOCK_LEASE_MS);
    assert.equal(DEFAULT_OPERATION_LOCK_LEASE_MS, 90_000);

    process.env.OPERATION_LOCK_LEASE_MS = "120000";
    assert.equal(getOperationLockLeaseMs(), 120_000);
  } finally {
    if (originalLease === undefined) delete process.env.OPERATION_LOCK_LEASE_MS;
    else process.env.OPERATION_LOCK_LEASE_MS = originalLease;
  }
});
