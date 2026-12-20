import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { after, before, test } from "node:test";

import { getDb } from "../src/lib/db";
import { SAMPLE_RESUME_TEXT } from "./phase4-helpers";
import { JOB_DESCRIPTION } from "./phase4-fixtures";

type JsonRecord = Record<string, unknown>;

type ChildServer = { port: number; child: ReturnType<typeof spawn> };

const PORT_A = 32321;
const PORT_B = 32322;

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
      reject(new Error(`Timed out waiting for ${marker}. stdout=${stdout} stderr=${stderr}`));
    }, timeoutMs);
    const onStdout = (chunk: Buffer) => {
      stdout += chunk.toString();
      if (stdout.includes(marker)) {
        clearTimeout(timer);
        child.stdout?.off("data", onStdout);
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
      "tests/ai-cross-process-server.ts",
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
      email: `ai-cross-${randomUUID()}@example.com`,
      name: "AI Cross User",
      passwordHash: "not-used",
    },
    select: { id: true, email: true, name: true, createdAt: true },
  });
  user = {
    id: row.id,
    email: row.email,
    name: row.name ?? "AI Cross User",
    createdAt: row.createdAt.toISOString(),
  };

  serverA = await startServer(PORT_A);
  serverB = await startServer(PORT_B);
});

after(async () => {
  if (serverA) await stopServer(serverA);
  if (serverB) await stopServer(serverB);

  await db.resumeAnalysis.deleteMany({ where: { userId: user.id } });
  await db.resume.deleteMany({ where: { userId: user.id } });
  await db.jobDescription.deleteMany({ where: { userId: user.id } });
  await db.careerRoadmap.deleteMany({ where: { userId: user.id } });
  await db.operationLock.deleteMany({ where: { key: { contains: user.id } } });
  await db.user.deleteMany({ where: { id: user.id } });
});

test("cross-process AI analyze: one succeeds and one conflicts", async () => {
  const body = {
    resumeText: SAMPLE_RESUME_TEXT,
    targetRole: "Software Engineer",
  };

  const [responseA, responseB] = await Promise.all([
    requestJson(serverA.port, "/api/resume/analyze", body),
    requestJson(serverB.port, "/api/resume/analyze", body),
  ]);

  const statuses = [responseA.status, responseB.status].sort();
  assert.deepEqual(statuses, [200, 409]);

  const conflict = responseA.status === 409 ? responseA : responseB;
  assert.equal((conflict.body.error as { code?: string } | undefined)?.code, "ANALYSIS_IN_PROGRESS");

  await waitForCondition(async () => {
    const count = await db.operationLock.count({
      where: { key: { startsWith: "ai:analyze:" } },
    });
    return count === 0;
  });
});

test("cross-process AI analyze: different identities are not blocked", async () => {
  const responseA = await requestJson(serverA.port, "/api/resume/analyze", {
    resumeText: SAMPLE_RESUME_TEXT,
    targetRole: "Software Engineer",
  });
  const responseB = await requestJson(serverB.port, "/api/resume/analyze", {
    resumeText: SAMPLE_RESUME_TEXT,
    targetRole: "Data Engineer",
  });

  assert.equal(responseA.status, 200);
  assert.equal(responseB.status, 200);
});

test("cross-process AI improve: one succeeds and one conflicts", async () => {
  const body = {
    resumeText: SAMPLE_RESUME_TEXT,
    tone: "impactful",
  };

  const [responseA, responseB] = await Promise.all([
    requestJson(serverA.port, "/api/resume/improve", body),
    requestJson(serverB.port, "/api/resume/improve", body),
  ]);

  const statuses = [responseA.status, responseB.status].sort();
  assert.deepEqual(statuses, [200, 409]);

  const conflict = responseA.status === 409 ? responseA : responseB;
  assert.equal((conflict.body.error as { code?: string } | undefined)?.code, "ANALYSIS_IN_PROGRESS");

  await waitForCondition(async () => {
    const count = await db.operationLock.count({
      where: { key: { startsWith: "ai:improve:" } },
    });
    return count === 0;
  });
});

test("cross-process AI improve: different identities are not blocked", async () => {
  const responseA = await requestJson(serverA.port, "/api/resume/improve", {
    resumeText: SAMPLE_RESUME_TEXT,
    tone: "impactful",
  });
  const responseB = await requestJson(serverB.port, "/api/resume/improve", {
    resumeText: SAMPLE_RESUME_TEXT,
    tone: "concise",
  });

  assert.equal(responseA.status, 200);
  assert.equal(responseB.status, 200);
});

test("cross-process AI match: one succeeds and one conflicts", async () => {
  const body = {
    resumeText: SAMPLE_RESUME_TEXT,
    jobDescription: JOB_DESCRIPTION,
    jobTitle: "Software Engineer",
    company: "Acme",
  };

  const [responseA, responseB] = await Promise.all([
    requestJson(serverA.port, "/api/jobs/match", body),
    requestJson(serverB.port, "/api/jobs/match", body),
  ]);

  const statuses = [responseA.status, responseB.status].sort();
  assert.deepEqual(statuses, [200, 409]);

  const conflict = responseA.status === 409 ? responseA : responseB;
  assert.equal((conflict.body.error as { code?: string } | undefined)?.code, "ANALYSIS_IN_PROGRESS");

  await waitForCondition(async () => {
    const count = await db.operationLock.count({
      where: { key: { startsWith: "ai:match:" } },
    });
    return count === 0;
  });
});

test("cross-process AI match: different identities are not blocked", async () => {
  const responseA = await requestJson(serverA.port, "/api/jobs/match", {
    resumeText: SAMPLE_RESUME_TEXT,
    jobDescription: JOB_DESCRIPTION,
    jobTitle: "Software Engineer",
    company: "Acme",
  });
  const responseB = await requestJson(serverB.port, "/api/jobs/match", {
    resumeText: SAMPLE_RESUME_TEXT,
    jobDescription: JOB_DESCRIPTION,
    jobTitle: "Software Engineer",
    company: "Beta",
  });

  assert.equal(responseA.status, 200);
  assert.equal(responseB.status, 200);
});

test("cross-process AI roadmap: one succeeds and one conflicts", async () => {
  const body = {
    targetRole: "Software Engineer",
    currentLevel: "entry",
    timelineWeeks: 8,
    weeklyHours: 5,
  };

  const [responseA, responseB] = await Promise.all([
    requestJson(serverA.port, "/api/roadmap/generate", body),
    requestJson(serverB.port, "/api/roadmap/generate", body),
  ]);

  const statuses = [responseA.status, responseB.status].sort();
  assert.deepEqual(statuses, [200, 409]);

  const conflict = responseA.status === 409 ? responseA : responseB;
  assert.equal((conflict.body.error as { code?: string } | undefined)?.code, "ANALYSIS_IN_PROGRESS");

  await waitForCondition(async () => {
    const count = await db.operationLock.count({
      where: { key: { startsWith: "ai:roadmap:" } },
    });
    return count === 0;
  });
});

test("cross-process AI roadmap: different identities are not blocked", async () => {
  const responseA = await requestJson(serverA.port, "/api/roadmap/generate", {
    targetRole: "Software Engineer",
    currentLevel: "entry",
    timelineWeeks: 8,
    weeklyHours: 5,
  });
  const responseB = await requestJson(serverB.port, "/api/roadmap/generate", {
    targetRole: "Data Engineer",
    currentLevel: "entry",
    timelineWeeks: 8,
    weeklyHours: 5,
  });

  assert.equal(responseA.status, 200);
  assert.equal(responseB.status, 200);
});

test("cross-process AI analyze: AI failure does not leave partial state", async () => {
  const response = await requestJson(serverA.port, "/api/resume/analyze", {
    resumeText: `FORCE_AI_ERROR ${SAMPLE_RESUME_TEXT}`,
    targetRole: "Software Engineer",
  });

  assert.equal(response.status, 504);

  await waitForCondition(async () => {
    const count = await db.operationLock.count({
      where: { key: { startsWith: "ai:analyze:" } },
    });
    return count === 0;
  });
});
