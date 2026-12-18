import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { handleRouteError, jsonError, jsonOk } from "@/lib/http";
import { checkCsrf } from "@/lib/server/csrf";
import { getClientIp } from "@/lib/server/client-ip";
import {
  getAuthRateLimits,
  tryConsumeRateLimit,
} from "@/lib/server/rate-limit";
import { issueVerificationEmail } from "@/lib/server/email-verification";

export async function POST(request: Request) {
  const csrf = checkCsrf(request);
  if (csrf) return csrf;

  try {
    const user = await requireUser();

    const db = getDb();
    if (!db) {
      return jsonError(
        503,
        "DATABASE_NOT_CONFIGURED",
        "The database is not configured. Set DATABASE_URL on the server.",
      );
    }

    const ip = getClientIp(request);
    const limits = getAuthRateLimits();

    const ipCheck = await tryConsumeRateLimit(
      `resend-verification:ip:${ip}`,
      limits.resendVerification.ip.limit,
      limits.resendVerification.ip.windowSeconds,
    );
    if (!ipCheck.ok) return ipCheck.response;

    const userCheck = await tryConsumeRateLimit(
      `resend-verification:user:${user.id}`,
      limits.resendVerification.user.limit,
      limits.resendVerification.user.windowSeconds,
    );
    if (!userCheck.ok) return userCheck.response;

    const result = await issueVerificationEmail(user.id);
    if (!result.ok) {
      return jsonOk({ sent: false, error: result.error });
    }
    return jsonOk({ sent: true });
  } catch (error) {
    return handleRouteError(error);
  }
}