import { buildRoadmap } from "@/lib/ai/features/roadmap";
import { getClientIp } from "@/lib/server/client-ip";
import { BODY_LIMITS } from "@/lib/server/body-size";
import { checkCsrf } from "@/lib/server/csrf";
import { getAiRateLimits, tryConsumeRateLimit } from "@/lib/server/rate-limit";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { safeErrorMetadata } from "@/lib/server/safe-log";
import { saveRoadmap } from "@/lib/server/results";
import { getOwnedResume } from "@/lib/server/resumes";
import { getDb } from "@/lib/db";
import { acquireAiOperationLock, buildRoadmapLockKey } from "@/lib/server/ai-operation-lock";
import { releaseOperationLock } from "@/lib/server/operation-lock";
import type { OperationLockHandle } from "@/lib/server/operation-lock";
import { fieldErrorsFrom, roadmapSchema } from "@/lib/validations/schemas";

export async function POST(request: Request) {
  const csrf = checkCsrf(request);
  if (csrf) return csrf;
  try {
    const user = await requireUser();

    const ip = getClientIp(request);
    const limits = getAiRateLimits("heavy");
    const userCheck = await tryConsumeRateLimit(
      `ai:roadmap:user:${user.id}`,
      limits.user.limit,
      limits.user.windowSeconds,
    );
    if (!userCheck.ok) return userCheck.response;
    const ipCheck = await tryConsumeRateLimit(
      `ai:roadmap:ip:${ip}`,
      limits.ip.limit,
      limits.ip.windowSeconds,
    );
    if (!ipCheck.ok) return ipCheck.response;

    const body = await readJsonBody(request, BODY_LIMITS.large);
    if (!body.ok) return body.response;

    const parsed = roadmapSchema.safeParse(body.data);
    if (!parsed.success) {
      return jsonError(
        422,
        "VALIDATION_ERROR",
        "Check the highlighted fields.",
        fieldErrorsFrom(parsed.error),
      );
    }

    const input = parsed.data;

    const db = getDb();

    const lockKey = buildRoadmapLockKey(user.id, {
      resumeId: input.resumeId ?? null,
      resumeText: input.resumeText ?? null,
      interviewSessionId: input.interviewSessionId ?? null,
      targetRole: input.targetRole,
      currentLevel: input.currentLevel,
      timelineWeeks: input.timelineWeeks,
      weeklyHours: input.weeklyHours,
      missingSkills: input.missingSkills ?? null,
      weakTopics: input.weakTopics ?? null,
    });
    const acquired = await acquireAiOperationLock(lockKey, "roadmap-generate");
    if (!acquired.acquired) {
      return jsonError(
        409,
        "ANALYSIS_IN_PROGRESS",
        "A roadmap with these details is already being generated. Wait for it to finish.",
      );
    }
    const lock: OperationLockHandle = acquired.handle;

    try {
      // Resolve resume text after acquiring the lock.
      let resumeText: string | undefined;
      if (input.resumeId) {
        const resume = await getOwnedResume(user.id, input.resumeId);
        if (!resume) {
          return jsonError(404, "RESUME_NOT_FOUND", "This resume was not found.");
        }
        resumeText = resume.content;
      } else if (input.resumeText) {
        resumeText = input.resumeText;
      }

      // Weak topics from interview session if provided.
      let weakTopics = input.weakTopics;
      if (input.interviewSessionId && db) {
        const session = await db.interviewSession.findFirst({
          where: { id: input.interviewSessionId, userId: user.id },
          select: { finalReport: true },
        });
        const report = session?.finalReport as { weaknesses?: string[] } | null;
        if (report?.weaknesses?.length) {
          weakTopics = [weakTopics, ...report.weaknesses].filter(Boolean).join(", ");
        }
      }

      const roadmapInput = {
        ...input,
        resumeText,
        weakTopics,
      };

      const result = await buildRoadmap(roadmapInput);

      const saved = await saveRoadmap(
        {
          userId: user.id,
          title: `Career roadmap · ${input.targetRole}`,
          targetRole: input.targetRole,
          currentLevel: input.currentLevel,
          timelineWeeks: input.timelineWeeks,
          weeklyHours: input.weeklyHours,
          input: {
            targetRole: input.targetRole,
            currentLevel: input.currentLevel,
            timelineWeeks: input.timelineWeeks,
            weeklyHours: input.weeklyHours,
            missingSkills: input.missingSkills,
            weakTopics,
          },
          result,
        },
        lock,
      );

      return jsonOk(saved);
    } finally {
      try {
        await releaseOperationLock(lock);
      } catch (releaseError) {
        console.error("Operation lock release failed", safeErrorMetadata(releaseError));
      }
    }
  } catch (error) {
    return handleRouteError(error);
  }
}
