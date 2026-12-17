import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { POST as loginPOST } from "../src/app/api/auth/login/route";
import { POST as signupPOST } from "../src/app/api/auth/signup/route";
import { hashPassword } from "../src/lib/auth/password";
import { getDb } from "../src/lib/db";

function jsonRequest(path: string, ip: string, body: unknown) {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": ip,
    },
    body: JSON.stringify(body),
  });
}

test("signup with an existing email returns the generic conflict error", async () => {
  const db = getDb();
  assert.ok(db, "DATABASE_URL must be set for auth tests");

  const email = `enum-test-${randomUUID()}@example.com`;
  const user = await db.user.create({
    data: { email, passwordHash: await hashPassword("Password123") },
    select: { id: true },
  });

  process.env.TRUST_PROXY = "1";
  process.env.RATE_LIMIT_SIGNUP_IP_MAX = "1000";
  try {
    const response = await signupPOST(
      jsonRequest("/api/auth/signup", "10.8.0.1", {
        email,
        password: "Password123",
      }),
    );
    assert.equal(response.status, 409);
    const body = (await response.json()) as {
      error: { code: string; message: string };
    };
    assert.equal(body.error.code, "SIGNUP_FAILED");
    assert.doesNotMatch(body.error.message, /already exists|registered/i);
  } finally {
    delete process.env.TRUST_PROXY;
    delete process.env.RATE_LIMIT_SIGNUP_IP_MAX;
    await db.user.deleteMany({ where: { id: user.id } });
  }
});

test("login gives the same error for a wrong password and an unknown email", async () => {
  const db = getDb();
  assert.ok(db, "DATABASE_URL must be set for auth tests");

  const email = `login-enum-${randomUUID()}@example.com`;
  const user = await db.user.create({
    data: { email, passwordHash: await hashPassword("Password123") },
    select: { id: true },
  });

  process.env.TRUST_PROXY = "1";
  process.env.RATE_LIMIT_LOGIN_IP_MAX = "1000";
  process.env.RATE_LIMIT_LOGIN_EMAIL_MAX = "1000";
  try {
    const wrongPassword = await loginPOST(
      jsonRequest("/api/auth/login", "10.8.0.2", {
        email,
        password: "WrongPassword123",
      }),
    );
    const unknownEmail = await loginPOST(
      jsonRequest("/api/auth/login", "10.8.0.3", {
        email: `missing-${randomUUID()}@example.com`,
        password: "WrongPassword123",
      }),
    );

    assert.equal(wrongPassword.status, 401);
    assert.equal(unknownEmail.status, 401);
    const a = (await wrongPassword.json()) as {
      error: { code: string; message: string };
    };
    const b = (await unknownEmail.json()) as {
      error: { code: string; message: string };
    };
    assert.deepEqual(a.error, b.error);
  } finally {
    delete process.env.TRUST_PROXY;
    delete process.env.RATE_LIMIT_LOGIN_IP_MAX;
    delete process.env.RATE_LIMIT_LOGIN_EMAIL_MAX;
    await db.user.deleteMany({ where: { id: user.id } });
  }
});
