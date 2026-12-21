import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";

import {
  generateStructured,
  type GeminiClient,
} from "../src/lib/ai/gemini";
import { AiError } from "../src/lib/ai/errors";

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

test("gemini retry: 503 followed by success retries once", async () => {
  let calls = 0;
  const client = fakeClient(async () => {
    calls += 1;
    if (calls === 1) {
      throw Object.assign(new Error("service unavailable"), { status: 503 });
    }
    return { text: '{"ok":true}' };
  });

  const result = await generateStructured({
    system: "system",
    prompt: "prompt",
    schema,
    client,
    timeoutMs: 5000,
  });

  assert.deepEqual(result, { ok: true });
  assert.equal(calls, 2);
});

test("gemini retry: repeated 503 fails after two attempts", async () => {
  let calls = 0;
  const client = fakeClient(async () => {
    calls += 1;
    throw Object.assign(new Error("service unavailable"), { status: 503 });
  });

  await assert.rejects(
    () =>
      generateStructured({
        system: "system",
        prompt: "prompt",
        schema,
        client,
        timeoutMs: 5000,
      }),
    (error: unknown) => {
      assert.ok(error instanceof AiError);
      assert.equal(error.code, "AI_UPSTREAM_ERROR");
      return true;
    },
  );

  assert.equal(calls, 2);
});

test("gemini retry: 502 and 504 are retried", async () => {
  for (const status of [502, 504]) {
    let calls = 0;
    const client = fakeClient(async () => {
      calls += 1;
      if (calls === 1) {
        throw Object.assign(new Error("transient"), { status });
      }
      return { text: '{"ok":true}' };
    });

    const result = await generateStructured({
      system: "system",
      prompt: "prompt",
      schema,
      client,
      timeoutMs: 5000,
    });

    assert.deepEqual(result, { ok: true });
    assert.equal(calls, 2, `status ${status}`);
  }
});

test("gemini retry: 429 is not retried", async () => {
  let calls = 0;
  const client = fakeClient(async () => {
    calls += 1;
    throw Object.assign(new Error("rate limited"), { status: 429 });
  });

  await assert.rejects(
    () =>
      generateStructured({
        system: "system",
        prompt: "prompt",
        schema,
        client,
        timeoutMs: 5000,
      }),
    (error: unknown) => {
      assert.ok(error instanceof AiError);
      assert.equal(error.code, "AI_RATE_LIMITED");
      return true;
    },
  );

  assert.equal(calls, 1);
});

test("gemini retry: 400, 401, and 403 are not retried", async () => {
  for (const status of [400, 401, 403]) {
    let calls = 0;
    const client = fakeClient(async () => {
      calls += 1;
      throw Object.assign(new Error("client error"), { status });
    });

    await assert.rejects(
      () =>
        generateStructured({
          system: "system",
          prompt: "prompt",
          schema,
          client,
          timeoutMs: 5000,
        }),
      (error: unknown) => {
        assert.ok(error instanceof AiError);
        return true;
      },
    );

    assert.equal(calls, 1, `status ${status}`);
  }
});

test("gemini retry: timeout does not retry", async () => {
  let calls = 0;
  const client = fakeClient(async () => {
    calls += 1;
    return new Promise(() => {});
  });

  await assert.rejects(
    () =>
      generateStructured({
        system: "system",
        prompt: "prompt",
        schema,
        client,
        timeoutMs: 50,
      }),
    (error: unknown) => {
      assert.ok(error instanceof AiError);
      assert.equal(error.code, "AI_TIMEOUT");
      return true;
    },
  );

  assert.equal(calls, 1);
});

test("gemini retry: insufficient remaining time does not retry", async () => {
  let calls = 0;
  const client = fakeClient(async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 90));
    throw Object.assign(new Error("service unavailable"), { status: 503 });
  });

  await assert.rejects(
    () =>
      generateStructured({
        system: "system",
        prompt: "prompt",
        schema,
        client,
        timeoutMs: 200,
      }),
    (error: unknown) => {
      assert.ok(error instanceof AiError);
      assert.equal(error.code, "AI_UPSTREAM_ERROR");
      return true;
    },
  );

  assert.equal(calls, 1);
});

test("gemini retry: safe logging hides private data", async () => {
  const secret = "AIza-SUPER-SECRET-VALUE resume text: Jane Doe";
  let calls = 0;
  const client = fakeClient(async () => {
    calls += 1;
    if (calls === 1) {
      throw Object.assign(new Error(`provider failure ${secret}`), {
        status: 503,
      });
    }
    return { text: '{"ok":true}' };
  });

  const { logs } = await captureConsoleError(() =>
    generateStructured({
      system: "system",
      prompt: "resume content",
      schema,
      client,
      timeoutMs: 5000,
    }),
  );

  const joined = logs.join(" ");
  assert.equal(joined.includes(secret), false);
  assert.equal(joined.includes("Jane Doe"), false);
  assert.ok(joined.includes("retrying transient provider failure"));
});
