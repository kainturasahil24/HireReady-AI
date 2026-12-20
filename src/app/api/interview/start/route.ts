import { startInterview } from "@/lib/ai/features/interview";
import { getClientIp } from "@/lib/server/client-ip";
import { BODY_LIMITS } from "@/lib/server/body-size";
import { checkCsrf } from "@/lib/server/csrf";
import { getAiRateLimits, tryConsumeRateLimit } from "@/lib/server/rate-limit";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { safeErrorMetadata } from "@/lib/server/safe-log";

import { getOwnedResume } from "@/lib/server/resumes";
import { getDb } from "@/lib/db";
import {
  fieldErrorsFrom,
  interviewStartSchema,
} from "@/lib/validations/schemas";
import type { InterviewQuestion } from "@/lib/ai/schemas";
import { createHash } from "node:crypto";
import {
  acquireAiOperationLock,
  buildInterviewStartLockKey,
} from "@/lib/server/ai-operation-lock";
import { releaseOperationLock } from "@/lib/server/operation-lock";
import { withOperationLockFence } from "@/lib/server/operation-lock";
import type { OperationLockHandle } from "@/lib/server/operation-lock";

export async function POST(request: Request) {
  const csrf = checkCsrf(request);
  if (csrf) return csrf;
  let lock: OperationLockHandle | null = null;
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

    // Resolve resume text and a stable identity without creating database rows.
    let resumeId: string | null = null;
    let resumeText = "";
    let resumeIdentity = "";
    if (input.resumeId) {
      const resume = await getOwnedResume(user.id, input.resumeId);
      if (!resume) {
        return jsonError(404, "RESUME_NOT_FOUND", "This resume was not found.");
      }
      resumeId = resume.id;
      resumeText = resume.content;
      resumeIdentity = `resume:${resume.id}`;
    } else if (input.resumeText) {
      resumeText = input.resumeText;
      resumeIdentity = `text:${createHash("sha256").update(resumeText).digest("hex")}`;
    }

    const jobDescriptionText = input.jobDescription?.trim() || undefined;
    const role =
      input.role?.trim() ||
      input.jobTitle?.trim() ||
      "the target role";

    const lockKey = buildInterviewStartLockKey(user.id, {
      resumeIdentity: resumeIdentity || "none",
      jobDescriptionText: jobDescriptionText ?? null,
      role,
      interviewType: input.interviewType,
      difficulty: input.difficulty,
      questionCount: input.questionCount,
    });

    const acquired = await acquireAiOperationLock(lockKey, "interview-start");
    if (!acquired.acquired) {
      return jsonError(
        409,
        "ANALYSIS_IN_PROGRESS",
        "This interview is already starting. Wait a moment and try again.",
      );
    }
    lock = acquired.handle;

    try {
      // Re-check ownership after acquiring the lock.
      if (input.resumeId) {
        const resume = await getOwnedResume(user.id, input.resumeId);
        if (!resume) {
          return jsonError(404, "RESUME_NOT_FOUND", "This resume was not found.");
        }
        resumeId = resume.id;
        resumeText = resume.content;
      }

      const result = await startInterview({
        resumeText,
        jobDescriptionText,
        interviewType: input.interviewType,
        difficulty: input.difficulty,
        questionCount: input.questionCount,
        role,
      });
      const question: InterviewQuestion = result.question;

      const db = getDb();
      if (!db) {
        throw new Error("Database is not configured.");
      }

      const setup = {
        resumeId,
        role,
        level: "mid",
        focus: "mixed",
        interviewType: input.interviewType,
        difficulty: input.difficulty,
        questionCount: input.questionCount,
        pendingQuestion: question,
      };

      const created = await withOperationLockFence(
        lock,
        async (tx) => {
          let finalResumeId = setup.resumeId;
          let finalJobDescriptionId: string | null = null;

          if (!finalResumeId && resumeText) {
            const row = await tx.resume.create({
              data: {
                userId: user.id,
                title: "Pasted resume",
                content: resumeText,
              },
              select: { id: true },
            });
            finalResumeId = row.id;
          }

          if (jobDescriptionText) {
            const row = await tx.jobDescription.create({
              data: {
                userId: user.id,
                title: input.jobTitle?.trim() || "Target job",
                company: input.company?.trim() || null,
                content: jobDescriptionText,
              },
              select: { id: true },
            });
            finalJobDescriptionId = row.id;
          }

          const session = await tx.interviewSession.create({
            data: {
              userId: user.id,
              resumeId: finalResumeId,
              jobDescriptionId: finalJobDescriptionId,
              role: setup.role,
              level: setup.level,
              focus: setup.focus,
              interviewType: setup.interviewType,
              difficulty: setup.difficulty,
              questionCount: setup.questionCount,
              pendingQuestion: setup.pendingQuestion
                ? (setup.pendingQuestion as unknown as import("@/generated/prisma/client").Prisma.InputJsonValue)
                : undefined,
            },
            select: { id: true },
          });

          return { sessionId: session.id };
        },
        { db },
      );

      return jsonOk({
        question,
        sessionId: created.sessionId,
        totalQuestions: input.questionCount,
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