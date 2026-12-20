import assert from "node:assert/strict";
import { test } from "node:test";

import { safeErrorMetadata } from "../src/lib/server/safe-log";

test("safe error metadata excludes messages and stacks", () => {
  const error = new Error("secret token password resume content");
  (error as { code?: string; status?: number }).code = "LOCK_UNAVAILABLE";
  (error as { status?: number }).status = 503;

  const metadata = safeErrorMetadata(error);

  assert.deepEqual(metadata, {
    name: "Error",
    code: "LOCK_UNAVAILABLE",
    status: 503,
  });
  assert.equal(JSON.stringify(metadata).includes("secret"), false);
  assert.equal(JSON.stringify(metadata).includes("password"), false);
});
