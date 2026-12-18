import { burnPasswordCheck, verifyPassword } from "@/lib/auth/password";
import { startSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { handleRouteError, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { fieldErrorsFrom, loginSchema } from "@/lib/validations/schemas";
import { getClientIp } from "@/lib/server/client-ip";
import { BODY_LIMITS } from "@/lib/server/body-size";
import { checkCsrf } from "@/lib/server/csrf";
import {
  getAuthRateLimits,
  tryConsumeRateLimit,
} from "@/lib/server/rate-limit";

const INVALID_MESSAGE = "Email or password is incorrect.";

/** POST /api/auth/login – check credentials and start a session. */
export async function POST(request: Request) {
  const csrf = checkCsrf(request);
  if (csrf) return csrf;

  const ip = getClientIp(request);
  const limits = getAuthRateLimits();

  // Per-IP protection runs before the body is parsed so invalid requests
  // cannot bypass the limiter.
  const ipCheck = await tryConsumeRateLimit(
    `login:ip:${ip}`,
    limits.login.ip.limit,
    limits.login.ip.windowSeconds,
  );
  if (!ipCheck.ok) return ipCheck.response;

  const body = await readJsonBody(request, BODY_LIMITS.auth);
  if (!body.ok) return body.response;

  const parsed = loginSchema.safeParse(body.data);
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

  const { email, password } = parsed.data;

  // Per-email protection against brute force of a single account.
  const emailCheck = await tryConsumeRateLimit(
    `login:email:${email.toLowerCase()}`,
    limits.login.email.limit,
    limits.login.email.windowSeconds,
  );
  if (!emailCheck.ok) return emailCheck.response;

  try {
    const user = await db.user.findUnique({
      where: { email },
      select: { id: true, email: true, name: true, createdAt: true, emailVerifiedAt: true, passwordHash: true },
    });

    if (!user) {
      // Spend the same time as a real check so the response does not reveal
      // whether the email exists.
      await burnPasswordCheck(password);
      return jsonError(401, "INVALID_CREDENTIALS", INVALID_MESSAGE);
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      return jsonError(401, "INVALID_CREDENTIALS", INVALID_MESSAGE);
    }

    await startSession(user.id);

    return jsonOk({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        createdAt: user.createdAt.toISOString(),
        emailVerifiedAt: user.emailVerifiedAt ? user.emailVerifiedAt.toISOString() : null,
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}