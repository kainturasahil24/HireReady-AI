import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { getDb } from "@/lib/db";
import { BODY_LIMITS } from "@/lib/server/body-size";
import { checkCsrf } from "@/lib/server/csrf";
import { getClientIp } from "@/lib/server/client-ip";
import { enforceWriteRateLimit } from "@/lib/server/rate-limit";
import { z } from "zod";

const progressSchema = z.object({
  roadmapId: z.string().trim().min(1).max(64),
  completedTasks: z.array(z.string().trim().min(1).max(200)).max(200),
});

export async function POST(request: Request) {
  const csrf = checkCsrf(request);
  if (csrf) return csrf;
  try {
    const user = await requireUser();

    const limited = await enforceWriteRateLimit(
      "roadmap-progress",
      user.id,
      getClientIp(request),
      "write",
    );
    if (limited) return limited;
    const body = await readJsonBody(request, BODY_LIMITS.large);
    if (!body.ok) return body.response;

    const parsed = progressSchema.safeParse(body.data);
    if (!parsed.success) {
      return jsonError(422, "VALIDATION_ERROR", "Check the highlighted fields.");
    }

    const db = getDb();
    if (!db) {
      return jsonError(503, "DATABASE_NOT_CONFIGURED", "The database is not configured.");
    }

    const existing = await db.careerRoadmap.findFirst({
      where: { id: parsed.data.roadmapId, userId: user.id },
      select: { id: true },
    });
    if (!existing) {
      return jsonError(404, "ROADMAP_NOT_FOUND", "This roadmap was not found.");
    }

    await db.careerRoadmap.updateMany({
      where: { id: parsed.data.roadmapId, userId: user.id },
      data: { progress: parsed.data.completedTasks },
    });

    return jsonOk({ updated: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
