import type { Prisma } from "@/generated/prisma/client";
import { getDb } from "@/lib/db";
import {
  OperationLockOwnershipLostError,
  OperationLockUnavailableError,
  withOperationLockFence,
} from "@/lib/server/operation-lock";
import type { OperationLockHandle } from "@/lib/server/operation-lock";
import { safeErrorMetadata } from "@/lib/server/safe-log";
import type { InterviewEvaluation } from "@/lib/validations/schemas";
import type { InterviewQuestion } from "@/lib/ai/schemas";

export class InterviewSessionNotFoundError extends Error {
  readonly code = "INTERVIEW_SESSION_NOT_FOUND";
  readonly status = 404;
  constructor() {
    super("This interview session was not found or has already ended.");
    this.name = "InterviewSessionNotFoundError";
  }
}

export class InterviewAnswerConflictError extends Error {
  readonly code = "INTERVIEW_ANSWER_CONFLICT";
  readonly status = 409;
  constructor() {
    super("This answer position has already been answered.");
    this.name = "InterviewAnswerConflictError";
  }
}

export type InterviewSetup = {
  resumeId: string | null;
  jobDescriptionId: string | null;
  role: string;
  level: string;
  focus: string;
  interviewType: string;
  difficulty: string;
  questionCount: number;
  pendingQuestion: InterviewQuestion | null;
};

/**
 * Create an interview session for one user. Returns null when no database is
 * configured; the interview can continue but will not be saved.
 */
export async function createInterviewSession(
  userId: string,
  setup: InterviewSetup,
): Promise<string | null> {
  const db = getDb();
  if (!db) return null;
  try {
    const row = await db.interviewSession.create({
      data: {
        userId,
        resumeId: setup.resumeId,
        jobDescriptionId: setup.jobDescriptionId,
        role: setup.role,
        level: setup.level,
        focus: setup.focus,
        interviewType: setup.interviewType,
        difficulty: setup.difficulty,
        questionCount: setup.questionCount,
        pendingQuestion: setup.pendingQuestion
          ? (setup.pendingQuestion as unknown as Prisma.InputJsonValue)
          : undefined,
      },
      select: { id: true },
    });
    return row.id;
  } catch (error) {
    console.error("[interview] Could not create session:", safeErrorMetadata(error));
    return null;
  }
}

export type OpenSession = {
  id: string;
  questionCount: number;
  resumeId: string | null;
  jobDescriptionId: string | null;
  role: string;
  level: string;
  focus: string;
  interviewType: string;
  difficulty: string;
  pendingQuestion: InterviewQuestion | null;
};

/**
 * Check that the session exists, belongs to the user and is still open.
 * Returns null for any other case so callers cannot probe other users' ids.
 */
export async function getOpenSession(
  userId: string,
  sessionId: string,
): Promise<OpenSession | null> {
  const db = getDb();
  if (!db) return null;

  const session = await db.interviewSession.findFirst({
    where: { id: sessionId, userId, status: "IN_PROGRESS" },
    select: {
      id: true,
      questionCount: true,
      resumeId: true,
      jobDescriptionId: true,
      role: true,
      level: true,
      focus: true,
      interviewType: true,
      difficulty: true,
      pendingQuestion: true,
    },
  });
  if (!session) return null;
  return {
    ...session,
    pendingQuestion:
      session.pendingQuestion && typeof session.pendingQuestion === "object"
        ? (session.pendingQuestion as InterviewQuestion)
        : null,
  };
}

export type RecordAnswerInput = {
  userId: string;
  sessionId: string;
  position: number;
  question: string;
  answer: string;
  score: number;
  evaluation: InterviewEvaluation;
};

/** Save one answer. Does not complete the session; finish does that. */
export async function recordInterviewAnswer(
  input: RecordAnswerInput,
): Promise<{ id: string; saved: boolean }> {
  const db = getDb();
  if (!db) return { id: input.sessionId, saved: false };

  try {
    await db.$transaction(async (tx) => {
      const session = await tx.interviewSession.findFirst({
        where: { id: input.sessionId, userId: input.userId, status: "IN_PROGRESS" },
        select: { id: true },
      });
      if (!session) throw new Error("INTERVIEW_SESSION_NOT_FOUND");

      await tx.interviewAnswer.create({
        data: {
          sessionId: session.id,
          position: input.position,
          question: input.question,
          answer: input.answer,
          score: input.score,
          evaluation: input.evaluation as unknown as Prisma.InputJsonValue,
        },
      });
    });
    return { id: input.sessionId, saved: true };
  } catch (error) {
    console.error("[interview] Could not save answer:", safeErrorMetadata(error));
    return { id: input.sessionId, saved: false };
  }
}

/**
 * Persist one answer and its pending-question transition together.
 * The write is fenced by the supplied lock handle when one is provided.
 */
export async function persistInterviewAnswer(
  input: RecordAnswerInput,
  nextQuestion: InterviewQuestion | null,
  lockHandle?: Pick<OperationLockHandle, "key" | "ownerToken">,
): Promise<{ id: string; saved: boolean }> {
  const db = getDb();
  if (!db) {
    throw new OperationLockUnavailableError();
  }

  const write = async (tx: Prisma.TransactionClient) => {
    const session = await tx.interviewSession.findFirst({
      where: { id: input.sessionId, userId: input.userId, status: "IN_PROGRESS" },
      select: { id: true },
    });
    if (!session) throw new InterviewSessionNotFoundError();

    const existing = await tx.interviewAnswer.findUnique({
      where: { sessionId_position: { sessionId: input.sessionId, position: input.position } },
    });
    if (existing) throw new InterviewAnswerConflictError();

    await tx.interviewAnswer.create({
      data: {
        sessionId: session.id,
        position: input.position,
        question: input.question,
        answer: input.answer,
        score: input.score,
        evaluation: input.evaluation as unknown as Prisma.InputJsonValue,
      },
    });

    await tx.interviewSession.update({
      where: { id: session.id },
      data: {
        pendingQuestion: nextQuestion
          ? (nextQuestion as unknown as Prisma.InputJsonValue)
          : (null as unknown as Prisma.InputJsonValue),
      },
    });
  };

  try {
    if (lockHandle) {
      await withOperationLockFence(lockHandle, write, { db });
    } else {
      await db.$transaction(write);
    }
    return { id: input.sessionId, saved: true };
  } catch (error) {
    if (error instanceof OperationLockOwnershipLostError) throw error;
    if (error instanceof OperationLockUnavailableError) throw error;
    if (error instanceof InterviewSessionNotFoundError) throw error;
    if (error instanceof InterviewAnswerConflictError) throw error;
    // Prisma unique-constraint failure means another answer won the race.
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: string }).code === "P2002"
    ) {
      throw new InterviewAnswerConflictError();
    }
    console.error("[interview] Could not save answer:", safeErrorMetadata(error));
    throw error;
  }
}

/** Update the pending question on a session. */
export async function setPendingQuestion(
  userId: string,
  sessionId: string,
  question: InterviewQuestion | null,
): Promise<void> {
  const db = getDb();
  if (!db) return;
  try {
    await db.interviewSession.updateMany({
      where: { id: sessionId, userId, status: "IN_PROGRESS" },
      data: {
        pendingQuestion: question
          ? (question as unknown as Prisma.InputJsonValue)
          : (null as unknown as Prisma.InputJsonValue),
      },
    });
  } catch (error) {
    console.error("[interview] Could not set pending question:", safeErrorMetadata(error));
  }
}

export type CompletedSession = {
  id: string;
  resumeId: string | null;
  jobDescriptionId: string | null;
  role: string;
  level: string;
  focus: string;
  interviewType: string;
  difficulty: string;
  questionCount: number;
  averageScore: number | null;
  finalSummary: string | null;
  finalReport: unknown;
  answers: {
    position: number;
    question: string;
    answer: string;
    score: number;
    evaluation: unknown;
  }[];
};

export async function getInterviewSession(
  userId: string,
  sessionId: string,
): Promise<CompletedSession | null> {
  const db = getDb();
  if (!db) return null;
  const session = await db.interviewSession.findFirst({
    where: { id: sessionId, userId },
    include: { answers: { orderBy: { position: "asc" } } },
  });
  if (!session) return null;
  return {
    id: session.id,
    resumeId: session.resumeId,
    jobDescriptionId: session.jobDescriptionId,
    role: session.role,
    level: session.level,
    focus: session.focus,
    interviewType: session.interviewType,
    difficulty: session.difficulty,
    questionCount: session.questionCount,
    averageScore: session.averageScore,
    finalSummary: session.finalSummary,
    finalReport: session.finalReport,
    answers: session.answers.map((a) => ({
      position: a.position,
      question: a.question,
      answer: a.answer,
      score: a.score,
      evaluation: a.evaluation,
    })),
  };
}

export async function completeInterviewSession(
  userId: string,
  sessionId: string,
  data: {
    averageScore: number;
    finalSummary: string | null;
    finalReport: unknown;
  },
  lockHandle?: Pick<OperationLockHandle, "key" | "ownerToken">,
): Promise<boolean> {
  const db = getDb();
  if (!db) {
    throw new OperationLockUnavailableError();
  }

  const write = async (tx: Prisma.TransactionClient) => {
    const result = await tx.interviewSession.updateMany({
      where: { id: sessionId, userId, status: "IN_PROGRESS" },
      data: {
        status: "COMPLETED",
        averageScore: data.averageScore,
        finalSummary: data.finalSummary,
        finalReport: data.finalReport as Prisma.InputJsonValue,
        pendingQuestion: null as unknown as Prisma.InputJsonValue,
      },
    });
    return result.count === 1;
  };

  try {
    if (lockHandle) {
      return await withOperationLockFence(lockHandle, write, { db });
    }
    return await db.$transaction(write);
  } catch (error) {
    if (error instanceof OperationLockOwnershipLostError) throw error;
    if (error instanceof OperationLockUnavailableError) throw error;
    console.error("[interview] Could not complete session:", safeErrorMetadata(error));
    throw error;
  }
}
