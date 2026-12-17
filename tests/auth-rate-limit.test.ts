import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { POST as loginPOST } from "../src/app/api/auth/login/route";
import { POST as signupPOST } from "../src/app/api/auth/signup/route";
import { getDb } from "../src/lib/db";

function uniqueIp(): string {
  return `test-${randomUUID()}`;
}

function makeRequest(path: string, ip: string, body: unknown) {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": ip,
    },
    body: JSON.stringify(body),
  });
}

test("login: exceeding the IP limit returns 429 with Retry-After", async () => {
  process.env.TRUST_PROXY = "1";
  process.env.RATE_LIMIT_LOGIN_IP_MAX = "2";
  process.env.RATE_LIMIT_LOGIN_IP_WINDOW_SECONDS = "60";
  const ip = uniqueIp();
  const body = { email: `nobody-${randomUUID()}@example.com`, password: "wrong-password" };

  const r1 = await loginPOST(makeRequest("/api/auth/login", ip, body));
  const r2 = await loginPOST(makeRequest("/api/auth/login", ip, body));
  const r3 = await loginPOST(makeRequest("/api/auth/login", ip, body));

  assert.notEqual(r1.status, 429);
  assert.notEqual(r2.status, 429);
  assert.equal(r3.status, 429);
  assert.ok(r3.headers.get("Retry-After"));
  delete process.env.TRUST_PROXY;
});

test("login: invalid requests still consume the IP bucket", async () => {
  process.env.TRUST_PROXY = "1";
  process.env.RATE_LIMIT_LOGIN_IP_MAX = "2";
  process.env.RATE_LIMIT_LOGIN_IP_WINDOW_SECONDS = "60";
  const ip = uniqueIp();
  // Malformed body (not JSON-parseable shape) -> 400, but IP token consumed.
  const r1 = await loginPOST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: "{not json",
    }),
  );
  assert.equal(r1.status, 400);

  await loginPOST(makeRequest("/api/auth/login", ip, { email: "a@b.com", password: "x" }));
  const r3 = await loginPOST(makeRequest("/api/auth/login", ip, { email: "a@b.com", password: "x" }));
  // After r1 + r2 consumed 2 tokens, r3 should be limited.
  assert.equal(r3.status, 429);
  delete process.env.TRUST_PROXY;
});

test("login: per-email limit is independent of IP and blocks repeated attempts", async () => {
  process.env.TRUST_PROXY = "1";
  process.env.RATE_LIMIT_LOGIN_IP_MAX = "100";
  process.env.RATE_LIMIT_LOGIN_EMAIL_MAX = "2";
  process.env.RATE_LIMIT_LOGIN_EMAIL_WINDOW_SECONDS = "60";
  const ip = uniqueIp();
  const email = `victim-${randomUUID()}@example.com`;
  const body = { email, password: "wrong" };

  const r1 = await loginPOST(makeRequest("/api/auth/login", ip, body));
  const r2 = await loginPOST(makeRequest("/api/auth/login", ip, body));
  const r3 = await loginPOST(makeRequest("/api/auth/login", ip, body));
  assert.notEqual(r1.status, 429);
  assert.notEqual(r2.status, 429);
  assert.equal(r3.status, 429);
  delete process.env.TRUST_PROXY;
});

test("signup: exceeding the IP limit returns 429", async () => {
  process.env.TRUST_PROXY = "1";
  process.env.RATE_LIMIT_SIGNUP_IP_MAX = "2";
  process.env.RATE_LIMIT_SIGNUP_IP_WINDOW_SECONDS = "60";
  const ip = uniqueIp();
  const email = `newuser-${randomUUID()}@example.com`;
  const body = { email, password: "Password123" };

  try {
    const r1 = await signupPOST(makeRequest("/api/auth/signup", ip, body));
    const r2 = await signupPOST(makeRequest("/api/auth/signup", ip, body));
    const r3 = await signupPOST(makeRequest("/api/auth/signup", ip, body));

    // First may succeed (201) or fail after the account is created; the IP
    // bucket still counts all three requests.
    assert.notEqual(r1.status, 429);
    assert.notEqual(r2.status, 429);
    assert.equal(r3.status, 429);
    assert.ok(r3.headers.get("Retry-After"));
  } finally {
    delete process.env.TRUST_PROXY;
    const db = getDb();
    if (db) await db.user.deleteMany({ where: { email } });
  }
});

test("existing login validation still returns 422", async () => {
  process.env.TRUST_PROXY = "1";
  process.env.RATE_LIMIT_LOGIN_IP_MAX = "100";
  const ip = uniqueIp();
  const r = await loginPOST(makeRequest("/api/auth/login", ip, { email: "not-an-email", password: "x" }));
  assert.equal(r.status, 422);
  delete process.env.TRUST_PROXY;
});