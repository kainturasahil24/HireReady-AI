import assert from "node:assert/strict";
import { test } from "node:test";

import { setRateLimitStore, createInMemoryRateLimitStore, tryConsumeRateLimit, rateLimitedResponse } from "../src/lib/server/rate-limit";
import { getClientIp } from "../src/lib/server/client-ip";

test("limiter: requests beyond the limit are rejected", async () => {
  setRateLimitStore(createInMemoryRateLimitStore());
  try {
    const r1 = await tryConsumeRateLimit("k", 2, 60);
    const r2 = await tryConsumeRateLimit("k", 2, 60);
    const r3 = await tryConsumeRateLimit("k", 2, 60);
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, true);
    assert.equal(r3.ok, false);
    if (!r3.ok) {
      assert.equal(r3.response.status, 429);
      const retryAfter = r3.response.headers.get("Retry-After");
      assert.ok(retryAfter && Number(retryAfter) > 0);
    }
  } finally {
    setRateLimitStore(null);
  }
});

test("limiter: Retry-After reflects the remaining window", async () => {
  setRateLimitStore(createInMemoryRateLimitStore());
  try {
    await tryConsumeRateLimit("k2", 1, 60);
    const r = await tryConsumeRateLimit("k2", 1, 60);
    assert.equal(r.ok, false);
    if (!r.ok) {
      const retryAfter = Number(r.response.headers.get("Retry-After"));
      assert.ok(retryAfter >= 1 && retryAfter <= 60);
    }
  } finally {
    setRateLimitStore(null);
  }
});

test("limiter: different keys have independent limits", async () => {
  setRateLimitStore(createInMemoryRateLimitStore());
  try {
    await tryConsumeRateLimit("user:a", 1, 60);
    await tryConsumeRateLimit("user:a", 1, 60); // exhausted for a
    const b = await tryConsumeRateLimit("user:b", 1, 60);
    assert.equal(b.ok, true, "user b should not be affected by user a");
  } finally {
    setRateLimitStore(null);
  }
});

test("limiter: different authenticated users have independent limits", async () => {
  setRateLimitStore(createInMemoryRateLimitStore());
  try {
    const limit = 2;
    // user 1 exhausts
    await tryConsumeRateLimit("ai:user:u1", limit, 60);
    await tryConsumeRateLimit("ai:user:u1", limit, 60);
    const u1Third = await tryConsumeRateLimit("ai:user:u1", limit, 60);
    assert.equal(u1Third.ok, false);
    // user 2 still allowed
    const u2First = await tryConsumeRateLimit("ai:user:u2", limit, 60);
    assert.equal(u2First.ok, true);
  } finally {
    setRateLimitStore(null);
  }
});

test("limiter: storage failure fails closed (no silent disable)", async () => {
  const brokenStore = {
    async consume() {
      throw new Error("storage down");
    },
  };
  setRateLimitStore(brokenStore as unknown as ReturnType<typeof createInMemoryRateLimitStore>);
  try {
    const r = await tryConsumeRateLimit("k", 5, 60);
    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.response.status, 503);
    }
  } finally {
    setRateLimitStore(null);
  }
});

test("limiter: invalid requests still consume the IP bucket", async () => {
  setRateLimitStore(createInMemoryRateLimitStore());
  try {
    // Simulate 3 invalid attempts: each consumes one token.
    for (let i = 0; i < 3; i++) {
      await tryConsumeRateLimit("login:ip:9.9.9.9", 2, 60);
    }
    const r = await tryConsumeRateLimit("login:ip:9.9.9.9", 2, 60);
    assert.equal(r.ok, false, "IP bucket should be exhausted");
  } finally {
    setRateLimitStore(null);
  }
});

test("client IP: does not trust x-forwarded-for unless TRUST_PROXY is set", () => {
  const req = new Request("http://localhost/", {
    headers: { "x-forwarded-for": "1.2.3.4" },
  });
  const withoutTrust = getClientIp(req);
  assert.equal(withoutTrust, "unknown");

  process.env.TRUST_PROXY = "1";
  try {
    const withTrust = getClientIp(
      new Request("http://localhost/", { headers: { "x-forwarded-for": "1.2.3.4" } }),
    );
    assert.equal(withTrust, "1.2.3.4");
  } finally {
    delete process.env.TRUST_PROXY;
  }
});

test("rateLimitedResponse sets Retry-After header", () => {
  const res = rateLimitedResponse(42);
  assert.equal(res.status, 429);
  assert.equal(res.headers.get("Retry-After"), "42");
});