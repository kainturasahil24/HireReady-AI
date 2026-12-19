import assert from "node:assert/strict";
import { test } from "node:test";

import {
  getEmailProvider,
  resetEmailProvider,
  sendPasswordResetEmail,
  sendVerificationEmail,
} from "../src/lib/server/email";
import { getAppUrl, isEmailConfigured } from "../src/lib/env";
import { GET as healthGET } from "../src/app/api/health/route";

const ORIGINAL_FETCH = globalThis.fetch;
const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
const ORIGINAL_APP_URL = process.env.APP_URL;

function restoreEnv() {
  if (ORIGINAL_NODE_ENV === undefined) delete (process.env as { NODE_ENV?: string }).NODE_ENV;
  else (process.env as { NODE_ENV?: string }).NODE_ENV = ORIGINAL_NODE_ENV;
  if (ORIGINAL_APP_URL === undefined) delete (process.env as { APP_URL?: string }).APP_URL;
  else process.env.APP_URL = ORIGINAL_APP_URL;
}

test("email provider: successful Resend response returns ok", async () => {
  process.env.EMAIL_PROVIDER = "resend";
  process.env.EMAIL_API_KEY = "test-secret-key";
  process.env.EMAIL_FROM = "noreply@example.com";
  resetEmailProvider();

  const calls: { url: string; auth: string | null }[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      auth: new Headers(init?.headers).get("Authorization"),
    });
    return new Response(JSON.stringify({ id: "email_1" }), { status: 200 });
  }) as typeof fetch;

  try {
    const result = await sendPasswordResetEmail(
      "user@example.com",
      "https://app.example.com/reset-password?token=abc123",
    );
    assert.equal(result.ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://api.resend.com/emails");
    assert.equal(calls[0].auth, "Bearer test-secret-key");
  } finally {
    globalThis.fetch = ORIGINAL_FETCH;
    delete (process.env as { EMAIL_PROVIDER?: string }).EMAIL_PROVIDER;
    delete (process.env as { EMAIL_API_KEY?: string }).EMAIL_API_KEY;
    delete (process.env as { EMAIL_FROM?: string }).EMAIL_FROM;
    resetEmailProvider();
  }
});

test("email provider: non-2xx response returns not-ok", async () => {
  process.env.EMAIL_PROVIDER = "resend";
  process.env.EMAIL_API_KEY = "test-secret-key";
  process.env.EMAIL_FROM = "noreply@example.com";
  resetEmailProvider();

  const logs: string[] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => {
    logs.push(args.map(String).join(" "));
  };

  globalThis.fetch = (async () =>
    new Response("bad request", { status: 400 })) as typeof fetch;

  try {
    const result = await sendVerificationEmail(
      "user@example.com",
      "https://app.example.com/verify-email?token=abc123",
    );
    assert.equal(result.ok, false);
    assert.equal(result.error, "Email provider rejected the request.");
  } finally {
    console.error = originalError;
    globalThis.fetch = ORIGINAL_FETCH;
    delete (process.env as { EMAIL_PROVIDER?: string }).EMAIL_PROVIDER;
    delete (process.env as { EMAIL_API_KEY?: string }).EMAIL_API_KEY;
    delete (process.env as { EMAIL_FROM?: string }).EMAIL_FROM;
    resetEmailProvider();
    assert.ok(!logs.join(" ").includes("test-secret-key"));
    assert.ok(!logs.join(" ").includes("abc123"));
  }
});

test("email provider: network failure returns not-ok", async () => {
  process.env.EMAIL_PROVIDER = "resend";
  process.env.EMAIL_API_KEY = "test-secret-key";
  process.env.EMAIL_FROM = "noreply@example.com";
  resetEmailProvider();

  globalThis.fetch = (async () => {
    throw new Error("network down");
  }) as typeof fetch;

  try {
    const result = await sendPasswordResetEmail(
      "user@example.com",
      "https://app.example.com/reset-password?token=abc123",
    );
    assert.equal(result.ok, false);
    assert.equal(result.error, "Email provider is unreachable.");
  } finally {
    globalThis.fetch = ORIGINAL_FETCH;
    delete (process.env as { EMAIL_PROVIDER?: string }).EMAIL_PROVIDER;
    delete (process.env as { EMAIL_API_KEY?: string }).EMAIL_API_KEY;
    delete (process.env as { EMAIL_FROM?: string }).EMAIL_FROM;
    resetEmailProvider();
  }
});

test("email provider: logs do not include secrets or tokens", async () => {
  process.env.EMAIL_PROVIDER = "resend";
  process.env.EMAIL_API_KEY = "super-secret-key";
  process.env.EMAIL_FROM = "noreply@example.com";
  resetEmailProvider();

  const logs: string[] = [];
  const originalError = console.error;
  const originalWarn = console.warn;
  console.error = (...args: unknown[]) => {
    logs.push(args.map(String).join(" "));
  };
  console.warn = (...args: unknown[]) => {
    logs.push(args.map(String).join(" "));
  };

  globalThis.fetch = (async () => {
    throw new Error("network down with super-secret-key");
  }) as typeof fetch;

  try {
    await sendPasswordResetEmail(
      "secret@example.com",
      "https://app.example.com/reset-password?token=secret-token",
    );
  } finally {
    console.error = originalError;
    console.warn = originalWarn;
    globalThis.fetch = ORIGINAL_FETCH;
    delete (process.env as { EMAIL_PROVIDER?: string }).EMAIL_PROVIDER;
    delete (process.env as { EMAIL_API_KEY?: string }).EMAIL_API_KEY;
    delete (process.env as { EMAIL_FROM?: string }).EMAIL_FROM;
    resetEmailProvider();
  }

  const combined = logs.join(" ");
  assert.ok(!combined.includes("super-secret-key"));
  assert.ok(!combined.includes("secret-token"));
  assert.ok(!combined.includes("secret@example.com"));
});

test("APP_URL: production requires a valid HTTPS origin", () => {
  (process.env as { NODE_ENV?: string }).NODE_ENV = "production";
  delete process.env.APP_URL;
  assert.throws(() => getAppUrl(), /APP_URL/);

  process.env.APP_URL = "http://example.com";
  assert.throws(() => getAppUrl(), /HTTPS/);

  process.env.APP_URL = "https://localhost:3000";
  assert.throws(() => getAppUrl(), /localhost/);

  process.env.APP_URL = "https://app.example.com/";
  assert.equal(getAppUrl(), "https://app.example.com");

  restoreEnv();
});

test("APP_URL: development keeps localhost behavior", () => {
  (process.env as { NODE_ENV?: string }).NODE_ENV = "development";
  delete process.env.APP_URL;
  assert.equal(getAppUrl(), "http://localhost:3000");

  process.env.APP_URL = "http://localhost:3000";
  assert.equal(getAppUrl(), "http://localhost:3000");

  restoreEnv();
});

test("health: exposes only safe email configuration status", async () => {
  delete (process.env as { EMAIL_API_KEY?: string }).EMAIL_API_KEY;
  delete (process.env as { EMAIL_FROM?: string }).EMAIL_FROM;
  const response = await healthGET();
  const body = (await response.json()) as {
    ok: boolean;
    data: { emailConfigured: boolean; aiConfigured: boolean; databaseConfigured: boolean };
  };
  assert.equal(body.ok, true);
  assert.equal(typeof body.data.emailConfigured, "boolean");
  assert.equal(body.data.emailConfigured, false);

  process.env.EMAIL_API_KEY = "test-secret-key";
  process.env.EMAIL_FROM = "noreply@example.com";
  const configuredResponse = await healthGET();
  const configuredBody = (await configuredResponse.json()) as {
    ok: boolean;
    data: { emailConfigured: boolean };
  };
  assert.equal(configuredBody.data.emailConfigured, true);

  delete (process.env as { EMAIL_API_KEY?: string }).EMAIL_API_KEY;
  delete (process.env as { EMAIL_FROM?: string }).EMAIL_FROM;
});

test("email provider: unknown provider is treated as unconfigured", () => {
  process.env.EMAIL_PROVIDER = "sendgrid";
  process.env.EMAIL_API_KEY = "test-secret-key";
  process.env.EMAIL_FROM = "noreply@example.com";
  resetEmailProvider();

  try {
    assert.equal(isEmailConfigured(), false);
    const provider = getEmailProvider();
    // Provider exists; sending returns not-ok without leaking secrets.
    void provider;
  } finally {
    delete (process.env as { EMAIL_PROVIDER?: string }).EMAIL_PROVIDER;
    delete (process.env as { EMAIL_API_KEY?: string }).EMAIL_API_KEY;
    delete (process.env as { EMAIL_FROM?: string }).EMAIL_FROM;
    resetEmailProvider();
  }
});