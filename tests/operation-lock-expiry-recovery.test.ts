import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { getDb } from "../src/lib/db";
import {
  acquireOperationLock,
  releaseOperationLock,
} from "../src/lib/server/operation-lock";

test("operation lock: expired lock can be taken over after cleanup failure", async () => {
  const db = getDb();
  assert.ok(db);
  const key = `cleanup-recovery-${randomUUID()}`;

  const first = await acquireOperationLock(key, "test:recovery", { leaseMs: 1 });
  assert.equal(first.acquired, true);

  // Simulate a failed release by leaving the row in place until it expires.
  await new Promise((resolve) => setTimeout(resolve, 10));

  const second = await acquireOperationLock(key, "test:recovery", {
    leaseMs: 1000,
  });
  assert.equal(second.acquired, true);

  if (second.acquired) {
    await releaseOperationLock(second.handle);
  }
  await db.operationLock.deleteMany({ where: { key } });
});
