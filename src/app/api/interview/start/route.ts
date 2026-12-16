import { startInterview } from "@/lib/ai/features/interview";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import {
  createInterviewSession,
  type InterviewSetup,
} from "@/lib/server/interviews";
import { getOwnedResume } from "@/lib/server/resumes";
import { tryAcquireAnalysisLock, releaseAnalysisLock } from "@/lib/server/analysis-lock";
import { getDb } from "@/lib/db";
import {
  fieldErrorsFrom,
  interviewStartSchema,
} from "@/lib/validations/schemas";
import type { InterviewQuestion } from "@/lib/ai/schemas";
import crypto from "node:crypto";

export async function POST(request: Request) {
  try {
    const user = await requireUser();

    const body = await readJsonBody(request);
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
          console.error("[interview] Could not save pasted resume:", error);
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
          console.error("[interview] Could not save job description:", error);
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
    if (!tryAcquireAnalysisLock(lockKey)) {
      return jsonError(
        409,
        "ANALYSIS_IN_PROGRESS",
        "This interview is already starting. Wait a moment and try again.",
      );
    }

    let question: InterviewQuestion;
    try {
      const result = await startInterview({
        resumeText,
        jobDescriptionText,
        interviewType: input.interviewType,
        difficulty: input.difficulty,
        questionCount: input.questionCount,
        role,
      });
      question = result.question;
    } finally {
      // release after AI call; session creation follows
    }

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

    releaseAnalysisLock(lockKey);

    return jsonOk({ question, sessionId, totalQuestions: input.questionCount });
  } catch (error) {
    return handleRouteError(error);
  }
}