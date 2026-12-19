import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

import { AiError } from "../src/lib/ai/errors";
import { getDb } from "../src/lib/db";
import { resumeSourceFormat } from "../src/lib/server/resumes";
import {
  createInMemoryRateLimitStore,
  setRateLimitStore,
} from "../src/lib/server/rate-limit";
import {
  SAMPLE_RESUME_TEXT,
  type TestUser,
} from "./phase4-helpers";
import {
  JOB_DESCRIPTION,
  IMPROVED_FIRST_SENTENCE,
  RESUME_FIRST_SENTENCE,
  analysisAiFixture,
  improvementAiFixture,
  jobMatchAiFixture,
} from "./phase4-fixtures";
import {
  getGeminiCallCount,
  getGeminiCalls,
  installAuthMock,
  installGeminiMock,
  queueGeminiResponses,
  resetGeminiMock,
  setMockUser,
} from "./phase4-mocks";

const email = `phase4-ai-${randomUUID()}@example.com`;
let user: TestUser;
let resumeId = "";

let analyzePOST: typeof import("../src/app/api/resume/analyze/route").POST;
let improvePOST: typeof import("../src/app/api/resume/improve/route").POST;
let acceptPOST: typeof import("../src/app/api/resume/improve/accept/route").POST;
let jobMatchPOST: typeof import("../src/app/api/jobs/match/route").POST;

const envKeys = [
  "RATE_LIMIT_AI_HEAVY_USER_MAX",
  "RATE_LIMIT_AI_HEAVY_IP_MAX",
  "RATE_LIMIT_AI_HEAVY_USER_WINDOW_SECONDS",
  "RATE_LIMIT_AI_HEAVY_IP_WINDOW_SECONDS",
  "RATE_LIMIT_WRITE_USER_MAX",
  "RATE_LIMIT_WRITE_IP_MAX",
  "RATE_LIMIT_WRITE_USER_WINDOW_SECONDS",
  "RATE_LIMIT_WRITE_IP_WINDOW_SECONDS",
] as const;
const savedEnv = new Map<string, string | undefined>();

function postJson(path: string, body: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function assertNoEnvSecrets(text: string): void {
  for (const key of ["GEMINI_API_KEY", "AUTH_SECRET"] as const) {
    const value = process.env[key];
    if (value && value.length >= 8) {
      assert.equal(text.includes(value), false, `${key} must not leak`);
    }
  }
  assert.equal(/AIza[0-9A-Za-z_-]{10,}/.test(text), false);
  assert.equal(text.includes("stack"), false);
}

function assertNoPromptOrResume(text: string): void {
  assertNoEnvSecrets(text);
  assert.equal(
    text.includes("Jane Doe is a software engineer with experience building"),
    false,
    "the raw prompt or resume must not leak",
  );
  assert.equal(text.includes("return only JSON"), false);
}

async function expectAiError(
  response: Response,
  status: number,
  code: string,
): Promise<void> {
  assert.equal(response.status, status);
  const body = (await response.json()) as {
    error: { code: string; message: string };
  };
  assert.equal(body.error.code, code);
  assert.ok(body.error.message.length > 0);
  assertNoPromptOrResume(JSON.stringify(body));
}

before(async () => {
  for (const key of envKeys) savedEnv.set(key, process.env[key]);

  installAuthMock();
  installGeminiMock();

  analyzePOST = (await import("../src/app/api/resume/analyze/route")).POST;
  improvePOST = (await import("../src/app/api/resume/improve/route")).POST;
  acceptPOST = (await import("../src/app/api/resume/improve/accept/route")).POST;
  jobMatchPOST = (await import("../src/app/api/jobs/match/route")).POST;

  const db = getDb();
  assert.ok(db, "DATABASE_URL must be set for AI workflow tests");
  const row = await db.user.create({
    data: {
      email,
      name: "AI Workflow Test",
      passwordHash: "not-used",
    },
    select: { id: true, email: true, name: true, createdAt: true },
  });
  user = { ...row, createdAt: row.createdAt.toISOString() };

  const resume = await db.resume.create({
    data: {
      userId: user.id,
      title: "AI Test Resume",
      content: SAMPLE_RESUME_TEXT,
      fileName: "ai-test-resume.pdf",
      fileSize: 1000,
      mimeType: "application/pdf",
      pageCount: 1,
    },
    select: { id: true },
  });
  resumeId = resume.id;
});

beforeEach(() => {
  setMockUser(user);
  resetGeminiMock();
  setRateLimitStore(createInMemoryRateLimitStore());
  for (const key of envKeys) {
    process.env[key] = key.includes("WINDOW") ? "3600" : "1000";
  }
});

after(async () => {
  setRateLimitStore(null);
  for (const [key, value] of savedEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const db = getDb();
  if (db) {
    await db.user.deleteMany({ where: { email } });
  }
});

test("resume analysis succeeds and stores the validated result", async () => {
  queueGeminiResponses([analysisAiFixture]);
  const response = await analyzePOST(
    postJson("/api/resume/analyze", {
      resumeId,
      targetRole: "Software Engineer",
    }),
  );
  assert.equal(response.status, 200);
  const text = await response.text();
  assertNoEnvSecrets(text);
  const body = JSON.parse(text) as {
    data: {
      id: string | null;
      saved: boolean;
      result: { overallScore: number; atsScore: number; summary: string };
    };
  };
  assert.equal(body.data.saved, true);
  assert.ok(body.data.id);
  assert.equal(body.data.result.overallScore, 78);
  assert.equal(typeof body.data.result.atsScore, "number");

  assert.equal(getGeminiCallCount(), 1);
  assert.equal(
    getGeminiCalls()[0].prompt.includes("Jane Doe"),
    true,
    "the AI should receive the owned resume text",
  );

  const db = getDb();
  assert.ok(db);
  const stored = await db.resumeAnalysis.findUnique({
    where: { id: body.data.id },
    select: { userId: true, type: true, resumeId: true, input: true },
  });
  assert.ok(stored);
  assert.equal(stored.userId, user.id);
  assert.equal(stored.type, "RESUME_ANALYSIS");
  assert.equal(stored.resumeId, resumeId);
  assert.equal((stored.input as { source?: string }).source, "pdf");
  const inputText = JSON.stringify(stored.input);
  assert.equal(inputText.includes("Jane Doe is a software engineer with experience building"), false);
  assertNoEnvSecrets(inputText);
});

test("resume improvement succeeds, applies guards and saves the result", async () => {
  queueGeminiResponses([improvementAiFixture]);
  const response = await improvePOST(
    postJson("/api/resume/improve", {
      resumeId,
      tone: "impactful",
      targetRole: "Software Engineer",
    }),
  );
  assert.equal(response.status, 200);
  const text = await response.text();
  assertNoEnvSecrets(text);
  const body = JSON.parse(text) as {
    data: {
      id: string | null;
      saved: boolean;
      result: { suggestions: { original: string; improved: string }[] };
    };
  };
  assert.equal(body.data.saved, true);
  assert.ok(body.data.id);
  assert.equal(body.data.result.suggestions.length, 1);
  assert.equal(body.data.result.suggestions[0].original, RESUME_FIRST_SENTENCE);
  assert.equal(body.data.result.suggestions[0].improved, IMPROVED_FIRST_SENTENCE);

  const db = getDb();
  assert.ok(db);
  const stored = await db.resumeAnalysis.findUnique({
    where: { id: body.data.id },
    select: { userId: true, type: true, resumeId: true, input: true },
  });
  assert.equal(stored?.userId, user.id);
  assert.equal(stored?.type, "RESUME_IMPROVEMENT");
  assert.equal(stored?.resumeId, resumeId);
  assert.equal((stored?.input as { source?: string }).source, "pdf");
  assert.equal(
    JSON.stringify(stored?.input).includes("Jane Doe is a software engineer with experience building"),
    false,
  );
});

test("accept improvement saves the accepted change and never edits the resume row", async () => {
  const db = getDb();
  assert.ok(db);
  const analysis = await db.resumeAnalysis.create({
    data: {
      userId: user.id,
      type: "RESUME_IMPROVEMENT",
      resumeId,
      title: "Resume improvement",
      score: null,
      input: {},
      result: improvementAiFixture,
    },
    select: { id: true },
  });

  const payload = {
    analysisId: analysis.id,
    section: "summary",
    originalText: RESUME_FIRST_SENTENCE,
    improvedText: IMPROVED_FIRST_SENTENCE,
  };
  const first = await acceptPOST(
    postJson("/api/resume/improve/accept", payload),
  );
  assert.equal(first.status, 201);
  const firstText = await first.text();
  assertNoEnvSecrets(firstText);
  const firstBody = JSON.parse(firstText) as {
    data: { id: string; accepted: boolean; updatedExisting: boolean };
  };
  assert.equal(firstBody.data.accepted, true);
  assert.equal(firstBody.data.updatedExisting, false);

  const second = await acceptPOST(
    postJson("/api/resume/improve/accept", payload),
  );
  assert.equal(second.status, 200);
  const secondBody = (await second.json()) as {
    data: { id: string; accepted: boolean; updatedExisting: boolean };
  };
  assert.equal(secondBody.data.accepted, true);
  assert.equal(secondBody.data.updatedExisting, true);
  assert.equal(secondBody.data.id, firstBody.data.id);

  const acceptedRows = await db.acceptedResumeChange.findMany({
    where: { userId: user.id, analysisId: analysis.id },
  });
  assert.equal(acceptedRows.length, 1);
  assert.equal(acceptedRows[0].resumeId, resumeId);
  assert.equal(acceptedRows[0].originalText, RESUME_FIRST_SENTENCE);
  assert.equal(acceptedRows[0].improvedText, IMPROVED_FIRST_SENTENCE);
  assert.equal(acceptedRows[0].section, "summary");

  const resume = await db.resume.findUnique({
    where: { id: resumeId },
    select: { content: true },
  });
  assert.equal(resume?.content, SAMPLE_RESUME_TEXT, "the original resume must not change");
});

test("job matching succeeds and stores the server-computed match", async () => {
  queueGeminiResponses([jobMatchAiFixture]);
  const response = await jobMatchPOST(
    postJson("/api/jobs/match", {
      resumeId,
      jobDescription: JOB_DESCRIPTION,
      jobTitle: "Software Engineer",
      company: "Example Co",
    }),
  );
  assert.equal(response.status, 200);
  const text = await response.text();
  assertNoEnvSecrets(text);
  const body = JSON.parse(text) as {
    data: {
      id: string | null;
      saved: boolean;
      result: {
        matchPercentage: number;
        matchedSkills: { name: string }[];
        requiredSkills: string[];
      };
    };
  };
  assert.equal(body.data.saved, true);
  assert.ok(body.data.id);
  assert.ok(body.data.result.matchPercentage >= 0 && body.data.result.matchPercentage <= 100);
  assert.equal(
    body.data.result.matchedSkills.some((skill) => skill.name === "JavaScript"),
    true,
  );
  assert.equal(body.data.result.requiredSkills.includes("PostgreSQL"), true);

  const db = getDb();
  assert.ok(db);
  const stored = await db.resumeAnalysis.findUnique({
    where: { id: body.data.id },
    select: { userId: true, type: true, resumeId: true, jobDescriptionId: true, input: true },
  });
  assert.equal(stored?.userId, user.id);
  assert.equal(stored?.type, "JOB_MATCH");
  assert.equal(stored?.resumeId, resumeId);
  assert.equal((stored?.input as { source?: string }).source, "pdf");
  assert.ok(stored?.jobDescriptionId);
  const jd = await db.jobDescription.findUnique({
    where: { id: stored.jobDescriptionId },
    select: { userId: true, content: true },
  });
  assert.equal(jd?.userId, user.id);
  assert.equal(jd?.content, JOB_DESCRIPTION);
});

test("DOCX resumes store docx source metadata for analyze, match and improve", async () => {
  const db = getDb();
  assert.ok(db);
  const docxResume = await db.resume.create({
    data: {
      userId: user.id,
      title: "DOCX Resume",
      content: SAMPLE_RESUME_TEXT,
      fileName: "jane-resume.docx",
      fileSize: 1200,
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      pageCount: 0,
    },
    select: { id: true },
  });

  // Analyze.
  queueGeminiResponses([analysisAiFixture]);
  const analyzeResponse = await analyzePOST(
    postJson("/api/resume/analyze", {
      resumeId: docxResume.id,
      targetRole: "Software Engineer",
    }),
  );
  assert.equal(analyzeResponse.status, 200);
  const analyzeBody = (await analyzeResponse.json()) as { data: { id: string } };
  // Match.
  queueGeminiResponses([jobMatchAiFixture]);
  const matchResponse = await jobMatchPOST(
    postJson("/api/jobs/match", {
      resumeId: docxResume.id,
      jobDescription: JOB_DESCRIPTION,
    }),
  );
  assert.equal(matchResponse.status, 200);
  const matchBody = (await matchResponse.json()) as { data: { id: string } };
  // Improve.
  queueGeminiResponses([improvementAiFixture]);
  const improveResponse = await improvePOST(
    postJson("/api/resume/improve", {
      resumeId: docxResume.id,
      tone: "impactful",
    }),
  );
  assert.equal(improveResponse.status, 200);
  const improveBody = (await improveResponse.json()) as { data: { id: string } };

  for (const id of [analyzeBody.data.id, matchBody.data.id, improveBody.data.id]) {
    const row: { input: unknown } | null = await db.resumeAnalysis.findUnique({
      where: { id },
      select: { input: true },
    });
    assert.equal((row?.input as { source?: string }).source, "docx");
  }
});

test("historical resumes without a MIME type keep compatible pdf metadata", async () => {
  assert.equal(resumeSourceFormat({ mimeType: null, fileName: "old.pdf" }), "pdf");
  assert.equal(resumeSourceFormat({ mimeType: null, fileName: null }), "pdf");
  assert.equal(resumeSourceFormat({ mimeType: null, fileName: "old.docx" }), "docx");
  assert.equal(resumeSourceFormat({ mimeType: "application/pdf", fileName: "x.pdf" }), "pdf");

  const db = getDb();
  assert.ok(db);
  const historical = await db.resume.create({
    data: {
      userId: user.id,
      title: "Historical Resume",
      content: SAMPLE_RESUME_TEXT,
      fileName: "historical.pdf",
      fileSize: 900,
      mimeType: null,
      pageCount: 1,
    },
    select: { id: true },
  });
  queueGeminiResponses([analysisAiFixture]);
  const response = await analyzePOST(
    postJson("/api/resume/analyze", { resumeId: historical.id }),
  );
  assert.equal(response.status, 200);
  const body = (await response.json()) as { data: { id: string; saved: boolean } };
  assert.equal(body.data.saved, true);
  const stored = await db.resumeAnalysis.findUnique({
    where: { id: body.data.id },
    select: { input: true },
  });
  assert.equal((stored?.input as { source?: string }).source, "pdf");
});

test("AI invalid output, timeout, provider failure, rate limit and missing config return safe errors", async () => {
  const cases: {
    name: string;
    route: "analyze" | "improve" | "match";
    error: AiError;
    status: number;
    code: string;
  }[] = [
    {
      name: "invalid output",
      route: "analyze",
      error: new AiError("AI_INVALID_OUTPUT", "The AI response did not match the expected format. Try again."),
      status: 502,
      code: "AI_INVALID_OUTPUT",
    },
    {
      name: "timeout",
      route: "improve",
      error: new AiError("AI_TIMEOUT", "The AI service took too long to respond. Try again shortly."),
      status: 504,
      code: "AI_TIMEOUT",
    },
    {
      name: "provider failure",
      route: "match",
      error: new AiError("AI_UPSTREAM_ERROR", "The AI service could not complete the request. Try again shortly."),
      status: 502,
      code: "AI_UPSTREAM_ERROR",
    },
    {
      name: "provider rate limit",
      route: "analyze",
      error: new AiError("AI_RATE_LIMITED", "The AI service is busy. Wait a moment and try again."),
      status: 429,
      code: "AI_RATE_LIMITED",
    },
    {
      name: "missing config",
      route: "analyze",
      error: new AiError("AI_NOT_CONFIGURED", "AI is not configured. Add GEMINI_API_KEY and restart the server."),
      status: 503,
      code: "AI_NOT_CONFIGURED",
    },
  ];

  for (const item of cases) {
    resetGeminiMock();
    queueGeminiResponses([item.error]);
    const logs: string[] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      logs.push(args.map((arg) => String(arg)).join(" "));
    };
    try {
      let response: Response;
      if (item.route === "analyze") {
        response = await analyzePOST(
          postJson("/api/resume/analyze", {
            resumeText: SAMPLE_RESUME_TEXT,
            targetRole: "Software Engineer",
          }),
        );
      } else if (item.route === "improve") {
        response = await improvePOST(
          postJson("/api/resume/improve", {
            resumeText: SAMPLE_RESUME_TEXT,
            tone: "impactful",
          }),
        );
      } else {
        response = await jobMatchPOST(
          postJson("/api/jobs/match", {
            resumeText: SAMPLE_RESUME_TEXT,
            jobDescription: JOB_DESCRIPTION,
          }),
        );
      }
      await expectAiError(response, item.status, item.code);
      assert.equal(getGeminiCallCount(), 1, item.name);
      const logText = logs.join(" ");
      assertNoPromptOrResume(logText);
    } finally {
      console.error = originalError;
    }
  }
});

test("AI rate limits return 429 with Retry-After before calling Gemini", async () => {
  process.env.RATE_LIMIT_AI_HEAVY_USER_MAX = "2";
  process.env.RATE_LIMIT_AI_HEAVY_IP_MAX = "100";
  process.env.RATE_LIMIT_AI_HEAVY_USER_WINDOW_SECONDS = "60";
  process.env.RATE_LIMIT_AI_HEAVY_IP_WINDOW_SECONDS = "60";

  queueGeminiResponses([analysisAiFixture, analysisAiFixture]);
  for (let index = 0; index < 2; index += 1) {
    const response = await analyzePOST(
      postJson("/api/resume/analyze", {
        resumeText: SAMPLE_RESUME_TEXT,
        targetRole: "Software Engineer",
      }),
    );
    assert.equal(response.status, 200);
  }
  assert.equal(getGeminiCallCount(), 2);

  const third = await analyzePOST(
    postJson("/api/resume/analyze", {
      resumeText: SAMPLE_RESUME_TEXT,
      targetRole: "Software Engineer",
    }),
  );
  assert.equal(third.status, 429);
  assert.ok(Number(third.headers.get("Retry-After")) > 0);
  const body = (await third.json()) as { error: { code: string } };
  assert.equal(body.error.code, "RATE_LIMITED");
  assert.equal(getGeminiCallCount(), 2, "Gemini must not be called after the limit");
});
