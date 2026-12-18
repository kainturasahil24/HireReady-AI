import { startInterview } from "@/lib/ai/features/interview";
import { getClientIp } from "@/lib/server/client-ip";
import { BODY_LIMITS } from "@/lib/server/body-size";
import { checkCsrf } from "@/lib/server/csrf";
import { getAiRateLimits, tryConsumeRateLimit } from "@/lib/server/rate-limit";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import {
  createInterviewSession,
  type InterviewSetup,
} from "@/lib/server/interviews";
import { getOwnedResume } from "@/lib/server/resumes";
import { withAnalysisLock } from "@/lib/server/analysis-lock";
import { getDb } from "@/lib/db";
import { safeErrorMetadata } from "@/lib/server/safe-log";
import {
  fieldErrorsFrom,
  interviewStartSchema,
} from "@/lib/validations/schemas";
import type { InterviewQuestion } from "@/lib/ai/schemas";
import crypto from "node:crypto";

export async function POST(request: Request) {
  const csrf = checkCsrf(request);
  if (csrf) return csrf;
  try {
    const user = await requireUser();

    const ip = getClientIp(request);
    const limits = getAiRateLimits("heavy");
    const userCheck = await tryConsumeRateLimit(
      `ai:interview-start:user:${user.id}`,
      limits.user.limit,
      limits.user.windowSeconds,
    );
    if (!userCheck.ok) return userCheck.response;
    const ipCheck = await tryConsumeRateLimit(
      `ai:interview-start:ip:${ip}`,
      limits.ip.limit,
      limits.ip.windowSeconds,
    );
    if (!ipCheck.ok) return ipCheck.response;

    const body = await readJsonBody(request, BODY_LIMITS.large);
    if (!body.ok) return body.response;

    const parsed = interviewStartSchema.safeParse(body.data);
    if (!parsed.success) {
      return jsonError(
        422,
        "VALIDATION_ERROR",
        "Check the highlighted fields.",
        fieldErrorsFrom(parsed.error),
      );
    }

    const input = parsed.data;

    // Resolve resume text and ownership.
    let resumeId: string | null = null;
    let resumeText = "";
    if (input.resumeId) {
      const resume = await getOwnedResume(user.id, input.resumeId);
      if (!resume) {
        return jsonError(404, "RESUME_NOT_FOUND", "This resume was not found.");
      }
      resumeId = resume.id;
      resumeText = resume.content;
    } else if (input.resumeText) {
      resumeText = input.resumeText;
      const db = getDb();
      if (db) {
        try {
          const row = await db.resume.create({
            data: {
              userId: user.id,
              title: "Pasted resume",
              content: resumeText,
            },
            select: { id: true },
          });
          resumeId = row.id;
        } catch (error) {
          console.error("[interview] Could not save pasted resume:", safeErrorMetadata(error));
        }
      }
    }

    // Resolve job description (optional).
    let jobDescriptionId: string | null = null;
    const jobDescriptionText = input.jobDescription?.trim() || undefined;
    if (jobDescriptionText) {
      const db = getDb();
      if (db) {
        try {
          const row = await db.jobDescription.create({
            data: {
              userId: user.id,
              title: input.jobTitle?.trim() || "Target job",
              company: input.company?.trim() || null,
              content: jobDescriptionText,
            },
            select: { id: true },
          });
          jobDescriptionId = row.id;
        } catch (error) {
          console.error("[interview] Could not save job description:", safeErrorMetadata(error));
        }
      }
    }

    const role =
      input.role?.trim() ||
      input.jobTitle?.trim() ||
      "the target role";

    // Concurrency lock.
    const lockKey = `interview:start:${user.id}:${crypto
      .createHash("sha256")
      .update(JSON.stringify({ resumeId, jobDescriptionId, input: parsed.data }))
      .digest("hex")}`;
    const locked = await withAnalysisLock(lockKey, async () => {
      const result = await startInterview({
        resumeText,
        jobDescriptionText,
        interviewType: input.interviewType,
        difficulty: input.difficulty,
        questionCount: input.questionCount,
        role,
      });
      const question: InterviewQuestion = result.question;

      const setup: InterviewSetup = {
        resumeId,
        jobDescriptionId,
        role,
        level: "mid",
        focus: "mixed",
        interviewType: input.interviewType,
        difficulty: input.difficulty,
        questionCount: input.questionCount,
        pendingQuestion: question,
      };

      const sessionId = await createInterviewSession(user.id, setup);
      return jsonOk({ question, sessionId, totalQuestions: input.questionCount });
    });

    if (!locked.acquired) {
      return jsonError(
        409,
        "ANALYSIS_IN_PROGRESS",
        "This interview is already starting. Wait a moment and try again.",
      );
    }

    return locked.value;
  } catch (error) {
    return handleRouteError(error);
  }
}