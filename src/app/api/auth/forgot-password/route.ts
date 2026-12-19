import { getDb } from "@/lib/db";
import { handleRouteError, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { fieldErrorsFrom, forgotPasswordSchema } from "@/lib/validations/schemas";
import { checkCsrf } from "@/lib/server/csrf";
import { getClientIp } from "@/lib/server/client-ip";
import {
  getAuthRateLimits,
  tryConsumeRateLimit,
} from "@/lib/server/rate-limit";
import { requestPasswordReset } from "@/lib/server/password-reset";

export async function POST(request: Request) {
  const csrf = checkCsrf(request);
  if (csrf) return csrf;

  const ip = getClientIp(request);
  const limits = getAuthRateLimits();

  const ipCheck = await tryConsumeRateLimit(
    `forgot-password:ip:${ip}`,
    limits.forgotPassword.ip.limit,
    limits.forgotPassword.ip.windowSeconds,
  );
  if (!ipCheck.ok) return ipCheck.response;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = forgotPasswordSchema.safeParse(body.data);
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
    // Rate limit per email as well to prevent abuse, without leaking existence.
    const emailCheck = await tryConsumeRateLimit(
      `forgot-password:email:${parsed.data.email}`,
      limits.forgotPassword.ip.limit,
      limits.forgotPassword.ip.windowSeconds,
    );
    if (!emailCheck.ok) return emailCheck.response;

    // The public response stays identical whether or not an account exists or
    // email delivery succeeds, so account existence and provider failures are
    // not revealed to the caller.
    const resetResult = await requestPasswordReset(parsed.data.email);
    if (!resetResult.ok) {
      // Delivery failed. Keep the same public response so account existence
      // and provider failures are not revealed.
    }
    return jsonOk({
      message: "If an account exists for that email, a reset link has been sent.",
    });
  } catch (error) {
    return handleRouteError(error);
  }
}