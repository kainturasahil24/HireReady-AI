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
  interviewAnswerAiFixture,
  interviewFinalAiFixture,
  interviewStartAiFixture,
} from "./phase4-fixtures";
import {
  getGeminiCallCount,
  installAuthMock,
  installGeminiMock,
  queueGeminiResponses,
  resetGeminiMock,
  setMockUser,
} from "./phase4-mocks";
import { installConnectionMock } from "./phase4-mocks";

const email = `phase8-interview-lock-${randomUUID()}@example.com`;
let user: TestUser;
let interviewStartPOST: typeof import("../src/app/api/interview/start/route").POST;
let interviewAnswerPOST: typeof import("../src/app/api/interview/answer/route").POST;
let interviewFinishPOST: typeof import("../src/app/api/interview/finish/route").POST;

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

  interviewStartPOST = (await import("../src/app/api/interview/start/route")).POST;
  interviewAnswerPOST = (await import("../src/app/api/interview/answer/route")).POST;
  interviewFinishPOST = (await import("../src/app/api/interview/finish/route")).POST;

  const db = getDb();
  assert.ok(db);
  const row = await db.user.create({
    data: { email, name: "Interview Lock User", passwordHash: "not-used" },
    select: { id: true, email: true, name: true, createdAt: true },
  });
  user = { ...row, createdAt: row.createdAt.toISOString() };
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
    await db.user.deleteMany({ where: { email } });
  }
});

test("interview start acquires a distributed lock and rejects a duplicate", async () => {
  const firstGemini = deferred<typeof interviewStartAiFixture>();
  queueGeminiResponses([firstGemini.promise]);

  const body = {
    resumeText: SAMPLE_RESUME_TEXT,
    interviewType: "technical",
    difficulty: "medium",
    questionCount: 3,
    role: "Software Engineer",
  };

  const first = interviewStartPOST(postJson("/api/interview/start", body));
  await waitFor(() => getGeminiCallCount() === 1);

  const duplicate = await interviewStartPOST(postJson("/api/interview/start", body));
  assert.equal(duplicate.status, 409);
  assert.equal(getGeminiCallCount(), 1);

  firstGemini.resolve(interviewStartAiFixture);
  const firstResponse = await first;
  assert.equal(firstResponse.status, 200);

  const db = getDb();
  assert.ok(db);
  await waitFor(async () => {
    const count = await db.operationLock.count({
      where: { key: { startsWith: "ai:interview:start:" } },
    });
    return count === 0;
  });
});

test("interview answer acquires a distributed lock and rejects a duplicate", async () => {
  const db = getDb();
  assert.ok(db);
  const session = await db.interviewSession.create({
    data: {
      userId: user.id,
      role: "Software Engineer",
      level: "mid",
      focus: "mixed",
      interviewType: "technical",
      difficulty: "medium",
      questionCount: 3,
      status: "IN_PROGRESS",
      pendingQuestion: interviewStartAiFixture.question as never,
    },
    select: { id: true },
  });

  const firstGemini = deferred<typeof interviewAnswerAiFixture>();
  queueGeminiResponses([firstGemini.promise]);

  const body = { sessionId: session.id, answer: "My first answer." };
  const first = interviewAnswerPOST(postJson("/api/interview/answer", body));
  await waitFor(() => getGeminiCallCount() === 1);

  const duplicate = await interviewAnswerPOST(postJson("/api/interview/answer", body));
  assert.equal(duplicate.status, 409);
  assert.equal(getGeminiCallCount(), 1);

  firstGemini.resolve(interviewAnswerAiFixture);
  const firstResponse = await first;
  assert.equal(firstResponse.status, 200);

  await waitFor(async () => {
    const count = await db.operationLock.count({
      where: { key: { startsWith: "ai:interview:answer:" } },
    });
    return count === 0;
  });
});

test("interview finish acquires a distributed lock and rejects a duplicate", async () => {
  const db = getDb();
  assert.ok(db);
  const session = await db.interviewSession.create({
    data: {
      userId: user.id,
      role: "Software Engineer",
      level: "mid",
      focus: "mixed",
      interviewType: "technical",
      difficulty: "medium",
      questionCount: 3,
      status: "IN_PROGRESS",
      pendingQuestion: null as never,
    },
    select: { id: true },
  });
  await db.interviewAnswer.create({
    data: {
      sessionId: session.id,
      position: 0,
      question: "Q1",
      answer: "A1",
      score: 80,
      evaluation: { score: 80 } as never,
    },
  });

  const firstGemini = deferred<typeof interviewFinalAiFixture>();
  queueGeminiResponses([firstGemini.promise]);

  const body = { sessionId: session.id };
  const first = interviewFinishPOST(postJson("/api/interview/finish", body));
  await waitFor(() => getGeminiCallCount() === 1);

  const duplicate = await interviewFinishPOST(postJson("/api/interview/finish", body));
  assert.equal(duplicate.status, 409);
  assert.equal(getGeminiCallCount(), 1);

  firstGemini.resolve(interviewFinalAiFixture);
  const firstResponse = await first;
  assert.equal(firstResponse.status, 200);

  await waitFor(async () => {
    const count = await db.operationLock.count({
      where: { key: { startsWith: "ai:interview:finish:" } },
    });
    return count === 0;
  });
});

test("interview answer releases the lock after an AI error", async () => {
  const db = getDb();
  assert.ok(db);
  const session = await db.interviewSession.create({
    data: {
      userId: user.id,
      role: "Software Engineer",
      level: "mid",
      focus: "mixed",
      interviewType: "technical",
      difficulty: "medium",
      questionCount: 3,
      status: "IN_PROGRESS",
      pendingQuestion: interviewStartAiFixture.question as never,
    },
    select: { id: true },
  });

  queueGeminiResponses([new AiError("AI_TIMEOUT", "timeout")]);
  const response = await interviewAnswerPOST(
    postJson("/api/interview/answer", { sessionId: session.id, answer: "answer" }),
  );
  assert.equal(response.status, 504);

  await waitFor(async () => {
    const count = await db.operationLock.count({
      where: { key: { startsWith: "ai:interview:answer:" } },
    });
    return count === 0;
  });
});

test("interview finish releases the lock after an AI error", async () => {
  const db = getDb();
  assert.ok(db);
  const session = await db.interviewSession.create({
    data: {
      userId: user.id,
      role: "Software Engineer",
      level: "mid",
      focus: "mixed",
      interviewType: "technical",
      difficulty: "medium",
      questionCount: 3,
      status: "IN_PROGRESS",
      pendingQuestion: null as never,
    },
    select: { id: true },
  });
  await db.interviewAnswer.create({
    data: {
      sessionId: session.id,
      position: 0,
      question: "Q1",
      answer: "A1",
      score: 80,
      evaluation: { score: 80 } as never,
    },
  });

  queueGeminiResponses([new AiError("AI_TIMEOUT", "timeout")]);
  const response = await interviewFinishPOST(
    postJson("/api/interview/finish", { sessionId: session.id }),
  );
  assert.equal(response.status, 504);

  await waitFor(async () => {
    const count = await db.operationLock.count({
      where: { key: { startsWith: "ai:interview:finish:" } },
    });
    return count === 0;
  });
});