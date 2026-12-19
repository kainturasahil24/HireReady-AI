import { hashPassword } from "@/lib/auth/password";
import { startSession } from "@/lib/auth/session";
import { issueVerificationEmail } from "@/lib/server/email-verification";
import { getDb } from "@/lib/db";
import { handleRouteError, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { fieldErrorsFrom, signupSchema } from "@/lib/validations/schemas";
import { getClientIp } from "@/lib/server/client-ip";
import { BODY_LIMITS } from "@/lib/server/body-size";
import { checkCsrf } from "@/lib/server/csrf";
import {
  getAuthRateLimits,
  tryConsumeRateLimit,
} from "@/lib/server/rate-limit";

// One generic message for an existing email and for a create race, so the
// response does not confirm whether an email is registered.
const SIGNUP_FAILED_MESSAGE =
  "We could not create an account with this email. Try signing in, or use a different email.";

function signupFailed() {
  return jsonError(409, "SIGNUP_FAILED", SIGNUP_FAILED_MESSAGE);
}

/** POST /api/auth/signup – create an account and start a session. */
export async function POST(request: Request) {
  const csrf = checkCsrf(request);
  if (csrf) return csrf;

  const ip = getClientIp(request);
  const limits = getAuthRateLimits();

  // Per-IP protection runs before the body is parsed.
  const ipCheck = await tryConsumeRateLimit(
    `signup:ip:${ip}`,
    limits.signup.ip.limit,
    limits.signup.ip.windowSeconds,
  );
  if (!ipCheck.ok) return ipCheck.response;

  const body = await readJsonBody(request, BODY_LIMITS.auth);
  if (!body.ok) return body.response;

  const parsed = signupSchema.safeParse(body.data);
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

  const { email, password, name } = parsed.data;

  try {
    // Hash before the existence check so existing and new emails take a
    // similar amount of time (avoids a timing-based account oracle).
    const passwordHash = await hashPassword(password);

    const existing = await db.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) {
      return signupFailed();
    }

          const user = await db.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: { email, name: name ?? null, passwordHash },
          select: { id: true, email: true, name: true, createdAt: true, emailVerifiedAt: true },
        });
      await tx.userSettings.create({
        data: {
          id: created.id,
          fullName: name ?? null,
          email: created.email,
        },
      });
      return created;
    });

    await startSession(user.id);

    // Start verification email delivery after the account and session exist.
    // Delivery is best-effort and must never block or fail signup.
    try {
      await issueVerificationEmail(user.id);
    } catch {
      console.error("[signup] Verification email could not be sent.");
    }

    return jsonOk(
      {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          createdAt: user.createdAt.toISOString(),
          emailVerifiedAt: user.emailVerifiedAt ? user.emailVerifiedAt.toISOString() : null,
        },
      },
      201,
    );
  } catch (error) {
    // Unique constraint race: two signups with the same email at once.
    const message = error instanceof Error ? error.message : "";
    if (/P2002|unique constraint/i.test(message)) {
      return signupFailed();
    }
    return handleRouteError(error);
  }
}