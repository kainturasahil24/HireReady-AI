import { buildRoadmap } from "@/lib/ai/features/roadmap";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { saveRoadmap } from "@/lib/server/results";
import { getOwnedResume } from "@/lib/server/resumes";
import { getDb } from "@/lib/db";
import { fieldErrorsFrom, roadmapSchema } from "@/lib/validations/schemas";

export async function POST(request: Request) {
  try {
    const user = await requireUser();

    const body = await readJsonBody(request);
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

    // Resolve resume text.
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
    const db = getDb();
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

    const saved = await saveRoadmap({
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
    });

    return jsonOk(saved);
  } catch (error) {
    return handleRouteError(error);
  }
}
