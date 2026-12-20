import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { getDb } from "../src/lib/db";
import {
  OperationLockConfigurationError,
  OperationLockOwnershipLostError,
  acquireOperationLock,
  getAiOperationLockLeaseMs,
  releaseOperationLock,
  withOperationLockFence,
} from "../src/lib/server/operation-lock";
import { saveResumeAnalysis } from "../src/lib/server/results";

let user: { id: string } | null = null;
let resumeId = "";

before(async () => {
  const db = getDb();
  assert.ok(db, "DATABASE_URL must be set for operation lock safety tests");
  const created = await db.user.create({
    data: { email: `phase8-safety-${randomUUID()}@example.com`, name: "Safety User", passwordHash: "not-used" },
    select: { id: true },
  });
  user = created;
  const resume = await db.resume.create({
    data: {
      userId: created.id,
      title: "Safety Resume",
      content: "Safety resume text with enough characters for analysis.",
      fileName: "safety.pdf",
      fileSize: 1000,
      mimeType: "application/pdf",
      pageCount: 1,
    },
    select: { id: true },
  });
  resumeId = resume.id;
});

after(async () => {
  const db = getDb();
  if (db && user) {
    await db.user.deleteMany({ where: { id: user.id } });
  }
});

test("an expired lock can be taken over and the old owner cannot save", async () => {
  const db = getDb();
  assert.ok(db);
  assert.ok(user);

  const key = `safety:${randomUUID()}`;
  const oldHandle = await acquireOperationLock(key, "safety", { leaseMs: 60 });
  assert.equal(oldHandle.acquired, true);
  if (!oldHandle.acquired) throw new Error("old lock was not acquired");

  await new Promise((resolve) => setTimeout(resolve, 120));

  const newHandle = await acquireOperationLock(key, "safety", { leaseMs: 60000 });
  assert.equal(newHandle.acquired, true);
  if (!newHandle.acquired) throw new Error("new lock was not acquired");

  const entry = {
    userId: user.id,
    type: "RESUME_ANALYSIS" as const,
    title: "Safety analysis",
    score: 78,
    resumeId,
    input: { marker: "old" },
    result: { marker: "old" },
  };

  await assert.rejects(
    () => saveResumeAnalysis({ ...entry, input: { marker: "old" }, result: { marker: "old" } }, oldHandle.handle),
    OperationLockOwnershipLostError,
  );

  const saved = await saveResumeAnalysis(
    { ...entry, input: { marker: "new" }, result: { marker: "new" } },
    newHandle.handle,
  );
  assert.equal(saved.saved, true);
  assert.ok(saved.id);

  const stored = await db.resumeAnalysis.findUnique({
    where: { id: saved.id },
    select: { result: true },
  });
  assert.deepEqual(stored?.result, { marker: "new" });

  await releaseOperationLock(newHandle.handle);
});

test("withOperationLockFence rejects when ownership is lost", async () => {
  const db = getDb();
  assert.ok(db);

  const key = `fence:${randomUUID()}`;
  const first = await acquireOperationLock(key, "fence", { leaseMs: 60 });
  assert.equal(first.acquired, true);
  if (!first.acquired) throw new Error("first lock was not acquired");

  await new Promise((resolve) => setTimeout(resolve, 120));

  const second = await acquireOperationLock(key, "fence", { leaseMs: 60000 });
  assert.equal(second.acquired, true);
  if (!second.acquired) throw new Error("second lock was not acquired");

  await assert.rejects(
    () =>
      withOperationLockFence(first.handle, async () => {
        return "should not run";
      }),
    OperationLockOwnershipLostError,
  );

  await releaseOperationLock(second.handle);
});

test("unsupported AI timeout configurations are rejected", () => {
  const originalGemini = process.env.GEMINI_TIMEOUT_MS;
  const originalLease = process.env.OPERATION_LOCK_LEASE_MS;

  try {
    process.env.GEMINI_TIMEOUT_MS = "300000";
    assert.throws(() => getAiOperationLockLeaseMs(), OperationLockConfigurationError);

    delete process.env.GEMINI_TIMEOUT_MS;
    delete process.env.OPERATION_LOCK_LEASE_MS;
    assert.equal(getAiOperationLockLeaseMs(), 90000);

    process.env.GEMINI_TIMEOUT_MS = "120000";
    assert.equal(getAiOperationLockLeaseMs(), 150000);
  } finally {
    if (originalGemini === undefined) delete process.env.GEMINI_TIMEOUT_MS;
    else process.env.GEMINI_TIMEOUT_MS = originalGemini;
    if (originalLease === undefined) delete process.env.OPERATION_LOCK_LEASE_MS;
    else process.env.OPERATION_LOCK_LEASE_MS = originalLease;
  }
});