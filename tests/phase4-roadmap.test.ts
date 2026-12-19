import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

import { getDb } from "../src/lib/db";
import { MAX_ANALYSIS_TEXT_CHARS } from "../src/lib/resume/constants";
import {
  createInMemoryRateLimitStore,
  setRateLimitStore,
} from "../src/lib/server/rate-limit";
import { SAMPLE_RESUME_TEXT, type TestUser } from "./phase4-helpers";
import { roadmapAiFixture } from "./phase4-fixtures";
import {
  getGeminiCallCount,
  getGeminiCalls,
  installAuthMock,
  installConnectionMock,
  installGeminiMock,
  queueGeminiResponses,
  resetGeminiMock,
  setMockUser,
} from "./phase4-mocks";

const email = `phase4-roadmap-${randomUUID()}@example.com`;
let user: TestUser;
let resumeId = "";

let roadmapGeneratePOST: typeof import("../src/app/api/roadmap/generate/route").POST;
let roadmapProgressPOST: typeof import("../src/app/api/roadmap/progress/route").POST;
let resultsGET: typeof import("../src/app/api/results/route").GET;
let resultByIdGET: typeof import("../src/app/api/results/[id]/route").GET;

const envKeys = [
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

function roadmapBody(overrides: Record<string, unknown> = {}) {
  return {
    targetRole: "Data Analyst",
    currentLevel: "entry",
    timelineWeeks: 8,
    weeklyHours: 5,
    resumeId,
    missingSkills: "SQL, Excel",
    weakTopics: "Statistics",
    ...overrides,
  };
}

async function createRoadmapRow(progress: string[] | null = null): Promise<string> {
  const db = getDb();
  assert.ok(db);
  const row = await db.careerRoadmap.create({
    data: {
      userId: user.id,
      title: "Career roadmap · Data Analyst",
      targetRole: "Data Analyst",
      currentLevel: "entry",
      timelineWeeks: 8,
      weeklyHours: 5,
      input: { targetRole: "Data Analyst" },
      result: roadmapAiFixture,
      progress: progress ?? undefined,
    },
    select: { id: true },
  });
  return row.id;
}

before(async () => {
  for (const key of envKeys) savedEnv.set(key, process.env[key]);

  installAuthMock();
  installGeminiMock();
  await installConnectionMock();

  roadmapGeneratePOST = (await import("../src/app/api/roadmap/generate/route")).POST;
  roadmapProgressPOST = (await import("../src/app/api/roadmap/progress/route")).POST;
  resultsGET = (await import("../src/app/api/results/route")).GET;
  resultByIdGET = (await import("../src/app/api/results/[id]/route")).GET;

  const db = getDb();
  assert.ok(db, "DATABASE_URL must be set for roadmap tests");
  const row = await db.user.create({
    data: {
      email,
      name: "Roadmap Test",
      passwordHash: "not-used",
    },
    select: { id: true, email: true, name: true, createdAt: true },
  });
  user = { ...row, createdAt: row.createdAt.toISOString() };

  const resume = await db.resume.create({
    data: {
      userId: user.id,
      title: "Roadmap Resume",
      content: SAMPLE_RESUME_TEXT,
      fileName: "roadmap-resume.pdf",
      fileSize: 1000,
      mimeType: "application/pdf",
      pageCount: 1,
    },
    select: { id: true },
  });
  resumeId = resume.id;
});

beforeEach(() => {
  setMockUser(user);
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

test("roadmap generation saves the roadmap and it can be retrieved from results", async () => {
  queueGeminiResponses([roadmapAiFixture]);
  const response = await roadmapGeneratePOST(
    postJson("/api/roadmap/generate", roadmapBody()),
  );
  assert.equal(response.status, 200);
  const body = (await response.json()) as {
    data: { id: string | null; saved: boolean; result: { summary: string } };
  };
  assert.equal(body.data.saved, true);
  assert.ok(body.data.id);
  assert.equal(body.data.result.summary, roadmapAiFixture.summary);

  const db = getDb();
  assert.ok(db);
  const stored = await db.careerRoadmap.findUnique({
    where: { id: body.data.id },
    select: {
      userId: true,
      title: true,
      targetRole: true,
      currentLevel: true,
      timelineWeeks: true,
      weeklyHours: true,
      input: true,
      result: true,
      progress: true,
    },
  });
  assert.ok(stored);
  assert.equal(stored.userId, user.id);
  assert.equal(stored.title, "Career roadmap · Data Analyst");
  assert.equal(stored.targetRole, "Data Analyst");
  assert.equal(stored.currentLevel, "entry");
  assert.equal(stored.timelineWeeks, 8);
  assert.equal(stored.weeklyHours, 5);
  assert.equal(stored.progress, null);
  assert.equal(JSON.stringify(stored.input).includes("SQL, Excel"), true);
  assert.equal(JSON.stringify(stored.input).includes("Statistics"), true);
  assert.deepEqual(stored.result, roadmapAiFixture);

  const detail = await resultByIdGET(
    new Request(`http://localhost/api/results/${body.data.id}`),
    { params: Promise.resolve({ id: body.data.id }) },
  );
  assert.equal(detail.status, 200);
  const detailBody = (await detail.json()) as {
    data: {
      id: string;
      type: string;
      title: string;
      input: { progress: string[] };
      result: { summary: string };
    };
  };
  assert.equal(detailBody.data.id, body.data.id);
  assert.equal(detailBody.data.type, "CAREER_ROADMAP");
  assert.equal(detailBody.data.title, "Career roadmap · Data Analyst");
  assert.deepEqual(detailBody.data.input.progress, []);
  assert.equal(detailBody.data.result.summary, roadmapAiFixture.summary);

  const list = await resultsGET(
    new Request("http://localhost/api/results?type=CAREER_ROADMAP"),
  );
  assert.equal(list.status, 200);
  const listBody = (await list.json()) as {
    data: {
      items: { id: string; type: string }[];
      overview: { counts: { CAREER_ROADMAP: number } };
    };
  };
  assert.equal(
    listBody.data.items.some(
      (item) => item.id === body.data.id && item.type === "CAREER_ROADMAP",
    ),
    true,
  );
  assert.equal(listBody.data.overview.counts.CAREER_ROADMAP >= 1, true);
  assert.equal(getGeminiCallCount(), 1);
  assert.equal(
    getGeminiCalls()[0].prompt.includes(`<resume>${SAMPLE_RESUME_TEXT}</resume>`),
    true,
    "a normal-sized resume is sent unchanged",
  );
});

test("roadmap generation caps resume text at the shared limit", async () => {
  const db = getDb();
  assert.ok(db);
  const head = "R".repeat(MAX_ANALYSIS_TEXT_CHARS);
  const tail = "RESUME_TAIL_BEYOND_LIMIT";
  const large = await db.resume.create({
    data: {
      userId: user.id,
      title: "Large Roadmap Resume",
      content: head + tail,
      fileName: "large.pdf",
      fileSize: 1000,
      mimeType: "application/pdf",
      pageCount: 1,
    },
    select: { id: true },
  });

  queueGeminiResponses([roadmapAiFixture]);
  const response = await roadmapGeneratePOST(
    postJson("/api/roadmap/generate", roadmapBody({ resumeId: large.id })),
  );
  assert.equal(response.status, 200);
  const prompt = getGeminiCalls()[0].prompt;
  assert.equal(prompt.includes(`<resume>${head}</resume>`), true);
  assert.equal(prompt.includes(tail), false);
});

test("progress updates persist, duplicate updates are idempotent and invalid values are rejected", async () => {
  const db = getDb();
  assert.ok(db);
  const roadmapId = await createRoadmapRow();

  const first = await roadmapProgressPOST(
    postJson("/api/roadmap/progress", {
      roadmapId,
      completedTasks: ["phase-1-task-1", "phase-1-task-2"],
    }),
  );
  assert.equal(first.status, 200);
  assert.deepEqual((await first.json()) as unknown, {
    ok: true,
    data: { updated: true },
  });

  const stored = await db.careerRoadmap.findUnique({
    where: { id: roadmapId },
    select: { progress: true },
  });
  assert.deepEqual(stored?.progress, ["phase-1-task-1", "phase-1-task-2"]);

  // Sending the same payload again keeps one roadmap with the same tasks.
  const duplicate = await roadmapProgressPOST(
    postJson("/api/roadmap/progress", {
      roadmapId,
      completedTasks: ["phase-1-task-1", "phase-1-task-2"],
    }),
  );
  assert.equal(duplicate.status, 200);
  assert.deepEqual((await duplicate.json()) as unknown, {
    ok: true,
    data: { updated: true },
  });
  assert.equal(
    await db.careerRoadmap.count({ where: { id: roadmapId, userId: user.id } }),
    1,
  );
  const afterDuplicate = await db.careerRoadmap.findUnique({
    where: { id: roadmapId },
    select: { progress: true },
  });
  assert.deepEqual(afterDuplicate?.progress, ["phase-1-task-1", "phase-1-task-2"]);

  // A new list replaces the old list.
  const updated = await roadmapProgressPOST(
    postJson("/api/roadmap/progress", {
      roadmapId,
      completedTasks: ["phase-2-task-1"],
    }),
  );
  assert.equal(updated.status, 200);
  const afterUpdate = await db.careerRoadmap.findUnique({
    where: { id: roadmapId },
    select: { progress: true },
  });
  assert.deepEqual(afterUpdate?.progress, ["phase-2-task-1"]);

  const detail = await resultByIdGET(
    new Request(`http://localhost/api/results/${roadmapId}`),
    { params: Promise.resolve({ id: roadmapId }) },
  );
  assert.equal(detail.status, 200);
  const detailBody = (await detail.json()) as {
    data: { input: { progress: string[] } };
  };
  assert.deepEqual(detailBody.data.input.progress, ["phase-2-task-1"]);

  const invalidBodies: { body: unknown; status: number; code: string }[] = [
    { body: {}, status: 422, code: "VALIDATION_ERROR" },
    {
      body: { roadmapId, completedTasks: "not-an-array" },
      status: 422,
      code: "VALIDATION_ERROR",
    },
    {
      body: { roadmapId, completedTasks: [""] },
      status: 422,
      code: "VALIDATION_ERROR",
    },
    {
      body: { roadmapId, completedTasks: ["x".repeat(201)] },
      status: 422,
      code: "VALIDATION_ERROR",
    },
    {
      body: { roadmapId, completedTasks: Array.from({ length: 201 }, (_, i) => `task-${i}`) },
      status: 422,
      code: "VALIDATION_ERROR",
    },
    {
      body: { roadmapId: "x".repeat(65), completedTasks: [] },
      status: 422,
      code: "VALIDATION_ERROR",
    },
    {
      body: { roadmapId: "missing-roadmap-id", completedTasks: ["task"] },
      status: 404,
      code: "ROADMAP_NOT_FOUND",
    },
  ];

  for (const item of invalidBodies) {
    const response = await roadmapProgressPOST(
      postJson("/api/roadmap/progress", item.body),
    );
    assert.equal(response.status, item.status);
    const errorBody = (await response.json()) as { error: { code: string } };
    assert.equal(errorBody.error.code, item.code);
  }

  const malformed = await roadmapProgressPOST(
    new Request("http://localhost/api/roadmap/progress", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    }),
  );
  assert.equal(malformed.status, 400);
  const malformedBody = (await malformed.json()) as { error: { code: string } };
  assert.equal(malformedBody.error.code, "INVALID_JSON");

  // Invalid requests must not change the saved progress.
  const afterInvalid = await db.careerRoadmap.findUnique({
    where: { id: roadmapId },
    select: { progress: true },
  });
  assert.deepEqual(afterInvalid?.progress, ["phase-2-task-1"]);
});

test("repeated identical roadmap generation requests save separate roadmaps safely", async () => {
  const db = getDb();
  assert.ok(db);
  const beforeCount = await db.careerRoadmap.count({ where: { userId: user.id } });

  queueGeminiResponses([roadmapAiFixture, roadmapAiFixture]);
  const body = roadmapBody({ targetRole: "Cloud Engineer" });
  const first = await roadmapGeneratePOST(postJson("/api/roadmap/generate", body));
  const second = await roadmapGeneratePOST(postJson("/api/roadmap/generate", body));

  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  const firstBody = (await first.json()) as { data: { id: string } };
  const secondBody = (await second.json()) as { data: { id: string } };
  assert.ok(firstBody.data.id);
  assert.ok(secondBody.data.id);
  assert.notEqual(firstBody.data.id, secondBody.data.id);

  const afterCount = await db.careerRoadmap.count({ where: { userId: user.id } });
  assert.equal(afterCount, beforeCount + 2);
  assert.equal(getGeminiCallCount(), 2);
});
