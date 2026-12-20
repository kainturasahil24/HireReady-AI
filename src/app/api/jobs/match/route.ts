import { matchJob } from "@/lib/ai/features/match-job";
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
import { acquireAiOperationLock, buildJobMatchLockKey } from "@/lib/server/ai-operation-lock";
import { releaseOperationLock } from "@/lib/server/operation-lock";
import type { OperationLockHandle } from "@/lib/server/operation-lock";
import { getOwnedResume, resumeSourceFormat } from "@/lib/server/resumes";
import { fieldErrorsFrom, jobMatchSchema } from "@/lib/validations/schemas";

export async function POST(request: Request) {
  const csrf = checkCsrf(request);
  if (csrf) return csrf;
  try {
    const user = await requireUser();

    const ip = getClientIp(request);
    const limits = getAiRateLimits("heavy");
    const userCheck = await tryConsumeRateLimit(
      `ai:match:user:${user.id}`,
      limits.user.limit,
      limits.user.windowSeconds,
    );
    if (!userCheck.ok) return userCheck.response;
    const ipCheck = await tryConsumeRateLimit(
      `ai:match:ip:${ip}`,
      limits.ip.limit,
      limits.ip.windowSeconds,
    );
    if (!ipCheck.ok) return ipCheck.response;

    const body = await readJsonBody(request, BODY_LIMITS.large);
    if (!body.ok) return body.response;

    const parsed = jobMatchSchema.safeParse(body.data);
    if (!parsed.success) {
      return jsonError(
        422,
        "VALIDATION_ERROR",
        "Check the highlighted fields.",
        fieldErrorsFrom(parsed.error),
      );
    }

    const { resumeId, resumeText, jobDescription, jobTitle, company } = parsed.data;

    /* ---------------- Resolve the resume (owned by this user only) ---------------- */
    let resumeContent = resumeText ?? "";
    let resumeRow: Awaited<ReturnType<typeof getOwnedResume>> = null;

    if (resumeId) {
      resumeRow = await getOwnedResume(user.id, resumeId);
      if (!resumeRow) {
        return jsonError(
          404,
          "RESUME_NOT_FOUND",
          "Resume not found. Upload the resume again and retry.",
        );
      }
      if (resumeRow.content.length < MIN_EXTRACTED_TEXT_CHARS) {
        return jsonError(
          422,
          "RESUME_TEXT_TOO_SHORT",
          "This resume has too little text to analyze. Upload a resume with more detail.",
        );
      }
      resumeContent = resumeRow.content.slice(0, MAX_ANALYSIS_TEXT_CHARS);
    }

    const lockKey = buildJobMatchLockKey(user.id, {
      resumeId: resumeRow?.id ?? null,
      resumeContent,
      jobDescription,
      jobTitle,
      company,
    });
    const acquired = await acquireAiOperationLock(lockKey, "job-match");
    if (!acquired.acquired) {
      return jsonError(
        409,
        "ANALYSIS_IN_PROGRESS",
        "This job match is already running. Wait for it to finish.",
      );
    }
    const lock: OperationLockHandle = acquired.handle;

    try {
      const result = await matchJob({
        resumeText: resumeContent,
        jobDescription,
        jobTitle,
        company,
      });

      const roleLabel = jobTitle ?? resumeRow?.title ?? "Job description";
      const title = company
        ? `Job match · ${roleLabel} at ${company}`
        : `Job match · ${roleLabel}`;

      const saved = await saveResumeAnalysis(
        {
          userId: user.id,
          type: "JOB_MATCH",
          title,
          score: result.matchPercentage,
          ...(resumeRow
            ? { resumeId: resumeRow.id }
            : {
                resume: {
                  title: jobTitle ? `Resume · ${jobTitle}` : "Resume",
                  content: resumeContent,
                },
              }),
          jobDescription: {
            title: jobTitle ?? "Job description",
            company: company ?? null,
            content: jobDescription,
          },
          input: {
            source: resumeRow ? resumeSourceFormat(resumeRow) : "text",
            resumeId: resumeRow?.id ?? null,
            fileName: resumeRow?.fileName ?? null,
            jobTitle: jobTitle ?? null,
            company: company ?? null,
            resumeCharacters: resumeRow?.content.length ?? resumeContent.length,
            analyzedCharacters: resumeContent.length,
            truncated: (resumeRow?.content.length ?? resumeContent.length) > resumeContent.length,
            jobDescriptionCharacters: jobDescription.length,
            requiredSkills: result.requiredSkills.length,
            preferredSkills: result.preferredSkills.length,
            matchedSkills: result.matchedSkills.length,
            missingSkills: result.missingSkills.map((skill) => skill.name),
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
