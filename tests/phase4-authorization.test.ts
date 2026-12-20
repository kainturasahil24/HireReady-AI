import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

import { getDb } from "../src/lib/db";
import {
  buildAcceptedChangeIdentityHash,
  getOwnedImprovementAnalysis,
} from "../src/lib/server/improvements";
import {
  getInterviewSession,
  getOpenSession,
} from "../src/lib/server/interviews";
import {
  createInMemoryRateLimitStore,
  setRateLimitStore,
} from "../src/lib/server/rate-limit";
import {
  getResult,
  listResults,
} from "../src/lib/server/results";
import {
  getOwnedResume,
  listUploadedResumes,
} from "../src/lib/server/resumes";
import { getSettings } from "../src/lib/server/settings";
import { SAMPLE_RESUME_TEXT, type TestUser } from "./phase4-helpers";
import {
  RESUME_FIRST_SENTENCE,
  IMPROVED_FIRST_SENTENCE,
  JOB_DESCRIPTION,
  analysisAiFixture,
  improvementAiFixture,
  interviewAnswerAiFixture,
  interviewFinalAiFixture,
  interviewStartAiFixture,
  jobMatchAiFixture,
  roadmapAiFixture,
} from "./phase4-fixtures";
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

const emailA = `phase4-authz-a-${randomUUID()}@example.com`;
const emailB = `phase4-authz-b-${randomUUID()}@example.com`;
const A_SECRET_WEAK_TOPIC = "A_SECRET_WEAK_TOPIC_PRIVATE";
const B_TOPIC = "B_PUBLIC_TOPIC";
const A_SECRET_RESUME_MARKER = "A_SECRET_RESUME_MARKER_PRIVATE";

let userA: TestUser;
let userB: TestUser;
let resumeAId = "";
let resumeBId = "";
let analysisAId = "";
let analysisImprovementAId = "";
let analysisJobMatchAId = "";
let analysisBId = "";
let analysisCrossLinkedBId = "";
let acceptedChangeAId = "";
let interviewOpenAId = "";
let interviewCompletedAId = "";
let roadmapAId = "";
let jobDescriptionAId = "";

let analyzePOST: typeof import("../src/app/api/resume/analyze/route").POST;
let improvePOST: typeof import("../src/app/api/resume/improve/route").POST;
let acceptPOST: typeof import("../src/app/api/resume/improve/accept/route").POST;
let jobMatchPOST: typeof import("../src/app/api/jobs/match/route").POST;
let interviewStartPOST: typeof import("../src/app/api/interview/start/route").POST;
let interviewAnswerPOST: typeof import("../src/app/api/interview/answer/route").POST;
let interviewFinishPOST: typeof import("../src/app/api/interview/finish/route").POST;
let roadmapGeneratePOST: typeof import("../src/app/api/roadmap/generate/route").POST;
let roadmapProgressPOST: typeof import("../src/app/api/roadmap/progress/route").POST;
let settingsGET: typeof import("../src/app/api/settings/route").GET;
let settingsPUT: typeof import("../src/app/api/settings/route").PUT;
let resultsGET: typeof import("../src/app/api/results/route").GET;
let resultByIdGET: typeof import("../src/app/api/results/[id]/route").GET;
let resumesGET: typeof import("../src/app/api/resumes/route").GET;

const envKeys = [
  "RATE_LIMIT_AI_HEAVY_USER_MAX",
  "RATE_LIMIT_AI_HEAVY_IP_MAX",
  "RATE_LIMIT_AI_MEDIUM_USER_MAX",
  "RATE_LIMIT_AI_MEDIUM_IP_MAX",
  "RATE_LIMIT_AI_HEAVY_USER_WINDOW_SECONDS",
  "RATE_LIMIT_AI_HEAVY_IP_WINDOW_SECONDS",
  "RATE_LIMIT_AI_MEDIUM_USER_WINDOW_SECONDS",
  "RATE_LIMIT_AI_MEDIUM_IP_WINDOW_SECONDS",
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

async function expectError(
  response: Response,
  status: number,
  code: string,
): Promise<void> {
  assert.equal(response.status, status);
  const body = (await response.json()) as {
    error: { code: string; message: string };
  };
  assert.equal(body.error.code, code);
  assert.equal(JSON.stringify(body).includes("stack"), false);
}

before(async () => {
  for (const key of envKeys) savedEnv.set(key, process.env[key]);
  for (const key of envKeys) {
    process.env[key] = key.includes("WINDOW") ? "3600" : "1000";
  }

  installAuthMock();
  installGeminiMock();
  await installConnectionMock();

  analyzePOST = (await import("../src/app/api/resume/analyze/route")).POST;
  improvePOST = (await import("../src/app/api/resume/improve/route")).POST;
  acceptPOST = (await import("../src/app/api/resume/improve/accept/route")).POST;
  jobMatchPOST = (await import("../src/app/api/jobs/match/route")).POST;
  interviewStartPOST = (await import("../src/app/api/interview/start/route")).POST;
  interviewAnswerPOST = (await import("../src/app/api/interview/answer/route")).POST;
  interviewFinishPOST = (await import("../src/app/api/interview/finish/route")).POST;
  roadmapGeneratePOST = (await import("../src/app/api/roadmap/generate/route")).POST;
  roadmapProgressPOST = (await import("../src/app/api/roadmap/progress/route")).POST;
  const settingsRoute = await import("../src/app/api/settings/route");
  settingsGET = settingsRoute.GET;
  settingsPUT = settingsRoute.PUT;
  resultsGET = (await import("../src/app/api/results/route")).GET;
  resultByIdGET = (await import("../src/app/api/results/[id]/route")).GET;
  resumesGET = (await import("../src/app/api/resumes/route")).GET;

  const db = getDb();
  assert.ok(db, "DATABASE_URL must be set for authorization tests");
  const userARow = await db.user.create({
    data: {
      email: emailA,
      name: "Authz User A",
      passwordHash: "not-used",
      settings: {
        create: {
          fullName: "User A Private",
          email: emailA,
          targetRole: "Private Role A",
        },
      },
    },
    select: { id: true, email: true, name: true, createdAt: true },
  });
  const userBRow = await db.user.create({
    data: {
      email: emailB,
      name: "Authz User B",
      passwordHash: "not-used",
      settings: {
        create: {
          fullName: "User B Public",
          email: emailB,
          targetRole: "Public Role B",
        },
      },
    },
    select: { id: true, email: true, name: true, createdAt: true },
  });
  userA = { ...userARow, createdAt: userARow.createdAt.toISOString() };
  userB = { ...userBRow, createdAt: userBRow.createdAt.toISOString() };

  const resumeA = await db.resume.create({
    data: {
      userId: userA.id,
      title: "User A Resume",
      content: `${A_SECRET_RESUME_MARKER} ${SAMPLE_RESUME_TEXT}`,
      fileName: "user-a-resume.pdf",
      fileSize: 1200,
      mimeType: "application/pdf",
      pageCount: 1,
    },
    select: { id: true },
  });
  resumeAId = resumeA.id;

  const resumeB = await db.resume.create({
    data: {
      userId: userB.id,
      title: "User B Resume",
      content: SAMPLE_RESUME_TEXT,
      fileName: "user-b-resume.pdf",
      fileSize: 1000,
      mimeType: "application/pdf",
      pageCount: 1,
    },
    select: { id: true },
  });
  resumeBId = resumeB.id;

  const jdA = await db.jobDescription.create({
    data: {
      userId: userA.id,
      title: "User A Job",
      company: "Private Corp A",
      content: JOB_DESCRIPTION,
    },
    select: { id: true },
  });
  jobDescriptionAId = jdA.id;

  const analysisA = await db.resumeAnalysis.create({
    data: {
      userId: userA.id,
      type: "RESUME_ANALYSIS",
      resumeId: resumeAId,
      title: "User A analysis",
      score: 77,
      input: { source: "pdf", secret: "A_PRIVATE_INPUT" },
      result: analysisAiFixture,
    },
    select: { id: true },
  });
  analysisAId = analysisA.id;

  const analysisImprovementA = await db.resumeAnalysis.create({
    data: {
      userId: userA.id,
      type: "RESUME_IMPROVEMENT",
      resumeId: resumeAId,
      title: "User A improvement",
      score: null,
      input: {},
      result: improvementAiFixture,
    },
    select: { id: true },
  });
  analysisImprovementAId = analysisImprovementA.id;

  const analysisJobMatchA = await db.resumeAnalysis.create({
    data: {
      userId: userA.id,
      type: "JOB_MATCH",
      resumeId: resumeAId,
      jobDescriptionId: jobDescriptionAId,
      title: "User A job match",
      score: 70,
      input: { jobTitle: "Private Role A" },
      result: jobMatchAiFixture,
    },
    select: { id: true },
  });
  analysisJobMatchAId = analysisJobMatchA.id;

  const accepted = await db.acceptedResumeChange.create({
    data: {
      userId: userA.id,
      resumeId: resumeAId,
      analysisId: analysisImprovementAId,
      section: "summary",
      originalText: RESUME_FIRST_SENTENCE,
      improvedText: IMPROVED_FIRST_SENTENCE,
      identityHash: buildAcceptedChangeIdentityHash({
        userId: userA.id,
        resumeId: resumeAId,
        analysisId: analysisImprovementAId,
        section: "summary",
        originalText: RESUME_FIRST_SENTENCE,
      }),
    },
    select: { id: true },
  });
  acceptedChangeAId = accepted.id;

  const analysisB = await db.resumeAnalysis.create({
    data: {
      userId: userB.id,
      type: "RESUME_ANALYSIS",
      resumeId: resumeBId,
      title: "User B analysis",
      score: 60,
      input: { source: "pdf" },
      result: analysisAiFixture,
    },
    select: { id: true },
  });
  analysisBId = analysisB.id;

  // B owns this analysis row, but it points at A's resume. The API must still
  // refuse to use A's resume.
  const crossLinked = await db.resumeAnalysis.create({
    data: {
      userId: userB.id,
      type: "RESUME_IMPROVEMENT",
      resumeId: resumeAId,
      title: "Cross-linked improvement",
      score: null,
      input: {},
      result: improvementAiFixture,
    },
    select: { id: true },
  });
  analysisCrossLinkedBId = crossLinked.id;

  const openSession = await db.interviewSession.create({
    data: {
      userId: userA.id,
      resumeId: resumeAId,
      role: "Private Role A",
      level: "mid",
      focus: "mixed",
      interviewType: "technical",
      difficulty: "medium",
      questionCount: 3,
      pendingQuestion: interviewStartAiFixture.question,
    },
    select: { id: true },
  });
  interviewOpenAId = openSession.id;

  const completed = await db.interviewSession.create({
    data: {
      userId: userA.id,
      role: "Private Role A",
      level: "mid",
      focus: "mixed",
      interviewType: "technical",
      difficulty: "medium",
      questionCount: 2,
      status: "COMPLETED",
      averageScore: 80,
      finalSummary: "A private summary",
      finalReport: {
        ...interviewFinalAiFixture,
        weaknesses: [A_SECRET_WEAK_TOPIC],
      },
      answers: {
        create: {
          position: 0,
          question: interviewStartAiFixture.question.question,
          answer: "A_PRIVATE_ANSWER",
          score: 80,
          evaluation: interviewAnswerAiFixture.evaluation,
        },
      },
    },
    select: { id: true },
  });
  interviewCompletedAId = completed.id;

  const roadmap = await db.careerRoadmap.create({
    data: {
      userId: userA.id,
      title: "User A roadmap",
      targetRole: "Private Role A",
      currentLevel: "entry",
      timelineWeeks: 12,
      weeklyHours: 6,
      input: { weakTopics: A_SECRET_WEAK_TOPIC },
      result: roadmapAiFixture,
      progress: ["a-task-1"],
    },
    select: { id: true },
  });
  roadmapAId = roadmap.id;
});

beforeEach(() => {
  setRateLimitStore(createInMemoryRateLimitStore());
  resetGeminiMock();
  setMockUser(userB);
});

after(async () => {
  setRateLimitStore(null);
  for (const [key, value] of savedEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const db = getDb();
  if (db) {
    await db.user.deleteMany({ where: { email: { in: [emailA, emailB] } } });
  }
});

test("User B cannot use User A's resumes or read User A's analyses", async () => {
  setMockUser(userB);

  await expectError(
    await analyzePOST(postJson("/api/resume/analyze", { resumeId: resumeAId })),
    404,
    "RESUME_NOT_FOUND",
  );
  await expectError(
    await improvePOST(
      postJson("/api/resume/improve", { resumeId: resumeAId, tone: "impactful" }),
    ),
    404,
    "RESUME_NOT_FOUND",
  );
  await expectError(
    await jobMatchPOST(
      postJson("/api/jobs/match", {
        resumeId: resumeAId,
        jobDescription: JOB_DESCRIPTION,
      }),
    ),
    404,
    "RESUME_NOT_FOUND",
  );
  await expectError(
    await roadmapGeneratePOST(
      postJson("/api/roadmap/generate", {
        targetRole: "Data Analyst",
        resumeId: resumeAId,
      }),
    ),
    404,
    "RESUME_NOT_FOUND",
  );

  assert.equal(getGeminiCallCount(), 0, "ownership checks must run before AI calls");

  const resultsResponse = await resultsGET(
    new Request("http://localhost/api/results"),
  );
  assert.equal(resultsResponse.status, 200);
  const resultsBody = (await resultsResponse.json()) as {
    data: { items: { id: string }[]; overview: { counts: Record<string, number> } };
  };
  const itemIds = resultsBody.data.items.map((item) => item.id);
  assert.equal(itemIds.includes(analysisBId), true);
  for (const forbidden of [analysisAId, analysisImprovementAId, analysisJobMatchAId, interviewCompletedAId, roadmapAId]) {
    assert.equal(itemIds.includes(forbidden), false);
  }
  assert.equal(JSON.stringify(resultsBody).includes("A_PRIVATE_INPUT"), false);
  assert.equal(JSON.stringify(resultsBody).includes(A_SECRET_RESUME_MARKER), false);

  const resumesResponse = await resumesGET();
  assert.equal(resumesResponse.status, 200);
  const resumesBody = (await resumesResponse.json()) as {
    data: { id: string }[];
  };
  const resumeIds = resumesBody.data.map((item) => item.id);
  assert.equal(resumeIds.includes(resumeBId), true);
  assert.equal(resumeIds.includes(resumeAId), false);
  assert.equal(JSON.stringify(resumesBody).includes(A_SECRET_RESUME_MARKER), false);

  for (const id of [analysisAId, analysisImprovementAId, analysisJobMatchAId]) {
    await expectError(
      await resultByIdGET(new Request(`http://localhost/api/results/${id}`), {
        params: Promise.resolve({ id }),
      }),
      404,
      "NOT_FOUND",
    );
  }

  // User A can access their own records.
  setMockUser(userA);
  const ownResult = await resultByIdGET(
    new Request(`http://localhost/api/results/${analysisAId}`),
    { params: Promise.resolve({ id: analysisAId }) },
  );
  assert.equal(ownResult.status, 200);
  const ownResumes = await resumesGET();
  assert.equal(ownResumes.status, 200);
  const ownResumeBody = (await ownResumes.json()) as { data: { id: string }[] };
  assert.equal(ownResumeBody.data.some((item) => item.id === resumeAId), true);
});

test("User B cannot accept User A's improvement or use A's resume through B's analysis", async () => {
  setMockUser(userB);
  const payload = {
    section: "summary",
    originalText: RESUME_FIRST_SENTENCE,
    improvedText: IMPROVED_FIRST_SENTENCE,
  };

  await expectError(
    await acceptPOST(
      postJson("/api/resume/improve/accept", {
        ...payload,
        analysisId: analysisImprovementAId,
      }),
    ),
    404,
    "RESULT_NOT_FOUND",
  );

  await expectError(
    await acceptPOST(
      postJson("/api/resume/improve/accept", {
        ...payload,
        analysisId: analysisCrossLinkedBId,
      }),
    ),
    404,
    "RESUME_NOT_FOUND",
  );

  const db = getDb();
  assert.ok(db);
  assert.equal(
    await db.acceptedResumeChange.count({ where: { userId: userB.id } }),
    0,
  );
  const acceptedA = await db.acceptedResumeChange.findUnique({
    where: { id: acceptedChangeAId },
    select: { improvedText: true, userId: true },
  });
  assert.equal(acceptedA?.userId, userA.id);
  assert.equal(acceptedA?.improvedText, IMPROVED_FIRST_SENTENCE);
});

test("User B cannot read or use User A's interview sessions and answers", async () => {
  setMockUser(userB);

  await expectError(
    await interviewAnswerPOST(
      postJson("/api/interview/answer", {
        sessionId: interviewOpenAId,
        answer: "Trying to answer A's interview.",
      }),
    ),
    404,
    "INTERVIEW_SESSION_NOT_FOUND",
  );
  await expectError(
    await interviewFinishPOST(
      postJson("/api/interview/finish", { sessionId: interviewCompletedAId }),
    ),
    404,
    "INTERVIEW_SESSION_NOT_FOUND",
  );
  await expectError(
    await interviewStartPOST(
      postJson("/api/interview/start", {
        resumeId: resumeAId,
        interviewType: "technical",
        difficulty: "medium",
        questionCount: 3,
      }),
    ),
    404,
    "RESUME_NOT_FOUND",
  );
  assert.equal(getGeminiCallCount(), 0);

  const result = await resultByIdGET(
    new Request(`http://localhost/api/results/${interviewCompletedAId}`),
    { params: Promise.resolve({ id: interviewCompletedAId }) },
  );
  await expectError(result, 404, "NOT_FOUND");

  const interviews = await resultsGET(
    new Request("http://localhost/api/results?type=MOCK_INTERVIEW"),
  );
  assert.equal(interviews.status, 200);
  const body = (await interviews.json()) as { data: { items: { id: string }[] } };
  assert.equal(
    body.data.items.some((item) => item.id === interviewCompletedAId),
    false,
  );

  // User A's interview rows are unchanged.
  const db = getDb();
  assert.ok(db);
  const open = await db.interviewSession.findUnique({
    where: { id: interviewOpenAId },
    select: { status: true, pendingQuestion: true },
  });
  assert.equal(open?.status, "IN_PROGRESS");
  assert.deepEqual(open?.pendingQuestion, interviewStartAiFixture.question);
  assert.equal(
    await db.interviewAnswer.count({ where: { sessionId: interviewOpenAId } }),
    0,
  );
  assert.equal(
    await db.interviewAnswer.count({ where: { sessionId: interviewCompletedAId } }),
    1,
  );
});

test("User B cannot change A's roadmap; A's private interview weaknesses are not used for B", async () => {
  setMockUser(userB);

  await expectError(
    await roadmapProgressPOST(
      postJson("/api/roadmap/progress", {
        roadmapId: roadmapAId,
        completedTasks: ["hacked-task"],
      }),
    ),
    404,
    "ROADMAP_NOT_FOUND",
  );

  await expectError(
    await resultByIdGET(new Request(`http://localhost/api/results/${roadmapAId}`), {
      params: Promise.resolve({ id: roadmapAId }),
    }),
    404,
    "NOT_FOUND",
  );

  const db = getDb();
  assert.ok(db);
  const roadmapA = await db.careerRoadmap.findUnique({
    where: { id: roadmapAId },
    select: { progress: true },
  });
  assert.deepEqual(roadmapA?.progress, ["a-task-1"]);

  queueGeminiResponses([roadmapAiFixture]);
  const generated = await roadmapGeneratePOST(
    postJson("/api/roadmap/generate", {
      targetRole: "Data Analyst",
      currentLevel: "entry",
      timelineWeeks: 8,
      weeklyHours: 5,
      weakTopics: B_TOPIC,
      interviewSessionId: interviewCompletedAId,
    }),
  );
  assert.equal(generated.status, 200);
  const generatedBody = (await generated.json()) as {
    data: { id: string | null; saved: boolean };
  };
  assert.equal(generatedBody.data.saved, true);
  assert.ok(generatedBody.data.id);

  const calls = getGeminiCalls();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].prompt.includes(B_TOPIC), true);
  assert.equal(
    calls[0].prompt.includes(A_SECRET_WEAK_TOPIC),
    false,
    "another user's interview weaknesses must not enter the prompt",
  );

  const storedRoadmap = await db.careerRoadmap.findUnique({
    where: { id: generatedBody.data.id },
    select: { userId: true, input: true },
  });
  assert.equal(storedRoadmap?.userId, userB.id);
  assert.equal(JSON.stringify(storedRoadmap?.input).includes(A_SECRET_WEAK_TOPIC), false);
  assert.equal(JSON.stringify(storedRoadmap?.input).includes(B_TOPIC), true);
});

test("User settings are isolated per account", async () => {
  setMockUser(userB);
  const getB = await settingsGET();
  assert.equal(getB.status, 200);
  const settingsB = (await getB.json()) as {
    data: { settings: { fullName: string; targetRole: string } };
  };
  assert.equal(settingsB.data.settings.fullName, "User B Public");
  assert.equal(settingsB.data.settings.targetRole, "Public Role B");

  const updateB = await settingsPUT(
    new Request("http://localhost/api/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fullName: "User B Updated",
        email: emailB,
        targetRole: "Updated Role B",
        experienceLevel: "senior",
        weeklyHours: 10,
        emailUpdates: true,
        interviewReminders: false,
      }),
    }),
  );
  assert.equal(updateB.status, 200);
  const updatedSettings = (await updateB.json()) as {
    data: { settings: { fullName: string; targetRole: string } };
  };
  assert.equal(updatedSettings.data.settings.fullName, "User B Updated");

  const settingsA = await getSettings(userA.id);
  assert.equal(settingsA?.fullName, "User A Private");
  assert.equal(settingsA?.targetRole, "Private Role A");

  setMockUser(userA);
  const getA = await settingsGET();
  assert.equal(getA.status, 200);
  const bodyA = (await getA.json()) as {
    data: { settings: { fullName: string } };
  };
  assert.equal(bodyA.data.settings.fullName, "User A Private");
});

test("ownership helpers return null or omit other users' records", async () => {
  assert.equal(await getOwnedResume(userB.id, resumeAId), null);
  assert.equal((await getOwnedResume(userA.id, resumeAId))?.id, resumeAId);

  assert.equal(await getResult(userB.id, analysisAId), null);
  assert.equal(await getResult(userB.id, analysisJobMatchAId), null);
  assert.equal(await getResult(userB.id, roadmapAId), null);
  assert.ok(await getResult(userA.id, analysisAId));

  assert.equal(await getOwnedImprovementAnalysis(userB.id, analysisImprovementAId), null);
  assert.ok(await getOwnedImprovementAnalysis(userA.id, analysisImprovementAId));

  assert.equal(await getOpenSession(userB.id, interviewOpenAId), null);
  assert.ok(await getOpenSession(userA.id, interviewOpenAId));
  assert.equal(await getInterviewSession(userB.id, interviewCompletedAId), null);
  assert.ok(await getInterviewSession(userA.id, interviewCompletedAId));

  const listB = await listResults(userB.id, { limit: 50 });
  const listIds = listB.items.map((item) => item.id);
  for (const forbidden of [
    analysisAId,
    analysisImprovementAId,
    analysisJobMatchAId,
    interviewCompletedAId,
    roadmapAId,
  ]) {
    assert.equal(listIds.includes(forbidden), false);
  }
  assert.equal(listIds.includes(analysisBId), true);

  const uploadedB = await listUploadedResumes(userB.id);
  assert.equal(uploadedB.some((item) => item.id === resumeAId), false);
  assert.equal(uploadedB.some((item) => item.id === resumeBId), true);

  const settingsB = await getSettings(userB.id);
  assert.equal(settingsB?.fullName === "User B Public" || settingsB?.fullName === "User B Updated", true);
  assert.notEqual(settingsB?.fullName, "User A Private");
});
