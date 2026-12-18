import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

import { SESSION_COOKIE } from "../src/lib/auth/constants";
import { hashPassword } from "../src/lib/auth/password";
import { getDb } from "../src/lib/db";
import {
  createInMemoryRateLimitStore,
  setRateLimitStore,
} from "../src/lib/server/rate-limit";
import { fileUrl } from "./phase4-helpers";
import { installAuthMock, mockModuleExports, setMockUser } from "./phase4-mocks";

const createdEmails: string[] = [];

const cookieJar = new Map<string, string>();
const cookieWrites: { name: string; value: string; maxAge?: number }[] = [];

const cookieStore = {
  get(name: string) {
    const value = cookieJar.get(name);
    return value === undefined ? undefined : { name, value };
  },
  set(name: string, value: string, options?: { maxAge?: number }) {
    cookieWrites.push({ name, value, maxAge: options?.maxAge });
    if (options?.maxAge === 0 || value === "") {
      cookieJar.delete(name);
    } else {
      cookieJar.set(name, value);
    }
  },
  delete(name: string) {
    cookieJar.delete(name);
  },
};

let authAccountDELETE: typeof import("../src/app/api/auth/account/route").DELETE;
let settingsDELETE: typeof import("../src/app/api/settings/route").DELETE;

const envKeys = [
  "TRUST_PROXY",
  "RATE_LIMIT_WRITE_USER_MAX",
  "RATE_LIMIT_WRITE_IP_MAX",
  "RATE_LIMIT_WRITE_USER_WINDOW_SECONDS",
  "RATE_LIMIT_WRITE_IP_WINDOW_SECONDS",
] as const;
const savedEnv = new Map<string, string | undefined>();

function newEmail(prefix: string): string {
  const email = `${prefix}-${randomUUID()}@example.com`;
  createdEmails.push(email);
  return email;
}

async function createTestUser(password = "Password123") {
  const db = getDb();
  assert.ok(db, "DATABASE_URL must be set for account deletion tests");
  const email = newEmail("phase4-account-delete");
  const user = await db.user.create({
    data: {
      email,
      name: "Delete Test",
      passwordHash: await hashPassword(password),
      settings: { create: { fullName: "Delete Test", email } },
    },
    select: { id: true, email: true, name: true, createdAt: true },
  });
  return user;
}

async function createRelatedRecords(userId: string) {
  const db = getDb();
  assert.ok(db);
  const resume = await db.resume.create({
    data: { userId, title: "Resume", content: "text" },
  });
  await db.resumeAnalysis.create({
    data: {
      userId,
      resumeId: resume.id,
      type: "RESUME_ANALYSIS",
      title: "Analysis",
      input: {},
      result: {},
    },
  });
  await db.interviewSession.create({
    data: {
      userId,
      resumeId: resume.id,
      role: "Engineer",
      level: "mid",
      focus: "mixed",
      interviewType: "mixed",
      difficulty: "medium",
      questionCount: 3,
    },
  });
  await db.careerRoadmap.create({
    data: {
      userId,
      title: "Roadmap",
      targetRole: "Engineer",
      currentLevel: "mid",
      timelineWeeks: 4,
      weeklyHours: 5,
      input: {},
      result: {},
    },
  });
  return resume;
}

before(async () => {
  for (const key of envKeys) savedEnv.set(key, process.env[key]);

  mockModuleExports(fileUrl("node_modules/next/headers.js"), {
    cookies: async () => cookieStore,
  });

  installAuthMock();

  authAccountDELETE = (await import("../src/app/api/auth/account/route")).DELETE;
  settingsDELETE = (await import("../src/app/api/settings/route")).DELETE;
});

beforeEach(() => {
  cookieJar.clear();
  cookieWrites.length = 0;
  process.env.TRUST_PROXY = "1";
  process.env.RATE_LIMIT_WRITE_USER_MAX = "1000";
  process.env.RATE_LIMIT_WRITE_IP_MAX = "1000";
  process.env.RATE_LIMIT_WRITE_USER_WINDOW_SECONDS = "60";
  process.env.RATE_LIMIT_WRITE_IP_WINDOW_SECONDS = "60";
  setRateLimitStore(createInMemoryRateLimitStore());
});

after(async () => {
  setRateLimitStore(null);
  for (const [key, value] of savedEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const db = getDb();
  if (db) {
    await db.user.deleteMany({ where: { email: { in: createdEmails } } });
  }
});

test("account deletion: unauthenticated request returns 401", async () => {
  setMockUser(null);
  const response = await authAccountDELETE(
    new Request("http://localhost/api/auth/account", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: "Password123" }),
    }),
  );
  assert.equal(response.status, 401);
});

test("account deletion: missing password returns 422", async () => {
  const user = await createTestUser();
  setMockUser({
    id: user.id,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt.toISOString(),
  });
  const response = await authAccountDELETE(
    new Request("http://localhost/api/auth/account", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    }),
  );
  assert.equal(response.status, 422);
});

test("account deletion: incorrect password returns 401 INVALID_PASSWORD and keeps user", async () => {
  const user = await createTestUser();
  setMockUser({
    id: user.id,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt.toISOString(),
  });
  const response = await authAccountDELETE(
    new Request("http://localhost/api/auth/account", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: "wrong-password" }),
    }),
  );
  assert.equal(response.status, 401);
  const body = (await response.json()) as { error: { code: string } };
  assert.equal(body.error.code, "INVALID_PASSWORD");

  const db = getDb();
  assert.ok(db);
  const stillThere = await db.user.findUnique({ where: { id: user.id } });
  assert.ok(stillThere);
});

test("account deletion: CSRF rejection returns 403", async () => {
  const user = await createTestUser();
  setMockUser({
    id: user.id,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt.toISOString(),
  });
  const response = await authAccountDELETE(
    new Request("http://localhost/api/auth/account", {
      method: "DELETE",
      headers: {
        "content-type": "application/json",
        origin: "https://evil.example",
      },
      body: JSON.stringify({ password: "Password123" }),
    }),
  );
  assert.equal(response.status, 403);
  const body = (await response.json()) as { error: { code: string } };
  assert.equal(body.error.code, "CSRF_REJECTED");
});

test("account deletion: rate limiting returns 429 with Retry-After", async () => {
  const user = await createTestUser();
  setMockUser({
    id: user.id,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt.toISOString(),
  });
  process.env.RATE_LIMIT_WRITE_USER_MAX = "1";
  process.env.RATE_LIMIT_WRITE_IP_MAX = "1";

  const r1 = await authAccountDELETE(
    new Request("http://localhost/api/auth/account", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: "wrong-password" }),
    }),
  );
  assert.equal(r1.status, 401);

  const r2 = await authAccountDELETE(
    new Request("http://localhost/api/auth/account", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: "wrong-password" }),
    }),
  );
  assert.equal(r2.status, 429);
  assert.ok(r2.headers.get("Retry-After"));
});

test("account deletion: successful deletion returns 200, clears cookie, removes user", async () => {
  const user = await createTestUser();
  setMockUser({
    id: user.id,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt.toISOString(),
  });
  cookieJar.set(SESSION_COOKIE, "existing-token");

  const response = await authAccountDELETE(
    new Request("http://localhost/api/auth/account", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: "Password123" }),
    }),
  );
  assert.equal(response.status, 200);
  const body = (await response.json()) as { ok: boolean; data: { deleted: boolean } };
  assert.equal(body.ok, true);
  assert.equal(body.data.deleted, true);
  assert.equal(cookieJar.has(SESSION_COOKIE), false);

  const db = getDb();
  assert.ok(db);
  const gone = await db.user.findUnique({ where: { id: user.id } });
  assert.equal(gone, null);
});

test("account deletion: related records are cascaded", async () => {
  const user = await createTestUser();
  await createRelatedRecords(user.id);
  setMockUser({
    id: user.id,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt.toISOString(),
  });

  const response = await authAccountDELETE(
    new Request("http://localhost/api/auth/account", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: "Password123" }),
    }),
  );
  assert.equal(response.status, 200);

  const db = getDb();
  assert.ok(db);
  assert.equal(await db.resume.count({ where: { userId: user.id } }), 0);
  assert.equal(await db.resumeAnalysis.count({ where: { userId: user.id } }), 0);
  assert.equal(await db.interviewSession.count({ where: { userId: user.id } }), 0);
  assert.equal(await db.careerRoadmap.count({ where: { userId: user.id } }), 0);
  assert.equal(await db.userSettings.count({ where: { id: user.id } }), 0);
});

test("account deletion: other users' records remain untouched", async () => {
  const userA = await createTestUser();
  const userB = await createTestUser();
  await createRelatedRecords(userA.id);
  await createRelatedRecords(userB.id);

  setMockUser({
    id: userA.id,
    email: userA.email,
    name: userA.name,
    createdAt: userA.createdAt.toISOString(),
  });

  const response = await authAccountDELETE(
    new Request("http://localhost/api/auth/account", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: "Password123" }),
    }),
  );
  assert.equal(response.status, 200);

  const db = getDb();
  assert.ok(db);
  const bUser = await db.user.findUnique({ where: { id: userB.id } });
  assert.ok(bUser);
  assert.equal(await db.resume.count({ where: { userId: userB.id } }), 1);
  assert.equal(await db.resumeAnalysis.count({ where: { userId: userB.id } }), 1);
});

test("account deletion: all sessions for the user are removed", async () => {
  const user = await createTestUser();
  const db = getDb();
  assert.ok(db);
  await db.session.create({
    data: { userId: user.id, expiresAt: new Date(Date.now() + 60000) },
  });
  await db.session.create({
    data: { userId: user.id, expiresAt: new Date(Date.now() + 60000) },
  });

  setMockUser({
    id: user.id,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt.toISOString(),
  });

  const response = await authAccountDELETE(
    new Request("http://localhost/api/auth/account", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: "Password123" }),
    }),
  );
  assert.equal(response.status, 200);
  assert.equal(await db.session.count({ where: { userId: user.id } }), 0);
});

test("account deletion via /api/settings: unauthenticated returns 401", async () => {
  setMockUser(null);
  const response = await settingsDELETE(
    new Request("http://localhost/api/settings", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: "Password123" }),
    }),
  );
  assert.equal(response.status, 401);
});

test("account deletion via /api/settings: successful deletion", async () => {
  const user = await createTestUser();
  setMockUser({
    id: user.id,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt.toISOString(),
  });
  cookieJar.set(SESSION_COOKIE, "existing-token");

  const response = await settingsDELETE(
    new Request("http://localhost/api/settings", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: "Password123" }),
    }),
  );
  assert.equal(response.status, 200);
  const body = (await response.json()) as { ok: boolean; data: { deleted: boolean } };
  assert.equal(body.ok, true);
  assert.equal(body.data.deleted, true);
  assert.equal(cookieJar.has(SESSION_COOKIE), false);

  const db = getDb();
  assert.ok(db);
  const gone = await db.user.findUnique({ where: { id: user.id } });
  assert.equal(gone, null);
});

test("account deletion via /api/settings: CSRF rejection returns 403", async () => {
  const user = await createTestUser();
  setMockUser({
    id: user.id,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt.toISOString(),
  });
  const response = await settingsDELETE(
    new Request("http://localhost/api/settings", {
      method: "DELETE",
      headers: {
        "content-type": "application/json",
        origin: "https://evil.example",
      },
      body: JSON.stringify({ password: "Password123" }),
    }),
  );
  assert.equal(response.status, 403);
  const body = (await response.json()) as { error: { code: string } };
  assert.equal(body.error.code, "CSRF_REJECTED");
});
