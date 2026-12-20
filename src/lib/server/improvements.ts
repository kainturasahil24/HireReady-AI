import { createHash } from "node:crypto";

import { getDb } from "@/lib/db";
import type { AcceptedResumeChange } from "@/generated/prisma/client";

type DbClient = NonNullable<ReturnType<typeof getDb>>;

function requireDb(): DbClient {
  const db = getDb();
  if (!db) throw new Error("Database is not configured.");
  return db;
}

function normalizeText(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

export function buildAcceptedChangeIdentityHash(input: {
  userId: string;
  resumeId: string;
  analysisId: string;
  section: string;
  originalText: string;
}): string {
  const payload = {
    userId: input.userId,
    resumeId: input.resumeId,
    analysisId: input.analysisId,
    section: input.section.trim().toLowerCase(),
    originalText: normalizeText(input.originalText),
  };

  return createHash("sha256")
    .update(JSON.stringify(payload))
    .digest("hex");
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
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
  const identityHash = buildAcceptedChangeIdentityHash(input);

  try {
    const row = await db.acceptedResumeChange.create({
      data: {
        userId: input.userId,
        resumeId: input.resumeId,
        analysisId: input.analysisId,
        section: input.section,
        originalText: input.originalText,
        improvedText: input.improvedText,
        identityHash,
      },
      select: { id: true },
    });
    return { id: row.id, created: true };
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;

    const existing = await db.acceptedResumeChange.findUnique({
      where: {
        userId_identityHash: {
          userId: input.userId,
          identityHash,
        },
      },
      select: { id: true, improvedText: true },
    });

    if (!existing) throw error;

    if (existing.improvedText !== input.improvedText) {
      await db.acceptedResumeChange.update({
        where: { id: existing.id },
        data: { improvedText: input.improvedText },
      });
    }

    return { id: existing.id, created: false };
  }
}

export type AcceptedChangeRow = AcceptedResumeChange;