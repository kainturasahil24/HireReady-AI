import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

function read(relativePath: string): string {
  return readFileSync(path.resolve(relativePath), "utf8");
}

test("audited user-facing files have no stale PDF-only wording", () => {
  const analyzerPage = read("src/app/(dashboard)/dashboard/resume-analyzer/page.tsx");
  assert.equal(analyzerPage.includes("Upload a PDF resume"), false);
  assert.equal(analyzerPage.includes("Upload a PDF or DOCX resume"), true);

  const matcherPage = read("src/app/(dashboard)/dashboard/job-matcher/page.tsx");
  assert.equal(matcherPage.includes("uploaded PDF resumes"), false);

  const mockInterview = read("src/components/features/mock-interview.tsx");
  assert.equal(mockInterview.includes("Uploaded PDF"), false);

  const careerRoadmap = read("src/components/features/career-roadmap.tsx");
  assert.equal(careerRoadmap.includes("Uploaded PDF"), false);

  const schemas = read("src/lib/validations/schemas.ts");
  assert.equal(schemas.includes("Upload a PDF resume first."), false);
  assert.equal(schemas.includes("uploaded PDF resume"), false);
  assert.equal(schemas.includes("uploaded PDF)"), false);
  assert.equal(schemas.includes("Upload a PDF or DOCX resume first."), true);

  const analyzeRoute = read("src/app/api/resume/analyze/route.ts");
  assert.equal(analyzeRoute.includes("Upload the PDF again"), false);

  const matchRoute = read("src/app/api/jobs/match/route.ts");
  assert.equal(matchRoute.includes("Upload the PDF again"), false);
});
