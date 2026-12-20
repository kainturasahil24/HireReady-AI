import { analyzeResume } from "@/lib/ai/features/analyze-resume";
import { getClientIp } from "@/lib/server/client-ip";
import { BODY_LIMITS } from "@/lib/server/body-size";
import { checkCsrf } from "@/lib/server/csrf";
import { getAiRateLimits, tryConsumeRateLimit } from "@/lib/server/rate-limit";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { safeErrorMetadata } from "@/lib/server/safe-log";
import {
  MAX_ANALYSIS_TEXT_CHARS,
  MIN_EXTRACTED_TEXT_CHARS,
} from "@/lib/resume/constants";
import { saveResumeAnalysis } from "@/lib/server/results";
import { acquireAiOperationLock, buildResumeAnalysisLockKey } from "@/lib/server/ai-operation-lock";
import { releaseOperationLock } from "@/lib/server/operation-lock";
import type { OperationLockHandle } from "@/lib/server/operation-lock";
import {
  findExistingResumeAnalysis,
  getOwnedResume,
  resumeSourceFormat,
} from "@/lib/server/resumes";
import {
  fieldErrorsFrom,
  resumeAnalyzeSchema,
} from "@/lib/validations/schemas";


export async function POST(request: Request) {
  const csrf = checkCsrf(request);
  if (csrf) return csrf;
  try {
    const user = await requireUser();

    const ip = getClientIp(request);
    const limits = getAiRateLimits("heavy");
    const userCheck = await tryConsumeRateLimit(
      `ai:analyze:user:${user.id}`,
      limits.user.limit,
      limits.user.windowSeconds,
    );
    if (!userCheck.ok) return userCheck.response;
    const ipCheck = await tryConsumeRateLimit(
      `ai:analyze:ip:${ip}`,
      limits.ip.limit,
      limits.ip.windowSeconds,
    );
    if (!ipCheck.ok) return ipCheck.response;

    const body = await readJsonBody(request, BODY_LIMITS.large);
    if (!body.ok) return body.response;

    const parsed = resumeAnalyzeSchema.safeParse(body.data);
    if (!parsed.success) {
      return jsonError(
        422,
        "VALIDATION_ERROR",
        "Check the highlighted fields.",
        fieldErrorsFrom(parsed.error),
      );
    }

    const { resumeId, resumeText, targetRole } = parsed.data;

    /* ---------------- Uploaded resume flow (resumeId) ---------------- */
    if (resumeId) {
      const resume = await getOwnedResume(user.id, resumeId);
      if (!resume) {
        return jsonError(
          404,
          "RESUME_NOT_FOUND",
          "Resume not found. Upload the resume again.",
        );
      }

      // Avoid duplicate AI calls: return the saved analysis for this resume.
      const existing = await findExistingResumeAnalysis(user.id, resume.id);
      if (existing) {
        return jsonOk({
          id: existing.id,
          saved: true,
          duplicate: true,
          result: existing.result,
        });
      }

      if (resume.content.length < MIN_EXTRACTED_TEXT_CHARS) {
        return jsonError(
          422,
          "RESUME_TEXT_TOO_SHORT",
          "This resume has too little text to analyze. Upload a resume with more detail.",
        );
      }

      const lockKey = buildResumeAnalysisLockKey(user.id, { resumeId: resume.id });
      const acquired = await acquireAiOperationLock(lockKey, "resume-analysis");
      if (!acquired.acquired) {
        return jsonError(
          409,
          "ANALYSIS_IN_PROGRESS",
          "This resume is already being analyzed. Wait for it to finish.",
        );
      }
      const lock: OperationLockHandle = acquired.handle;

      try {
        // Another request may have finished between the check and the lock.
        const existingAfterLock = await findExistingResumeAnalysis(
          user.id,
          resume.id,
        );
        if (existingAfterLock) {
          return jsonOk({
            id: existingAfterLock.id,
            saved: true,
            duplicate: true,
            result: existingAfterLock.result,
          });
        }

        const analysisText = resume.content.slice(0, MAX_ANALYSIS_TEXT_CHARS);
        const result = await analyzeResume({ resumeText: analysisText, targetRole });
        const saved = await saveResumeAnalysis(
          {
            userId: user.id,
            type: "RESUME_ANALYSIS",
            title: targetRole
              ? `Resume analysis · ${targetRole}`
              : `Resume analysis · ${resume.title}`,
            score: result.overallScore,
            resumeId: resume.id,
            input: {
              source: resumeSourceFormat(resume),
              resumeId: resume.id,
              fileName: resume.fileName,
              pageCount: resume.pageCount,
              targetRole: targetRole ?? null,
              resumeCharacters: resume.content.length,
              analyzedCharacters: analysisText.length,
              truncated: resume.content.length > analysisText.length,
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
    }

    /* ---------------- Pasted text flow (resumeText) ---------------- */
    const text = resumeText ?? "";
    const lockKey = buildResumeAnalysisLockKey(user.id, {
      resumeText: text,
      targetRole,
    });
    const acquired = await acquireAiOperationLock(lockKey, "resume-analysis");
    if (!acquired.acquired) {
      return jsonError(
        409,
        "ANALYSIS_IN_PROGRESS",
        "This resume is already being analyzed. Wait for it to finish.",
      );
    }
    const lock: OperationLockHandle = acquired.handle;

    try {
      const result = await analyzeResume({ resumeText: text, targetRole });
      const saved = await saveResumeAnalysis(
        {
          userId: user.id,
          type: "RESUME_ANALYSIS",
          title: targetRole
            ? `Resume analysis · ${targetRole}`
            : "Resume analysis",
          score: result.overallScore,
          resume: {
            title: targetRole ? `Resume · ${targetRole}` : "Resume",
            content: text,
          },
          input: {
            source: "text",
            targetRole: targetRole ?? null,
            resumeCharacters: text.length,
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
