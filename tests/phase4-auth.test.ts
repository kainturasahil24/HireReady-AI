import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

import { SESSION_COOKIE } from "../src/lib/auth/constants";
import { AuthError } from "../src/lib/auth/errors";
import { hashPassword } from "../src/lib/auth/password";
import {
  createSessionRecord,
  deleteSessionRecord,
  findActiveSessionUser,
} from "../src/lib/auth/session-store";
import { signSessionToken, verifySessionToken } from "../src/lib/auth/token";
import { getDb } from "../src/lib/db";
import {
  createInMemoryRateLimitStore,
  setRateLimitStore,
} from "../src/lib/server/rate-limit";
import { fileUrl } from "./phase4-helpers";
import { installConnectionMock, mockModuleExports } from "./phase4-mocks";

const createdEmails: string[] = [];

const cookieJar = new Map<string, string>();
const cookieWrites: { name: string; value: string; maxAge?: number }[] = [];

const cookieStore = {
  get(name: string) {
    const value = cookieJar.get(name);
    return value === undefined ? undefined : { name, value };
  },
  set(
    name: string,
    value: string,
    options?: { maxAge?: number },
  ) {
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

let realSession: typeof import("../src/lib/auth/session");
let loginPOST: typeof import("../src/app/api/auth/login/route").POST;
let signupPOST: typeof import("../src/app/api/auth/signup/route").POST;
let logoutPOST: typeof import("../src/app/api/auth/logout/route").POST;
let meGET: typeof import("../src/app/api/auth/me/route").GET;
let analyzePOST: typeof import("../src/app/api/resume/analyze/route").POST;
let uploadPOST: typeof import("../src/app/api/resume/upload/route").POST;
let interviewStartPOST: typeof import("../src/app/api/interview/start/route").POST;
let settingsGET: typeof import("../src/app/api/settings/route").GET;
let settingsPUT: typeof import("../src/app/api/settings/route").PUT;
let resultsGET: typeof import("../src/app/api/results/route").GET;
let resumesGET: typeof import("../src/app/api/resumes/route").GET;

const envKeys = [
  "TRUST_PROXY",
  "RATE_LIMIT_LOGIN_IP_MAX",
  "RATE_LIMIT_LOGIN_IP_WINDOW_SECONDS",
  "RATE_LIMIT_LOGIN_EMAIL_MAX",
  "RATE_LIMIT_LOGIN_EMAIL_WINDOW_SECONDS",
  "RATE_LIMIT_SIGNUP_IP_MAX",
  "RATE_LIMIT_SIGNUP_IP_WINDOW_SECONDS",
] as const;
const savedEnv = new Map<string, string | undefined>();

function makeJsonRequest(
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function newEmail(prefix: string): string {
  const email = `${prefix}-${randomUUID()}@example.com`;
  createdEmails.push(email);
  return email;
}

async function createTestUser(password = "Password123") {
  const db = getDb();
  assert.ok(db, "DATABASE_URL must be set for auth tests");
  const email = newEmail("phase4-auth");
  const user = await db.user.create({
    data: {
      email,
      name: "Auth Test",
      passwordHash: await hashPassword(password),
      settings: { create: { fullName: "Auth Test", email } },
    },
    select: { id: true, email: true },
  });
  return user;
}

before(async () => {
  for (const key of envKeys) savedEnv.set(key, process.env[key]);

  mockModuleExports(fileUrl("node_modules/next/headers.js"), {
    cookies: async () => cookieStore,
  });
  await installConnectionMock();

  realSession = await import("../src/lib/auth/session");
  loginPOST = (await import("../src/app/api/auth/login/route")).POST;
  signupPOST = (await import("../src/app/api/auth/signup/route")).POST;
  logoutPOST = (await import("../src/app/api/auth/logout/route")).POST;
  meGET = (await import("../src/app/api/auth/me/route")).GET;
  analyzePOST = (await import("../src/app/api/resume/analyze/route")).POST;
  uploadPOST = (await import("../src/app/api/resume/upload/route")).POST;
  interviewStartPOST = (await import("../src/app/api/interview/start/route")).POST;
  const settingsRoute = await import("../src/app/api/settings/route");
  settingsGET = settingsRoute.GET;
  settingsPUT = settingsRoute.PUT;
  resultsGET = (await import("../src/app/api/results/route")).GET;
  resumesGET = (await import("../src/app/api/resumes/route")).GET;
});

beforeEach(() => {
  cookieJar.clear();
  cookieWrites.length = 0;
  for (const key of envKeys) {
    if (key === "TRUST_PROXY") process.env[key] = "1";
    else if (key.includes("_MAX")) process.env[key] = "1000";
    else process.env[key] = "60";
  }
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

test("signup: valid data creates the user, settings, session and cookie", async () => {
  const email = newEmail("phase4-signup");
  const response = await signupPOST(
    makeJsonRequest("/api/auth/signup", {
      name: "New Student",
      email,
      password: "Password123",
    }),
  );
  assert.equal(response.status, 201);
  const body = (await response.json()) as {
    ok: boolean;
    data: { user: { id: string; email: string } };
  };
  assert.equal(body.ok, true);
  assert.equal(body.data.user.email, email);
  assert.equal(JSON.stringify(body).includes("passwordHash"), false);

  const token = cookieJar.get(SESSION_COOKIE);
  assert.ok(token, "signup must set the session cookie");
  const payload = await verifySessionToken(token);
  assert.ok(payload);
  assert.equal(payload.userId, body.data.user.id);

  const db = getDb();
  assert.ok(db);
  const stored = await db.user.findUnique({
    where: { email },
    select: { id: true, settings: { select: { id: true } }, sessions: { select: { id: true } } },
  });
  assert.ok(stored);
  assert.equal(stored.settings?.id, stored.id);
  assert.equal(stored.sessions.length, 1);
  assert.equal(stored.sessions[0].id, payload.sessionId);

  const current = await realSession.requireUser();
  assert.equal(current.email, email);
});

test("signup: invalid data returns 422 and creates no account", async () => {
  const cases: { body: Record<string, unknown>; field: string }[] = [
    { body: { email: "not-an-email", password: "Password123" }, field: "email" },
    { body: { email: newEmail("phase4-bad"), password: "short" }, field: "password" },
    { body: { email: newEmail("phase4-bad"), password: "onlyletters" }, field: "password" },
    { body: { email: newEmail("phase4-bad"), password: "12345678" }, field: "password" },
  ];

  for (const item of cases) {
    const response = await signupPOST(
      makeJsonRequest("/api/auth/signup", item.body),
    );
    assert.equal(response.status, 422);
    const body = (await response.json()) as {
      error: { code: string; fieldErrors?: Record<string, string[]> };
    };
    assert.equal(body.error.code, "VALIDATION_ERROR");
    assert.ok(body.error.fieldErrors?.[item.field]);
  }

  const malformed = await signupPOST(
    makeJsonRequest("/api/auth/signup", "{not json"),
  );
  assert.equal(malformed.status, 400);
  assert.equal(cookieJar.has(SESSION_COOKIE), false);

  const db = getDb();
  assert.ok(db);
  for (const item of cases) {
    if (typeof item.body.email === "string" && item.body.email.includes("@")) {
      const emailValue = item.body.email;
      const row: { id: string } | null = await db.user.findUnique({
        where: { email: emailValue },
        select: { id: true },
      });
      assert.equal(row, null);
    }
  }
});

test("login: valid credentials start a session; invalid credentials return 401", async () => {
  const user = await createTestUser();

  const valid = await loginPOST(
    makeJsonRequest("/api/auth/login", {
      email: user.email,
      password: "Password123",
    }),
  );
  assert.equal(valid.status, 200);
  const validBody = (await valid.json()) as { data: { user: { id: string } } };
  assert.equal(validBody.data.user.id, user.id);
  const token = cookieJar.get(SESSION_COOKIE);
  assert.ok(token);
  const payload = await verifySessionToken(token);
  assert.ok(payload);
  assert.ok(await findActiveSessionUser(payload.sessionId, user.id));

  cookieJar.clear();
  const wrongPassword = await loginPOST(
    makeJsonRequest("/api/auth/login", {
      email: user.email,
      password: "WrongPassword123",
    }),
  );
  assert.equal(wrongPassword.status, 401);
  const wrongBody = (await wrongPassword.json()) as {
    error: { code: string; message: string };
  };
  assert.equal(wrongBody.error.code, "INVALID_CREDENTIALS");

  const unknown = await loginPOST(
    makeJsonRequest("/api/auth/login", {
      email: newEmail("phase4-unknown"),
      password: "WrongPassword123",
    }),
  );
  assert.equal(unknown.status, 401);
  const unknownBody = (await unknown.json()) as {
    error: { code: string; message: string };
  };
  assert.deepEqual(unknownBody.error, wrongBody.error);
  assert.equal(cookieJar.has(SESSION_COOKIE), false);
});

test("logout revokes only the current device; other devices stay signed in", async () => {
  const user = await createTestUser();
  const db = getDb();
  assert.ok(db);

  const loginA = await loginPOST(
    makeJsonRequest("/api/auth/login", { email: user.email, password: "Password123" }),
  );
  assert.equal(loginA.status, 200);
  const tokenA = cookieJar.get(SESSION_COOKIE);
  assert.ok(tokenA);
  const payloadA = await verifySessionToken(tokenA);
  assert.ok(payloadA);

  cookieJar.clear();
  const loginB = await loginPOST(
    makeJsonRequest("/api/auth/login", { email: user.email, password: "Password123" }),
  );
  assert.equal(loginB.status, 200);
  const tokenB = cookieJar.get(SESSION_COOKIE);
  assert.ok(tokenB);
  const payloadB = await verifySessionToken(tokenB);
  assert.ok(payloadB);
  assert.notEqual(payloadA.sessionId, payloadB.sessionId);

  const expired = await createSessionRecord(user.id, -10);
  const tokenExpired = await signSessionToken(user.id, expired.sessionId);
  assert.ok(tokenExpired);

  // Both device tokens are valid before logout.
  assert.ok(await findActiveSessionUser(payloadA.sessionId, user.id));
  assert.ok(await findActiveSessionUser(payloadB.sessionId, user.id));

  // Logout is CSRF-protected too.
  const crossOriginLogout = await logoutPOST(
    new Request("http://localhost/api/auth/logout", {
      method: "POST",
      headers: { origin: "https://evil.example" },
    }),
  );
  assert.equal(crossOriginLogout.status, 403);
  assert.ok(await findActiveSessionUser(payloadB.sessionId, user.id));

  cookieJar.set(SESSION_COOKIE, tokenB);
  const logout = await logoutPOST(
    new Request("http://localhost/api/auth/logout", { method: "POST" }),
  );
  assert.equal(logout.status, 200);
  assert.equal(cookieJar.has(SESSION_COOKIE), false);
  assert.ok(cookieWrites.some((write) => write.maxAge === 0));

  // Device B is revoked, device A is still active.
  assert.equal(await findActiveSessionUser(payloadB.sessionId, user.id), null);
  assert.ok(await findActiveSessionUser(payloadA.sessionId, user.id));
  assert.equal(await findActiveSessionUser(expired.sessionId, user.id), null);

  // Expired and revoked tokens are rejected by the auth guard.
  cookieJar.set(SESSION_COOKIE, tokenExpired);
  await assert.rejects(() => realSession.requireUser(), AuthError);
  cookieJar.set(SESSION_COOKIE, tokenB);
  await assert.rejects(() => realSession.requireUser(), AuthError);
  cookieJar.set(SESSION_COOKIE, tokenA);
  assert.equal((await realSession.requireUser()).id, user.id);

  // A different user cannot delete this session.
  assert.equal(await deleteSessionRecord(payloadA.sessionId, "other-user"), false);
  assert.ok(await findActiveSessionUser(payloadA.sessionId, user.id));
});

test("protected APIs return 401 without authentication and for expired/revoked sessions", async () => {
  cookieJar.clear();
  const protectedCalls: { name: string; response: Response }[] = [
    { name: "me", response: await meGET() },
    {
      name: "analyze",
      response: await analyzePOST(
        makeJsonRequest("/api/resume/analyze", { resumeText: "x".repeat(200) }),
      ),
    },
    {
      name: "upload",
      response: await uploadPOST(
        new Request("http://localhost/api/resume/upload", {
          method: "POST",
          body: new FormData(),
        }),
      ),
    },
    {
      name: "interview-start",
      response: await interviewStartPOST(
        makeJsonRequest("/api/interview/start", { resumeText: "x".repeat(200) }),
      ),
    },
    { name: "settings-get", response: await settingsGET() },
    {
      name: "settings-put",
      response: await settingsPUT(
        new Request("http://localhost/api/settings", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            experienceLevel: "mid",
            weeklyHours: 5,
            emailUpdates: false,
            interviewReminders: true,
          }),
        }),
      ),
    },
    { name: "results", response: await resultsGET(new Request("http://localhost/api/results")) },
    { name: "resumes", response: await resumesGET() },
  ];

  for (const call of protectedCalls) {
    assert.equal(call.response.status, 401, `${call.name} should require a session`);
    const body = (await call.response.json()) as {
      error: { code: string; message: string };
    };
    assert.equal(body.error.code, "UNAUTHENTICATED", call.name);
    assert.equal(JSON.stringify(body).includes("stack"), false, call.name);
  }

  const user = await createTestUser();
  const expired = await createSessionRecord(user.id, -10);
  const expiredToken = await signSessionToken(user.id, expired.sessionId);
  assert.ok(expiredToken);
  cookieJar.set(SESSION_COOKIE, expiredToken);
  assert.equal((await meGET()).status, 401);

  const revoked = await createSessionRecord(user.id, 3600);
  const revokedToken = await signSessionToken(user.id, revoked.sessionId);
  assert.ok(revokedToken);
  await deleteSessionRecord(revoked.sessionId, user.id);
  cookieJar.set(SESSION_COOKIE, revokedToken);
  assert.equal((await meGET()).status, 401);

  const active = await createSessionRecord(user.id, 3600);
  const activeToken = await signSessionToken(user.id, active.sessionId);
  assert.ok(activeToken);
  cookieJar.set(SESSION_COOKIE, activeToken);
  const me = await meGET();
  assert.equal(me.status, 200);
  const meBody = (await me.json()) as { data: { user: { id: string } } };
  assert.equal(meBody.data.user.id, user.id);
  assert.equal(JSON.stringify(meBody).includes("passwordHash"), false);
});

test("login rate limiting returns 429 with Retry-After; CSRF rejection does not consume the bucket", async () => {
  process.env.RATE_LIMIT_LOGIN_IP_MAX = "1";
  process.env.RATE_LIMIT_LOGIN_EMAIL_MAX = "1000";
  process.env.RATE_LIMIT_LOGIN_IP_WINDOW_SECONDS = "60";

  const ip = "10.44.0.1";
  const crossOrigin = await loginPOST(
    makeJsonRequest(
      "/api/auth/login",
      { email: "nobody@example.com", password: "WrongPassword123" },
      { origin: "https://evil.example", "x-forwarded-for": ip },
    ),
  );
  assert.equal(crossOrigin.status, 403);
  const crossBody = (await crossOrigin.json()) as { error: { code: string } };
  assert.equal(crossBody.error.code, "CSRF_REJECTED");

  const first = await loginPOST(
    makeJsonRequest(
      "/api/auth/login",
      { email: "nobody@example.com", password: "WrongPassword123" },
      { "x-forwarded-for": ip },
    ),
  );
  assert.equal(first.status, 401, "the rejected CSRF request must not consume the bucket");

  const second = await loginPOST(
    makeJsonRequest(
      "/api/auth/login",
      { email: "nobody@example.com", password: "WrongPassword123" },
      { "x-forwarded-for": ip },
    ),
  );
  assert.equal(second.status, 429);
  assert.ok(Number(second.headers.get("Retry-After")) > 0);
  const limitedBody = (await second.json()) as { error: { code: string } };
  assert.equal(limitedBody.error.code, "RATE_LIMITED");
});
