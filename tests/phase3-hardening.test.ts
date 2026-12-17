import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { z } from "zod";

import {
  classifyGeminiError,
  geminiHttpOptions,
  generateStructured,
  type GeminiClient,
} from "../src/lib/ai/gemini";
import { AiError } from "../src/lib/ai/errors";
import { handleRouteError } from "../src/lib/http";
import {
  ANALYSIS_LOCK_TTL_MS,
  MAX_ANALYSIS_LOCKS,
  cleanupExpiredAnalysisLocks,
  getAnalysisLockCount,
  releaseAnalysisLock,
  resetAnalysisLocks,
  tryAcquireAnalysisLock,
  withAnalysisLock,
} from "../src/lib/server/analysis-lock";
import {
  createInMemoryRateLimitStore,
  enforceWriteRateLimit,
  getWriteRateLimits,
  setRateLimitStore,
  type RateLimitStore,
} from "../src/lib/server/rate-limit";
import { checkCsrf } from "../src/lib/server/csrf";

const schema = z.object({ ok: z.boolean() });

function fakeClient(generateContent: GeminiClient["models"]["generateContent"]): GeminiClient {
  return { models: { generateContent } };
}

async function captureConsoleError<T>(
  fn: () => Promise<T>,
): Promise<{ result: T; logs: string[] }> {
  const original = console.error;
  const logs: string[] = [];
  console.error = (...args: unknown[]) => {
    logs.push(
      args
        .map((arg) =>
          typeof arg === "string" ? arg : JSON.stringify(arg),
        )
        .join(" "),
    );
  };
  try {
    const result = await fn();
    return { result, logs };
  } catch (error) {
    return { result: error as T, logs };
  } finally {
    console.error = original;
  }
}

test("Gemini timeout: a hanging request fails safely with AI_TIMEOUT", async () => {
  let aborted = false;
  const client = fakeClient(async (params) => {
    params.config.abortSignal?.addEventListener("abort", () => {
      aborted = true;
    });
    return new Promise(() => {});
  });

  const startedAt = Date.now();
  const { result, logs } = await captureConsoleError(() =>
    generateStructured({
      system: "system prompt",
      prompt: "secret resume content",
      schema,
      client,
      timeoutMs: 30,
    }),
  );
  const elapsed = Date.now() - startedAt;

  assert.ok(result instanceof AiError);
  assert.equal(result.code, "AI_TIMEOUT");
  assert.match(result.message, /took too long/i);
  assert.ok(elapsed < 1000, `timeout should return quickly, took ${elapsed}ms`);
  assert.equal(aborted, true, "the request signal should be aborted");
  assert.equal(logs.join(" ").includes("secret resume content"), false);
});

test("Gemini timeout: HTTP options set a timeout and disable automatic retries", () => {
  const options = geminiHttpOptions(1234);
  assert.equal(options.timeout, 1234);
  assert.deepEqual(options.retryOptions, { attempts: 1 });
});

test("Gemini errors: rate limits map to AI_RATE_LIMITED without exposing provider text", async () => {
  const secret = "AIza-SUPER-SECRET-KEY resume text: Jane Doe";
  const client = fakeClient(async () => {
    throw Object.assign(new Error(`429 quota exceeded for ${secret}`), {
      status: 429,
    });
  });

  const { result, logs } = await captureConsoleError(() =>
    generateStructured({
      system: "system",
      prompt: "resume content",
      schema,
      client,
      timeoutMs: 1000,
    }),
  );

  assert.ok(result instanceof AiError);
  assert.equal(result.code, "AI_RATE_LIMITED");
  assert.equal(result.message.includes(secret), false);
  const logText = logs.join(" ");
  assert.equal(logText.includes(secret), false);
  assert.equal(logText.includes("AIza-SUPER-SECRET-KEY"), false);
  assert.equal(logText.includes("Jane Doe"), false);
  assert.match(logText, /rate_limit/);
  assert.match(logText, /429/);
});

test("Gemini errors: provider failures map to a safe AI_UPSTREAM_ERROR", async () => {
  const secret = "provider detail: top secret user data";
  const client = fakeClient(async () => {
    throw Object.assign(new Error(secret), { status: 500 });
  });

  const { result, logs } = await captureConsoleError(() =>
    generateStructured({
      system: "system",
      prompt: "resume content",
      schema,
      client,
      timeoutMs: 1000,
    }),
  );

  assert.ok(result instanceof AiError);
  assert.equal(result.code, "AI_UPSTREAM_ERROR");
  assert.equal(result.message.includes(secret), false);
  assert.equal(logs.join(" ").includes(secret), false);
  assert.match(result.message, /could not complete/i);
});

test("Gemini errors: a provider timeout name maps to AI_TIMEOUT", async () => {
  const client = fakeClient(async () => {
    const error = new Error("request timed out");
    error.name = "APIConnectionTimeoutError";
    throw error;
  });

  const { result } = await captureConsoleError(() =>
    generateStructured({
      system: "system",
      prompt: "resume content",
      schema,
      client,
      timeoutMs: 1000,
    }),
  );

  assert.ok(result instanceof AiError);
  assert.equal(result.code, "AI_TIMEOUT");
});

test("Gemini errors: invalid JSON and schema mismatches map to validation errors", async () => {
  const invalidJson = fakeClient(async () => ({ text: "not json" }));
  const badShape = fakeClient(async () => ({ text: JSON.stringify({ ok: "no" }) }));
  const empty = fakeClient(async () => ({ text: "" }));

  for (const client of [invalidJson, badShape, empty]) {
    const { result } = await captureConsoleError(() =>
      generateStructured({
        system: "system",
        prompt: "resume content",
        schema,
        client,
        timeoutMs: 1000,
      }),
    );
    assert.ok(result instanceof AiError);
    assert.equal(result.code, "AI_INVALID_OUTPUT");
  }
});

test("Gemini error classification distinguishes categories", () => {
  assert.equal(classifyGeminiError(new Error("x"), true).category, "timeout");
  assert.equal(
    classifyGeminiError(Object.assign(new Error("x"), { status: 429 })).category,
    "rate_limit",
  );
  assert.equal(
    classifyGeminiError(Object.assign(new Error("x"), { status: 500 })).category,
    "provider",
  );
  assert.equal(
    classifyGeminiError(Object.assign(new Error("x"), { name: "TimeoutError" })).category,
    "timeout",
  );
});

test("Gemini route errors return safe status codes and no stack traces", async () => {
  const cases: { code: string; status: number }[] = [
    { code: "AI_TIMEOUT", status: 504 },
    { code: "AI_RATE_LIMITED", status: 429 },
    { code: "AI_UPSTREAM_ERROR", status: 502 },
    { code: "AI_INVALID_OUTPUT", status: 502 },
    { code: "AI_NOT_CONFIGURED", status: 503 },
  ];
  for (const item of cases) {
    const response = handleRouteError(
      new AiError(item.code as AiError["code"], "Safe message."),
    );
    assert.equal(response.status, item.status);
    const text = await response.text();
    assert.match(text, /Safe message/);
    assert.equal(text.includes("stack"), false);
    assert.equal(/ at .*\.ts/i.test(text), false);
  }
});

test("locks: interview lock is released after successful processing", async () => {
  resetAnalysisLocks();
  const key = "interview:start:user-1:hash";
  const result = await withAnalysisLock(key, async () => "done");
  assert.deepEqual(result, { acquired: true, value: "done" });
  assert.equal(getAnalysisLockCount(), 0);
  assert.ok(tryAcquireAnalysisLock(key), "the same lock can be taken again");
  resetAnalysisLocks();
});

test("locks: interview lock is released after an exception or timeout", async () => {
  resetAnalysisLocks();
  const key = "interview:answer:user-1:session-1:0";
  await assert.rejects(
    withAnalysisLock(key, async () => {
      throw new Error("Gemini failed");
    }),
    /Gemini failed/,
  );
  assert.equal(getAnalysisLockCount(), 0);

  await assert.rejects(
    withAnalysisLock(key, async () => {
      throw new AiError("AI_TIMEOUT", "The AI service took too long.");
    }),
    /took too long/,
  );
  assert.equal(getAnalysisLockCount(), 0);
  const next = tryAcquireAnalysisLock(key);
  assert.ok(next, "the lock is free after an AI timeout");
  if (next) releaseAnalysisLock(next);
  resetAnalysisLocks();
});

test("locks: a concurrent request is rejected while the first is active", async () => {
  resetAnalysisLocks();
  const key = "interview:finish:user-1:session-1";
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });

  const first = withAnalysisLock(key, async () => {
    await firstGate;
    return "first";
  });
  const second = await withAnalysisLock(key, async () => "second");
  assert.deepEqual(second, { acquired: false });

  releaseFirst();
  assert.deepEqual(await first, { acquired: true, value: "first" });
  assert.equal(getAnalysisLockCount(), 0);

  const third = await withAnalysisLock(key, async () => "third");
  assert.deepEqual(third, { acquired: true, value: "third" });
  resetAnalysisLocks();
});

test("locks: expired entries are cleaned and active locks stay protected", () => {
  resetAnalysisLocks();
  const start = 1_000_000;
  const oldLock = tryAcquireAnalysisLock("old", start);
  assert.ok(oldLock);

  assert.equal(
    cleanupExpiredAnalysisLocks(start + ANALYSIS_LOCK_TTL_MS - 1),
    0,
    "active locks are not removed before their expiry",
  );
  assert.equal(getAnalysisLockCount(), 1);
  assert.equal(
    cleanupExpiredAnalysisLocks(start + ANALYSIS_LOCK_TTL_MS),
    1,
    "the expired lock is removed",
  );
  assert.equal(getAnalysisLockCount(), 0);

  // An old handle cannot release a newer lock for the same key.
  const expiredHandle = tryAcquireAnalysisLock("reuse", start);
  assert.ok(expiredHandle);
  const replacement = tryAcquireAnalysisLock(
    "reuse",
    start + ANALYSIS_LOCK_TTL_MS,
  );
  assert.ok(replacement);
  assert.equal(releaseAnalysisLock(expiredHandle), false);
  assert.equal(
    tryAcquireAnalysisLock("reuse", start + ANALYSIS_LOCK_TTL_MS + 1),
    null,
  );
  assert.equal(releaseAnalysisLock(replacement), true);
  resetAnalysisLocks();
});

test("locks: the lock map is bounded and never evicts active locks", () => {
  resetAnalysisLocks();
  const now = 5_000_000;
  for (let i = 0; i < MAX_ANALYSIS_LOCKS; i += 1) {
    const handle = tryAcquireAnalysisLock(`key-${i}`, now);
    assert.ok(handle, `lock ${i} should be acquired`);
  }
  assert.equal(tryAcquireAnalysisLock("overflow", now), null);
  assert.equal(getAnalysisLockCount(), MAX_ANALYSIS_LOCKS, "active locks are not evicted");

  // Once entries expire, cleanup frees room for new locks.
  const later = now + ANALYSIS_LOCK_TTL_MS;
  assert.equal(tryAcquireAnalysisLock("after-expiry", later) !== null, true);
  assert.equal(getAnalysisLockCount(), 1);
  resetAnalysisLocks();
});

const rateLimitEnvKeys = [
  "RATE_LIMIT_UPLOAD_USER_MAX",
  "RATE_LIMIT_UPLOAD_USER_WINDOW_SECONDS",
  "RATE_LIMIT_UPLOAD_IP_MAX",
  "RATE_LIMIT_UPLOAD_IP_WINDOW_SECONDS",
  "RATE_LIMIT_WRITE_USER_MAX",
  "RATE_LIMIT_WRITE_USER_WINDOW_SECONDS",
  "RATE_LIMIT_WRITE_IP_MAX",
  "RATE_LIMIT_WRITE_IP_WINDOW_SECONDS",
];

const savedEnv = new Map<string, string | undefined>();

beforeEach(() => {
  for (const key of rateLimitEnvKeys) {
    if (!savedEnv.has(key)) savedEnv.set(key, process.env[key]);
    delete process.env[key];
  }
});

afterEach(() => {
  for (const [key, value] of savedEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  savedEnv.clear();
  setRateLimitStore(null);
  resetAnalysisLocks();
});

test("write rate limit: enforceWriteRateLimit blocks by user with Retry-After", async () => {
  process.env.RATE_LIMIT_UPLOAD_USER_MAX = "2";
  process.env.RATE_LIMIT_UPLOAD_IP_MAX = "100";
  setRateLimitStore(createInMemoryRateLimitStore());

  assert.equal(await enforceWriteRateLimit("upload", "user-a", "ip-1", "upload"), null);
  assert.equal(await enforceWriteRateLimit("upload", "user-a", "ip-1", "upload"), null);
  const blocked = await enforceWriteRateLimit("upload", "user-a", "ip-1", "upload");
  assert.ok(blocked);
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get("Retry-After")) > 0);

  // Another user has an independent bucket.
  assert.equal(await enforceWriteRateLimit("upload", "user-b", "ip-1", "upload"), null);
});

test("write rate limit: enforceWriteRateLimit blocks by IP and keeps scopes separate", async () => {
  process.env.RATE_LIMIT_WRITE_USER_MAX = "100";
  process.env.RATE_LIMIT_WRITE_IP_MAX = "1";
  setRateLimitStore(createInMemoryRateLimitStore());

  assert.equal(await enforceWriteRateLimit("settings", "user-a", "ip-1", "write"), null);
  const blocked = await enforceWriteRateLimit("settings", "user-b", "ip-1", "write");
  assert.ok(blocked);
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get("Retry-After")) > 0);

  // A different scope has its own buckets.
  assert.equal(await enforceWriteRateLimit("roadmap-progress", "user-b", "ip-1", "write"), null);
});

test("write rate limit: storage failure fails closed with 503", async () => {
  const brokenStore: RateLimitStore = {
    async consume() {
      throw new Error("database down");
    },
  };
  setRateLimitStore(brokenStore);
  const response = await enforceWriteRateLimit("settings", "user-a", "ip-1", "write");
  assert.ok(response);
  assert.equal(response.status, 503);
  const body = (await response.json()) as { error: { code: string } };
  assert.equal(body.error.code, "RATE_LIMIT_UNAVAILABLE");
});

test("write rate limits: defaults are positive and configurable through env", () => {
  const upload = getWriteRateLimits("upload");
  const write = getWriteRateLimits("write");
  assert.ok(upload.user.limit > 0 && upload.ip.limit >= upload.user.limit);
  assert.ok(write.user.limit > upload.user.limit);
  assert.ok(write.ip.limit >= write.user.limit);

  process.env.RATE_LIMIT_UPLOAD_USER_MAX = "3";
  process.env.RATE_LIMIT_WRITE_IP_WINDOW_SECONDS = "42";
  assert.equal(getWriteRateLimits("upload").user.limit, 3);
  assert.equal(getWriteRateLimits("write").ip.windowSeconds, 42);
});

function csrfRequest(
  headers: Record<string, string>,
  method = "POST",
  url = "https://app.example.com/api/settings",
): Request {
  return new Request(url, { method, headers });
}

test("CSRF: scheme is checked, not only the host", () => {
  const downgrade = csrfRequest({ origin: "http://app.example.com" }, "POST");
  assert.equal(checkCsrf(downgrade)?.status, 403);

  const upgrade = csrfRequest(
    { origin: "https://app.example.com" },
    "POST",
    "http://app.example.com/api/settings",
  );
  assert.equal(checkCsrf(upgrade)?.status, 403);

  const exact = csrfRequest({ origin: "https://app.example.com" }, "POST");
  assert.equal(checkCsrf(exact), null);
});

test("CSRF: Origin takes priority over Referer and same-origin Referer works", () => {
  const badOriginGoodReferer = csrfRequest({
    origin: "https://evil.example",
    referer: "https://app.example.com/dashboard",
  });
  assert.equal(checkCsrf(badOriginGoodReferer)?.status, 403);

  const goodReferer = csrfRequest({
    referer: "https://app.example.com/dashboard/settings",
  });
  assert.equal(checkCsrf(goodReferer), null);

  const badSchemeReferer = csrfRequest({
    referer: "http://app.example.com/dashboard",
  });
  assert.equal(checkCsrf(badSchemeReferer)?.status, 403);

  const collapsedOrigin = csrfRequest({ origin: "null" });
  assert.equal(checkCsrf(collapsedOrigin)?.status, 403);
});

test("CSRF: Sec-Fetch-Site edge cases behave safely", () => {
  const allowed = csrfRequest({
    "sec-fetch-site": "cross-site",
    origin: "https://app.example.com",
  });
  assert.equal(checkCsrf(allowed)?.status, 403, "cross-site is always rejected");

  const sameOrigin = csrfRequest({
    "sec-fetch-site": "same-origin",
    origin: "https://app.example.com",
  });
  assert.equal(checkCsrf(sameOrigin), null);

  const sameSiteNoSource = csrfRequest({ "sec-fetch-site": "same-site" });
  assert.equal(checkCsrf(sameSiteNoSource)?.status, 403);

  const sameSiteWithMatchingOrigin = csrfRequest({
    "sec-fetch-site": "same-site",
    origin: "https://app.example.com",
  });
  assert.equal(checkCsrf(sameSiteWithMatchingOrigin), null);

  const noneNoSource = csrfRequest({ "sec-fetch-site": "none" });
  assert.equal(checkCsrf(noneNoSource), null);

  const noHeaders = csrfRequest({});
  assert.equal(checkCsrf(noHeaders), null, "documented compatibility exception");
});

test("CSRF: TRUST_PROXY controls forwarded host handling", () => {
  const original = process.env.TRUST_PROXY;
  try {
    delete process.env.TRUST_PROXY;
    const request = csrfRequest(
      {
        origin: "https://public.example.com",
        host: "internal:3000",
        "x-forwarded-host": "public.example.com",
        "x-forwarded-proto": "https",
      },
      "PUT",
      "http://internal:3000/api/settings",
    );
    assert.equal(
      checkCsrf(request)?.status,
      403,
      "forwarded host is not trusted by default",
    );

    process.env.TRUST_PROXY = "true";
    assert.equal(checkCsrf(request), null);

    const wrongScheme = csrfRequest(
      {
        origin: "http://public.example.com",
        host: "internal:3000",
        "x-forwarded-host": "public.example.com",
        "x-forwarded-proto": "https",
      },
      "PUT",
      "http://internal:3000/api/settings",
    );
    assert.equal(checkCsrf(wrongScheme)?.status, 403);

    const wrongHost = csrfRequest(
      {
        origin: "https://evil.example.com",
        "x-forwarded-host": "public.example.com",
        "x-forwarded-proto": "https",
      },
      "POST",
      "http://internal:3000/api/settings",
    );
    assert.equal(checkCsrf(wrongHost)?.status, 403);

    process.env.TRUST_PROXY = "1";
    assert.equal(checkCsrf(request), null, "TRUST_PROXY=1 is also accepted");
  } finally {
    if (original === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = original;
  }
});

test("CSRF: PATCH and DELETE are checked, GET is read-only", () => {
  for (const method of ["PATCH", "DELETE"]) {
    assert.equal(
      checkCsrf(csrfRequest({ origin: "https://evil.example" }, method))?.status,
      403,
    );
    assert.equal(checkCsrf(csrfRequest({ origin: "https://app.example.com" }, method)), null);
  }
  assert.equal(
    checkCsrf(csrfRequest({ origin: "https://evil.example" }, "GET")),
    null,
  );
});
