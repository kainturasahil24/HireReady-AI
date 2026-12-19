import assert from "node:assert/strict";
import { test } from "node:test";

import {
  isValidPostgresUrl,
  isAuthSecretStrong,
  isSupportedEmailProvider,
  validateProductionEnv,
} from "../src/lib/env";
import { getAuthRateLimits } from "../src/lib/server/rate-limit";

const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
const ORIGINAL_DATABASE_URL = process.env.DATABASE_URL;
const ORIGINAL_AUTH_SECRET = process.env.AUTH_SECRET;
const ORIGINAL_APP_URL = process.env.APP_URL;
const ORIGINAL_EMAIL_PROVIDER = process.env.EMAIL_PROVIDER;
const ORIGINAL_EMAIL_API_KEY = process.env.EMAIL_API_KEY;
const ORIGINAL_EMAIL_FROM = process.env.EMAIL_FROM;
const ORIGINAL_GEMINI_API_KEY = process.env.GEMINI_API_KEY;

function restoreEnv() {
  if (ORIGINAL_NODE_ENV === undefined) delete (process.env as { NODE_ENV?: string }).NODE_ENV;
  else (process.env as { NODE_ENV?: string }).NODE_ENV = ORIGINAL_NODE_ENV;

  if (ORIGINAL_DATABASE_URL === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = ORIGINAL_DATABASE_URL;

  if (ORIGINAL_AUTH_SECRET === undefined) delete process.env.AUTH_SECRET;
  else process.env.AUTH_SECRET = ORIGINAL_AUTH_SECRET;

  if (ORIGINAL_APP_URL === undefined) delete process.env.APP_URL;
  else process.env.APP_URL = ORIGINAL_APP_URL;

  if (ORIGINAL_EMAIL_PROVIDER === undefined) delete process.env.EMAIL_PROVIDER;
  else process.env.EMAIL_PROVIDER = ORIGINAL_EMAIL_PROVIDER;

  if (ORIGINAL_EMAIL_API_KEY === undefined) delete process.env.EMAIL_API_KEY;
  else process.env.EMAIL_API_KEY = ORIGINAL_EMAIL_API_KEY;

  if (ORIGINAL_EMAIL_FROM === undefined) delete process.env.EMAIL_FROM;
  else process.env.EMAIL_FROM = ORIGINAL_EMAIL_FROM;

  if (ORIGINAL_GEMINI_API_KEY === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = ORIGINAL_GEMINI_API_KEY;
}

test("env: development validation always passes", () => {
  (process.env as { NODE_ENV?: string }).NODE_ENV = "development";
  delete process.env.DATABASE_URL;
  delete process.env.AUTH_SECRET;
  delete process.env.APP_URL;

  const result = validateProductionEnv();
  assert.equal(result.ok, true);
  assert.equal(result.errors.length, 0);

  restoreEnv();
});

test("env: production reports missing required variables", () => {
  (process.env as { NODE_ENV?: string }).NODE_ENV = "production";
  delete process.env.DATABASE_URL;
  delete process.env.AUTH_SECRET;
  delete process.env.APP_URL;

  const result = validateProductionEnv();
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.includes("DATABASE_URL")));
  assert.ok(result.errors.some((error) => error.includes("AUTH_SECRET")));
  assert.ok(result.errors.some((error) => error.includes("APP_URL")));

  restoreEnv();
});

test("env: PostgreSQL URL validation", () => {
  assert.equal(isValidPostgresUrl("postgres://user:pass@localhost:5432/db"), true);
  assert.equal(isValidPostgresUrl("postgresql://user:pass@localhost:5432/db"), true);
  assert.equal(isValidPostgresUrl("mysql://user:pass@localhost:3306/db"), false);
  assert.equal(isValidPostgresUrl("not a url"), false);
});

test("env: production rejects invalid database URL", () => {
  (process.env as { NODE_ENV?: string }).NODE_ENV = "production";
  process.env.DATABASE_URL = "mysql://localhost/db";
  process.env.AUTH_SECRET = "fedcba9876543210fedcba9876543210";
  process.env.APP_URL = "https://app.example.com";

  const result = validateProductionEnv();
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.includes("postgres://")));

  restoreEnv();
});

test("env: AUTH_SECRET strength", () => {
  const weak = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const strong = "fedcba9876543210fedcba9876543210";

  assert.equal(isAuthSecretStrong(weak).ok, false);
  assert.equal(isAuthSecretStrong(strong).ok, true);
});

test("env: production rejects weak AUTH_SECRET", () => {
  (process.env as { NODE_ENV?: string }).NODE_ENV = "production";
  process.env.DATABASE_URL = "postgres://localhost/db";
  process.env.AUTH_SECRET = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  process.env.APP_URL = "https://app.example.com";

  const result = validateProductionEnv();
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.includes("AUTH_SECRET")));

  restoreEnv();
});

test("env: APP_URL validation", () => {
  (process.env as { NODE_ENV?: string }).NODE_ENV = "production";
  process.env.DATABASE_URL = "postgres://localhost/db";
  process.env.AUTH_SECRET = "fedcba9876543210fedcba9876543210";

  delete process.env.APP_URL;
  let result = validateProductionEnv();
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.includes("APP_URL")));

  process.env.APP_URL = "http://example.com";
  result = validateProductionEnv();
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.includes("HTTPS")));

  process.env.APP_URL = "https://localhost:3000";
  result = validateProductionEnv();
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.includes("localhost")));

  process.env.APP_URL = "https://app.example.com";
  result = validateProductionEnv();
  assert.equal(result.ok, true);

  restoreEnv();
});

test("env: unknown email provider", () => {
  assert.equal(isSupportedEmailProvider("resend"), true);
  assert.equal(isSupportedEmailProvider(undefined), true);
  assert.equal(isSupportedEmailProvider("sendgrid"), false);

  (process.env as { NODE_ENV?: string }).NODE_ENV = "production";
  process.env.DATABASE_URL = "postgres://localhost/db";
  process.env.AUTH_SECRET = "fedcba9876543210fedcba9876543210";
  process.env.APP_URL = "https://app.example.com";
  process.env.EMAIL_PROVIDER = "sendgrid";
  process.env.EMAIL_API_KEY = "key";
  process.env.EMAIL_FROM = "noreply@example.com";

  const result = validateProductionEnv();
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.includes("EMAIL_PROVIDER")));

  restoreEnv();
});

test("env: partial email configuration", () => {
  (process.env as { NODE_ENV?: string }).NODE_ENV = "production";
  process.env.DATABASE_URL = "postgres://localhost/db";
  process.env.AUTH_SECRET = "fedcba9876543210fedcba9876543210";
  process.env.APP_URL = "https://app.example.com";
  process.env.EMAIL_API_KEY = "key";
  delete process.env.EMAIL_FROM;

  const result = validateProductionEnv();
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.includes("EMAIL_FROM")));

  restoreEnv();
});

test("env: Gemini and email remain optional", () => {
  (process.env as { NODE_ENV?: string }).NODE_ENV = "production";
  process.env.DATABASE_URL = "postgres://localhost/db";
  process.env.AUTH_SECRET = "fedcba9876543210fedcba9876543210";
  process.env.APP_URL = "https://app.example.com";
  delete process.env.GEMINI_API_KEY;
  delete process.env.EMAIL_API_KEY;
  delete process.env.EMAIL_FROM;

  const result = validateProductionEnv();
  assert.equal(result.ok, true);

  restoreEnv();
});

test("env: rate-limit fallback behavior", () => {
  process.env.RATE_LIMIT_LOGIN_IP_MAX = "not-a-number";
  const limits = getAuthRateLimits();
  assert.equal(limits.login.ip.limit, 10);
  delete process.env.RATE_LIMIT_LOGIN_IP_MAX;
});