import { createHash } from "node:crypto";

import { acquireOperationLock, getAiOperationLockLeaseMs } from "@/lib/server/operation-lock";

export function buildResumeAnalysisLockKey(
  userId: string,
  identity: { resumeId?: string; resumeText?: string; targetRole?: string | null },
): string {
  if (identity.resumeId) {
    return `ai:analyze:resume:${userId}:${identity.resumeId}`;
  }
  const textHash = createHash("sha256")
    .update(identity.resumeText ?? "")
    .digest("hex");
  return `ai:analyze:text:${userId}:${textHash}:${identity.targetRole ?? ""}`;
}

export function buildResumeImproveLockKey(
  userId: string,
  identity: {
    resumeId?: string | null;
    resumeText: string;
    tone: string;
    targetRole?: string | null;
    jobDescription?: string | null;
    regenerate?: unknown;
  },
): string {
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        resumeId: identity.resumeId ?? null,
        resumeText: identity.resumeText,
        tone: identity.tone,
        targetRole: identity.targetRole ?? null,
        jobDescription: identity.jobDescription ?? null,
        regenerate: identity.regenerate ?? null,
      }),
    )
    .digest("hex");
  return `ai:improve:${userId}:${fingerprint}`;
}

export function buildJobMatchLockKey(
  userId: string,
  identity: {
    resumeId?: string | null;
    resumeContent: string;
    jobDescription: string;
    jobTitle?: string | null;
    company?: string | null;
  },
): string {
  const fingerprint = createHash("sha256")
    .update(
      [
        identity.resumeId ?? identity.resumeContent,
        identity.jobDescription,
        identity.jobTitle ?? "",
        identity.company ?? "",
      ].join("\n"),
    )
    .digest("hex");
  return `ai:match:${userId}:${fingerprint}`;
}

export function buildRoadmapLockKey(
  userId: string,
  identity: {
    resumeId?: string | null;
    resumeText?: string | null;
    interviewSessionId?: string | null;
    targetRole: string;
    currentLevel: string;
    timelineWeeks: number;
    weeklyHours: number;
    missingSkills?: string | null;
    weakTopics?: string | null;
  },
): string {
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        resumeId: identity.resumeId ?? null,
        resumeText: identity.resumeText ?? null,
        interviewSessionId: identity.interviewSessionId ?? null,
        targetRole: identity.targetRole,
        currentLevel: identity.currentLevel,
        timelineWeeks: identity.timelineWeeks,
        weeklyHours: identity.weeklyHours,
        missingSkills: identity.missingSkills ?? null,
        weakTopics: identity.weakTopics ?? null,
      }),
    )
    .digest("hex");
  return `ai:roadmap:${userId}:${fingerprint}`;
}

export function buildInterviewStartLockKey(
  userId: string,
  identity: {
    resumeIdentity: string;
    jobDescriptionText?: string | null;
    role: string;
    interviewType: string;
    difficulty: string;
    questionCount: number;
  },
): string {
  const jobHash = identity.jobDescriptionText
    ? createHash("sha256").update(identity.jobDescriptionText).digest("hex")
    : "none";
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        resumeIdentity: identity.resumeIdentity,
        jobHash,
        role: identity.role,
        interviewType: identity.interviewType,
        difficulty: identity.difficulty,
        questionCount: identity.questionCount,
      }),
    )
    .digest("hex");
  return `ai:interview:start:${userId}:${fingerprint}`;
}

export function buildInterviewAnswerLockKey(
  userId: string,
  sessionId: string,
  position: number,
  question: string,
): string {
  const questionHash = createHash("sha256").update(question).digest("hex");
  return `ai:interview:answer:${userId}:${sessionId}:${position}:${questionHash}`;
}

export function buildInterviewFinishLockKey(
  userId: string,
  sessionId: string,
): string {
  return `ai:interview:finish:${userId}:${sessionId}`;
}

export async function acquireAiOperationLock(key: string, purpose: string) {
  return acquireOperationLock(key, purpose, {
    leaseMs: getAiOperationLockLeaseMs(),
  });
}