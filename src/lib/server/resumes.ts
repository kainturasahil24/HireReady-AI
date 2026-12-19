import type { ResumeAnalysisResult } from "@/lib/ai/schemas";
import { resumeAnalysisResultSchema } from "@/lib/ai/schemas";
import { getDb } from "@/lib/db";
import type { ResumeListItem, UploadedResume } from "@/lib/api-types";
import { DOCX_MIME_TYPE, PDF_MIME_TYPE } from "@/lib/resume/constants";

function requireDb() {
  const db = getDb();
  if (!db) throw new Error("Database is not configured.");
  return db;
}

export type UploadResumeInput = {
  userId: string;
  title: string;
  /** Extracted resume text. */
  content: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  pageCount: number;
};

/** Save an uploaded PDF or DOCX resume's metadata and extracted text. */
export async function saveUploadedResume(
  entry: UploadResumeInput,
): Promise<UploadedResume> {
  const db = requireDb();
  const row = await db.resume.create({
    data: {
      userId: entry.userId,
      title: entry.title,
      content: entry.content,
      fileName: entry.fileName,
      fileSize: entry.fileSize,
      mimeType: entry.mimeType,
      pageCount: entry.pageCount,
    },
    select: {
      id: true,
      title: true,
      fileName: true,
      fileSize: true,
      pageCount: true,
    },
  });

  return {
    resumeId: row.id,
    title: row.title,
    fileName: row.fileName ?? entry.fileName,
    fileSize: row.fileSize ?? entry.fileSize,
    pageCount: row.pageCount ?? entry.pageCount,
    extractedChars: entry.content.length,
  };
}

/** List the uploaded PDF or DOCX resumes of one user, newest first. */
export async function listUploadedResumes(userId: string): Promise<ResumeListItem[]> {
  const db = requireDb();
  const rows = await db.resume.findMany({
    where: { userId, fileName: { not: null } },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      title: true,
      fileName: true,
      fileSize: true,
      pageCount: true,
      content: true,
      createdAt: true,
    },
  });
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    fileName: row.fileName ?? row.title,
    fileSize: row.fileSize ?? 0,
    pageCount: row.pageCount ?? 0,
    extractedChars: row.content.length,
    createdAt: row.createdAt.toISOString(),
  }));
}

/**
 * Load one resume for one user. A resume that belongs to another user is
 * reported as not found, so its existence is never revealed.
 */
export async function getOwnedResume(userId: string, resumeId: string) {
  const db = requireDb();
  return db.resume.findFirst({
    where: { id: resumeId, userId },
    select: {
      id: true,
      title: true,
      content: true,
      fileName: true,
      fileSize: true,
      mimeType: true,
      pageCount: true,
    },
  });
}

export type ResumeSourceFormat = "pdf" | "docx";

/**
 * Read the stored resume format. Historical rows without a MIME type fall back
 * to the file name, then to "pdf" to preserve earlier behavior.
 */
export function resumeSourceFormat(resume: {
  mimeType?: string | null;
  fileName?: string | null;
}): ResumeSourceFormat {
  const mime = resume.mimeType?.toLowerCase().split(";")[0].trim();
  if (mime === DOCX_MIME_TYPE) return "docx";
  if (mime === PDF_MIME_TYPE) return "pdf";
  if (resume.fileName?.toLowerCase().endsWith(".docx")) return "docx";
  return "pdf";
}

/**
 * Find an existing Resume Analyzer result for one resume of one user.
 * Old rows that do not match the current result schema are ignored, so the
 * resume can be analyzed again with the current format.
 */
export async function findExistingResumeAnalysis(
  userId: string,
  resumeId: string,
): Promise<{ id: string; result: ResumeAnalysisResult } | null> {
  const db = requireDb();
  const row = await db.resumeAnalysis.findFirst({
    where: { userId, resumeId, type: "RESUME_ANALYSIS" },
    orderBy: { createdAt: "desc" },
    select: { id: true, result: true },
  });
  if (!row) return null;

  const parsed = resumeAnalysisResultSchema.safeParse(row.result);
  if (!parsed.success) return null;

  return { id: row.id, result: parsed.data };
}
