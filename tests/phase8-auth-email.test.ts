import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { hashPassword, verifyPassword } from "../src/lib/auth/password";
import { createSessionRecord, findActiveSessionUser } from "../src/lib/auth/session-store";
import { signSessionToken } from "../src/lib/auth/token";
import { getDb } from "../src/lib/db";
import { hashToken, generateToken, TOKEN_EXPIRY } from "../src/lib/server/tokens";
import {
  issueVerificationEmail,
  verifyEmailToken,
} from "../src/lib/server/email-verification";
import {
  requestPasswordReset,
  resetPassword,
} from "../src/lib/server/password-reset";
import {
  createInMemoryRateLimitStore,
  setRateLimitStore,
} from "../src/lib/server/rate-limit";
import { resetEmailProvider } from "../src/lib/server/email";

const createdEmails: string[] = [];

function newEmail(prefix: string): string {
  const email = `${prefix}-${randomUUID()}@example.com`;
  createdEmails.push(email);
  return email;
}

before(async () => {
  setRateLimitStore(createInMemoryRateLimitStore());
  process.env.TRUST_PROXY = "1";
  process.env.RATE_LIMIT_FORGOT_PASSWORD_IP_MAX = "1000";
  process.env.RATE_LIMIT_RESET_PASSWORD_IP_MAX = "1000";
  process.env.RATE_LIMIT_RESEND_VERIFICATION_IP_MAX = "1000";
  delete process.env.EMAIL_API_KEY;
  delete process.env.EMAIL_FROM;
  resetEmailProvider();
});

after(async () => {
  setRateLimitStore(null);
  delete process.env.TRUST_PROXY;
  const db = getDb();
  if (db) {
    await db.user.deleteMany({ where: { email: { in: createdEmails } } });
  }
});

async function createUser(password = "Password123") {
  const db = getDb();
  assert.ok(db);
  const email = newEmail("phase8");
  const user = await db.user.create({
    data: { email, passwordHash: await hashPassword(password) },
    select: { id: true, email: true },
  });
  return user;
}

test("verifyEmailToken: invalid token returns false", async () => {
  const ok = await verifyEmailToken("not-a-real-token");
  assert.equal(ok, false);
});

test("verifyEmailToken: successful verification sets emailVerifiedAt", async () => {
  const user = await createUser();
  const db = getDb();
  assert.ok(db);

  const before = await db.user.findUnique({
    where: { id: user.id },
    select: { emailVerifiedAt: true },
  });
  assert.equal(before?.emailVerifiedAt, null);

  const result = await issueVerificationEmail(user.id);
  // Unconfigured email provider returns ok false, but token is still stored.
  assert.equal(result.ok, false);

  // Retrieve the stored token hash by creating a known token manually.
  const { raw, hash } = generateToken();
  await db.emailVerificationToken.deleteMany({ where: { userId: user.id, usedAt: null } });
  await db.emailVerificationToken.create({
    data: {
      userId: user.id,
      tokenHash: hash,
      expiresAt: new Date(Date.now() + TOKEN_EXPIRY.emailVerification),
    },
  });

  const ok = await verifyEmailToken(raw);
  assert.equal(ok, true);

  const after = await db.user.findUnique({
    where: { id: user.id },
    select: { emailVerifiedAt: true },
  });
  assert.ok(after?.emailVerifiedAt);
});

test("verifyEmailToken: reused token returns false", async () => {
  const user = await createUser();
  const db = getDb();
  assert.ok(db);

  const { raw, hash } = generateToken();
  await db.emailVerificationToken.create({
    data: {
      userId: user.id,
      tokenHash: hash,
      expiresAt: new Date(Date.now() + TOKEN_EXPIRY.emailVerification),
    },
  });

  assert.equal(await verifyEmailToken(raw), true);
  assert.equal(await verifyEmailToken(raw), false);
});

test("verifyEmailToken: expired token returns false", async () => {
  const user = await createUser();
  const db = getDb();
  assert.ok(db);

  const { raw, hash } = generateToken();
  await db.emailVerificationToken.create({
    data: {
      userId: user.id,
      tokenHash: hash,
      expiresAt: new Date(Date.now() - 1000),
    },
  });

  assert.equal(await verifyEmailToken(raw), false);
});

test("resetPassword: invalid token returns false", async () => {
  const ok = await resetPassword("not-a-real-token", "NewPassword123");
  assert.equal(ok, false);
});

test("resetPassword: successful reset updates password and revokes sessions", async () => {
  const user = await createUser("OldPassword123");
  const db = getDb();
  assert.ok(db);

  // Create an active session.
  const session = await createSessionRecord(user.id, 3600);
  const token = await signSessionToken(user.id, session.sessionId);
  assert.ok(token);
  assert.ok(await findActiveSessionUser(session.sessionId, user.id));

  const { raw, hash } = generateToken();
  await db.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: hash,
      expiresAt: new Date(Date.now() + TOKEN_EXPIRY.passwordReset),
    },
  });

  const ok = await resetPassword(raw, "NewPassword123");
  assert.equal(ok, true);

  // Password updated.
  const updated = await db.user.findUnique({
    where: { id: user.id },
    select: { passwordHash: true },
  });
  assert.ok(updated);
  assert.equal(await verifyPassword("NewPassword123", updated.passwordHash), true);
  assert.equal(await verifyPassword("OldPassword123", updated.passwordHash), false);

  // Session revoked.
  assert.equal(await findActiveSessionUser(session.sessionId, user.id), null);
});

test("resetPassword: reused token returns false", async () => {
  const user = await createUser();
  const db = getDb();
  assert.ok(db);

  const { raw, hash } = generateToken();
  await db.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: hash,
      expiresAt: new Date(Date.now() + TOKEN_EXPIRY.passwordReset),
    },
  });

  assert.equal(await resetPassword(raw, "NewPassword123"), true);
  assert.equal(await resetPassword(raw, "AnotherPassword123"), false);
});

test("resetPassword: expired token returns false", async () => {
  const user = await createUser();
  const db = getDb();
  assert.ok(db);

  const { raw, hash } = generateToken();
  await db.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: hash,
      expiresAt: new Date(Date.now() - 1000),
    },
  });

  assert.equal(await resetPassword(raw, "NewPassword123"), false);
});

test("requestPasswordReset: does not reveal existence (no throw for missing email)", async () => {
  // Should not throw.
  await requestPasswordReset("definitely-missing@example.com");
  const db = getDb();
  assert.ok(db);
  const count = await db.passwordResetToken.count({
    where: { user: { email: "definitely-missing@example.com" } },
  });
  assert.equal(count, 0);
});

test("requestPasswordReset: creates token for existing user", async () => {
  const user = await createUser();
  const db = getDb();
  assert.ok(db);

  await requestPasswordReset(user.email);
  const count = await db.passwordResetToken.count({ where: { userId: user.id } });
  assert.ok(count >= 1);
});

test("issueVerificationEmail: returns not-ok and creates no token when email unconfigured", async () => {
  const user = await createUser();
  const db = getDb();
  assert.ok(db);
  const before = await db.emailVerificationToken.count({ where: { userId: user.id } });

  const result = await issueVerificationEmail(user.id);

  assert.equal(result.ok, false);
  const after = await db.emailVerificationToken.count({ where: { userId: user.id } });
  assert.equal(after, before);
});

test("verifyEmailToken: expired token is removed during validation", async () => {
  const user = await createUser();
  const db = getDb();
  assert.ok(db);

  const { raw, hash } = generateToken();
  await db.emailVerificationToken.create({
    data: {
      userId: user.id,
      tokenHash: hash,
      expiresAt: new Date(Date.now() - 1000),
    },
  });

  assert.equal(await verifyEmailToken(raw), false);
  const count = await db.emailVerificationToken.count({ where: { tokenHash: hash } });
  assert.equal(count, 0);
});

test("cleanup leaves valid verification tokens unchanged", async () => {
  const user = await createUser();
  const db = getDb();
  assert.ok(db);

  const { hash } = generateToken();
  await db.emailVerificationToken.create({
    data: {
      userId: user.id,
      tokenHash: hash,
      expiresAt: new Date(Date.now() + 60_000),
    },
  });

  await issueVerificationEmail(user.id);

  const count = await db.emailVerificationToken.count({ where: { tokenHash: hash } });
  assert.equal(count, 1);
});

test("hashToken: matches stored hash", async () => {
  const { raw, hash } = generateToken();
  assert.equal(hashToken(raw), hash);
});

// Route-level tests
test("forgot-password route: identical response for existing and missing email", async () => {
  const { POST: forgotPOST } = await import("../src/app/api/auth/forgot-password/route");
  const user = await createUser();

  const existing = await forgotPOST(
    new Request("http://localhost/api/auth/forgot-password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: user.email }),
    }),
  );
  const missing = await forgotPOST(
    new Request("http://localhost/api/auth/forgot-password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "no-such-user@example.com" }),
    }),
  );

  assert.equal(existing.status, 200);
  assert.equal(missing.status, 200);
  const a = await existing.json();
  const b = await missing.json();
  assert.deepEqual(a, b);
});

test("forgot-password route: CSRF rejection", async () => {
  const { POST: forgotPOST } = await import("../src/app/api/auth/forgot-password/route");
  const response = await forgotPOST(
    new Request("http://localhost/api/auth/forgot-password", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://evil.example" },
      body: JSON.stringify({ email: "a@b.com" }),
    }),
  );
  assert.equal(response.status, 403);
});

test("reset-password route: CSRF rejection", async () => {
  const { POST: resetPOST } = await import("../src/app/api/auth/reset-password/route");
  const response = await resetPOST(
    new Request("http://localhost/api/auth/reset-password", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://evil.example" },
      body: JSON.stringify({ token: "x", password: "Password123" }),
    }),
  );
  assert.equal(response.status, 403);
});

test("verify-email route: invalid token returns 400", async () => {
  const { POST: verifyPOST } = await import("../src/app/api/auth/verify-email/route");
  const response = await verifyPOST(
    new Request("http://localhost/api/auth/verify-email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: "invalid-token" }),
    }),
  );
  assert.equal(response.status, 400);
});

test("verify-email route: valid token returns 200", async () => {
  const { POST: verifyPOST } = await import("../src/app/api/auth/verify-email/route");
  const user = await createUser();
  const db = getDb();
  assert.ok(db);
  const { raw, hash } = generateToken();
  await db.emailVerificationToken.create({
    data: {
      userId: user.id,
      tokenHash: hash,
      expiresAt: new Date(Date.now() + TOKEN_EXPIRY.emailVerification),
    },
  });

  const response = await verifyPOST(
    new Request("http://localhost/api/auth/verify-email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: raw }),
    }),
  );
  assert.equal(response.status, 200);
});

test("reset-password route: valid token returns 200", async () => {
  const { POST: resetPOST } = await import("../src/app/api/auth/reset-password/route");
  const user = await createUser();
  const db = getDb();
  assert.ok(db);
  const { raw, hash } = generateToken();
  await db.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: hash,
      expiresAt: new Date(Date.now() + TOKEN_EXPIRY.passwordReset),
    },
  });

  const response = await resetPOST(
    new Request("http://localhost/api/auth/reset-password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: raw, password: "NewPassword123" }),
    }),
  );
  assert.equal(response.status, 200);
});

// Ensure hashToken import unused warning avoided
void hashToken;