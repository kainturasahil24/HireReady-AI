import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

import { getDb } from "../src/lib/db";
import {
  createInMemoryRateLimitStore,
  setRateLimitStore,
} from "../src/lib/server/rate-limit";
import { SAMPLE_RESUME_TEXT, type TestUser } from "./phase4-helpers";
import {
  analysisAiFixture,
  improvementAiFixture,
  interviewAnswerAiFixture,
  interviewFinalAiFixture,
  interviewStartAiFixture,
  jobMatchAiFixture,
  roadmapAiFixture,
} from "./phase4-fixtures";
import {
  installAuthMock,
  installConnectionMock,
  setMockUser,
} from "./phase4-mocks";

const email = `phase4-results-${randomUUID()}@example.com`;
const emailNoSettings = `phase4-results-empty-${randomUUID()}@example.com`;
let user: TestUser;
let userNoSettings: TestUser;

let resumeUploadedId = "";
let resumePastedId = "";
let jobDescriptionId = "";
let analysisResumeId = "";
let analysisJobId = "";
let analysisImprovementId = "";
let interviewCompletedId = "";
let roadmapId = "";

let resultsGET: typeof import("../src/app/api/results/route").GET;
let resultByIdGET: typeof import("../src/app/api/results/[id]/route").GET;
let resumesGET: typeof import("../src/app/api/resumes/route").GET;
let settingsGET: typeof import("../src/app/api/settings/route").GET;
let settingsPUT: typeof import("../src/app/api/settings/route").PUT;

const envKeys = [
  "RATE_LIMIT_WRITE_USER_MAX",
  "RATE_LIMIT_WRITE_IP_MAX",
  "RATE_LIMIT_WRITE_USER_WINDOW_SECONDS",
  "RATE_LIMIT_WRITE_IP_WINDOW_SECONDS",
] as const;
const savedEnv = new Map<string, string | undefined>();

function putSettings(body: unknown): Request {
  return new Request("http://localhost/api/settings", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function validSettings(overrides: Record<string, unknown> = {}) {
  return {
    fullName: "Settings User",
    email,
    targetRole: "Product Analyst",
    experienceLevel: "mid",
    weeklyHours: 8,
    emailUpdates: true,
    interviewReminders: false,
    ...overrides,
  };
}

before(async () => {
  for (const key of envKeys) savedEnv.set(key, process.env[key]);

  installAuthMock();
  await installConnectionMock();

  resultsGET = (await import("../src/app/api/results/route")).GET;
  resultByIdGET = (await import("../src/app/api/results/[id]/route")).GET;
  resumesGET = (await import("../src/app/api/resumes/route")).GET;
  const settingsRoute = await import("../src/app/api/settings/route");
  settingsGET = settingsRoute.GET;
  settingsPUT = settingsRoute.PUT;

  const db = getDb();
  assert.ok(db, "DATABASE_URL must be set for results/settings tests");

  const userRow = await db.user.create({
    data: {
      email,
      name: "Results Test",
      passwordHash: "not-used",
      settings: {
        create: {
          fullName: "Initial Name",
          email,
          targetRole: "Initial Role",
          experienceLevel: "entry",
          weeklyHours: 4,
          emailUpdates: false,
          interviewReminders: true,
        },
      },
    },
    select: { id: true, email: true, name: true, createdAt: true },
  });
  user = { ...userRow, createdAt: userRow.createdAt.toISOString() };

  const noSettingsRow = await db.user.create({
    data: {
      email: emailNoSettings,
      name: "No Settings",
      passwordHash: "not-used",
    },
    select: { id: true, email: true, name: true, createdAt: true },
  });
  userNoSettings = {
    ...noSettingsRow,
    createdAt: noSettingsRow.createdAt.toISOString(),
  };

  const uploaded = await db.resume.create({
    data: {
      userId: user.id,
      title: "Uploaded Resume",
      content: `PRIVATE_RESUME_BODY_MARKER ${SAMPLE_RESUME_TEXT}`,
      fileName: "uploaded-resume.pdf",
      fileSize: 1234,
      mimeType: "application/pdf",
      pageCount: 2,
    },
    select: { id: true },
  });
  resumeUploadedId = uploaded.id;

  const pasted = await db.resume.create({
    data: {
      userId: user.id,
      title: "Pasted Resume",
      content: SAMPLE_RESUME_TEXT,
    },
    select: { id: true },
  });
  resumePastedId = pasted.id;

  const jd = await db.jobDescription.create({
    data: {
      userId: user.id,
      title: "Data Analyst",
      company: "Example Co",
      content: "We need SQL, Excel and dashboard skills for this analyst role. ".repeat(3),
    },
    select: { id: true },
  });
  jobDescriptionId = jd.id;

  const analysisResume = await db.resumeAnalysis.create({
    data: {
      userId: user.id,
      type: "RESUME_ANALYSIS",
      resumeId: resumeUploadedId,
      title: "Resume analysis · Uploaded Resume",
      score: 70,
      input: {
        source: "pdf",
        fileName: "uploaded-resume.pdf",
        pageCount: 2,
      },
      result: analysisAiFixture,
    },
    select: { id: true },
  });
  analysisResumeId = analysisResume.id;

  const analysisJob = await db.resumeAnalysis.create({
    data: {
      userId: user.id,
      type: "JOB_MATCH",
      resumeId: resumeUploadedId,
      jobDescriptionId,
      title: "Job match · Data Analyst",
      score: 80,
      input: { source: "pdf", jobTitle: "Data Analyst", company: "Example Co" },
      result: jobMatchAiFixture,
    },
    select: { id: true },
  });
  analysisJobId = analysisJob.id;

  const analysisImprovement = await db.resumeAnalysis.create({
    data: {
      userId: user.id,
      type: "RESUME_IMPROVEMENT",
      resumeId: resumeUploadedId,
      title: "Resume improvement · Data Analyst",
      score: null,
      input: { source: "pdf", tone: "impactful" },
      result: improvementAiFixture,
    },
    select: { id: true },
  });
  analysisImprovementId = analysisImprovement.id;

  const interview = await db.interviewSession.create({
    data: {
      userId: user.id,
      role: "Data Analyst",
      level: "mid",
      focus: "mixed",
      interviewType: "technical",
      difficulty: "medium",
      questionCount: 3,
      status: "COMPLETED",
      averageScore: 90,
      finalSummary: interviewFinalAiFixture.summary,
      finalReport: interviewFinalAiFixture,
      answers: {
        create: {
          position: 0,
          question: interviewStartAiFixture.question.question,
          answer: "A complete answer for the interview.",
          score: 90,
          evaluation: interviewAnswerAiFixture.evaluation,
        },
      },
    },
    select: { id: true },
  });
  interviewCompletedId = interview.id;

  const roadmap = await db.careerRoadmap.create({
    data: {
      userId: user.id,
      title: "Career roadmap · Data Analyst",
      targetRole: "Data Analyst",
      currentLevel: "entry",
      timelineWeeks: 8,
      weeklyHours: 5,
      input: { targetRole: "Data Analyst", weakTopics: "Statistics" },
      result: roadmapAiFixture,
      progress: ["task-1"],
    },
    select: { id: true },
  });
  roadmapId = roadmap.id;
});

beforeEach(() => {
  setMockUser(user);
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
    await db.user.deleteMany({ where: { email: { in: [email, emailNoSettings] } } });
  }
});

test("results history returns all record types, counts, filters and limits", async () => {
  const response = await resultsGET(new Request("http://localhost/api/results"));
  assert.equal(response.status, 200);
  const body = (await response.json()) as {
    data: {
      items: { id: string; type: string; title: string; score: number | null }[];
      overview: {
        total: number;
        averageScore: number | null;
        counts: Record<string, number>;
      };
    };
  };
  const ids = body.data.items.map((item) => item.id);
  for (const id of [
    analysisResumeId,
    analysisJobId,
    analysisImprovementId,
    interviewCompletedId,
    roadmapId,
  ]) {
    assert.equal(ids.includes(id), true);
  }
  assert.equal(body.data.items.length, 5);
  assert.equal(body.data.overview.total, 5);
  assert.equal(body.data.overview.averageScore, 80);
  assert.deepEqual(body.data.overview.counts, {
    RESUME_ANALYSIS: 1,
    JOB_MATCH: 1,
    RESUME_IMPROVEMENT: 1,
    MOCK_INTERVIEW: 1,
    CAREER_ROADMAP: 1,
  });

  const filters: { type: string; expectedId: string }[] = [
    { type: "RESUME_ANALYSIS", expectedId: analysisResumeId },
    { type: "JOB_MATCH", expectedId: analysisJobId },
    { type: "RESUME_IMPROVEMENT", expectedId: analysisImprovementId },
    { type: "MOCK_INTERVIEW", expectedId: interviewCompletedId },
    { type: "CAREER_ROADMAP", expectedId: roadmapId },
  ];
  for (const filter of filters) {
    const filtered = await resultsGET(
      new Request(`http://localhost/api/results?type=${filter.type}`),
    );
    assert.equal(filtered.status, 200);
    const filteredBody = (await filtered.json()) as {
      data: { items: { id: string; type: string }[] };
    };
    assert.equal(filteredBody.data.items.length, 1);
    assert.equal(filteredBody.data.items[0].id, filter.expectedId);
    assert.equal(filteredBody.data.items[0].type, filter.type);
  }

  const limited = await resultsGET(
    new Request("http://localhost/api/results?limit=2"),
  );
  assert.equal(limited.status, 200);
  const limitedBody = (await limited.json()) as { data: { items: { id: string }[] } };
  assert.equal(limitedBody.data.items.length, 2);

  for (const query of ["type=UNKNOWN", "limit=0", "limit=51", "limit=abc"]) {
    const bad = await resultsGET(
      new Request(`http://localhost/api/results?${query}`),
    );
    assert.equal(bad.status, 422);
    const badBody = (await bad.json()) as { error: { code: string } };
    assert.equal(badBody.error.code, "VALIDATION_ERROR");
  }
});

test("result details load for every result type and missing or deleted records return 404", async () => {
  const cases: { id: string; type: string }[] = [
    { id: analysisResumeId, type: "RESUME_ANALYSIS" },
    { id: analysisJobId, type: "JOB_MATCH" },
    { id: analysisImprovementId, type: "RESUME_IMPROVEMENT" },
    { id: interviewCompletedId, type: "MOCK_INTERVIEW" },
    { id: roadmapId, type: "CAREER_ROADMAP" },
  ];

  for (const item of cases) {
    const response = await resultByIdGET(
      new Request(`http://localhost/api/results/${item.id}`),
      { params: Promise.resolve({ id: item.id }) },
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as {
      data: {
        id: string;
        type: string;
        title: string;
        input: Record<string, unknown>;
        result: Record<string, unknown>;
      };
    };
    assert.equal(body.data.id, item.id);
    assert.equal(body.data.type, item.type);
    assert.equal(typeof body.data.title, "string");
    assert.equal(typeof body.data.input, "object");
    assert.equal(typeof body.data.result, "object");
    if (item.type === "CAREER_ROADMAP") {
      assert.deepEqual(body.data.input.progress, ["task-1"]);
    }
    if (item.type === "MOCK_INTERVIEW") {
      assert.equal(Array.isArray(body.data.result.history), true);
    }
    if (item.type === "RESUME_ANALYSIS") {
      assert.equal(body.data.input.fileName, "uploaded-resume.pdf");
      assert.equal(body.data.input.pageCount, 2);
    }
  }

  const missing = await resultByIdGET(
    new Request("http://localhost/api/results/missing-record"),
    { params: Promise.resolve({ id: "missing-record" }) },
  );
  assert.equal(missing.status, 404);
  const missingBody = (await missing.json()) as { error: { code: string } };
  assert.equal(missingBody.error.code, "NOT_FOUND");

  const db = getDb();
  assert.ok(db);
  const temp = await db.resumeAnalysis.create({
    data: {
      userId: user.id,
      type: "RESUME_ANALYSIS",
      title: "Temporary result",
      score: 50,
      input: {},
      result: analysisAiFixture,
    },
    select: { id: true },
  });
  await db.resumeAnalysis.delete({ where: { id: temp.id } });
  const deleted = await resultByIdGET(
    new Request(`http://localhost/api/results/${temp.id}`),
    { params: Promise.resolve({ id: temp.id }) },
  );
  assert.equal(deleted.status, 404);
  const deletedBody = (await deleted.json()) as { error: { code: string } };
  assert.equal(deletedBody.error.code, "NOT_FOUND");

  for (const badId of ["", "x".repeat(65)]) {
    const invalid = await resultByIdGET(
      new Request(`http://localhost/api/results/${badId}`),
      { params: Promise.resolve({ id: badId }) },
    );
    assert.equal(invalid.status, 400);
    const invalidBody = (await invalid.json()) as { error: { code: string } };
    assert.equal(invalidBody.error.code, "INVALID_ID");
  }
});

test("resume listing returns uploaded resume details without private content", async () => {
  const response = await resumesGET();
  assert.equal(response.status, 200);
  const text = await response.text();
  assert.equal(text.includes("PRIVATE_RESUME_BODY_MARKER"), false);
  const body = JSON.parse(text) as {
    data: {
      id: string;
      title: string;
      fileName: string;
      fileSize: number;
      pageCount: number;
      extractedChars: number;
      createdAt: string;
    }[];
  };
  assert.equal(Array.isArray(body.data), true);
  const uploaded = body.data.find((item) => item.id === resumeUploadedId);
  assert.ok(uploaded);
  assert.equal(uploaded.title, "Uploaded Resume");
  assert.equal(uploaded.fileName, "uploaded-resume.pdf");
  assert.equal(uploaded.fileSize, 1234);
  assert.equal(uploaded.pageCount, 2);
  assert.ok(uploaded.extractedChars > 0);
  assert.equal(typeof uploaded.createdAt, "string");
  assert.equal(body.data.some((item) => item.id === resumePastedId), false);
});

test("settings can be retrieved, updated and created for a user without a settings row", async () => {
  setMockUser(user);
  const initial = await settingsGET();
  assert.equal(initial.status, 200);
  const initialBody = (await initial.json()) as {
    data: { settings: { fullName: string; targetRole: string; weeklyHours: number } };
  };
  assert.equal(initialBody.data.settings.fullName, "Initial Name");
  assert.equal(initialBody.data.settings.targetRole, "Initial Role");
  assert.equal(initialBody.data.settings.weeklyHours, 4);

  const updated = await settingsPUT(putSettings(validSettings()));
  assert.equal(updated.status, 200);
  const updatedBody = (await updated.json()) as {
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
  assert.equal(updatedBody.data.settings.fullName, "Settings User");
  assert.equal(updatedBody.data.settings.targetRole, "Product Analyst");
  assert.equal(updatedBody.data.settings.experienceLevel, "mid");
  assert.equal(updatedBody.data.settings.weeklyHours, 8);
  assert.equal(updatedBody.data.settings.emailUpdates, true);
  assert.equal(updatedBody.data.settings.interviewReminders, false);

  const db = getDb();
  assert.ok(db);
  const stored = await db.userSettings.findUnique({
    where: { id: user.id },
    select: {
      fullName: true,
      targetRole: true,
      experienceLevel: true,
      weeklyHours: true,
      emailUpdates: true,
      interviewReminders: true,
    },
  });
  assert.deepEqual(stored, {
    fullName: "Settings User",
    targetRole: "Product Analyst",
    experienceLevel: "mid",
    weeklyHours: 8,
    emailUpdates: true,
    interviewReminders: false,
  });

  setMockUser(userNoSettings);
  const empty = await settingsGET();
  assert.equal(empty.status, 200);
  assert.deepEqual((await empty.json()) as unknown, {
    ok: true,
    data: { settings: null },
  });

  const created = await settingsPUT(
    putSettings({
      fullName: "Fresh User",
      email: emailNoSettings,
      targetRole: "Junior Developer",
      experienceLevel: "entry",
      weeklyHours: 3,
      emailUpdates: false,
      interviewReminders: true,
    }),
  );
  assert.equal(created.status, 200);
  const createdBody = (await created.json()) as {
    data: { settings: { fullName: string; targetRole: string } };
  };
  assert.equal(createdBody.data.settings.fullName, "Fresh User");
  assert.equal(createdBody.data.settings.targetRole, "Junior Developer");
  assert.ok(
    await db.userSettings.findUnique({ where: { id: userNoSettings.id } }),
  );
});

test("invalid settings return 422 or 400 and do not change stored settings", async () => {
  const db = getDb();
  assert.ok(db);
  const before = await db.userSettings.findUnique({
    where: { id: user.id },
    select: {
      fullName: true,
      targetRole: true,
      experienceLevel: true,
      weeklyHours: true,
      emailUpdates: true,
      interviewReminders: true,
    },
  });

  const invalidBodies: Record<string, unknown>[] = [
    {},
    { ...validSettings(), fullName: undefined, targetRole: undefined, weeklyHours: undefined },
    validSettings({ email: "not-an-email" }),
    validSettings({ experienceLevel: "expert" }),
    validSettings({ weeklyHours: 0 }),
    validSettings({ weeklyHours: 61 }),
    validSettings({ emailUpdates: "yes" }),
    validSettings({ interviewReminders: 1 }),
    validSettings({ targetRole: "x".repeat(101) }),
  ];

  for (const body of invalidBodies) {
    const response = await settingsPUT(putSettings(body));
    assert.equal(response.status, 422);
    const errorBody = (await response.json()) as {
      error: { code: string; fieldErrors?: Record<string, string[]> };
    };
    assert.equal(errorBody.error.code, "VALIDATION_ERROR");
    assert.ok(errorBody.error.fieldErrors);
  }

  const malformed = await settingsPUT(putSettings("{not json"));
  assert.equal(malformed.status, 400);
  const malformedBody = (await malformed.json()) as { error: { code: string } };
  assert.equal(malformedBody.error.code, "INVALID_JSON");

  const after = await db.userSettings.findUnique({
    where: { id: user.id },
    select: {
      fullName: true,
      targetRole: true,
      experienceLevel: true,
      weeklyHours: true,
      emailUpdates: true,
      interviewReminders: true,
    },
  });
  assert.deepEqual(after, before);
});
