import { answerInterviewQuestion } from "@/lib/ai/features/interview";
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
import { tryAcquireAnalysisLock, releaseAnalysisLock } from "@/lib/server/analysis-lock";

export async function POST(request: Request) {
  try {
    const user = await requireUser();

    const body = await readJsonBody(request);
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
    if (!tryAcquireAnalysisLock(lockKey)) {
      return jsonError(
        409,
        "ANALYSIS_IN_PROGRESS",
        "This answer is already being evaluated. Wait a moment.",
      );
    }

    let result;
    try {
      result = await answerInterviewQuestion({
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
    } finally {
      releaseAnalysisLock(lockKey);
    }

    const isLast = result.nextQuestion === null;

    // Save answer.
    await recordInterviewAnswer({
      userId: user.id,
      sessionId: session.id,
      position: previousAnswers.length,
      question: currentQuestion,
      answer: input.answer.trim(),
      score: result.evaluation.score,
      evaluation: result.evaluation,
    });

    // Update pending question.
    await setPendingQuestion(user.id, session.id, result.nextQuestion);

    return jsonOk({
      evaluation: result.evaluation,
      nextQuestion: result.nextQuestion,
      finalSummary: result.finalSummary,
      isLast,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
