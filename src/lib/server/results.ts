import type { Prisma } from "@/generated/prisma/client";
import type { InterviewSessionResult } from "@/lib/ai/schemas";
import { getDb } from "@/lib/db";
import {
  OperationLockOwnershipLostError,
  OperationLockUnavailableError,
  withOperationLockFence,
} from "@/lib/server/operation-lock";
import type { OperationLockHandle } from "@/lib/server/operation-lock";
import { safeErrorMetadata } from "@/lib/server/safe-log";
import type {
  AnalysisDetail,
  AnalysisSummary,
  ResultsOverview,
  ResultsListResponse,
  SavedAnalysis,
} from "@/lib/api-types";
import type { AnalysisTypeValue } from "@/lib/validations/schemas";

const RESUME_TYPES = [
  "RESUME_ANALYSIS",
  "JOB_MATCH",
  "RESUME_IMPROVEMENT",
] as const;

export type ResumeAnalysisKind = (typeof RESUME_TYPES)[number];

function requireDb() {
  const db = getDb();
  if (!db) throw new Error("Database is not configured.");
  return db;
}

function isResumeKind(value: AnalysisTypeValue): value is ResumeAnalysisKind {
  return (RESUME_TYPES as readonly string[]).includes(value);
}

/* -------------------------------------------------------------------------- */
/* Saves                                                                      */
/* -------------------------------------------------------------------------- */

type SaveResumeAnalysisInput<T> = {
  userId: string;
  type: ResumeAnalysisKind;
  title: string;
  score: number | null;
  /** Link the analysis to an existing, owned resume (uploaded resume flow). */
  resumeId?: string;
  /** Create a new resume row with this analysis (pasted text flow). */
  resume?: { title: string; content: string };
  jobDescription?: { title: string; company?: string | null; content: string };
  input: Record<string, unknown>;
  result: T;
};

/**
 * Persist a resume analysis, job match or resume rewrite for one user.
 * The resume and job description rows are created in the same transaction.
 * Without a database the result is returned unsaved so the user still sees
 * the real AI output.
 */
export async function saveResumeAnalysis<T>(
  entry: SaveResumeAnalysisInput<T>,
  lockHandle: Pick<OperationLockHandle, "key" | "ownerToken">,
): Promise<SavedAnalysis<T>> {
  const db = getDb();
  if (!db) {
    return { id: null, saved: false, result: entry.result };
  }

  try {
    const write = async (tx: import("@/generated/prisma/client").Prisma.TransactionClient) => {
      const resume = entry.resumeId
        ? { id: entry.resumeId }
        : entry.resume
          ? await tx.resume.create({
              data: {
                userId: entry.userId,
                title: entry.resume.title,
                content: entry.resume.content,
              },
              select: { id: true },
            })
          : null;

      const jobDescription = entry.jobDescription
        ? await tx.jobDescription.create({
            data: {
              userId: entry.userId,
              title: entry.jobDescription.title,
              company: entry.jobDescription.company ?? null,
              content: entry.jobDescription.content,
            },
            select: { id: true },
          })
        : null;

      return tx.resumeAnalysis.create({
        data: {
          userId: entry.userId,
          type: entry.type,
          resumeId: resume?.id ?? null,
          jobDescriptionId: jobDescription?.id ?? null,
          title: entry.title,
          score: entry.score,
          input: entry.input as Prisma.InputJsonValue,
          result: entry.result as Prisma.InputJsonValue,
        },
        select: { id: true },
      });
    };

    const row = await withOperationLockFence(lockHandle, write, { db });

    return { id: row.id, saved: true, result: entry.result };
  } catch (error) {
    if (
      error instanceof OperationLockOwnershipLostError ||
      error instanceof OperationLockUnavailableError
    ) {
      throw error;
    }
    console.error("[results] Could not save resume analysis:", safeErrorMetadata(error));
    return { id: null, saved: false, result: entry.result };
  }
}

type SaveRoadmapInput<T> = {
  userId: string;
  title: string;
  targetRole: string;
  currentLevel: string;
  timelineWeeks: number;
  weeklyHours: number;
  input: Record<string, unknown>;
  result: T;
};

/** Persist a career roadmap for one user. */
export async function saveRoadmap<T>(
  entry: SaveRoadmapInput<T>,
  lockHandle: Pick<OperationLockHandle, "key" | "ownerToken">,
): Promise<SavedAnalysis<T>> {
  const db = getDb();
  if (!db) {
    return { id: null, saved: false, result: entry.result };
  }

  try {
    const write = async (tx: import("@/generated/prisma/client").Prisma.TransactionClient) => {
      return await tx.careerRoadmap.create({
        data: {
          userId: entry.userId,
          title: entry.title,
          targetRole: entry.targetRole,
          currentLevel: entry.currentLevel,
          timelineWeeks: entry.timelineWeeks,
          weeklyHours: entry.weeklyHours,
          input: entry.input as Prisma.InputJsonValue,
          result: entry.result as Prisma.InputJsonValue,
        },
        select: { id: true },
      });
    };
    const row = await withOperationLockFence(lockHandle, write, { db });
    return { id: row.id, saved: true, result: entry.result };
  } catch (error) {
    if (
      error instanceof OperationLockOwnershipLostError ||
      error instanceof OperationLockUnavailableError
    ) {
      throw error;
    }
    console.error("[results] Could not save career roadmap:", safeErrorMetadata(error));
    return { id: null, saved: false, result: entry.result };
  }
}

/* -------------------------------------------------------------------------- */
/* Reading                                                                    */
/* -------------------------------------------------------------------------- */

function emptyCounts(): Record<AnalysisTypeValue, number> {
  return {
    RESUME_ANALYSIS: 0,
    JOB_MATCH: 0,
    RESUME_IMPROVEMENT: 0,
    CAREER_ROADMAP: 0,
    MOCK_INTERVIEW: 0,
  };
}

type SessionWithAnswers = {
  id: string;
  role: string;
  level: string;
  focus: string;
  interviewType: string;
  difficulty: string;
  questionCount: number;
  averageScore: number | null;
  finalSummary: string | null;
  finalReport: unknown;
  createdAt: Date;
  answers: {
    question: string;
    answer: string;
    score: number;
    evaluation: unknown;
  }[];
};

/** Rebuild the validated interview result shape from session + answers. */
function sessionToResult(session: SessionWithAnswers): InterviewSessionResult {
  const report = (session.finalReport && typeof session.finalReport === "object"
    ? session.finalReport
    : {}) as Record<string, unknown>;
  const evaluations = session.answers.map((row) =>
    row.evaluation && typeof row.evaluation === "object"
      ? (row.evaluation as Record<string, unknown>)
      : {},
  ) as InterviewSessionResult["evaluations"];

  return {
    role: session.role,
    level: session.level,
    focus: session.focus,
    interviewType: session.interviewType ?? "mixed",
    difficulty: session.difficulty ?? "medium",
    averageScore: session.averageScore,
    finalSummary: session.finalSummary,
    topicPerformance: Array.isArray(report.topicPerformance)
      ? (report.topicPerformance as InterviewSessionResult["topicPerformance"])
      : [],
    strengths: Array.isArray(report.strengths) ? (report.strengths as string[]) : [],
    weaknesses: Array.isArray(report.weaknesses) ? (report.weaknesses as string[]) : [],
    recommendedTopics: Array.isArray(report.recommendedTopics)
      ? (report.recommendedTopics as string[])
      : [],
    history: session.answers.map((row) => ({
      question: row.question,
      answer: row.answer,
    })),
    evaluations,
    scores: session.answers.map((row) => row.score),
  };
}

export async function listResults(
  userId: string,
  options: { type?: AnalysisTypeValue; limit: number },
): Promise<ResultsListResponse> {
  const db = requireDb();

  const resumeTypes: ResumeAnalysisKind[] = !options.type
    ? [...RESUME_TYPES]
    : isResumeKind(options.type)
      ? [options.type]
      : [];
  const includeInterviews = !options.type || options.type === "MOCK_INTERVIEW";
  const includeRoadmaps = !options.type || options.type === "CAREER_ROADMAP";

  const [analysisRows, sessionRows, roadmapRows, grouped, interviewCount, roadmapCount, analysisAvg, interviewAvg] =
    await Promise.all([
      resumeTypes.length > 0
        ? db.resumeAnalysis.findMany({
            where: { userId, type: { in: resumeTypes } },
            orderBy: { createdAt: "desc" },
            take: options.limit,
            select: { id: true, type: true, title: true, score: true, createdAt: true },
          })
        : Promise.resolve([]),
      includeInterviews
        ? db.interviewSession.findMany({
            where: { userId, status: "COMPLETED" },
            orderBy: { createdAt: "desc" },
            take: options.limit,
            select: { id: true, role: true, averageScore: true, createdAt: true },
          })
        : Promise.resolve([]),
      includeRoadmaps
        ? db.careerRoadmap.findMany({
            where: { userId },
            orderBy: { createdAt: "desc" },
            take: options.limit,
            select: { id: true, title: true, createdAt: true },
          })
        : Promise.resolve([]),
      db.resumeAnalysis.groupBy({
        by: ["type"],
        where: { userId },
        _count: { _all: true },
      }),
      db.interviewSession.count({ where: { userId, status: "COMPLETED" } }),
      db.careerRoadmap.count({ where: { userId } }),
      resumeTypes.length > 0
        ? db.resumeAnalysis.aggregate({
            _avg: { score: true },
            _count: { score: true },
            where: { userId, type: { in: resumeTypes }, score: { not: null } },
          })
        : Promise.resolve({ _avg: { score: null }, _count: { score: 0 } }),
      includeInterviews
        ? db.interviewSession.aggregate({
            _avg: { averageScore: true },
            _count: { averageScore: true },
            where: { userId, status: "COMPLETED", averageScore: { not: null } },
          })
        : Promise.resolve({ _avg: { averageScore: null }, _count: { averageScore: 0 } }),
    ]);

  const counts = emptyCounts();
  for (const group of grouped) {
    counts[group.type as AnalysisTypeValue] = group._count._all;
  }
  counts.MOCK_INTERVIEW = interviewCount;
  counts.CAREER_ROADMAP = roadmapCount;
  const total = Object.values(counts).reduce((sum, value) => sum + value, 0);

  const analysisScoreCount = analysisAvg._count.score ?? 0;
  const analysisScoreSum = (analysisAvg._avg.score ?? 0) * analysisScoreCount;
  const interviewScoreCount = interviewAvg._count.averageScore ?? 0;
  const interviewScoreSum = (interviewAvg._avg.averageScore ?? 0) * interviewScoreCount;
  const scoredCount = analysisScoreCount + interviewScoreCount;

  const items: AnalysisSummary[] = [
    ...analysisRows.map((row) => ({
      id: row.id,
      type: row.type as ResumeAnalysisKind,
      title: row.title,
      score: row.score,
      createdAt: row.createdAt.toISOString(),
    })),
    ...sessionRows.map((row) => ({
      id: row.id,
      type: "MOCK_INTERVIEW" as const,
      title: `Mock interview · ${row.role}`,
      score: row.averageScore,
      createdAt: row.createdAt.toISOString(),
    })),
    ...roadmapRows.map((row) => ({
      id: row.id,
      type: "CAREER_ROADMAP" as const,
      title: row.title,
      score: null,
      createdAt: row.createdAt.toISOString(),
    })),
  ]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, options.limit);

  const overview: ResultsOverview = {
    total,
    averageScore: scoredCount
      ? Math.round((analysisScoreSum + interviewScoreSum) / scoredCount)
      : null,
    counts,
  };

  return { items, overview };
}

/**
 * Load one result for one user. A result that belongs to another user is
 * reported as not found, so its existence is never revealed.
 */
export async function getResult(
  userId: string,
  id: string,
): Promise<AnalysisDetail | null> {
  const db = requireDb();

  const analysis = await db.resumeAnalysis.findFirst({
    where: { id, userId },
  });
  if (analysis) {
    return {
      id: analysis.id,
      type: analysis.type as ResumeAnalysisKind,
      title: analysis.title,
      score: analysis.score,
      createdAt: analysis.createdAt.toISOString(),
      input: (analysis.input ?? {}) as Record<string, unknown>,
      result: analysis.result,
    };
  }

  const session = await db.interviewSession.findFirst({
    where: { id, userId, status: "COMPLETED" },
    include: { answers: { orderBy: { position: "asc" } } },
  });
  if (session) {
    return {
      id: session.id,
      type: "MOCK_INTERVIEW",
      title: `Mock interview · ${session.role}`,
      score: session.averageScore,
      createdAt: session.createdAt.toISOString(),
      input: {
        role: session.role,
        level: session.level,
        focus: session.focus,
        questionCount: session.questionCount,
      },
      result: sessionToResult(session),
    };
  }

  const roadmap = await db.careerRoadmap.findFirst({
    where: { id, userId },
  });
  if (roadmap) {
    return {
      id: roadmap.id,
      type: "CAREER_ROADMAP",
      title: roadmap.title,
      score: null,
      createdAt: roadmap.createdAt.toISOString(),
      input: { ...((roadmap.input ?? {}) as Record<string, unknown>), progress: roadmap.progress ?? [] },
      result: roadmap.result,
    };
  }

  return null;
}
