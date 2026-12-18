import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";

import { AuthError } from "@/lib/auth/errors";
import { SESSION_COOKIE } from "@/lib/auth/constants";
import { verifyPassword } from "@/lib/auth/password";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { handleRouteError, jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { checkCsrf } from "@/lib/server/csrf";
import { enforceWriteRateLimit } from "@/lib/server/rate-limit";
import { getClientIp } from "@/lib/server/client-ip";
import { fieldErrorsFrom } from "@/lib/validations/schemas";
import { BODY_LIMITS } from "@/lib/server/body-size";

export class InvalidPasswordError extends Error {
  constructor() {
    super("Password is incorrect.");
    this.name = "InvalidPasswordError";
  }
}

const accountDeletionSchema = z.object({
  password: z.string().min(1, "Enter your password.").max(72),
});

export async function clearSessionCookie(): Promise<void> {
  try {
    const store = await cookies();
    store.set(SESSION_COOKIE, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
    });
  } catch {
    // Cookie clearing is best-effort when no request scope is available.
  }
}

/** Verify the password and delete the user and all owned records in one transaction. */
export async function deleteAccount(
  userId: string,
  password: string,
): Promise<void> {
  const db = getDb();
  if (!db) throw new Error("Database is not configured.");

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { passwordHash: true },
  });
  if (!user) {
    throw new AuthError("UNAUTHENTICATED", "Sign in to use this feature.");
  }

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) {
    throw new InvalidPasswordError();
  }

  await db.$transaction(async (tx) => {
    await tx.user.delete({ where: { id: userId } });
  });
}

/** Shared DELETE handler used by account deletion routes. */
export async function handleAccountDeletion(
  request: Request,
): Promise<NextResponse> {
  const csrf = checkCsrf(request);
  if (csrf) return csrf;

  try {
    const user = await requireUser();

    const body = await readJsonBody(request, BODY_LIMITS.auth);
    if (!body.ok) return body.response;

    const parsed = accountDeletionSchema.safeParse(body.data);
    if (!parsed.success) {
      return jsonError(
        422,
        "VALIDATION_ERROR",
        "Check the highlighted fields.",
        fieldErrorsFrom(parsed.error),
      );
    }

    const limited = await enforceWriteRateLimit(
      "account-delete",
      user.id,
      getClientIp(request),
      "write",
    );
    if (limited) return limited;

    try {
      await deleteAccount(user.id, parsed.data.password);
    } catch (error) {
      if (error instanceof InvalidPasswordError) {
        return jsonError(401, "INVALID_PASSWORD", "Password is incorrect.");
      }
      throw error;
    }

    await clearSessionCookie();
    return jsonOk({ deleted: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
