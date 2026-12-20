import { getClientIp } from "@/lib/server/client-ip";
import { BODY_LIMITS } from "@/lib/server/body-size";
import { checkCsrf } from "@/lib/server/csrf";
import { getAiRateLimits, tryConsumeRateLimit } from "@/lib/server/rate-limit";

import { improveResume, regenerateImprovement } from "@/lib/ai/features/improve-resume";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { safeErrorMetadata } from "@/lib/server/safe-log";
import { valueAppearsInText } from "@/lib/jobs/skill-matcher";
import { getOwnedResume, resumeSourceFormat } from "@/lib/server/resumes";
import { saveResumeAnalysis } from "@/lib/server/results";
import { acquireAiOperationLock, buildResumeImproveLockKey } from "@/lib/server/ai-operation-lock";
import { releaseOperationLock } from "@/lib/server/operation-lock";
import type { OperationLockHandle } from "@/lib/server/operation-lock";
import { fieldErrorsFrom, resumeImproveSchema } from "@/lib/validations/schemas";
import {
  MAX_ANALYSIS_TEXT_CHARS,
  MIN_EXTRACTED_TEXT_CHARS,
} from "@/lib/resume/constants";
import type { ImprovementSection } from "@/lib/ai/schemas";
import type { ImproveTone } from "@/lib/validations/schemas";

export async function POST(request: Request) {
  const csrf = checkCsrf(request);
  if (csrf) return csrf;
  let lock: OperationLockHandle | null = null;
  try {
    const user = await requireUser();

    const ip = getClientIp(request);
    const limits = getAiRateLimits("heavy");
    const userCheck = await tryConsumeRateLimit(
      `ai:improve:user:${user.id}`,
      limits.user.limit,
      limits.user.windowSeconds,
    );
    if (!userCheck.ok) return userCheck.response;
    const ipCheck = await tryConsumeRateLimit(
      `ai:improve:ip:${ip}`,
      limits.ip.limit,
      limits.ip.windowSeconds,
    );
    if (!ipCheck.ok) return ipCheck.response;

    const body = await readJsonBody(request, BODY_LIMITS.large);
    if (!body.ok) return body.response;

    const parsed = resumeImproveSchema.safeParse(body.data);
    if (!parsed.success) {
      return jsonError(
        422,
        "VALIDATION_ERROR",
        "Check the highlighted fields.",
        fieldErrorsFrom(parsed.error),
      );
    }

    const {
      resumeId,
      resumeText,
      targetRole,
      jobDescription,
      tone,
      regenerate,
    } = parsed.data;

    let resumeRow = null;
    let fullResumeText = resumeText ?? "";
    if (resumeId) {
      const row = await getOwnedResume(user.id, resumeId);
      if (!row) {
        return jsonError(
          404,
          "RESUME_NOT_FOUND",
          "Resume not found. Upload a resume first.",
        );
      }
      if (row.content.trim().length < MIN_EXTRACTED_TEXT_CHARS) {
        return jsonError(
          422,
          "RESUME_TEXT_TOO_SHORT",
          "The saved resume text is too short to improve.",
        );
      }
      resumeRow = row;
      fullResumeText = row.content;
    }

    const resumeContent = fullResumeText.slice(0, MAX_ANALYSIS_TEXT_CHARS);
    if (resumeContent.trim().length < MIN_EXTRACTED_TEXT_CHARS) {
      return jsonError(
        422,
        "RESUME_TEXT_TOO_SHORT",
        "The resume text is too short to improve.",
      );
    }

    const lockKey = buildResumeImproveLockKey(user.id, {
      resumeId: resumeRow?.id ?? null,
      resumeText: resumeContent,
      tone,
      targetRole: targetRole ?? null,
      jobDescription: jobDescription ?? null,
      regenerate: regenerate ?? null,
    });
    const acquired = await acquireAiOperationLock(lockKey, "resume-improve");
    if (!acquired.acquired) {
      return jsonError(
        409,
        "ANALYSIS_IN_PROGRESS",
        "An improvement request is already running. Please wait.",
      );
    }
    const lockHandle: OperationLockHandle = acquired.handle;
    lock = lockHandle;

    if (regenerate) {
      if (!valueAppearsInText(regenerate.original, fullResumeText)) {
        return jsonError(
          422,
          "ORIGINAL_TEXT_NOT_FOUND",
          "This original text was not found in your resume.",
        );
      }
      const suggestion = await regenerateImprovement({
        resumeText: resumeContent,
        section: regenerate.section as ImprovementSection,
        original: regenerate.original,
        previous: regenerate.previous,
        tone: tone as ImproveTone,
        targetRole: targetRole ?? undefined,
        jobDescription: jobDescription ?? undefined,
      });
      return jsonOk({ suggestion });
    }

    const result = await improveResume({
      resumeText: resumeContent,
      tone: tone as ImproveTone,
      targetRole: targetRole ?? undefined,
      jobDescription: jobDescription ?? undefined,
    });

    const roleLabel = targetRole ?? resumeRow?.title ?? null;
    const title = roleLabel
      ? `Resume improvement · ${roleLabel}`
      : "Resume improvement";

    const saved = await saveResumeAnalysis(
      {
        userId: user.id,
        type: "RESUME_IMPROVEMENT",
        title,
        score: null,
        ...(resumeRow
          ? { resumeId: resumeRow.id }
          : {
              resume: {
                title: targetRole ? `Resume · ${targetRole}` : "Resume",
                content: resumeContent,
              },
            }),
        input: {
          source: resumeRow ? resumeSourceFormat(resumeRow) : "text",
          resumeId: resumeRow?.id ?? null,
          fileName: resumeRow?.fileName ?? null,
          tone,
          targetRole: targetRole ?? null,
          jobDescriptionCharacters: jobDescription?.length ?? 0,
          resumeCharacters: fullResumeText.length,
          analyzedCharacters: resumeContent.length,
          truncated: fullResumeText.length > resumeContent.length,
          suggestions: result.suggestions.length,
        },
        result,
      },
      lock,
    );

    return jsonOk(saved);
  } catch (error) {
    return handleRouteError(error);
  } finally {
    if (lock) {
      try {
        await releaseOperationLock(lock);
      } catch (releaseError) {
        console.error("Operation lock release failed", safeErrorMetadata(releaseError));
      }
    }
  }
}
