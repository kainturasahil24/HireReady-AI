import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

import { AiError } from "../src/lib/ai/errors";
import { getDb } from "../src/lib/db";
import {
  createInMemoryRateLimitStore,
  setRateLimitStore,
} from "../src/lib/server/rate-limit";
import { SAMPLE_RESUME_TEXT, type TestUser } from "./phase4-helpers";
import {
  analysisAiFixture,
  improvementAiFixture,
  jobMatchAiFixture,
  roadmapAiFixture,
} from "./phase4-fixtures";
import {
  getGeminiCallCount,
  installAuthMock,
  installConnectionMock,
  installGeminiMock,
  queueGeminiResponses,
  resetGeminiMock,
  setMockUser,
} from "./phase4-mocks";

const email = `phase8-ai-lock-${randomUUID()}@example.com`;
const secondEmail = `phase8-ai-lock-2-${randomUUID()}@example.com`;
let user: TestUser;
let secondUser: TestUser;
let resumeId = "";
let analyzePOST: typeof import("../src/app/api/resume/analyze/route").POST;
let improvePOST: typeof import("../src/app/api/resume/improve/route").POST;
let jobMatchPOST: typeof import("../src/app/api/jobs/match/route").POST;
let roadmapGeneratePOST: typeof import("../src/app/api/roadmap/generate/route").POST;

function postJson(path: string, body: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function deferred<T = unknown>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolver) => {
    resolve = resolver;
  });
  return { promise, resolve };
}

async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs = 5000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("Timed out while waiting for the expected condition.");
}

before(async () => {
  installAuthMock();
  installGeminiMock();
  await installConnectionMock();

  analyzePOST = (await import("../src/app/api/resume/analyze/route")).POST;
  improvePOST = (await import("../src/app/api/resume/improve/route")).POST;
  jobMatchPOST = (await import("../src/app/api/jobs/match/route")).POST;
  roadmapGeneratePOST = (await import("../src/app/api/roadmap/generate/route")).POST;

  const db = getDb();
  assert.ok(db, "DATABASE_URL must be set for AI lock integration tests");

  const first = await db.user.create({
    data: { email, name: "AI Lock User", passwordHash: "not-used" },
    select: { id: true, email: true, name: true, createdAt: true },
  });
  user = { ...first, createdAt: first.createdAt.toISOString() };

  const second = await db.user.create({
    data: { email: secondEmail, name: "AI Lock User 2", passwordHash: "not-used" },
    select: { id: true, email: true, name: true, createdAt: true },
  });
  secondUser = { ...second, createdAt: second.createdAt.toISOString() };

  const resume = await db.resume.create({
    data: {
      userId: user.id,
      title: "AI Lock Resume",
      content: SAMPLE_RESUME_TEXT,
      fileName: "ai-lock-resume.pdf",
      fileSize: 1000,
      mimeType: "application/pdf",
      pageCount: 1,
    },
    select: { id: true },
  });
  resumeId = resume.id;
});

beforeEach(async () => {
  setMockUser(user);
  resetGeminiMock();
  setRateLimitStore(createInMemoryRateLimitStore());
  const db = getDb();
  if (db) {
    await db.operationLock.deleteMany({});
  }
});

after(async () => {
  setRateLimitStore(null);
  const db = getDb();
  if (db) {
    await db.user.deleteMany({ where: { email: { in: [email, secondEmail] } } });
  }
});

test("resume analysis acquires a distributed lock and rejects a duplicate", async () => {
  const firstGemini = deferred<typeof analysisAiFixture>();
  queueGeminiResponses([firstGemini.promise]);

  const first = analyzePOST(
    postJson("/api/resume/analyze", { resumeId, targetRole: "Software Engineer" }),
  );
  await waitFor(() => getGeminiCallCount() === 1);

  const db = getDb();
  assert.ok(db);
  const activeLocks = await db.operationLock.findMany({
    where: { key: { startsWith: "ai:analyze:resume:" } },
  });
  assert.equal(activeLocks.length, 1);

  const duplicate = await analyzePOST(
    postJson("/api/resume/analyze", { resumeId, targetRole: "Software Engineer" }),
  );
  assert.equal(duplicate.status, 409);
  const duplicateBody = (await duplicate.json()) as { error: { code: string } };
  assert.equal(duplicateBody.error.code, "ANALYSIS_IN_PROGRESS");
  assert.equal(getGeminiCallCount(), 1);

  firstGemini.resolve(analysisAiFixture);
  const firstResponse = await first;
  assert.equal(firstResponse.status, 200);

  await waitFor(async () => {
    const count = await db.operationLock.count({
      where: { key: { startsWith: "ai:analyze:resume:" } },
    });
    return count === 0;
  });
});

test("resume improvement acquires a distributed lock and rejects a duplicate", async () => {
  const firstGemini = deferred<typeof improvementAiFixture>();
  queueGeminiResponses([firstGemini.promise]);

  const first = improvePOST(
    postJson("/api/resume/improve", { resumeId, tone: "impactful" }),
  );
  await waitFor(() => getGeminiCallCount() === 1);

  const duplicate = await improvePOST(
    postJson("/api/resume/improve", { resumeId, tone: "impactful" }),
  );
  assert.equal(duplicate.status, 409);
  assert.equal(getGeminiCallCount(), 1);

  firstGemini.resolve(improvementAiFixture);
  const firstResponse = await first;
  assert.equal(firstResponse.status, 200);

  const db = getDb();
  assert.ok(db);
  await waitFor(async () => {
    const count = await db.operationLock.count({
      where: { key: { startsWith: "ai:improve:" } },
    });
    return count === 0;
  });
});

test("job matching acquires a distributed lock and rejects a duplicate", async () => {
  const firstGemini = deferred<typeof jobMatchAiFixture>();
  queueGeminiResponses([firstGemini.promise]);

  const body = {
    resumeId,
    jobDescription: "We need a software engineer with JavaScript, TypeScript, React, Node and PostgreSQL experience for this role.",
    jobTitle: "Software Engineer",
    company: "Example Co",
  };

  const first = jobMatchPOST(postJson("/api/jobs/match", body));
  await waitFor(() => getGeminiCallCount() === 1);

  const duplicate = await jobMatchPOST(postJson("/api/jobs/match", body));
  assert.equal(duplicate.status, 409);
  assert.equal(getGeminiCallCount(), 1);

  firstGemini.resolve(jobMatchAiFixture);
  const firstResponse = await first;
  assert.equal(firstResponse.status, 200);

  const db = getDb();
  assert.ok(db);
  await waitFor(async () => {
    const count = await db.operationLock.count({
      where: { key: { startsWith: "ai:match:" } },
    });
    return count === 0;
  });
});

test("roadmap generation acquires a distributed lock and rejects a duplicate", async () => {
  const firstGemini = deferred<typeof roadmapAiFixture>();
  queueGeminiResponses([firstGemini.promise]);

  const body = {
    targetRole: "Data Analyst",
    currentLevel: "entry",
    timelineWeeks: 8,
    weeklyHours: 5,
    resumeId,
    missingSkills: "SQL, Excel",
    weakTopics: "Statistics",
  };

  const first = roadmapGeneratePOST(postJson("/api/roadmap/generate", body));
  await waitFor(() => getGeminiCallCount() === 1);

  const duplicate = await roadmapGeneratePOST(postJson("/api/roadmap/generate", body));
  assert.equal(duplicate.status, 409);
  assert.equal(getGeminiCallCount(), 1);

  firstGemini.resolve(roadmapAiFixture);
  const firstResponse = await first;
  assert.equal(firstResponse.status, 200);

  const db = getDb();
  assert.ok(db);
  await waitFor(async () => {
    const count = await db.operationLock.count({
      where: { key: { startsWith: "ai:roadmap:" } },
    });
    return count === 0;
  });
});

test("a database lock failure returns HTTP 503", async () => {
  const dbGlobal = globalThis as { prisma?: unknown };
  const originalClient = dbGlobal.prisma;
  const originalUrl = process.env.DATABASE_URL;
  delete dbGlobal.prisma;
  process.env.DATABASE_URL = "postgres://invalid:invalid@127.0.0.1:1/invalid";

  try {
    const response = await analyzePOST(
      postJson("/api/resume/analyze", { resumeText: SAMPLE_RESUME_TEXT }),
    );
    assert.equal(response.status, 503);
    const body = (await response.json()) as { error: { code: string } };
    assert.equal(body.error.code, "LOCK_UNAVAILABLE");
  } finally {
    delete dbGlobal.prisma;
    if (originalClient) dbGlobal.prisma = originalClient;
    if (originalUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalUrl;
  }
});

test("lock releases after an AI error", async () => {
  queueGeminiResponses([new AiError("AI_INVALID_OUTPUT", "bad output")]);

  const response = await analyzePOST(
    postJson("/api/resume/analyze", { resumeText: SAMPLE_RESUME_TEXT }),
  );
  assert.equal(response.status, 502);

  const db = getDb();
  assert.ok(db);
  await waitFor(async () => {
    const count = await db.operationLock.count({
      where: { key: { startsWith: "ai:analyze:text:" } },
    });
    return count === 0;
  });
});

test("lock releases after a persistence error", async () => {
  const db = getDb();
  assert.ok(db);
  const resume = await db.resume.create({
    data: {
      userId: user.id,
      title: "Temporary Resume",
      content: SAMPLE_RESUME_TEXT,
      fileName: "temporary.pdf",
      fileSize: 1000,
      mimeType: "application/pdf",
      pageCount: 1,
    },
    select: { id: true },
  });

  const firstGemini = deferred<typeof analysisAiFixture>();
  queueGeminiResponses([firstGemini.promise]);

  const request = analyzePOST(
    postJson("/api/resume/analyze", { resumeId: resume.id, targetRole: "Software Engineer" }),
  );
  await waitFor(() => getGeminiCallCount() === 1);

  await db.resume.delete({ where: { id: resume.id } });
  firstGemini.resolve(analysisAiFixture);

  const response = await request;
  assert.equal(response.status, 200);
  const body = (await response.json()) as { data: { saved: boolean } };
  assert.equal(body.data.saved, false);

  await waitFor(async () => {
    const count = await db.operationLock.count({
      where: { key: { startsWith: "ai:analyze:resume:" } },
    });
    return count === 0;
  });
});

test("different users can process the same logical operation independently", async () => {
  const firstGemini = deferred<typeof analysisAiFixture>();
  queueGeminiResponses([firstGemini.promise, analysisAiFixture]);

  setMockUser(user);
  const first = analyzePOST(
    postJson("/api/resume/analyze", { resumeText: SAMPLE_RESUME_TEXT }),
  );
  await waitFor(() => getGeminiCallCount() === 1);

  setMockUser(secondUser);
  const second = analyzePOST(
    postJson("/api/resume/analyze", { resumeText: SAMPLE_RESUME_TEXT }),
  );
  const secondResponse = await second;
  assert.equal(secondResponse.status, 200);
  assert.equal(getGeminiCallCount(), 2);

  firstGemini.resolve(analysisAiFixture);
  const firstResponse = await first;
  assert.equal(firstResponse.status, 200);
});

test("different legitimate operation identities are not incorrectly blocked", async () => {
  const firstGemini = deferred<typeof analysisAiFixture>();
  queueGeminiResponses([firstGemini.promise, analysisAiFixture]);

  setMockUser(user);
  const first = analyzePOST(
    postJson("/api/resume/analyze", {
      resumeText: SAMPLE_RESUME_TEXT,
      targetRole: "Software Engineer",
    }),
  );
  await waitFor(() => getGeminiCallCount() === 1);

  const second = analyzePOST(
    postJson("/api/resume/analyze", {
      resumeText: SAMPLE_RESUME_TEXT,
      targetRole: "Data Analyst",
    }),
  );
  const secondResponse = await second;
  assert.equal(secondResponse.status, 200);
  assert.equal(getGeminiCallCount(), 2);

  firstGemini.resolve(analysisAiFixture);
  const firstResponse = await first;
  assert.equal(firstResponse.status, 200);
});