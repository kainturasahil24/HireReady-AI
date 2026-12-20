import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { after, before, test } from "node:test";

import { getDb } from "../src/lib/db";
import { SAMPLE_RESUME_TEXT } from "./phase4-helpers";
import {
  interviewAnswerAiFixture,
  interviewStartAiFixture,
} from "./phase4-fixtures";

type JsonRecord = Record<string, unknown>;

type ChildServer = {
  port: number;
  child: ReturnType<typeof spawn>;
};

const SERVER_A_PORT = 32181;
const SERVER_B_PORT = 32182;

let db: NonNullable<ReturnType<typeof getDb>>;
let user: { id: string; email: string; name: string; createdAt: string };
let serverA: ChildServer;
let serverB: ChildServer;

function waitForOutput(
  child: ReturnType<typeof spawn>,
  marker: string,
  timeoutMs = 30000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      reject(
        new Error(
          `Timed out waiting for ${marker}. stdout=${stdout} stderr=${stderr}`,
        ),
      );
    }, timeoutMs);

    const onStdout = (chunk: Buffer) => {
      stdout += chunk.toString();
      if (stdout.includes(marker)) {
        clearTimeout(timer);
        child.stdout?.off("data", onStdout);
        child.stderr?.off("data", onStderr);
        resolve();
      }
    };
    const onStderr = (chunk: Buffer) => {
      stderr += chunk.toString();
    };

    child.stdout?.on("data", onStdout);
    child.stderr?.on("data", onStderr);
    child.on("exit", (code) => {
      if (code !== null && code !== 0) {
        clearTimeout(timer);
        reject(new Error(`Child exited with ${code}. stdout=${stdout} stderr=${stderr}`));
      }
    });
  });
}

async function startServer(port: number): Promise<ChildServer> {
  const child = spawn(
    process.execPath,
    [
      "--env-file=.env",
      "--experimental-strip-types",
      "--experimental-test-module-mocks",
      "--loader",
      "./tests/ts-resolve.mjs",
      "tests/interview-cross-process-server.ts",
    ],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PORT: String(port),
        TEST_USER_ID: user.id,
        TEST_USER_EMAIL: user.email,
        TEST_USER_NAME: user.name,
        TEST_USER_CREATED_AT: user.createdAt,
        TEST_GEMINI_DELAY_MS: "300",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  await waitForOutput(child, `READY ${port}`);
  return { port, child };
}

async function stopServer(server: ChildServer): Promise<void> {
  if (server.child.exitCode !== null) return;
  server.child.kill("SIGTERM");
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      server.child.kill("SIGKILL");
      resolve();
    }, 5000);
    server.child.on("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function requestJson(
  port: number,
  path: string,
  body: unknown,
): Promise<{ status: number; body: JsonRecord }> {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: JsonRecord;
  try {
    parsed = JSON.parse(text) as JsonRecord;
  } catch {
    parsed = { raw: text };
  }
  return { status: response.status, body: parsed };
}

async function waitForCondition(
  check: () => Promise<boolean>,
  timeoutMs = 10000,
): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await check()) return;
    await sleep(50);
  }
  throw new Error("Timed out while waiting for the expected condition.");
}

before(async () => {
  const database = getDb();
  assert.ok(database);
  db = database;

  await db.operationLock.deleteMany({});

  const row = await db.user.create({
    data: {
      email: `phase8-cross-process-${randomUUID()}@example.com`,
      name: "Cross Process User",
      passwordHash: "not-used",
    },
    select: { id: true, email: true, name: true, createdAt: true },
  });
  user = {
    id: row.id,
    email: row.email,
    name: row.name ?? "Cross Process User",
    createdAt: row.createdAt.toISOString(),
  };

  serverA = await startServer(SERVER_A_PORT);
  serverB = await startServer(SERVER_B_PORT);
});

after(async () => {
  if (serverA) await stopServer(serverA);
  if (serverB) await stopServer(serverB);

  await db.interviewAnswer.deleteMany({
    where: { session: { userId: user.id } },
  });
  await db.interviewSession.deleteMany({ where: { userId: user.id } });
  await db.resume.deleteMany({ where: { userId: user.id } });
  await db.jobDescription.deleteMany({ where: { userId: user.id } });
  await db.operationLock.deleteMany({
    where: { key: { contains: user.id } },
  });
  await db.user.deleteMany({ where: { id: user.id } });
});

test("cross-process interview start: one succeeds and one conflicts", async () => {
  const body = {
    resumeText: SAMPLE_RESUME_TEXT,
    interviewType: "technical",
    difficulty: "medium",
    questionCount: 3,
    role: "Software Engineer",
  };

  const [responseA, responseB] = await Promise.all([
    requestJson(serverA.port, "/api/interview/start", body),
    requestJson(serverB.port, "/api/interview/start", body),
  ]);

  const statuses = [responseA.status, responseB.status].sort();
  assert.deepEqual(statuses, [200, 409]);

  const conflict =
    responseA.status === 409 ? responseA : responseB;
  assert.equal(
    (conflict.body.error as { code?: string } | undefined)?.code,
    "ANALYSIS_IN_PROGRESS",
  );

  const sessions = await db.interviewSession.findMany({
    where: { userId: user.id },
  });
  assert.equal(sessions.length, 1);

  const resumes = await db.resume.findMany({
    where: { userId: user.id, title: "Pasted resume" },
  });
  assert.equal(resumes.length, 1);

  await waitForCondition(async () => {
    const count = await db.operationLock.count({
      where: { key: { startsWith: "ai:interview:start:" } },
    });
    return count === 0;
  });
});

test("cross-process interview start: different resume identities are not blocked", async () => {
  const bodyA = {
    resumeText: SAMPLE_RESUME_TEXT,
    interviewType: "technical",
    difficulty: "medium",
    questionCount: 3,
    role: "Software Engineer",
  };
  const bodyB = {
    resumeText: `${SAMPLE_RESUME_TEXT} Additional unique detail.`,
    interviewType: "technical",
    difficulty: "medium",
    questionCount: 3,
    role: "Software Engineer",
  };

  const [responseA, responseB] = await Promise.all([
    requestJson(serverA.port, "/api/interview/start", bodyA),
    requestJson(serverB.port, "/api/interview/start", bodyB),
  ]);

  assert.equal(responseA.status, 200);
  assert.equal(responseB.status, 200);

  const sessions = await db.interviewSession.findMany({
    where: { userId: user.id },
  });
  assert.ok(sessions.length >= 3);
});

test("cross-process interview answer: one persists and one conflicts", async () => {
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
      pendingQuestion: interviewStartAiFixture.question as unknown as never,
    },
    select: { id: true },
  });

  const body = { sessionId: session.id, answer: "My first answer." };

  const [responseA, responseB] = await Promise.all([
    requestJson(serverA.port, "/api/interview/answer", body),
    requestJson(serverB.port, "/api/interview/answer", body),
  ]);

  const statuses = [responseA.status, responseB.status].sort();
  assert.deepEqual(statuses, [200, 409]);

  const conflict = responseA.status === 409 ? responseA : responseB;
  assert.equal(
    (conflict.body.error as { code?: string } | undefined)?.code,
    "ANALYSIS_IN_PROGRESS",
  );

  const answers = await db.interviewAnswer.findMany({
    where: { sessionId: session.id },
  });
  assert.equal(answers.length, 1);
  assert.equal(answers[0].answer, "My first answer.");

  const updated = await db.interviewSession.findUnique({
    where: { id: session.id },
  });
  assert.ok(updated);
  assert.equal(
    (updated.pendingQuestion as { question?: string } | null)?.question,
    interviewAnswerAiFixture.nextQuestion?.question,
  );

  await waitForCondition(async () => {
    const count = await db.operationLock.count({
      where: { key: { startsWith: "ai:interview:answer:" } },
    });
    return count === 0;
  });
});

test("cross-process interview answer: persistence failure does not advance state", async () => {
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
      pendingQuestion: interviewStartAiFixture.question as unknown as never,
    },
    select: { id: true },
  });

  const response = await requestJson(serverA.port, "/api/interview/answer", {
    sessionId: session.id,
    answer: "FORCE_AI_ERROR",
  });

  assert.equal(response.status, 504);

  const answers = await db.interviewAnswer.findMany({
    where: { sessionId: session.id },
  });
  assert.equal(answers.length, 0);

  const updated = await db.interviewSession.findUnique({
    where: { id: session.id },
  });
  assert.ok(updated);
  assert.equal(
    (updated.pendingQuestion as { question?: string } | null)?.question,
    interviewStartAiFixture.question.question,
  );

  await waitForCondition(async () => {
    const count = await db.operationLock.count({
      where: { key: { startsWith: "ai:interview:answer:" } },
    });
    return count === 0;
  });
});

test("cross-process interview finish: one finalizes and one conflicts", async () => {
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

  const body = { sessionId: session.id };

  const [responseA, responseB] = await Promise.all([
    requestJson(serverA.port, "/api/interview/finish", body),
    requestJson(serverB.port, "/api/interview/finish", body),
  ]);

  const statuses = [responseA.status, responseB.status].sort();
  assert.deepEqual(statuses, [200, 409]);

  const conflict = responseA.status === 409 ? responseA : responseB;
  assert.equal(
    (conflict.body.error as { code?: string } | undefined)?.code,
    "ANALYSIS_IN_PROGRESS",
  );

  const updated = await db.interviewSession.findUnique({
    where: { id: session.id },
  });
  assert.ok(updated);
  assert.equal(updated.status, "COMPLETED");
  assert.equal(
    (updated.finalReport as { summary?: string } | null)?.summary,
    "Good interview overall.",
  );

  const answers = await db.interviewAnswer.findMany({
    where: { sessionId: session.id },
  });
  assert.equal(answers.length, 1);

  await waitForCondition(async () => {
    const count = await db.operationLock.count({
      where: { key: { startsWith: "ai:interview:finish:" } },
    });
    return count === 0;
  });
});

test("cross-process lock: wrong owner cannot release another process lock", async () => {
  const key = `test:cross-process-lock:${randomUUID()}`;

  const acquired = await requestJson(serverA.port, "/test/lock/acquire", {
    key,
    purpose: "test:owner-a",
    leaseMs: 5000,
  });
  assert.equal(acquired.body.acquired, true);

  const wrongRelease = await requestJson(serverB.port, "/test/lock/release", {
    key,
    ownerToken: "not-the-owner",
  });
  assert.equal(wrongRelease.body.released, false);

  const correctRelease = await requestJson(serverA.port, "/test/lock/release", {
    key,
            ownerToken: (acquired.body.handle as { ownerToken: string }).ownerToken,
  });
  assert.equal(correctRelease.body.released, true);
});

test("cross-process lock: expired lock takeover is safe", async () => {
  const key = `test:cross-process-expired:${randomUUID()}`;

  const first = await requestJson(serverA.port, "/test/lock/acquire", {
    key,
    purpose: "test:old-owner",
    leaseMs: 60,
  });
  assert.equal(first.body.acquired, true);

  await sleep(120);

  const second = await requestJson(serverB.port, "/test/lock/acquire", {
    key,
    purpose: "test:new-owner",
    leaseMs: 5000,
  });
  assert.equal(second.body.acquired, true);
  assert.notEqual(
    (second.body.handle as { ownerToken: string }).ownerToken,
    (first.body.handle as { ownerToken: string }).ownerToken,
  );

  const oldRelease = await requestJson(serverA.port, "/test/lock/release", {
    key,
    ownerToken: (first.body.handle as { ownerToken: string }).ownerToken,
  });
  assert.equal(oldRelease.body.released, false);

  const newRelease = await requestJson(serverB.port, "/test/lock/release", {
    key,
    ownerToken: (second.body.handle as { ownerToken: string }).ownerToken,
  });
  assert.equal(newRelease.body.released, true);
});