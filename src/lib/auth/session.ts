import { cookies } from "next/headers";
import { AuthError } from "@/lib/auth/errors";
import { safeErrorMetadata } from "@/lib/server/safe-log";
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE,
} from "@/lib/auth/constants";
import { signSessionToken, verifySessionToken } from "@/lib/auth/token";
import {
  createSessionRecord,
  deleteSessionRecord,
  findActiveSessionUser,
} from "@/lib/auth/session-store";
import type { AuthUser } from "@/lib/api-types";

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  };
}

/**
 * Create a server-side session row, sign its token and write the HttpOnly
 * cookie. Each call creates a separate session, so multiple devices can
 * stay signed in independently.
 */
export async function startSession(userId: string): Promise<void> {
  let sessionId: string;
  try {
    const session = await createSessionRecord(userId, SESSION_MAX_AGE);
    sessionId = session.sessionId;
  } catch {
    throw new AuthError(
      "SESSION_UNAVAILABLE",
      "Could not start a session. Try again later.",
    );
  }

  const token = await signSessionToken(userId, sessionId);
  if (!token) {
    await deleteSessionRecord(sessionId, userId).catch(() => {});
    throw new AuthError(
      "AUTH_NOT_CONFIGURED",
      "Authentication is not configured. Set AUTH_SECRET on the server.",
    );
  }
  const store = await cookies();
  store.set(SESSION_COOKIE, token, cookieOptions());
}

/**
 * Revoke the current server-side session and clear the cookie.
 * Other sessions of the same user are not affected.
 */
export async function endSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;

  if (token) {
    const payload = await verifySessionToken(token);
    if (payload) {
      try {
        await deleteSessionRecord(payload.sessionId, payload.userId);
      } catch {
        // Do not clear the cookie if the server-side row was not revoked.
        throw new AuthError(
          "SESSION_UNAVAILABLE",
          "Could not sign out. Try again later.",
        );
      }
    }
  }

  store.set(SESSION_COOKIE, "", { ...cookieOptions(), maxAge: 0 });
}

/**
 * Read the session cookie, verify the token and load the matching active
 * session and user in one query. Returns null when there is no valid,
 * unrevoked, unexpired session. Never reads passwordHash.
 */
export async function getCurrentUser(): Promise<AuthUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const payload = await verifySessionToken(token);
  if (!payload) return null;

  try {
    return await findActiveSessionUser(payload.sessionId, payload.userId);
  } catch (error) {
    console.error("[auth] Could not load the session user:", safeErrorMetadata(error));
    return null;
  }
}

/** API guard: returns the signed-in user or throws AuthError (401). */
export async function requireUser(): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) {
    throw new AuthError("UNAUTHENTICATED", "Sign in to use this feature.");
  }
  return user;
}
