import assert from "node:assert/strict";
import { mock } from "node:test";
import { after, before, beforeEach, test } from "node:test";

import { getDb } from "../src/lib/db";
import { createInMemoryRateLimitStore, setRateLimitStore } from "../src/lib/server/rate-limit";
import { SAMPLE_RESUME_TEXT, type TestUser } from "./phase4-helpers";
import { analysisAiFixture } from "./phase4-fixtures";
import {
  installAuthMock,
  installConnectionMock,
  installGeminiMock,
  resetGeminiMock,
  setMockUser,
} from "./phase4-mocks";
import { fileUrl } from "./phase4-helpers";
import { mockModuleExports } from "./phase4-mocks";

let releaseShouldThrow = true;
let operationShouldFail = false;

const actualOperationLock = await import("../src/lib/server/operation-lock");
mock.module(fileUrl("src/lib/server/operation-lock.ts"), {
  exports: {
    ...actualOperationLock,
    releaseOperationLock: async () => {
      if (releaseShouldThrow) throw new Error("secret cleanup failure");
      return true;
    },
  },
} as unknown as Parameters<typeof mock.module>[1]);

mockModuleExports(fileUrl("src/lib/ai/features/analyze-resume.ts"), {
  analyzeResume: async () => {
    if (operationShouldFail) throw new Error("operation failed");
    return analysisAiFixture;
  },
});

const email = `cleanup-analyze-${crypto.randomUUID()}@example.com`;
let user: TestUser;
let resumeId = "";
let analyzePOST: (request: Request) => Promise<Response>;

function postJson(body: unknown): Request {
  return new Request("http://localhost/api/resume/analyze", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

before(async () => {
  installAuthMock();
  installGeminiMock();
  await installConnectionMock();
  analyzePOST = (await import("../src/app/api/resume/analyze/route")).POST;

  const db = getDb();
  assert.ok(db);
  const created = await db.user.create({
    data: { email, name: "Cleanup Analyze", passwordHash: "not-used" },
    select: { id: true, email: true, name: true, createdAt: true },
  });
  user = { ...created, createdAt: created.createdAt.toISOString() };
  const resume = await db.resume.create({
    data: {
      userId: user.id,
      title: "Cleanup Resume",
      content: SAMPLE_RESUME_TEXT,
      fileName: "cleanup.pdf",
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
  if (db) await db.operationLock.deleteMany({});
});

after(async () => {
  setRateLimitStore(null);
  const db = getDb();
  if (db) await db.user.deleteMany({ where: { email } });
});

test("analyze: success with release failure logs safely", async () => {
  releaseShouldThrow = true;
  operationShouldFail = false;
  const logs: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => logs.push(args);
  try {
    const response = await analyzePOST(postJson({ resumeId }));
    assert.equal(response.status, 200);
  } finally {
    console.error = original;
  }
  assert.ok(logs.length > 0);
  assert.equal(JSON.stringify(logs).includes("secret cleanup failure"), false);
});

test("analyze: operation failure propagates original error", async () => {
  releaseShouldThrow = false;
  operationShouldFail = true;
  const response = await analyzePOST(postJson({ resumeId }));
  assert.notEqual(response.status, 200);
});

test("analyze: operation failure with release failure keeps original error", async () => {
  releaseShouldThrow = true;
  operationShouldFail = true;
  const logs: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => logs.push(args);
  let status = 0;
  try {
    const response = await analyzePOST(postJson({ resumeId }));
    status = response.status;
  } finally {
    console.error = original;
  }
  assert.notEqual(status, 200);
  assert.ok(logs.length > 0);
});

test("analyze: success with successful release", async () => {
  releaseShouldThrow = false;
  operationShouldFail = false;
  const logs: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => logs.push(args);
  try {
    const response = await analyzePOST(postJson({ resumeId }));
    assert.equal(response.status, 200);
  } finally {
    console.error = original;
  }
  assert.equal(logs.length, 0);
});
