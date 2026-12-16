import { test } from "node:test";
import assert from "node:assert/strict";
import { resumeImproveSchema, acceptImprovementSchema } from "../src/lib/validations/schemas";

test("valid resume improve payload", () => {
  const result = resumeImproveSchema.safeParse({
    resumeId: "resume-1",
    targetRole: "Data Analyst",
    jobDescription: "x".repeat(80),
    tone: "impactful",
  });
  assert.equal(result.success, true);
});

test("invalid resume improve payload: root string", () => {
  const result = resumeImproveSchema.safeParse("not an object" as unknown);
  assert.equal(result.success, false);
  if (!result.success) {
    assert.ok(result.error.issues.some((i) => i.code === "invalid_type"));
  }
});

test("valid resume improve payload with regenerate", () => {
  const result = resumeImproveSchema.safeParse({
    resumeId: "resume-1",
    tone: "impactful",
    regenerate: {
      section: "summary",
      original: "old text",
      previous: "previous text",
    },
  });
  assert.equal(result.success, true);
});

test("invalid resume improve payload: regenerate string", () => {
  const result = resumeImproveSchema.safeParse({
    resumeId: "resume-1",
    tone: "impactful",
    regenerate: "not an object",
  });
  assert.equal(result.success, false);
  if (!result.success) {
    assert.ok(result.error.issues.some((i) => i.path.join(".") === "regenerate"));
  }
});

test("invalid resume improve payload: missing resume", () => {
  const result = resumeImproveSchema.safeParse({ tone: "impactful" });
  assert.equal(result.success, false);
});

test("valid accept improvement payload", () => {
  const result = acceptImprovementSchema.safeParse({
    analysisId: "analysis-1",
    section: "summary",
    originalText: "old text",
    improvedText: "new text",
  });
  assert.equal(result.success, true);
});

test("invalid accept improvement payload: root string", () => {
  const result = acceptImprovementSchema.safeParse("not an object" as unknown);
  assert.equal(result.success, false);
});