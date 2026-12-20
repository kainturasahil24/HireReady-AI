import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

import { PrismaPg } from "@prisma/adapter-pg";

import { getDb } from "../src/lib/db";
import { getDatabaseUrl } from "../src/lib/env";
import {
  buildAcceptedChangeIdentityHash,
  saveAcceptedChange,
} from "../src/lib/server/improvements";
import { PrismaClient } from "../src/generated/prisma/client";
import {
  createInMemoryRateLimitStore,
  setRateLimitStore,
} from "../src/lib/server/rate-limit";
import { SAMPLE_RESUME_TEXT, type TestUser } from "./phase4-helpers";
import {
  IMPROVED_FIRST_SENTENCE,
  RESUME_FIRST_SENTENCE,
} from "./phase4-fixtures";
import {
  installAuthMock,
  setMockUser,
} from "./phase4-mocks";

const SECOND_ORIGINAL_TEXT =
  "She led a team project and improved page speed by forty percent while writing clear tests and documentation for every release.";

let db: NonNullable<ReturnType<typeof getDb>>;
let user: TestUser;
let resumeId = "";
let analysisId = "";
let acceptPOST: typeof import("../src/app/api/resume/improve/accept/route").POST;

before(async () => {
  installAuthMock();

  acceptPOST = (await import("../src/app/api/resume/improve/accept/route")).POST;

  const database = getDb();
  assert.ok(database);
  db = database;

  const row = await db.user.create({
    data: {
      email: `accepted-change-${randomUUID()}@example.com`,
      name: "Accepted Change User",
      passwordHash: "not-used",
    },
    select: { id: true, email: true, name: true, createdAt: true },
  });
  user = { ...row, createdAt: row.createdAt.toISOString() };

  const resume = await db.resume.create({
    data: {
      userId: user.id,
      title: "Accepted Change Resume",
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
      title: "Accepted Change Analysis",
      score: null,
      input: {},
      result: {},
    },
    select: { id: true },
  });
  analysisId = analysis.id;
});

beforeEach(() => {
  setMockUser(user);
  setRateLimitStore(createInMemoryRateLimitStore());
});

after(async () => {
  setRateLimitStore(null);
  await db.acceptedResumeChange.deleteMany({ where: { userId: user.id } });
  await db.resumeAnalysis.deleteMany({ where: { userId: user.id } });
  await db.resume.deleteMany({ where: { userId: user.id } });
  await db.user.deleteMany({ where: { id: user.id } });
});

function postJson(body: unknown): Request {
  return new Request("http://localhost/api/resume/improve/accept", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("accepted change: sequential identical submission updates the existing row", async () => {
  const payload = {
    analysisId,
    section: "summary",
    originalText: RESUME_FIRST_SENTENCE,
    improvedText: IMPROVED_FIRST_SENTENCE,
  };

  const first = await acceptPOST(postJson(payload));
  assert.equal(first.status, 201);
  const firstBody = (await first.json()) as {
    data: { id: string; accepted: boolean; updatedExisting: boolean };
  };
  assert.equal(firstBody.data.accepted, true);
  assert.equal(firstBody.data.updatedExisting, false);

  const second = await acceptPOST(
    postJson({ ...payload, improvedText: "Edited improvement." }),
  );
  assert.equal(second.status, 200);
  const secondBody = (await second.json()) as {
    data: { id: string; accepted: boolean; updatedExisting: boolean };
  };
  assert.equal(secondBody.data.accepted, true);
  assert.equal(secondBody.data.updatedExisting, true);
  assert.equal(secondBody.data.id, firstBody.data.id);

  const rows = await db.acceptedResumeChange.findMany({
    where: { userId: user.id, analysisId },
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].improvedText, "Edited improvement.");
});

test("accepted change: concurrent identical submissions create one row", async () => {
  const payload = {
    analysisId,
    section: "experience",
    originalText: SECOND_ORIGINAL_TEXT,
    improvedText: "Improved leadership sentence.",
  };

  const [first, second] = await Promise.all([
    acceptPOST(postJson(payload)),
    acceptPOST(postJson(payload)),
  ]);

  const statuses = [first.status, second.status].sort();
  assert.deepEqual(statuses, [200, 201]);

  const firstBody = (await first.json()) as {
    data: { id: string };
  };
  const secondBody = (await second.json()) as {
    data: { id: string };
  };
  assert.equal(firstBody.data.id, secondBody.data.id);

  const rows = await db.acceptedResumeChange.findMany({
    where: {
      userId: user.id,
      analysisId,
      section: "experience",
    },
  });
  assert.equal(rows.length, 1);
});

test("accepted change: two independent Prisma clients cannot insert the same identity", async () => {
  const connectionString = getDatabaseUrl();
  assert.ok(connectionString);

  const clientA = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });
  const clientB = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });

  const identityHash = buildAcceptedChangeIdentityHash({
    userId: user.id,
    resumeId,
    analysisId,
    section: "project",
    originalText: RESUME_FIRST_SENTENCE,
  });

  const data = {
    userId: user.id,
    resumeId,
    analysisId,
    section: "project",
    originalText: RESUME_FIRST_SENTENCE,
    improvedText: "Improved project sentence.",
    identityHash,
  };

  try {
    const results = await Promise.allSettled([
      clientA.acceptedResumeChange.create({ data }),
      clientB.acceptedResumeChange.create({ data }),
    ]);

    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");

    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);

    const reason = (rejected[0] as PromiseRejectedResult).reason as {
      code?: string;
    };
    assert.equal(reason.code, "P2002");
  } finally {
    await clientA.acceptedResumeChange.deleteMany({
      where: { userId: user.id, identityHash },
    });
    await clientA.$disconnect();
    await clientB.$disconnect();
  }
});

test("accepted change: distinct changes and owners create distinct rows", async () => {
  const first = await saveAcceptedChange({
    userId: user.id,
    resumeId,
    analysisId,
    section: "summary",
    originalText: RESUME_FIRST_SENTENCE,
    improvedText: "First distinct improvement.",
  });
  const second = await saveAcceptedChange({
    userId: user.id,
    resumeId,
    analysisId,
    section: "summary",
    originalText: SECOND_ORIGINAL_TEXT,
    improvedText: "Second distinct improvement.",
  });

  assert.notEqual(first.id, second.id);

  const rows = await db.acceptedResumeChange.findMany({
    where: { userId: user.id, analysisId },
  });
  assert.ok(rows.length >= 2);
});

test("accepted change: same logical change for a different user is allowed", async () => {
  const otherEmail = `accepted-change-other-${randomUUID()}@example.com`;
  const otherUser = await db.user.create({
    data: {
      email: otherEmail,
      name: "Other Accepted Change User",
      passwordHash: "not-used",
    },
    select: { id: true },
  });
  const otherResume = await db.resume.create({
    data: {
      userId: otherUser.id,
      title: "Other Resume",
      content: SAMPLE_RESUME_TEXT,
    },
    select: { id: true },
  });
  const otherAnalysis = await db.resumeAnalysis.create({
    data: {
      userId: otherUser.id,
      type: "RESUME_IMPROVEMENT",
      resumeId: otherResume.id,
      title: "Other Analysis",
      score: null,
      input: {},
      result: {},
    },
    select: { id: true },
  });

  try {
    const first = await saveAcceptedChange({
      userId: user.id,
      resumeId,
      analysisId,
      section: "summary",
      originalText: RESUME_FIRST_SENTENCE,
      improvedText: "User one improvement.",
    });
    const second = await saveAcceptedChange({
      userId: otherUser.id,
      resumeId: otherResume.id,
      analysisId: otherAnalysis.id,
      section: "summary",
      originalText: RESUME_FIRST_SENTENCE,
      improvedText: "User two improvement.",
    });

    assert.notEqual(first.id, second.id);
  } finally {
    await db.acceptedResumeChange.deleteMany({ where: { userId: otherUser.id } });
    await db.resumeAnalysis.deleteMany({ where: { userId: otherUser.id } });
    await db.resume.deleteMany({ where: { userId: otherUser.id } });
    await db.user.deleteMany({ where: { id: otherUser.id } });
  }
});

test("accepted change: unique conflict returns the existing record", async () => {
  const payload = {
    analysisId,
    section: "summary",
    originalText: RESUME_FIRST_SENTENCE,
    improvedText: "Conflict result.",
  };

  const first = await acceptPOST(postJson(payload));
  assert.ok(first.status === 200 || first.status === 201);

  const second = await acceptPOST(postJson(payload));
  assert.equal(second.status, 200);
  const secondBody = (await second.json()) as {
    data: { updatedExisting: boolean };
  };
  assert.equal(secondBody.data.updatedExisting, true);
});