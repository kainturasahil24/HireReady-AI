import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";

import {
  generateStructured,
  type GeminiClient,
} from "../src/lib/ai/gemini";
import { AiError } from "../src/lib/ai/errors";
import { handleRouteError } from "../src/lib/http";

const schema = z.object({ ok: z.boolean() });

function fakeClient(
  generateContent: GeminiClient["models"]["generateContent"],
): GeminiClient {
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
    return { result: await fn(), logs };
  } catch (error) {
    return { result: error as T, logs };
  } finally {
    console.error = original;
  }
}

test("gateway: missing Gemini configuration maps to AI_NOT_CONFIGURED and 503", async () => {
  const originalKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const { result } = await captureConsoleError(() =>
      generateStructured({
        system: "system",
        prompt: "resume content",
        schema,
      }),
    );
    assert.ok(result instanceof AiError);
    assert.equal(result.code, "AI_NOT_CONFIGURED");
    assert.equal(result.message.includes("GEMINI_API_KEY"), true);

    const response = handleRouteError(result);
    assert.equal(response.status, 503);
    const body = (await response.json()) as {
      error: { code: string; message: string };
    };
    assert.equal(body.error.code, "AI_NOT_CONFIGURED");
    assert.equal(JSON.stringify(body).includes("stack"), false);
  } finally {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  }
});

test("gateway: valid JSON from a fake client is parsed and options disable retries", async () => {
  const seen: {
    config: {
      abortSignal?: AbortSignal;
      httpOptions?: { timeout?: number; retryOptions?: { attempts?: number } };
    } | null;
  } = { config: null };
  const client = fakeClient(async (params) => {
    seen.config = params.config;
    return { text: "```json\n{\"ok\":true}\n```" };
  });

  const result = await generateStructured({
    system: "system",
    prompt: "resume content",
    schema,
    client,
    timeoutMs: 1234,
  });
  assert.deepEqual(result, { ok: true });
  const config = seen.config;
  assert.ok(config);
  assert.ok(config.abortSignal instanceof AbortSignal);
  assert.equal(config.httpOptions?.timeout, 1234);
  assert.deepEqual(config.httpOptions?.retryOptions, { attempts: 1 });
});

test("gateway: provider failures and invalid output become safe AiErrors", async () => {
  const secret = "AIza-PHASE4-SECRET provider message with Jane Doe resume";
  const cases: {
    name: string;
    client: GeminiClient;
    code: string;
    status: number;
    timeoutMs?: number;
  }[] = [
    {
      name: "empty response",
      client: fakeClient(async () => ({ text: "" })),
      code: "AI_INVALID_OUTPUT",
      status: 502,
    },
    {
      name: "invalid JSON",
      client: fakeClient(async () => ({ text: "not json" })),
      code: "AI_INVALID_OUTPUT",
      status: 502,
    },
    {
      name: "schema mismatch",
      client: fakeClient(async () => ({ text: "{\"ok\":\"wrong\"}" })),
      code: "AI_INVALID_OUTPUT",
      status: 502,
    },
    {
      name: "timeout",
      client: fakeClient(async () => new Promise(() => {})),
      code: "AI_TIMEOUT",
      status: 504,
      timeoutMs: 20,
    },
    {
      name: "provider rate limit",
      client: fakeClient(async () => {
        throw Object.assign(new Error(`429 quota exceeded ${secret}`), {
          status: 429,
        });
      }),
      code: "AI_RATE_LIMITED",
      status: 429,
    },
    {
      name: "provider failure",
      client: fakeClient(async () => {
        throw Object.assign(new Error(secret), { status: 500 });
      }),
      code: "AI_UPSTREAM_ERROR",
      status: 502,
    },
  ];

  for (const item of cases) {
    const { result, logs } = await captureConsoleError(() =>
      generateStructured({
        system: "system prompt",
        prompt: `private resume content ${secret}`,
        schema,
        client: item.client,
        timeoutMs: item.timeoutMs ?? 1000,
      }),
    );
    assert.ok(result instanceof AiError, item.name);
    assert.equal(result.code, item.code, item.name);
    assert.equal(result.message.includes(secret), false, item.name);
    assert.equal(logs.join(" ").includes(secret), false, item.name);
    assert.equal(logs.join(" ").includes("Jane Doe"), false, item.name);

    const response = handleRouteError(result);
    assert.equal(response.status, item.status, item.name);
    const body = await response.text();
    assert.equal(body.includes(secret), false, item.name);
    assert.equal(body.includes("stack"), false, item.name);
  }
});
