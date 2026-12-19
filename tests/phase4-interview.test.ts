import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

import { AiError } from "../src/lib/ai/errors";
import { getDb } from "../src/lib/db";
import { MAX_ANALYSIS_TEXT_CHARS } from "../src/lib/resume/constants";
import {
  getAnalysisLockCount,
  resetAnalysisLocks,
} from "../src/lib/server/analysis-lock";
import {
  createInMemoryRateLimitStore,
  setRateLimitStore,
} from "../src/lib/server/rate-limit";
import { SAMPLE_RESUME_TEXT, type TestUser } from "./phase4-helpers";
import {
  JOB_DESCRIPTION,
  interviewAnswerAiFixture,
  interviewFinalAiFixture,
  interviewStartAiFixture,
} from "./phase4-fixtures";
import {
  getGeminiCallCount,
  getGeminiCalls,
  installAuthMock,
  installGeminiMock,
  queueGeminiResponses,
  resetGeminiMock,
  setMockUser,
} from "./phase4-mocks";

const email = `phase4-interview-${randomUUID()}@example.com`;
let user: TestUser;

let interviewStartPOST: typeof import("../src/app/api/interview/start/route").POST;
let interviewAnswerPOST: typeof import("../src/app/api/interview/answer/route").POST;
let interviewFinishPOST: typeof import("../src/app/api/interview/finish/route").POST;

const envKeys = [
  "RATE_LIMIT_AI_HEAVY_USER_MAX",
  "RATE_LIMIT_AI_HEAVY_IP_MAX",
  "RATE_LIMIT_AI_HEAVY_USER_WINDOW_SECONDS",
  "RATE_LIMIT_AI_HEAVY_IP_WINDOW_SECONDS",
  "RATE_LIMIT_AI_MEDIUM_USER_MAX",
  "RATE_LIMIT_AI_MEDIUM_IP_MAX",
  "RATE_LIMIT_AI_MEDIUM_USER_WINDOW_SECONDS",
  "RATE_LIMIT_AI_MEDIUM_IP_WINDOW_SECONDS",
] as const;
const savedEnv = new Map<string, string | undefined>();

function postJson(path: string, body: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function createOpenSession(
  overrides: {
    pendingQuestion?: unknown;
    status?: "IN_PROGRESS" | "COMPLETED";
  } = {},
): Promise<string> {
  const db = getDb();
  assert.ok(db);
  const pending =
    overrides.pendingQuestion === undefined
      ? interviewStartAiFixture.question
      : overrides.pendingQuestion;
  const row = await db.interviewSession.create({
    data: {
      userId: user.id,
      role: "Software Engineer",
      level: "mid",
      focus: "mixed",
      interviewType: "technical",
      difficulty: "medium",
      questionCount: 3,
      status: overrides.status ?? "IN_PROGRESS",
      pendingQuestion: pending as never,
    },
    select: { id: true },
  });
  return row.id;
}

before(async () => {
  for (const key of envKeys) savedEnv.set(key, process.env[key]);

  installAuthMock();
  installGeminiMock();

  interviewStartPOST = (await import("../src/app/api/interview/start/route")).POST;
  interviewAnswerPOST = (await import("../src/app/api/interview/answer/route")).POST;
  interviewFinishPOST = (await import("../src/app/api/interview/finish/route")).POST;

  const db = getDb();
  assert.ok(db, "DATABASE_URL must be set for interview tests");
  const row = await db.user.create({
    data: {
      email,
      name: "Interview Test",
      passwordHash: "not-used",
    },
    select: { id: true, email: true, name: true, createdAt: true },
  });
  user = { ...row, createdAt: row.createdAt.toISOString() };
});

beforeEach(() => {
  setMockUser(user);
  resetGeminiMock();
  resetAnalysisLocks();
  setRateLimitStore(createInMemoryRateLimitStore());
  for (const key of envKeys) {
    process.env[key] = key.includes("WINDOW") ? "3600" : "1000";
  }
});

after(async () => {
  resetAnalysisLocks();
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

test("mock interview: start, answer and finish complete the full workflow", async () => {
  const db = getDb();
  assert.ok(db);

  // 1. Start the interview.
  queueGeminiResponses([interviewStartAiFixture]);
  const startResponse = await interviewStartPOST(
    postJson("/api/interview/start", {
      resumeText: SAMPLE_RESUME_TEXT,
      interviewType: "technical",
      difficulty: "medium",
      questionCount: 3,
      role: "Software Engineer",
    }),
  );
  assert.equal(startResponse.status, 200);
  const startBody = (await startResponse.json()) as {
    data: {
      question: { question: string; category: string };
      sessionId: string | null;
      totalQuestions: number;
    };
  };
  assert.equal(startBody.data.totalQuestions, 3);
  assert.equal(startBody.data.question.question, interviewStartAiFixture.question.question);
  assert.ok(startBody.data.sessionId);
  const sessionId = startBody.data.sessionId;
  assert.equal(getAnalysisLockCount(), 0);

  const started = await db.interviewSession.findUnique({
    where: { id: sessionId },
    select: {
      userId: true,
      status: true,
      pendingQuestion: true,
      resumeId: true,
    },
  });
  assert.equal(started?.userId, user.id);
  assert.equal(started?.status, "IN_PROGRESS");
  assert.deepEqual(started?.pendingQuestion, interviewStartAiFixture.question);
  assert.ok(started?.resumeId);

  // 2. Submit a valid answer.
  queueGeminiResponses([interviewAnswerAiFixture]);
  const answerResponse = await interviewAnswerPOST(
    postJson("/api/interview/answer", {
      sessionId,
      answer: "I built a React app and wrote tests for each feature.",
    }),
  );
  assert.equal(answerResponse.status, 200);
  const answerBody = (await answerResponse.json()) as {
    data: {
      evaluation: { score: number; modelAnswer: string };
      nextQuestion: { question: string } | null;
      isLast: boolean;
    };
  };
  assert.equal(answerBody.data.evaluation.score, 82);
  assert.equal(answerBody.data.nextQuestion?.question, "How do you test your code?");
  assert.equal(answerBody.data.isLast, false);
  assert.equal(getAnalysisLockCount(), 0);

  const answers = await db.interviewAnswer.findMany({
    where: { sessionId },
    orderBy: { position: "asc" },
  });
  assert.equal(answers.length, 1);
  assert.equal(answers[0].position, 0);
  assert.equal(answers[0].question, interviewStartAiFixture.question.question);
  assert.equal(answers[0].score, 82);
  const afterAnswer = await db.interviewSession.findUnique({
    where: { id: sessionId },
    select: { pendingQuestion: true, status: true },
  });
  assert.equal(afterAnswer?.status, "IN_PROGRESS");
  assert.deepEqual(
    afterAnswer?.pendingQuestion,
    interviewAnswerAiFixture.nextQuestion,
  );

  // 3. Finish the interview.
  queueGeminiResponses([interviewFinalAiFixture]);
  const finishResponse = await interviewFinishPOST(
    postJson("/api/interview/finish", { sessionId }),
  );
  assert.equal(finishResponse.status, 200);
  const finishBody = (await finishResponse.json()) as {
    data: {
      result: {
        averageScore: number;
        finalSummary: string;
        history: { question: string; answer: string }[];
        scores: number[];
      };
      saved: { id: string; saved: boolean };
    };
  };
  assert.equal(finishBody.data.saved.id, sessionId);
  assert.equal(finishBody.data.saved.saved, true);
  assert.equal(finishBody.data.result.averageScore, 82);
  assert.equal(finishBody.data.result.finalSummary, interviewFinalAiFixture.summary);
  assert.equal(finishBody.data.result.history.length, 1);
  assert.deepEqual(finishBody.data.result.scores, [82]);
  assert.equal(getAnalysisLockCount(), 0);

  const completed = await db.interviewSession.findUnique({
    where: { id: sessionId },
    select: {
      status: true,
      averageScore: true,
      finalSummary: true,
      finalReport: true,
      pendingQuestion: true,
    },
  });
  assert.equal(completed?.status, "COMPLETED");
  assert.equal(completed?.averageScore, 82);
  assert.equal(completed?.finalSummary, interviewFinalAiFixture.summary);
  assert.ok(completed?.finalReport);
  assert.equal(completed?.pendingQuestion, null);
  assert.equal(getGeminiCallCount(), 3);

  // 4. Finishing again returns the saved report without another AI call.
  const cachedResponse = await interviewFinishPOST(
    postJson("/api/interview/finish", { sessionId }),
  );
  assert.equal(cachedResponse.status, 200);
  const cachedBody = (await cachedResponse.json()) as {
    data: { result: { averageScore: number }; saved: { id: string } };
  };
  assert.equal(cachedBody.data.result.averageScore, 82);
  assert.equal(cachedBody.data.saved.id, sessionId);
  assert.equal(getGeminiCallCount(), 3, "cached finish must not call Gemini again");
  assert.equal(getAnalysisLockCount(), 0);

  // 5. No more answers can be added after completion.
  const afterComplete = await interviewAnswerPOST(
    postJson("/api/interview/answer", {
      sessionId,
      answer: "An extra answer after finishing.",
    }),
  );
  assert.equal(afterComplete.status, 404);
  const afterCompleteBody = (await afterComplete.json()) as {
    error: { code: string };
  };
  assert.equal(afterCompleteBody.error.code, "INTERVIEW_SESSION_NOT_FOUND");
});

test("mock interview: start, answer and finish cap resume text at the shared limit", async () => {
  const db = getDb();
  assert.ok(db);
  const head = "R".repeat(MAX_ANALYSIS_TEXT_CHARS);
  const tail = "RESUME_TAIL_BEYOND_LIMIT";
  const large = await db.resume.create({
    data: {
      userId: user.id,
      title: "Large Resume",
      content: head + tail,
      fileName: "large.pdf",
      fileSize: 1000,
      mimeType: "application/pdf",
      pageCount: 1,
    },
    select: { id: true },
  });
  const answerText = "My detailed answer must stay complete.";
  const expectedResumeBlock = `<resume>\n${head}\n</resume>`;

  // Start.
  queueGeminiResponses([interviewStartAiFixture]);
  const startResponse = await interviewStartPOST(
    postJson("/api/interview/start", {
      resumeId: large.id,
      jobDescription: JOB_DESCRIPTION,
      interviewType: "technical",
      difficulty: "medium",
      questionCount: 3,
      role: "Software Engineer",
    }),
  );
  assert.equal(startResponse.status, 200);
  const sessionId = ((await startResponse.json()) as {
    data: { sessionId: string };
  }).data.sessionId;
  assert.ok(sessionId);
  const startPrompt = getGeminiCalls()[0].prompt;
  assert.equal(startPrompt.includes(expectedResumeBlock), true);
  assert.equal(startPrompt.includes(tail), false);
  assert.equal(startPrompt.includes(JOB_DESCRIPTION), true);

  // Answer.
  queueGeminiResponses([interviewAnswerAiFixture]);
  const answerResponse = await interviewAnswerPOST(
    postJson("/api/interview/answer", { sessionId, answer: answerText }),
  );
  assert.equal(answerResponse.status, 200);
  const answerPrompt = getGeminiCalls()[1].prompt;
  assert.equal(answerPrompt.includes(expectedResumeBlock), true);
  assert.equal(answerPrompt.includes(tail), false);
  assert.equal(answerPrompt.includes(answerText), true);

  // Finish.
  queueGeminiResponses([interviewFinalAiFixture]);
  const finishResponse = await interviewFinishPOST(
    postJson("/api/interview/finish", { sessionId }),
  );
  assert.equal(finishResponse.status, 200);
  const finishPrompt = getGeminiCalls()[2].prompt;
  assert.equal(finishPrompt.includes(expectedResumeBlock), true);
  assert.equal(finishPrompt.includes(tail), false);
  assert.equal(finishPrompt.includes(answerText), true);
});

test("mock interview: a normal-sized resume is sent unchanged", async () => {
  queueGeminiResponses([interviewStartAiFixture]);
  const response = await interviewStartPOST(
    postJson("/api/interview/start", {
      resumeText: SAMPLE_RESUME_TEXT,
      interviewType: "technical",
      difficulty: "medium",
      questionCount: 3,
    }),
  );
  assert.equal(response.status, 200);
  const prompt = getGeminiCalls()[0].prompt;
  assert.equal(prompt.includes(SAMPLE_RESUME_TEXT), true);
  assert.equal(
    prompt.includes(`<resume>\n${SAMPLE_RESUME_TEXT}\n</resume>`),
    true,
  );
});

test("mock interview: invalid answers and invalid finish requests are rejected", async () => {
  const db = getDb();
  assert.ok(db);
  const sessionId = await createOpenSession();
  const noQuestionSessionId = await createOpenSession({ pendingQuestion: null });
  const completedSessionId = await createOpenSession({
    status: "COMPLETED",
    pendingQuestion: null,
  });

  const invalidPayloads: { body: unknown; status: number; code: string }[] = [
    { body: {}, status: 422, code: "VALIDATION_ERROR" },
    { body: { sessionId, answer: "   " }, status: 422, code: "VALIDATION_ERROR" },
    {
      body: { sessionId, answer: "x".repeat(6001) },
      status: 422,
      code: "VALIDATION_ERROR",
    },
    {
      body: { sessionId: "missing-session-id", answer: "A valid answer." },
      status: 404,
      code: "INTERVIEW_SESSION_NOT_FOUND",
    },
    {
      body: { sessionId: noQuestionSessionId, answer: "A valid answer." },
      status: 422,
      code: "INTERVIEW_NO_PENDING_QUESTION",
    },
    {
      body: { sessionId: completedSessionId, answer: "A valid answer." },
      status: 404,
      code: "INTERVIEW_SESSION_NOT_FOUND",
    },
  ];

  for (const item of invalidPayloads) {
    const response = await interviewAnswerPOST(
      postJson("/api/interview/answer", item.body),
    );
    assert.equal(response.status, item.status);
    const body = (await response.json()) as {
      error: { code: string; fieldErrors?: Record<string, string[]> };
    };
    assert.equal(body.error.code, item.code);
    if (item.code === "VALIDATION_ERROR") {
      assert.ok(body.error.fieldErrors);
    }
  }

  const malformed = await interviewAnswerPOST(
    new Request("http://localhost/api/interview/answer", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    }),
  );
  assert.equal(malformed.status, 400);
  const malformedBody = (await malformed.json()) as { error: { code: string } };
  assert.equal(malformedBody.error.code, "INVALID_JSON");

  const noAnswers = await createOpenSession();
  const finishCases: { body: unknown; status: number; code: string }[] = [
    { body: {}, status: 422, code: "VALIDATION_ERROR" },
    { body: { sessionId: "missing-session-id" }, status: 404, code: "INTERVIEW_SESSION_NOT_FOUND" },
    { body: { sessionId: noAnswers }, status: 422, code: "INTERVIEW_INCOMPLETE" },
  ];
  for (const item of finishCases) {
    const response = await interviewFinishPOST(
      postJson("/api/interview/finish", item.body),
    );
    assert.equal(response.status, item.status);
    const body = (await response.json()) as { error: { code: string } };
    assert.equal(body.error.code, item.code);
  }

  assert.equal(getGeminiCallCount(), 0, "invalid requests must not call Gemini");
  assert.equal(await db.interviewAnswer.count({ where: { sessionId } }), 0);
  assert.equal(getAnalysisLockCount(), 0);
});

test("mock interview: invalid start requests are rejected before AI calls", async () => {
  const cases: unknown[] = [
    {},
    { resumeText: "too short" },
    {
      resumeText: SAMPLE_RESUME_TEXT,
      interviewType: "unknown",
      difficulty: "medium",
      questionCount: 3,
    },
    {
      resumeText: SAMPLE_RESUME_TEXT,
      interviewType: "technical",
      difficulty: "medium",
      questionCount: 2,
    },
    {
      resumeText: SAMPLE_RESUME_TEXT,
      interviewType: "technical",
      difficulty: "medium",
      questionCount: 9,
    },
  ];
  for (const body of cases) {
    const response = await interviewStartPOST(
      postJson("/api/interview/start", body),
    );
    assert.equal(response.status, 422);
    const parsed = (await response.json()) as { error: { code: string } };
    assert.equal(parsed.error.code, "VALIDATION_ERROR");
  }
  assert.equal(getGeminiCallCount(), 0);
});

test("mock interview: an AI timeout during an answer does not save data and releases the lock", async () => {
  const db = getDb();
  assert.ok(db);
  const sessionId = await createOpenSession();

  queueGeminiResponses([
    new AiError("AI_TIMEOUT", "The AI service took too long to respond. Try again shortly."),
  ]);
  const failed = await interviewAnswerPOST(
    postJson("/api/interview/answer", {
      sessionId,
      answer: "This answer will hit the timeout.",
    }),
  );
  assert.equal(failed.status, 504);
  const failedBody = (await failed.json()) as { error: { code: string } };
  assert.equal(failedBody.error.code, "AI_TIMEOUT");

  assert.equal(await db.interviewAnswer.count({ where: { sessionId } }), 0);
  const session = await db.interviewSession.findUnique({
    where: { id: sessionId },
    select: { pendingQuestion: true, status: true },
  });
  assert.deepEqual(session?.pendingQuestion, interviewStartAiFixture.question);
  assert.equal(session?.status, "IN_PROGRESS");
  assert.equal(getAnalysisLockCount(), 0, "the lock must be released after a timeout");

  // The same session can be answered once the AI recovers.
  queueGeminiResponses([interviewAnswerAiFixture]);
  const retried = await interviewAnswerPOST(
    postJson("/api/interview/answer", {
      sessionId,
      answer: "A complete answer after the timeout.",
    }),
  );
  assert.equal(retried.status, 200);
  assert.equal(await db.interviewAnswer.count({ where: { sessionId } }), 1);
  assert.equal(getAnalysisLockCount(), 0);
});
