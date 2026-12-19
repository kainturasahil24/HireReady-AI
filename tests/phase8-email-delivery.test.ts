import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { getDb } from "../src/lib/db";
import { hashPassword } from "../src/lib/auth/password";
import { requestPasswordReset } from "../src/lib/server/password-reset";
import { resetEmailProvider } from "../src/lib/server/email";
import {
  createInMemoryRateLimitStore,
  setRateLimitStore,
} from "../src/lib/server/rate-limit";

const createdEmails: string[] = [];
const ORIGINAL_FETCH = globalThis.fetch;

function newEmail(prefix: string): string {
  const email = `${prefix}-${randomUUID()}@example.com`;
  createdEmails.push(email);
  return email;
}

before(async () => {
  setRateLimitStore(createInMemoryRateLimitStore());
  process.env.TRUST_PROXY = "1";
  process.env.RATE_LIMIT_FORGOT_PASSWORD_IP_MAX = "1000";
  process.env.RATE_LIMIT_FORGOT_PASSWORD_IP_WINDOW_SECONDS = "900";
});

after(async () => {
  setRateLimitStore(null);
  delete process.env.TRUST_PROXY;
  globalThis.fetch = ORIGINAL_FETCH;
  const db = getDb();
  if (db) {
    await db.user.deleteMany({ where: { email: { in: createdEmails } } });
  }
});

test("password reset: delivery failure keeps the public response enumeration-safe", async () => {
  delete (process.env as { EMAIL_API_KEY?: string }).EMAIL_API_KEY;
  delete (process.env as { EMAIL_FROM?: string }).EMAIL_FROM;
  resetEmailProvider();

  const { POST: forgotPOST } = await import("../src/app/api/auth/forgot-password/route");
  const db = getDb();
  assert.ok(db);
  const user = await db.user.create({
    data: { email: newEmail("reset-fail"), passwordHash: await hashPassword("Password123") },
    select: { id: true, email: true },
  });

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
  assert.deepEqual(await existing.json(), await missing.json());

  const result = await requestPasswordReset(user.email);
  assert.equal(result.ok, false);
});

test("password reset: delivery success keeps the public response enumeration-safe", async () => {
  process.env.EMAIL_PROVIDER = "resend";
  process.env.EMAIL_API_KEY = "test-secret-key";
  process.env.EMAIL_FROM = "noreply@example.com";
  resetEmailProvider();

  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ id: "email_1" }), { status: 200 })) as typeof fetch;

  try {
    const { POST: forgotPOST } = await import("../src/app/api/auth/forgot-password/route");
    const db = getDb();
    assert.ok(db);
    const user = await db.user.create({
      data: { email: newEmail("reset-ok"), passwordHash: await hashPassword("Password123") },
      select: { id: true, email: true },
    });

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
    assert.deepEqual(await existing.json(), await missing.json());

    const result = await requestPasswordReset(user.email);
    assert.equal(result.ok, true);
  } finally {
    globalThis.fetch = ORIGINAL_FETCH;
    delete (process.env as { EMAIL_PROVIDER?: string }).EMAIL_PROVIDER;
    delete (process.env as { EMAIL_API_KEY?: string }).EMAIL_API_KEY;
    delete (process.env as { EMAIL_FROM?: string }).EMAIL_FROM;
    resetEmailProvider();
  }
});

test("password reset: provider failure returns not-ok", async () => {
  process.env.EMAIL_PROVIDER = "resend";
  process.env.EMAIL_API_KEY = "test-secret-key";
  process.env.EMAIL_FROM = "noreply@example.com";
  resetEmailProvider();

  globalThis.fetch = (async () =>
    new Response("bad request", { status: 500 })) as typeof fetch;

  try {
    const db = getDb();
    assert.ok(db);
    const user = await db.user.create({
      data: { email: newEmail("reset-provider-fail"), passwordHash: await hashPassword("Password123") },
      select: { id: true, email: true },
    });

    const result = await requestPasswordReset(user.email);
    assert.equal(result.ok, false);
  } finally {
    globalThis.fetch = ORIGINAL_FETCH;
    delete (process.env as { EMAIL_PROVIDER?: string }).EMAIL_PROVIDER;
    delete (process.env as { EMAIL_API_KEY?: string }).EMAIL_API_KEY;
    delete (process.env as { EMAIL_FROM?: string }).EMAIL_FROM;
    resetEmailProvider();
  }
});