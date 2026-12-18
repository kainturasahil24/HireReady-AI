import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";

import {
  generateStructured,
  readGeminiErrorMetadata,
  type GeminiClient,
} from "../src/lib/ai/gemini";
import { AiError } from "../src/lib/ai/errors";

const schema = z.object({ ok: z.boolean() });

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
    return { result: await fn(), logs };
  } catch (error) {
    return { result: error as T, logs };
  } finally {
    console.error = original;
  }
}

function fakeClient(
  generateContent: GeminiClient["models"]["generateContent"],
): GeminiClient {
  return { models: { generateContent } };
}

test("gemini error metadata: extracts nested allowlisted fields", () => {
  const error = {
    status: 400,
    name: "BadRequestError",
    error: {
      error: {
        status: "INVALID_ARGUMENT",
        details: [
          { reason: "API_KEY_INVALID", domain: "googleapis.com" },
        ],
      },
    },
  };
  const metadata = readGeminiErrorMetadata(error);
  assert.equal(metadata.errorStatus, "INVALID_ARGUMENT");
  assert.deepEqual(metadata.errorReasons, ["API_KEY_INVALID"]);
  assert.deepEqual(metadata.errorDomains, ["googleapis.com"]);
});

test("gemini error metadata: falls back to top-level of error object", () => {
  const error = {
    status: 400,
    name: "BadRequestError",
    error: {
      status: "PERMISSION_DENIED",
      details: [
        { reason: "API_KEY_SERVICE_BLOCKED", domain: "googleapis.com" },
      ],
    },
  };
  const metadata = readGeminiErrorMetadata(error);
  assert.equal(metadata.errorStatus, "PERMISSION_DENIED");
  assert.deepEqual(metadata.errorReasons, ["API_KEY_SERVICE_BLOCKED"]);
  assert.deepEqual(metadata.errorDomains, ["googleapis.com"]);
});

test("gemini error metadata: suppresses secrets and raw messages", async () => {
  const secret = "AIza-SUPER-SECRET-VALUE";
  const error = Object.assign(new Error(`provider failure ${secret}`), {
    status: 400,
    name: "BadRequestError",
    body: JSON.stringify({ error: { message: secret } }),
    error: {
      error: {
        status: "INVALID_ARGUMENT",
        message: secret,
        details: [{ reason: "API_KEY_INVALID", domain: "googleapis.com", metadata: { secret } }],
      },
    },
  });

  const { logs } = await captureConsoleError(() =>
    generateStructured({
      system: "system",
      prompt: "resume content",
      schema,
      client: fakeClient(async () => {
        throw error;
      }),
      timeoutMs: 1000,
    }),
  );

  const joined = logs.join(" ");
  assert.equal(joined.includes(secret), false);
  assert.equal(joined.includes("metadata"), false);
  assert.equal(joined.includes("body"), false);
});

test("gemini error metadata: returns undefined for empty or missing fields", () => {
  const error = { status: 500, name: "InternalServerError" };
  const metadata = readGeminiErrorMetadata(error);
  assert.equal(metadata.errorStatus, undefined);
  assert.equal(metadata.errorReasons, undefined);
  assert.equal(metadata.errorDomains, undefined);

  const withEmpty = readGeminiErrorMetadata({
    status: 400,
    error: { error: { status: "INVALID_ARGUMENT", details: [] } },
  });
  assert.equal(withEmpty.errorStatus, "INVALID_ARGUMENT");
  assert.equal(withEmpty.errorReasons, undefined);
  assert.equal(withEmpty.errorDomains, undefined);
});

test("gemini error metadata: HTTP 429 path keeps nested fields and maps rate limited", async () => {
  const error = Object.assign(new Error("quota exceeded"), {
    status: 429,
    name: "RateLimitError",
    error: {
      error: {
        status: "RESOURCE_EXHAUSTED",
        details: [
          { reason: "RATE_LIMIT_EXCEEDED", domain: "googleapis.com" },
          { reason: "RATE_LIMIT_EXCEEDED", domain: "googleapis.com" },
        ],
      },
    },
  });

  const { result, logs } = await captureConsoleError(() =>
    generateStructured({
      system: "system",
      prompt: "resume content",
      schema,
      client: fakeClient(async () => {
        throw error;
      }),
      timeoutMs: 1000,
    }),
  );

  assert.ok(result instanceof AiError);
  assert.equal(result.code, "AI_RATE_LIMITED");
  const joined = logs.join(" ");
  assert.equal(joined.includes("RESOURCE_EXHAUSTED"), true);
  assert.equal(joined.includes("RATE_LIMIT_EXCEEDED"), true);
  assert.equal(joined.includes("googleapis.com"), true);
});

test("gemini error metadata: enforces max 5 unique values and 100-char cap", () => {
  const reasons = ["A", "B", "C", "D", "E", "F"].map((r) => `REASON_${r}`);
  const domains = ["a.com", "b.com", "c.com", "d.com", "e.com", "f.com"];
  const longReason = "R".repeat(150);
  const metadata = readGeminiErrorMetadata({
    status: 400,
    error: {
      error: {
        status: "INVALID_ARGUMENT",
        details: [
          ...reasons.map((r, i) => ({ reason: r, domain: domains[i] })),
          { reason: longReason, domain: "z.com" },
        ],
      },
    },
  });
  assert.equal(metadata.errorReasons?.length, 5);
  assert.equal(metadata.errorDomains?.length, 5);
  assert.ok(metadata.errorReasons?.every((v) => v.length <= 100));
  assert.ok(!metadata.errorReasons?.includes(longReason));
});

test("gemini error metadata: ignores invalid-format values", () => {
  const metadata = readGeminiErrorMetadata({
    status: 400,
    error: {
      error: {
        status: "not a status",
        details: [
          { reason: "lowercase reason", domain: "has space here" },
          { reason: "VALID_REASON", domain: "valid.com" },
        ],
      },
    },
  });
  assert.equal(metadata.errorStatus, undefined);
  assert.deepEqual(metadata.errorReasons, ["VALID_REASON"]);
  assert.deepEqual(metadata.errorDomains, ["valid.com"]);
});
