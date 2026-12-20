import { finishInterview } from "@/lib/ai/features/interview";
import { getClientIp } from "@/lib/server/client-ip";
import { BODY_LIMITS } from "@/lib/server/body-size";
import { checkCsrf } from "@/lib/server/csrf";
import { getAiRateLimits, tryConsumeRateLimit } from "@/lib/server/rate-limit";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { safeErrorMetadata } from "@/lib/server/safe-log";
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
import {
  acquireAiOperationLock,
  buildInterviewFinishLockKey,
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
      `ai:interview-finish:user:${user.id}`,
      limits.user.limit,
      limits.user.windowSeconds,
    );
    if (!userCheck.ok) return userCheck.response;
    const ipCheck = await tryConsumeRateLimit(
      `ai:interview-finish:ip:${ip}`,
      limits.ip.limit,
      limits.ip.windowSeconds,
    );
    if (!ipCheck.ok) return ipCheck.response;

    const body = await readJsonBody(request, BODY_LIMITS.standard);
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
      return jsonOk({
        result,
        saved: { id: session.id, saved: Boolean(getDb()) },
      });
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

    const lockKey = buildInterviewFinishLockKey(user.id, session.id);
    const acquired = await acquireAiOperationLock(lockKey, "interview-finish");
    if (!acquired.acquired) {
      return jsonError(
        409,
        "ANALYSIS_IN_PROGRESS",
        "This interview is already finishing. Wait a moment and try again.",
      );
    }
    lock = acquired.handle;

    try {
      const lockedSession = await getInterviewSession(user.id, sessionId);
      if (!lockedSession) {
        return jsonError(
          404,
          "INTERVIEW_SESSION_NOT_FOUND",
          "This interview session was not found.",
        );
      }

      if (lockedSession.finalReport) {
        const result = buildResult(lockedSession);
        return jsonOk({
          result,
          saved: { id: lockedSession.id, saved: Boolean(getDb()) },
        });
      }

      if (lockedSession.answers.length === 0) {
        return jsonError(
          422,
          "INTERVIEW_INCOMPLETE",
          "Answer at least one question before finishing.",
        );
      }

      const lockedHistory = lockedSession.answers.map((a) => ({
        question: a.question,
        answer: a.answer,
      }));
      const lockedEvaluations = lockedSession.answers.map(
        (a) => a.evaluation as InterviewEvaluation,
      );

      const report = await finishInterview({
        resumeText,
        jobDescriptionText,
        interviewType: lockedSession.interviewType as InterviewType,
        difficulty: lockedSession.difficulty as InterviewDifficulty,
        role: lockedSession.role,
        history: lockedHistory,
        evaluations: lockedEvaluations,
      });

      const averageScore =
        lockedSession.answers.length > 0
          ? Math.round(
              lockedSession.answers.reduce((sum, a) => sum + a.score, 0) /
                lockedSession.answers.length,
            )
          : report.overallScore;

      const persisted = await completeInterviewSession(
        user.id,
        lockedSession.id,
        {
          averageScore,
          finalSummary: report.summary,
          finalReport: report,
        },
        lock,
      );

      if (!persisted) {
        const latest = await getInterviewSession(user.id, lockedSession.id);
        if (latest?.finalReport) {
          const result = buildResult(latest, latest.finalReport);
          return jsonOk({
            result,
            saved: { id: latest.id, saved: Boolean(getDb()) },
          });
        }
        return jsonError(
          409,
          "INTERVIEW_STATE_CONFLICT",
          "This interview could not be finalized. Try again.",
        );
      }

      const updated = await getInterviewSession(user.id, lockedSession.id);
      const result = buildResult(
        (updated ?? lockedSession) as CompletedSession,
        report,
      );

      return jsonOk({
        result,
        saved: { id: lockedSession.id, saved: true },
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