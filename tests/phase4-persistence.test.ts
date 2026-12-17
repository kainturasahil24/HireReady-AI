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
import { fileUrl, SAMPLE_RESUME_TEXT } from "./phase4-helpers";
import { analysisAiFixture, roadmapAiFixture } from "./phase4-fixtures";
import {
  installConnectionMock,
  installGeminiMock,
  mockModuleExports,
  queueGeminiResponses,
  resetGeminiMock,
} from "./phase4-mocks";

const email = `phase4-persist-${randomUUID()}@example.com`;
let analysisId = "";

const cookieJar = new Map<string, string>();
const cookieStore = {
  get(name: string) {
    const value = cookieJar.get(name);
    return value === undefined ? undefined : { name, value };
  },
  set(name: string, value: string, options?: { maxAge?: number }) {
    if (options?.maxAge === 0 || value === "") cookieJar.delete(name);
    else cookieJar.set(name, value);
  },
  delete(name: string) {
    cookieJar.delete(name);
  },
};

let loginPOST: typeof import("../src/app/api/auth/login/route").POST;
let logoutPOST: typeof import("../src/app/api/auth/logout/route").POST;
let resultsGET: typeof import("../src/app/api/results/route").GET;
let resultByIdGET: typeof import("../src/app/api/results/[id]/route").GET;
let settingsGET: typeof import("../src/app/api/settings/route").GET;
let settingsPUT: typeof import("../src/app/api/settings/route").PUT;
let roadmapGeneratePOST: typeof import("../src/app/api/roadmap/generate/route").POST;
let roadmapProgressPOST: typeof import("../src/app/api/roadmap/progress/route").POST;

const envKeys = [
  "RATE_LIMIT_LOGIN_IP_MAX",
  "RATE_LIMIT_LOGIN_IP_WINDOW_SECONDS",
  "RATE_LIMIT_LOGIN_EMAIL_MAX",
  "RATE_LIMIT_LOGIN_EMAIL_WINDOW_SECONDS",
  "RATE_LIMIT_AI_HEAVY_USER_MAX",
  "RATE_LIMIT_AI_HEAVY_IP_MAX",
  "RATE_LIMIT_AI_HEAVY_USER_WINDOW_SECONDS",
  "RATE_LIMIT_AI_HEAVY_IP_WINDOW_SECONDS",
  "RATE_LIMIT_WRITE_USER_MAX",
  "RATE_LIMIT_WRITE_IP_MAX",
  "RATE_LIMIT_WRITE_USER_WINDOW_SECONDS",
  "RATE_LIMIT_WRITE_IP_WINDOW_SECONDS",
] as const;
const savedEnv = new Map<string, string | undefined>();

function postJson(path: string, body: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

before(async () => {
  for (const key of envKeys) savedEnv.set(key, process.env[key]);
  for (const key of envKeys) {
    process.env[key] = key.includes("WINDOW") ? "3600" : "1000";
  }

  mockModuleExports(fileUrl("node_modules/next/headers.js"), {
    cookies: async () => cookieStore,
  });
  await installConnectionMock();
  installGeminiMock();

  loginPOST = (await import("../src/app/api/auth/login/route")).POST;
  logoutPOST = (await import("../src/app/api/auth/logout/route")).POST;
  resultsGET = (await import("../src/app/api/results/route")).GET;
  resultByIdGET = (await import("../src/app/api/results/[id]/route")).GET;
  const settingsRoute = await import("../src/app/api/settings/route");
  settingsGET = settingsRoute.GET;
  settingsPUT = settingsRoute.PUT;
  roadmapGeneratePOST = (await import("../src/app/api/roadmap/generate/route")).POST;
  roadmapProgressPOST = (await import("../src/app/api/roadmap/progress/route")).POST;

  const db = getDb();
  assert.ok(db, "DATABASE_URL must be set for persistence tests");
  const user = await db.user.create({
    data: {
      email,
      name: "Persistence Test",
      passwordHash: await hashPassword("Password123"),
      settings: {
        create: {
          fullName: "Persisted User",
          email,
          targetRole: "Old Role",
          experienceLevel: "entry",
          weeklyHours: 4,
          emailUpdates: false,
          interviewReminders: true,
        },
      },
    },
    select: { id: true },
  });

  await db.resume.create({
    data: {
      userId: user.id,
      title: "Persisted Resume",
      content: SAMPLE_RESUME_TEXT,
      fileName: "persisted.pdf",
      fileSize: 900,
      mimeType: "application/pdf",
      pageCount: 1,
    },
    select: { id: true },
  });

  const analysis = await db.resumeAnalysis.create({
    data: {
      userId: user.id,
      type: "RESUME_ANALYSIS",
      title: "Persisted analysis",
      score: 72,
      input: { source: "text" },
      result: analysisAiFixture,
    },
    select: { id: true },
  });
  analysisId = analysis.id;
});

beforeEach(() => {
  cookieJar.clear();
  resetGeminiMock();
  setRateLimitStore(createInMemoryRateLimitStore());
  for (const key of envKeys) {
    process.env[key] = key.includes("WINDOW") ? "3600" : "1000";
  }
});

after(async () => {
  setRateLimitStore(null);
  for (const [key, value] of savedEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const db = getDb();
  if (db) {
    await db.user.deleteMany({ where: { email } });
  }
});

test("roadmap, results and settings persist after logout and login", async () => {
  // 1. Log in with real credentials and session cookie.
  const login = await loginPOST(
    postJson("/api/auth/login", { email, password: "Password123" }),
  );
  assert.equal(login.status, 200);
  const firstToken = cookieJar.get(SESSION_COOKIE);
  assert.ok(firstToken);

  // 2. Create a roadmap and update settings while signed in.
  queueGeminiResponses([roadmapAiFixture]);
  const generated = await roadmapGeneratePOST(
    postJson("/api/roadmap/generate", {
      targetRole: "Data Analyst",
      currentLevel: "entry",
      timelineWeeks: 8,
      weeklyHours: 5,
    }),
  );
  assert.equal(generated.status, 200);
  const generatedBody = (await generated.json()) as {
    data: { id: string | null; saved: boolean };
  };
  assert.equal(generatedBody.data.saved, true);
  assert.ok(generatedBody.data.id);
  const roadmapId = generatedBody.data.id;

  const updated = await settingsPUT(
    new Request("http://localhost/api/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fullName: "Persisted User Updated",
        email,
        targetRole: "Data Analyst",
        experienceLevel: "mid",
        weeklyHours: 9,
        emailUpdates: true,
        interviewReminders: false,
      }),
    }),
  );
  assert.equal(updated.status, 200);

  // 3. Log out and confirm the old session is rejected by protected APIs.
  const logout = await logoutPOST(
    new Request("http://localhost/api/auth/logout", { method: "POST" }),
  );
  assert.equal(logout.status, 200);
  assert.equal(cookieJar.has(SESSION_COOKIE), false);

  cookieJar.set(SESSION_COOKIE, firstToken);
  assert.equal(
    (await resultsGET(new Request("http://localhost/api/results"))).status,
    401,
  );
  assert.equal((await settingsGET()).status, 401);
  assert.equal(
    (
      await resultByIdGET(
        new Request(`http://localhost/api/results/${roadmapId}`),
        { params: Promise.resolve({ id: roadmapId }) },
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await roadmapProgressPOST(
        postJson("/api/roadmap/progress", {
          roadmapId,
          completedTasks: ["should-not-work-after-logout"],
        }),
      )
    ).status,
    401,
  );

  // Data remains in the database after logout.
  const db = getDb();
  assert.ok(db);
  const stillThere = await db.careerRoadmap.findUnique({
    where: { id: roadmapId },
    select: { progress: true },
  });
  assert.equal(stillThere?.progress, null);

  // 4. Log in again and confirm data is still available.
  cookieJar.clear();
  const secondLogin = await loginPOST(
    postJson("/api/auth/login", { email, password: "Password123" }),
  );
  assert.equal(secondLogin.status, 200);
  const secondToken = cookieJar.get(SESSION_COOKIE);
  assert.ok(secondToken);
  assert.notEqual(secondToken, firstToken);

  const history = await resultsGET(new Request("http://localhost/api/results"));
  assert.equal(history.status, 200);
  const historyBody = (await history.json()) as {
    data: { items: { id: string; type: string }[] };
  };
  const historyIds = historyBody.data.items.map((item) => item.id);
  assert.equal(historyIds.includes(roadmapId), true);
  assert.equal(historyIds.includes(analysisId), true);

  const analysisDetail = await resultByIdGET(
    new Request(`http://localhost/api/results/${analysisId}`),
    { params: Promise.resolve({ id: analysisId }) },
  );
  assert.equal(analysisDetail.status, 200);
  const analysisBody = (await analysisDetail.json()) as {
    data: { type: string; title: string };
  };
  assert.equal(analysisBody.data.type, "RESUME_ANALYSIS");
  assert.equal(analysisBody.data.title, "Persisted analysis");

  const roadmapDetail = await resultByIdGET(
    new Request(`http://localhost/api/results/${roadmapId}`),
    { params: Promise.resolve({ id: roadmapId }) },
  );
  assert.equal(roadmapDetail.status, 200);
  const roadmapBody = (await roadmapDetail.json()) as {
    data: {
      type: string;
      result: { summary: string };
      input: { progress: string[] };
    };
  };
  assert.equal(roadmapBody.data.type, "CAREER_ROADMAP");
  assert.equal(roadmapBody.data.result.summary, roadmapAiFixture.summary);
  assert.deepEqual(roadmapBody.data.input.progress, []);

  const settings = await settingsGET();
  assert.equal(settings.status, 200);
  const settingsBody = (await settings.json()) as {
    data: {
      settings: {
        fullName: string;
        targetRole: string;
        experienceLevel: string;
        weeklyHours: number;
        emailUpdates: boolean;
        interviewReminders: boolean;
      };
    };
  };
  assert.equal(settingsBody.data.settings.fullName, "Persisted User Updated");
  assert.equal(settingsBody.data.settings.targetRole, "Data Analyst");
  assert.equal(settingsBody.data.settings.experienceLevel, "mid");
  assert.equal(settingsBody.data.settings.weeklyHours, 9);
  assert.equal(settingsBody.data.settings.emailUpdates, true);
  assert.equal(settingsBody.data.settings.interviewReminders, false);

  const progress = await roadmapProgressPOST(
    postJson("/api/roadmap/progress", {
      roadmapId,
      completedTasks: ["after-relogin-task"],
    }),
  );
  assert.equal(progress.status, 200);
  const roadmapAfterProgress = await resultByIdGET(
    new Request(`http://localhost/api/results/${roadmapId}`),
    { params: Promise.resolve({ id: roadmapId }) },
  );
  assert.equal(roadmapAfterProgress.status, 200);
  const progressBody = (await roadmapAfterProgress.json()) as {
    data: { input: { progress: string[] } };
  };
  assert.deepEqual(progressBody.data.input.progress, ["after-relogin-task"]);
});
