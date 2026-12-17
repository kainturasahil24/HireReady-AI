import { answerInterviewQuestion } from "@/lib/ai/features/interview";
import { getClientIp } from "@/lib/server/client-ip";
import { BODY_LIMITS } from "@/lib/server/body-size";
import { checkCsrf } from "@/lib/server/csrf";
import { getAiRateLimits, tryConsumeRateLimit } from "@/lib/server/rate-limit";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import {
  getOpenSession,
  recordInterviewAnswer,
  setPendingQuestion,
} from "@/lib/server/interviews";
import { getOwnedResume } from "@/lib/server/resumes";
import { getDb } from "@/lib/db";
import type { InterviewDifficulty, InterviewType } from "@/lib/validations/schemas";
import {
  fieldErrorsFrom,
  interviewAnswerSchema,
} from "@/lib/validations/schemas";
import { withAnalysisLock } from "@/lib/server/analysis-lock";

export async function POST(request: Request) {
  const csrf = checkCsrf(request);
  if (csrf) return csrf;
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

    // Load resume text.
    let resumeText = "";
    if (session.resumeId) {
      const resume = await getOwnedResume(user.id, session.resumeId);
      if (resume) resumeText = resume.content;
    }
    // Load job description text.
    let jobDescriptionText: string | undefined;
    if (session.jobDescriptionId) {
      const db = getDb();
      if (db) {
        const jd = await db.jobDescription.findFirst({
          where: { id: session.jobDescriptionId, userId: user.id },
          select: { content: true },
        });
        jobDescriptionText = jd?.content;
      }
    }

    // Load previous answers from DB for history.
    const db = getDb();
    const previousAnswers = db
      ? await db.interviewAnswer.findMany({
          where: { sessionId: session.id },
          orderBy: { position: "asc" },
          select: { question: true, answer: true },
        })
      : [];
    const history = previousAnswers.map((a) => ({
      question: a.question,
      answer: a.answer,
    }));

    const lockKey = `interview:answer:${user.id}:${session.id}:${previousAnswers.length}`;
    const locked = await withAnalysisLock(lockKey, async () => {
      const result = await answerInterviewQuestion({
        resumeText,
        jobDescriptionText,
        interviewType: session.interviewType as InterviewType,
        difficulty: session.difficulty as InterviewDifficulty,
        questionCount: session.questionCount,
        role: session.role,
        history,
        currentQuestion,
        currentAnswer: input.answer,
      });

      const isLast = result.nextQuestion === null;

      // Save answer and next question while the lock is still held.
      await recordInterviewAnswer({
        userId: user.id,
        sessionId: session.id,
        position: previousAnswers.length,
        question: currentQuestion,
        answer: input.answer.trim(),
        score: result.evaluation.score,
        evaluation: result.evaluation,
      });

      await setPendingQuestion(user.id, session.id, result.nextQuestion);

      return jsonOk({
        evaluation: result.evaluation,
        nextQuestion: result.nextQuestion,
        finalSummary: result.finalSummary,
        isLast,
      });
    });

    if (!locked.acquired) {
      return jsonError(
        409,
        "ANALYSIS_IN_PROGRESS",
        "This answer is already being evaluated. Wait a moment.",
      );
    }

    return locked.value;
  } catch (error) {
    return handleRouteError(error);
  }
}
