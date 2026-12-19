import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { randomUUID } from "node:crypto";

import { fileUrl } from "./phase4-helpers";
import { mockModuleExports } from "./phase4-mocks";
import {
  createInMemoryRateLimitStore,
  setRateLimitStore,
} from "../src/lib/server/rate-limit";

let signupPOST: (request: Request) => Promise<Response>;
let issueCalls = 0;
let issueImpl: (userId: string) => Promise<{ ok: boolean; error?: string }>;
let existingUser: { id: string } | null = null;

before(async () => {
  const db = {
    user: {
      findUnique: async () => existingUser,
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        user: {
          create: async (args: { data: { email: string; name?: string | null } }) => ({
            id: randomUUID(),
            email: args.data.email,
            name: args.data.name ?? null,
            createdAt: new Date(),
            emailVerifiedAt: null,
          }),
        },
        userSettings: {
          create: async () => ({}),
        },
      }),
  };

  mockModuleExports(fileUrl("src/lib/db.ts"), { getDb: () => db });
  mockModuleExports(fileUrl("src/lib/auth/session.ts"), {
    startSession: async () => {},
  });
  mockModuleExports(fileUrl("src/lib/server/email-verification.ts"), {
    issueVerificationEmail: async (userId: string) => {
      issueCalls += 1;
      return issueImpl(userId);
    },
  });

  signupPOST = (await import("../src/app/api/auth/signup/route")).POST;
});

beforeEach(() => {
  issueCalls = 0;
  existingUser = null;
  issueImpl = async () => ({ ok: true });
  setRateLimitStore(createInMemoryRateLimitStore());
});

function jsonRequest(body: unknown, ip?: string, headers?: Record<string, string>) {
  return new Request("http://localhost/api/auth/signup", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(ip ? { "x-forwarded-for": ip } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

test("signup calls verification once when delivery succeeds", async () => {
  const email = `signup-ok-${randomUUID()}@example.com`;
  const response = await signupPOST(
    jsonRequest({ email, password: "Password123" }, `ip-${randomUUID()}`),
  );

  assert.equal(response.status, 201);
  const body = (await response.json()) as { ok: boolean; data: { user: { email: string } } };
  assert.equal(body.ok, true);
  assert.equal(body.data.user.email, email);
  assert.equal(issueCalls, 1);
});

test("signup still succeeds when email is unconfigured", async () => {
  issueImpl = async () => ({ ok: false, error: "Email is not configured." });
  const email = `signup-unconfigured-${randomUUID()}@example.com`;
  const response = await signupPOST(
    jsonRequest({ email, password: "Password123" }, `ip-${randomUUID()}`),
  );

  assert.equal(response.status, 201);
  assert.equal(issueCalls, 1);
});

test("signup still succeeds when provider delivery fails", async () => {
  issueImpl = async () => ({ ok: false, error: "Email provider rejected the request." });
  const email = `signup-provider-fail-${randomUUID()}@example.com`;
  const response = await signupPOST(
    jsonRequest({ email, password: "Password123" }, `ip-${randomUUID()}`),
  );

  assert.equal(response.status, 201);
  assert.equal(issueCalls, 1);
});

test("signup still succeeds when verification throws unexpectedly", async () => {
  issueImpl = async () => {
    throw new Error("unexpected verification failure");
  };
  const email = `signup-throw-${randomUUID()}@example.com`;
  const response = await signupPOST(
    jsonRequest({ email, password: "Password123" }, `ip-${randomUUID()}`),
  );

  assert.equal(response.status, 201);
  assert.equal(issueCalls, 1);
});

test("signup does not call verification for an existing account", async () => {
  existingUser = { id: randomUUID() };
  const email = `signup-existing-${randomUUID()}@example.com`;
  const response = await signupPOST(
    jsonRequest({ email, password: "Password123" }, `ip-${randomUUID()}`),
  );

  assert.equal(response.status, 409);
  assert.equal(issueCalls, 0);
});

test("signup rejects cross-origin requests before verification", async () => {
  const email = `signup-csrf-${randomUUID()}@example.com`;
  const response = await signupPOST(
    jsonRequest(
      { email, password: "Password123" },
      `ip-${randomUUID()}`,
      { origin: "https://evil.example" },
    ),
  );

  assert.equal(response.status, 403);
  assert.equal(issueCalls, 0);
});
