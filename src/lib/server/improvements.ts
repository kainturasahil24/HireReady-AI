import { getDb } from "@/lib/db";
import type { AcceptedResumeChange } from "@/generated/prisma/client";

type DbClient = NonNullable<ReturnType<typeof getDb>>;

function requireDb(): DbClient {
  const db = getDb();
  if (!db) throw new Error("Database is not configured.");
  return db;
}

export type SaveAcceptedChangeInput = {
  userId: string;
  resumeId: string;
  analysisId: string;
  section: string;
  originalText: string;
  improvedText: string;
};

export async function getOwnedImprovementAnalysis(userId: string, analysisId: string) {
  const db = requireDb();
  return db.resumeAnalysis.findFirst({
    where: { id: analysisId, userId, type: "RESUME_IMPROVEMENT" },
    select: { id: true, resumeId: true },
  });
}

export async function saveAcceptedChange(
  input: SaveAcceptedChangeInput,
): Promise<{ id: string; created: boolean }> {
  const db = requireDb();
  const existing = await db.acceptedResumeChange.findFirst({
    where: {
      userId: input.userId,
      analysisId: input.analysisId,
      section: input.section,
      originalText: input.originalText,
    },
    select: { id: true, improvedText: true },
  });

  if (existing) {
    if (existing.improvedText !== input.improvedText) {
      await db.acceptedResumeChange.update({
        where: { id: existing.id },
        data: { improvedText: input.improvedText },
      });
    }
    return { id: existing.id, created: false };
  }

  const row = await db.acceptedResumeChange.create({
    data: {
      userId: input.userId,
      resumeId: input.resumeId,
      analysisId: input.analysisId,
      section: input.section,
      originalText: input.originalText,
      improvedText: input.improvedText,
    },
    select: { id: true },
  });
  return { id: row.id, created: true };
}

export type AcceptedChangeRow = AcceptedResumeChange;