import { finishInterview } from "@/lib/ai/features/interview";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import {
  completeInterviewSession,
  getInterviewSession,
  type CompletedSession,
} from "@/lib/server/interviews";
import { getOwnedResume } from "@/lib/server/resumes";
import { getDb } from "@/lib/db";
import { fieldErrorsFrom, interviewFinishSchema } from "@/lib/validations/schemas";
import type { InterviewDifficulty, InterviewType } from "@/lib/validations/schemas";
import type { InterviewEvaluation, InterviewSessionResult } from "@/lib/ai/schemas";

export async function POST(request: Request) {
  try {
    const user = await requireUser();

    const body = await readJsonBody(request);
    if (!body.ok) return body.response;

    const parsed = interviewFinishSchema.safeParse(body.data);
    if (!parsed.success) {
      return jsonError(
        422,
        "VALIDATION_ERROR",
        "Check the highlighted fields.",
        fieldErrorsFrom(parsed.error),
      );
    }

    const sessionId = parsed.data.sessionId;

    const session = await getInterviewSession(user.id, sessionId);
    if (!session) {
      return jsonError(
        404,
        "INTERVIEW_SESSION_NOT_FOUND",
        "This interview session was not found.",
      );
    }

    if (session.finalReport) {
      const result = buildResult(session);
      return jsonOk({ result, saved: { id: session.id, saved: true } });
    }

    if (session.answers.length === 0) {
      return jsonError(
        422,
        "INTERVIEW_INCOMPLETE",
        "Answer at least one question before finishing.",
      );
    }

    let resumeText = "";
    if (session.resumeId) {
      const resume = await getOwnedResume(user.id, session.resumeId);
      if (resume) resumeText = resume.content;
    }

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

    const history = session.answers.map((a) => ({
      question: a.question,
      answer: a.answer,
    }));
    const evaluations = session.answers.map(
      (a) => a.evaluation as InterviewEvaluation,
    );

    const report = await finishInterview({
      resumeText,
      jobDescriptionText,
      interviewType: session.interviewType as InterviewType,
      difficulty: session.difficulty as InterviewDifficulty,
      role: session.role,
      history,
      evaluations,
    });

    const averageScore =
      session.answers.length > 0
        ? Math.round(
            session.answers.reduce((sum, a) => sum + a.score, 0) /
              session.answers.length,
          )
        : report.overallScore;

    await completeInterviewSession(user.id, session.id, {
      averageScore,
      finalSummary: report.summary,
      finalReport: report,
    });

    const updated = await getInterviewSession(user.id, session.id);
    const result = buildResult((updated ?? session) as CompletedSession, report);

    const db = getDb();
    return jsonOk({
      result,
      saved: { id: session.id, saved: Boolean(db) },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

function buildResult(
  session: CompletedSession,
  reportOverride?: unknown,
): InterviewSessionResult {
  const report =
    (reportOverride as Record<string, unknown> | undefined) ??
    (session.finalReport && typeof session.finalReport === "object"
      ? (session.finalReport as Record<string, unknown>)
      : {});
  const evaluations = (session.answers ?? []).map((a) =>
    a.evaluation && typeof a.evaluation === "object"
      ? (a.evaluation as InterviewEvaluation)
      : ({} as InterviewEvaluation),
  );
  return {
    role: session.role,
    level: session.level,
    focus: session.focus,
    interviewType: session.interviewType ?? "mixed",
    difficulty: session.difficulty ?? "medium",
    averageScore: session.averageScore ?? (report.overallScore as number | null) ?? null,
    finalSummary: session.finalSummary ?? (report.summary as string | null) ?? null,
    topicPerformance: Array.isArray(report.topicPerformance)
      ? (report.topicPerformance as InterviewSessionResult["topicPerformance"])
      : [],
    strengths: Array.isArray(report.strengths) ? (report.strengths as string[]) : [],
    weaknesses: Array.isArray(report.weaknesses) ? (report.weaknesses as string[]) : [],
    recommendedTopics: Array.isArray(report.recommendedTopics)
      ? (report.recommendedTopics as string[])
      : [],
    history: (session.answers ?? []).map((a) => ({
      question: a.question,
      answer: a.answer,
    })),
    evaluations,
    scores: (session.answers ?? []).map((a) => a.score),
  };
}
