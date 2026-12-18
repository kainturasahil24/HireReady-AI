import { getDb } from "@/lib/db";
import { handleRouteError, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { fieldErrorsFrom, verifyEmailSchema } from "@/lib/validations/schemas";
import { checkCsrf } from "@/lib/server/csrf";
import { getClientIp } from "@/lib/server/client-ip";
import {
  getAuthRateLimits,
  tryConsumeRateLimit,
} from "@/lib/server/rate-limit";
import { verifyEmailToken } from "@/lib/server/email-verification";

export async function POST(request: Request) {
  const csrf = checkCsrf(request);
  if (csrf) return csrf;

  const ip = getClientIp(request);
  const limits = getAuthRateLimits();
  const ipCheck = await tryConsumeRateLimit(
    `verify-email:ip:${ip}`,
    limits.verifyEmail.ip.limit,
    limits.verifyEmail.ip.windowSeconds,
  );
  if (!ipCheck.ok) return ipCheck.response;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = verifyEmailSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError(
      422,
      "VALIDATION_ERROR",
      "Check the highlighted fields.",
      fieldErrorsFrom(parsed.error),
    );
  }

  const db = getDb();
  if (!db) {
    return jsonError(
      503,
      "DATABASE_NOT_CONFIGURED",
      "The database is not configured. Set DATABASE_URL on the server.",
    );
  }

  try {
    const ok = await verifyEmailToken(parsed.data.token);
    if (!ok) {
      return jsonError(400, "INVALID_TOKEN", "This verification link is invalid or has expired.");
    }
    return jsonOk({ verified: true });
  } catch (error) {
    return handleRouteError(error);
  }
}