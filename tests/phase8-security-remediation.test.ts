import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { getDb } from "../src/lib/db";
import { generateToken, TOKEN_EXPIRY } from "../src/lib/server/tokens";
import { escapeHtml } from "../src/lib/server/email";
import { verifyEmailToken } from "../src/lib/server/email-verification";
import { resetPassword } from "../src/lib/server/password-reset";
import {
  createInMemoryRateLimitStore,
  setRateLimitStore,
} from "../src/lib/server/rate-limit";
import { hashPassword } from "../src/lib/auth/password";

const createdEmails: string[] = [];

function newEmail(prefix: string): string {
  const email = `${prefix}-${randomUUID()}@example.com`;
  createdEmails.push(email);
  return email;
}

before(async () => {
  setRateLimitStore(createInMemoryRateLimitStore());
  process.env.TRUST_PROXY = "1";
  process.env.RATE_LIMIT_VERIFY_EMAIL_IP_MAX = "1";
  process.env.RATE_LIMIT_VERIFY_EMAIL_IP_WINDOW_SECONDS = "60";
});

after(async () => {
  setRateLimitStore(null);
  delete process.env.TRUST_PROXY;
  const db = getDb();
  if (db) {
    await db.user.deleteMany({ where: { email: { in: createdEmails } } });
  }
});

test("escapeHtml escapes HTML-special characters", () => {
  const input = `<script>alert("x")</script>&'`;
  const out = escapeHtml(input);
  assert.equal(out, "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&amp;&#39;");
});

test("escapeHtml preserves a normal URL", () => {
  const url = "https://example.com/verify?token=abc123";
  assert.equal(escapeHtml(url), url);
});

test("verify-email route: allowed then rate-limited", async () => {
  const { POST: verifyPOST } = await import("../src/app/api/auth/verify-email/route");
  const first = await verifyPOST(
    new Request("http://localhost/api/auth/verify-email", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.9.0.1" },
      body: JSON.stringify({ token: "invalid-token" }),
    }),
  );
  // First request consumes the single allowed bucket; token invalid -> 400.
  assert.equal(first.status, 400);

  const second = await verifyPOST(
    new Request("http://localhost/api/auth/verify-email", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.9.0.1" },
      body: JSON.stringify({ token: "invalid-token" }),
    }),
  );
  assert.equal(second.status, 429);
});

test("verifyEmailToken: concurrent reuse allows only one success", async () => {
  const db = getDb();
  assert.ok(db);
  const email = newEmail("conc");
  const user = await db.user.create({
    data: { email, passwordHash: await hashPassword("Password123") },
    select: { id: true },
  });

  const { raw, hash } = generateToken();
  await db.emailVerificationToken.create({
    data: {
      userId: user.id,
      tokenHash: hash,
      expiresAt: new Date(Date.now() + TOKEN_EXPIRY.emailVerification),
    },
  });

  const [a, b] = await Promise.all([
    verifyEmailToken(raw),
    verifyEmailToken(raw),
  ]);
  assert.equal([a, b].filter(Boolean).length, 1);
});

test("resetPassword: concurrent reuse allows only one success", async () => {
  const db = getDb();
  assert.ok(db);
  const email = newEmail("conc2");
  const user = await db.user.create({
    data: { email, passwordHash: await hashPassword("Password123") },
    select: { id: true },
  });

  const { raw, hash } = generateToken();
  await db.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: hash,
      expiresAt: new Date(Date.now() + TOKEN_EXPIRY.passwordReset),
    },
  });

  const [a, b] = await Promise.all([
    resetPassword(raw, "NewPassword123"),
    resetPassword(raw, "AnotherPassword123"),
  ]);
  assert.equal([a, b].filter(Boolean).length, 1);
});

test("requestPasswordReset: missing user does not create token", async () => {
  const { requestPasswordReset } = await import("../src/lib/server/password-reset");
  const missing = `no-such-${randomUUID()}@example.com`;
  await requestPasswordReset(missing);
  const db = getDb();
  assert.ok(db);
  const count = await db.passwordResetToken.count({
    where: { user: { email: missing } },
  });
  assert.equal(count, 0);
});

test("resetPassword: invalid token returns false without hashing", async () => {
  const { resetPassword } = await import("../src/lib/server/password-reset");
  const ok = await resetPassword("definitely-invalid-token", "NewPassword123");
  assert.equal(ok, false);
});

test("issueVerificationEmail: concurrent calls leave one valid token", async () => {
  const db = getDb();
  assert.ok(db);
  const email = newEmail("conc-issue");
  const user = await db.user.create({
    data: { email, passwordHash: await hashPassword("Password123") },
    select: { id: true },
  });
  const { issueVerificationEmail } = await import("../src/lib/server/email-verification");
  await Promise.all([
    issueVerificationEmail(user.id),
    issueVerificationEmail(user.id),
  ]);
  const count = await db.emailVerificationToken.count({
    where: { userId: user.id, usedAt: null },
  });
  assert.ok(count <= 1, `expected at most one unused token, got ${count}`);
});