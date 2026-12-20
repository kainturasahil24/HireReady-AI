import { answerInterviewQuestion } from "@/lib/ai/features/interview";
import { getClientIp } from "@/lib/server/client-ip";
import { BODY_LIMITS } from "@/lib/server/body-size";
import { checkCsrf } from "@/lib/server/csrf";
import { getAiRateLimits, tryConsumeRateLimit } from "@/lib/server/rate-limit";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { safeErrorMetadata } from "@/lib/server/safe-log";
import {
  getOpenSession,
  persistInterviewAnswer,
} from "@/lib/server/interviews";
import { InterviewAnswerConflictError, InterviewSessionNotFoundError } from "@/lib/server/interviews";
import { getOwnedResume } from "@/lib/server/resumes";
import { getDb } from "@/lib/db";
import type { InterviewDifficulty, InterviewType } from "@/lib/validations/schemas";
import {
  fieldErrorsFrom,
  interviewAnswerSchema,
} from "@/lib/validations/schemas";
import {
  acquireAiOperationLock,
  buildInterviewAnswerLockKey,
} from "@/lib/server/ai-operation-lock";
import { releaseOperationLock } from "@/lib/server/operation-lock";
import type { OperationLockHandle } from "@/lib/server/operation-lock";

export async function POST(request: Request) {
  const csrf = checkCsrf(request);
  if (csrf) return csrf;
  let lock: OperationLockHandle | null = null;
  try {
    const user = await requireUser();

    const ip = getClientIp(request);
    const limits = getAiRateLimits("medium");
    const userCheck = await tryConsumeRateLimit(
      `ai:interview-answer:user:${user.id}`,
      limits.user.limit,
      limits.user.windowSeconds,
    );
    if (!userCheck.ok) return userCheck.response;
    const ipCheck = await tryConsumeRateLimit(
      `ai:interview-answer:ip:${ip}`,
      limits.ip.limit,
      limits.ip.windowSeconds,
    );
    if (!ipCheck.ok) return ipCheck.response;

    const body = await readJsonBody(request, BODY_LIMITS.standard);
    if (!body.ok) return body.response;

    const parsed = interviewAnswerSchema.safeParse(body.data);
    if (!parsed.success) {
      return jsonError(
        422,
        "VALIDATION_ERROR",
        "Check the highlighted fields.",
        fieldErrorsFrom(parsed.error),
      );
    }

    const input = parsed.data;

    const session = await getOpenSession(user.id, input.sessionId);
    if (!session) {
      return jsonError(
        404,
        "INTERVIEW_SESSION_NOT_FOUND",
        "This interview session was not found or has already ended.",
      );
    }

    if (!session.pendingQuestion) {
      return jsonError(
        422,
        "INTERVIEW_NO_PENDING_QUESTION",
        "There is no question waiting for an answer.",
      );
    }

    const currentQuestion = session.pendingQuestion.question;

    const db = getDb();
    const previousAnswers = db
      ? await db.interviewAnswer.findMany({
          where: { sessionId: session.id },
          orderBy: { position: "asc" },
          select: { question: true, answer: true },
        })
      : [];
    const position = previousAnswers.length;

    const lockKey = buildInterviewAnswerLockKey(
      user.id,
      session.id,
      position,
      currentQuestion,
    );

    const acquired = await acquireAiOperationLock(lockKey, "interview-answer");
    if (!acquired.acquired) {
      return jsonError(
        409,
        "ANALYSIS_IN_PROGRESS",
        "This answer is already being evaluated. Wait a moment.",
      );
    }
    lock = acquired.handle;

    try {
      const freshSession = await getOpenSession(user.id, input.sessionId);
      if (!freshSession) {
        return jsonError(
          404,
          "INTERVIEW_SESSION_NOT_FOUND",
          "This interview session was not found or has already ended.",
        );
      }
      if (!freshSession.pendingQuestion) {
        return jsonError(
          422,
          "INTERVIEW_NO_PENDING_QUESTION",
          "There is no question waiting for an answer.",
        );
      }

      const freshQuestion = freshSession.pendingQuestion.question;
      const freshDb = getDb();
      const freshAnswers = freshDb
        ? await freshDb.interviewAnswer.findMany({
            where: { sessionId: freshSession.id },
            orderBy: { position: "asc" },
            select: { question: true, answer: true, position: true, evaluation: true },
          })
        : [];
      const freshPosition = freshAnswers.length;

      // Load resume text.
      let resumeText = "";
      if (freshSession.resumeId) {
        const resume = await getOwnedResume(user.id, freshSession.resumeId);
        if (resume) resumeText = resume.content;
      }
      // Load job description text.
      let jobDescriptionText: string | undefined;
      if (freshSession.jobDescriptionId && freshDb) {
        const jd = await freshDb.jobDescription.findFirst({
          where: { id: freshSession.jobDescriptionId, userId: user.id },
          select: { content: true },
        });
        jobDescriptionText = jd?.content;
      }

      const history = freshAnswers.map((a) => ({
        question: a.question,
        answer: a.answer,
      }));

      const result = await answerInterviewQuestion({
        resumeText,
        jobDescriptionText,
        interviewType: freshSession.interviewType as InterviewType,
        difficulty: freshSession.difficulty as InterviewDifficulty,
        questionCount: freshSession.questionCount,
        role: freshSession.role,
        history,
        currentQuestion: freshQuestion,
        currentAnswer: input.answer,
      });

      const isLast = result.nextQuestion === null;

      await persistInterviewAnswer(
        {
          userId: user.id,
          sessionId: freshSession.id,
          position: freshPosition,
          question: freshQuestion,
          answer: input.answer.trim(),
          score: result.evaluation.score,
          evaluation: result.evaluation,
        },
        result.nextQuestion,
        lock,
      );

      return jsonOk({
        evaluation: result.evaluation,
        nextQuestion: result.nextQuestion,
        finalSummary: result.finalSummary,
        isLast,
      });
    } finally {
      if (lock) {
        try {
          await releaseOperationLock(lock);
        } catch (releaseError) {
          console.error("Operation lock release failed", safeErrorMetadata(releaseError));
        }
        lock = null;
      }
    }
  } catch (error) {
    lock = null;
    if (error instanceof InterviewSessionNotFoundError) {
      return jsonError(404, error.code, error.message);
    }
    if (error instanceof InterviewAnswerConflictError) {
      return jsonError(409, error.code, error.message);
    }
    return handleRouteError(error);
  }
}
