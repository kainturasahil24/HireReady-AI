import assert from "node:assert/strict";
import { mock } from "node:test";
import { after, before, beforeEach, test } from "node:test";

import { getDb } from "../src/lib/db";
import { createInMemoryRateLimitStore, setRateLimitStore } from "../src/lib/server/rate-limit";
import { SAMPLE_RESUME_TEXT, type TestUser } from "./phase4-helpers";
import {
  improvementAiFixture,
  roadmapAiFixture,
  interviewStartAiFixture,
  interviewAnswerAiFixture,
  interviewFinalAiFixture,
} from "./phase4-fixtures";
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

mockModuleExports(fileUrl("src/lib/ai/features/improve-resume.ts"), {
  improveResume: async () => {
    if (operationShouldFail) throw new Error("operation failed");
    return improvementAiFixture;
  },
  regenerateImprovement: async () => improvementAiFixture,
});

mockModuleExports(fileUrl("src/lib/ai/features/match-job.ts"), {
  matchJob: async () => {
    if (operationShouldFail) throw new Error("operation failed");
    return {
      matchPercentage: 82,
      summary: "Strong fit.",
      requiredSkills: ["JavaScript"],
      preferredSkills: ["Docker"],
      matchedSkills: ["JavaScript"],
      missingSkills: [{ name: "Docker" }],
      relevantExperience: [],
      relevantProjects: [],
      recommendations: [],
    };
  },
});

mockModuleExports(fileUrl("src/lib/ai/features/roadmap.ts"), {
  buildRoadmap: async () => {
    if (operationShouldFail) throw new Error("operation failed");
    return roadmapAiFixture;
  },
});

mockModuleExports(fileUrl("src/lib/ai/features/interview.ts"), {
  startInterview: async () => {
    if (operationShouldFail) throw new Error("operation failed");
    return interviewStartAiFixture;
  },
  answerInterviewQuestion: async () => {
    if (operationShouldFail) throw new Error("operation failed");
    return interviewAnswerAiFixture;
  },
  finishInterview: async () => {
    if (operationShouldFail) throw new Error("operation failed");
    return interviewFinalAiFixture;
  },
});

const email = `cleanup-routes-${crypto.randomUUID()}@example.com`;
let user: TestUser;
let resumeId = "";
let improvePOST: (request: Request) => Promise<Response>;
let jobMatchPOST: (request: Request) => Promise<Response>;
let roadmapPOST: (request: Request) => Promise<Response>;
let interviewStartPOST: (request: Request) => Promise<Response>;
let interviewAnswerPOST: (request: Request) => Promise<Response>;
let interviewFinishPOST: (request: Request) => Promise<Response>;

function postJson(path: string, body: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

before(async () => {
  installAuthMock();
  installGeminiMock();
  await installConnectionMock();

  improvePOST = (await import("../src/app/api/resume/improve/route")).POST;
  jobMatchPOST = (await import("../src/app/api/jobs/match/route")).POST;
  roadmapPOST = (await import("../src/app/api/roadmap/generate/route")).POST;
  interviewStartPOST = (await import("../src/app/api/interview/start/route")).POST;
  interviewAnswerPOST = (await import("../src/app/api/interview/answer/route")).POST;
  interviewFinishPOST = (await import("../src/app/api/interview/finish/route")).POST;

  const db = getDb();
  assert.ok(db);
  const created = await db.user.create({
    data: { email, name: "Cleanup Routes", passwordHash: "not-used" },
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

function runScenario(
  name: string,
  invoke: () => Promise<Response>,
): void {
  test(`${name}: success with release failure logs safely`, async () => {
    releaseShouldThrow = true;
    operationShouldFail = false;
    const logs: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => logs.push(args);
    try {
      const response = await invoke();
      assert.equal(response.status, 200);
    } finally {
      console.error = original;
    }
    assert.ok(logs.length > 0);
    assert.equal(JSON.stringify(logs).includes("secret cleanup failure"), false);
  });

  test(`${name}: operation failure propagates`, async () => {
    releaseShouldThrow = false;
    operationShouldFail = true;
    const response = await invoke();
    assert.notEqual(response.status, 200);
  });

  test(`${name}: operation failure with release failure keeps original error`, async () => {
    releaseShouldThrow = true;
    operationShouldFail = true;
    const logs: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => logs.push(args);
    let status = 0;
    try {
      const response = await invoke();
      status = response.status;
    } finally {
      console.error = original;
    }
    assert.notEqual(status, 200);
    assert.ok(logs.length > 0);
  });

  test(`${name}: success with successful release`, async () => {
    releaseShouldThrow = false;
    operationShouldFail = false;
    const logs: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => logs.push(args);
    try {
      const response = await invoke();
      assert.equal(response.status, 200);
    } finally {
      console.error = original;
    }
    assert.equal(logs.length, 0);
  });
}

runScenario("improve", () =>
  improvePOST(postJson("/api/resume/improve", {
    resumeText: SAMPLE_RESUME_TEXT,
    tone: "impactful",
  })),
);

runScenario("jobs-match", () =>
  jobMatchPOST(postJson("/api/jobs/match", {
    resumeId,
    jobDescription: "We need a software engineer with JavaScript, TypeScript, React, Node and PostgreSQL experience for this role.",
    jobTitle: "Software Engineer",
    company: "Example Co",
  })),
);

runScenario("roadmap", () =>
  roadmapPOST(postJson("/api/roadmap/generate", {
    targetRole: "Software Engineer",
    currentLevel: "entry",
    timelineWeeks: 4,
    weeklyHours: 5,
  })),
);

runScenario("interview-start", () =>
  interviewStartPOST(postJson("/api/interview/start", {
    resumeText: SAMPLE_RESUME_TEXT,
    role: "Software Engineer",
    interviewType: "technical",
    difficulty: "medium",
    questionCount: 3,
  })),
);

test("interview-answer: success with release failure logs safely", async () => {
  // Create a session first.
  releaseShouldThrow = false;
  operationShouldFail = false;
  const startResponse = await interviewStartPOST(postJson("/api/interview/start", {
    resumeText: SAMPLE_RESUME_TEXT,
    role: "Software Engineer",
    interviewType: "technical",
    difficulty: "medium",
    questionCount: 3,
  }));
  assert.equal(startResponse.status, 200);
  const startBody = await startResponse.json() as { data: { sessionId: string } };
  const sessionId = startBody.data.sessionId;

  releaseShouldThrow = true;
  operationShouldFail = false;

  const logs: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => logs.push(args);
  try {
    const response = await interviewAnswerPOST(postJson("/api/interview/answer", {
      sessionId,
      answer: "I built a web app.",
    }));
    assert.equal(response.status, 200);
  } finally {
    console.error = original;
  }
  assert.ok(logs.length > 0);
  assert.equal(JSON.stringify(logs).includes("secret cleanup failure"), false);
});

test("interview-finish: success with release failure logs safely", async () => {
  releaseShouldThrow = false;
  operationShouldFail = false;
  const startResponse = await interviewStartPOST(postJson("/api/interview/start", {
    resumeText: SAMPLE_RESUME_TEXT,
    role: "Software Engineer",
    interviewType: "technical",
    difficulty: "medium",
    questionCount: 3,
  }));
  assert.equal(startResponse.status, 200);
  const startBody = await startResponse.json() as { data: { sessionId: string } };
  const sessionId = startBody.data.sessionId;

  const answerResponse = await interviewAnswerPOST(postJson("/api/interview/answer", {
    sessionId,
    answer: "I built a web app.",
  }));
  assert.equal(answerResponse.status, 200);

  releaseShouldThrow = true;
  operationShouldFail = false;
  const logs: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => logs.push(args);
  try {
    const response = await interviewFinishPOST(postJson("/api/interview/finish", {
      sessionId,
    }));
    assert.equal(response.status, 200);
  } finally {
    console.error = original;
  }
  assert.ok(logs.length > 0);
  assert.equal(JSON.stringify(logs).includes("secret cleanup failure"), false);
});
