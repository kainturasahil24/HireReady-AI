import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { getOwnedResume } from "@/lib/server/resumes";
import {
  getOwnedImprovementAnalysis,
  saveAcceptedChange,
} from "@/lib/server/improvements";
import { valueAppearsInText } from "@/lib/jobs/skill-matcher";
import { BODY_LIMITS } from "@/lib/server/body-size";
import { checkCsrf } from "@/lib/server/csrf";
import { getClientIp } from "@/lib/server/client-ip";
import { enforceWriteRateLimit } from "@/lib/server/rate-limit";
import { acceptImprovementSchema, fieldErrorsFrom } from "@/lib/validations/schemas";

export async function POST(request: Request) {
  const csrf = checkCsrf(request);
  if (csrf) return csrf;
  try {
    const user = await requireUser();

    const limited = await enforceWriteRateLimit(
      "improve-accept",
      user.id,
      getClientIp(request),
      "write",
    );
    if (limited) return limited;

    const body = await readJsonBody(request, BODY_LIMITS.standard);
    if (!body.ok) return body.response;

    const parsed = acceptImprovementSchema.safeParse(body.data);
    if (!parsed.success) {
      return jsonError(
        422,
        "VALIDATION_ERROR",
        "Check the highlighted fields.",
        fieldErrorsFrom(parsed.error),
      );
    }

    const { analysisId, section, originalText, improvedText } = parsed.data;

    const analysis = await getOwnedImprovementAnalysis(user.id, analysisId);
    if (!analysis) {
      return jsonError(
        404,
        "RESULT_NOT_FOUND",
        "Improvement result not found.",
      );
    }
    if (!analysis.resumeId) {
      return jsonError(
        422,
        "RESUME_NOT_LINKED",
        "The original resume for this result is not available.",
      );
    }

    const resume = await getOwnedResume(user.id, analysis.resumeId);
    if (!resume) {
      return jsonError(
        404,
        "RESUME_NOT_FOUND",
        "The original resume for this result was not found.",
      );
    }

    if (!valueAppearsInText(originalText, resume.content)) {
      return jsonError(
        422,
        "ORIGINAL_TEXT_NOT_FOUND",
        "This original text was not found in your resume, so it cannot be accepted.",
      );
    }

    const saved = await saveAcceptedChange({
      userId: user.id,
      resumeId: resume.id,
      analysisId: analysis.id,
      section,
      originalText,
      improvedText,
    });

    return jsonOk(
      { id: saved.id, accepted: true, updatedExisting: !saved.created },
      saved.created ? 201 : 200,
    );
  } catch (error) {
    return handleRouteError(error);
  }
}