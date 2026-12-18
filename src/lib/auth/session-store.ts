import { getDb } from "@/lib/db";
import type { AuthUser } from "@/lib/api-types";

/**
 * PostgreSQL-backed session store.
 *
 * Each login or signup creates one Session row. The JWT cookie contains that
 * row's id, so logout can delete only the current session. A user can stay
 * signed in on several devices; each device has its own row.
 */

const userSelect = {
  id: true,
  email: true,
  name: true,
  createdAt: true,
  emailVerifiedAt: true,
} as const;

function toAuthUser(row: {
  id: string;
  email: string;
  name: string | null;
  createdAt: Date;
  emailVerifiedAt: Date | null;
}): AuthUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    createdAt: row.createdAt.toISOString(),
    emailVerifiedAt: row.emailVerifiedAt ? row.emailVerifiedAt.toISOString() : null,
  };
}

/** Create a session row that expires after the given number of seconds. */
export async function createSessionRecord(
  userId: string,
  maxAgeSeconds: number,
): Promise<{ sessionId: string; expiresAt: Date }> {
  const db = getDb();
  if (!db) {
    throw new Error("Database is not configured.");
  }

  const expiresAt = new Date(Date.now() + maxAgeSeconds * 1000);
  const row = await db.session.create({
    data: { userId, expiresAt },
    select: { id: true },
  });

  // Lazy cleanup so expired rows cannot grow the table without bounds.
  if (Math.random() < 0.01) {
    db.session
      .deleteMany({ where: { expiresAt: { lt: new Date() } } })
      .catch(() => {});
  }

  return { sessionId: row.id, expiresAt };
}

/**
 * Load the user for a session id. Returns null if the session is missing,
 * expired, or belongs to a different user. One query fetches both rows.
 */
export async function findActiveSessionUser(
  sessionId: string,
  userId: string,
): Promise<AuthUser | null> {
  const db = getDb();
  if (!db) return null;

  const row = await db.session.findUnique({
    where: { id: sessionId },
    select: {
      userId: true,
      expiresAt: true,
      user: { select: userSelect },
    },
  });

  if (!row) return null;
  if (row.userId !== userId) return null;
  if (row.expiresAt.getTime() <= Date.now()) return null;

  return toAuthUser(row.user);
}

/** Delete one session. Only the owner can revoke it. */
export async function deleteSessionRecord(
  sessionId: string,
  userId: string,
): Promise<boolean> {
  const db = getDb();
  if (!db) {
    throw new Error("Database is not configured.");
  }
  const result = await db.session.deleteMany({
    where: { id: sessionId, userId },
  });
  return result.count > 0;
}
