import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import {
  createSessionRecord,
  deleteSessionRecord,
  findActiveSessionUser,
} from "../src/lib/auth/session-store";
import { signSessionToken, verifySessionToken } from "../src/lib/auth/token";
import { getDb } from "../src/lib/db";

const email = `session-test-${randomUUID()}@example.com`;
let userId = "";

before(async () => {
  const db = getDb();
  assert.ok(db, "DATABASE_URL must be set for session tests");
  const user = await db.user.create({
    data: { email, name: "Session Test", passwordHash: "not-used" },
    select: { id: true },
  });
  userId = user.id;
});

after(async () => {
  const db = getDb();
  if (db) {
    await db.user.deleteMany({ where: { email } });
  }
});

test("session token carries the session id and rejects tampering", async () => {
  const session = await createSessionRecord(userId, 3600);
  const token = await signSessionToken(userId, session.sessionId);
  assert.ok(token);

  const payload = await verifySessionToken(token);
  assert.deepEqual(payload, {
    userId,
    sessionId: session.sessionId,
  });

  const tampered = `${token.slice(0, -2)}xx`;
  assert.equal(await verifySessionToken(tampered), null);
  assert.equal(await verifySessionToken("not-a-token"), null);
});

test("revoking one session does not revoke another device session", async () => {
  const first = await createSessionRecord(userId, 3600);
  const second = await createSessionRecord(userId, 3600);

  const loadedFirst = await findActiveSessionUser(first.sessionId, userId);
  const loadedSecond = await findActiveSessionUser(second.sessionId, userId);
  assert.equal(loadedFirst?.email, email);
  assert.equal(loadedSecond?.email, email);

  assert.equal(await deleteSessionRecord(first.sessionId, userId), true);
  assert.equal(await findActiveSessionUser(first.sessionId, userId), null);

  // The other session still works.
  assert.equal(
    (await findActiveSessionUser(second.sessionId, userId))?.email,
    email,
  );

  // A different user cannot revoke this session.
  assert.equal(await deleteSessionRecord(second.sessionId, "other-user"), false);
  assert.equal(
    (await findActiveSessionUser(second.sessionId, userId))?.email,
    email,
  );

  await deleteSessionRecord(second.sessionId, userId);
});

test("expired sessions and mismatched user ids are rejected", async () => {
  const expired = await createSessionRecord(userId, -10);
  assert.equal(await findActiveSessionUser(expired.sessionId, userId), null);

  const active = await createSessionRecord(userId, 3600);
  assert.equal(await findActiveSessionUser(active.sessionId, "other-user"), null);
  assert.equal(await findActiveSessionUser("missing-session", userId), null);

  await deleteSessionRecord(active.sessionId, userId);
});
