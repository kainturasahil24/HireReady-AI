import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { getDb } from "../src/lib/db";
import { SAMPLE_RESUME_TEXT } from "./phase4-helpers";
import { IMPROVED_FIRST_SENTENCE, RESUME_FIRST_SENTENCE } from "./phase4-fixtures";

type JsonRecord = Record<string, unknown>;

const PORT_A = 32211;
const PORT_B = 32212;

let db: NonNullable<ReturnType<typeof getDb>>;
let user: { id: string; email: string; name: string; createdAt: string };
let resumeId = "";
let analysisId = "";
let serverA: { port: number; child: ReturnType<typeof spawn> };
let serverB: { port: number; child: ReturnType<typeof spawn> };

function waitForOutput(child: ReturnType<typeof spawn>, marker: string, timeoutMs = 30000): Promise<void> {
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

async function startServer(port: number) {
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
        TEST_GEMINI_DELAY_MS: "0",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  await waitForOutput(child, `READY ${port}`);
  return { port, child };
}

async function stopServer(server: { child: ReturnType<typeof spawn> }) {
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

async function requestJson(port: number, path: string, body: unknown) {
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

before(async () => {
  const database = getDb();
  assert.ok(database);
  db = database;

  const row = await db.user.create({
    data: {
      email: `accepted-cross-${randomUUID()}@example.com`,
      name: "Accepted Cross User",
      passwordHash: "not-used",
    },
    select: { id: true, email: true, name: true, createdAt: true },
  });
  user = {
    id: row.id,
    email: row.email,
    name: row.name ?? "Accepted Cross User",
    createdAt: row.createdAt.toISOString(),
  };

  const resume = await db.resume.create({
    data: {
      userId: user.id,
      title: "Accepted Cross Resume",
      content: SAMPLE_RESUME_TEXT,
    },
    select: { id: true },
  });
  resumeId = resume.id;

  const analysis = await db.resumeAnalysis.create({
    data: {
      userId: user.id,
      type: "RESUME_IMPROVEMENT",
      resumeId,
      title: "Accepted Cross Analysis",
      score: null,
      input: {},
      result: {},
    },
    select: { id: true },
  });
  analysisId = analysis.id;

  serverA = await startServer(PORT_A);
  serverB = await startServer(PORT_B);
});

after(async () => {
  await stopServer(serverA);
  await stopServer(serverB);

  await db.acceptedResumeChange.deleteMany({ where: { userId: user.id } });
  await db.resumeAnalysis.deleteMany({ where: { userId: user.id } });
  await db.resume.deleteMany({ where: { userId: user.id } });
  await db.user.deleteMany({ where: { id: user.id } });
});

test("cross-process accepted change: concurrent submissions create one row", async () => {
  const payload = {
    analysisId,
    section: "summary",
    originalText: RESUME_FIRST_SENTENCE,
    improvedText: IMPROVED_FIRST_SENTENCE,
  };

  const [responseA, responseB] = await Promise.all([
    requestJson(serverA.port, "/api/resume/improve/accept", payload),
    requestJson(serverB.port, "/api/resume/improve/accept", payload),
  ]);

  const statuses = [responseA.status, responseB.status].sort();
  assert.deepEqual(statuses, [200, 201]);

  const idA = (responseA.body.data as { id: string }).id;
  const idB = (responseB.body.data as { id: string }).id;
  assert.equal(idA, idB);

  const rows = await db.acceptedResumeChange.findMany({
    where: { userId: user.id, analysisId },
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].identityHash.length, 64);
});