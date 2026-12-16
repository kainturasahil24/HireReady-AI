import { cookies } from "next/headers";
import { AuthError } from "@/lib/auth/errors";
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE,
} from "@/lib/auth/constants";
import { signSessionToken, verifySessionToken } from "@/lib/auth/token";
import type { AuthUser } from "@/lib/api-types";
import { getDb } from "@/lib/db";

const userSelect = {
  id: true,
  email: true,
  name: true,
  createdAt: true,
} as const;

function toAuthUser(row: {
  id: string;
  email: string;
  name: string | null;
  createdAt: Date;
}): AuthUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    createdAt: row.createdAt.toISOString(),
  };
}

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  };
}

/** Sign a token for the user and write the HTTP-only session cookie. */
export async function startSession(userId: string): Promise<void> {
  const token = await signSessionToken(userId);
  if (!token) {
    throw new AuthError(
      "AUTH_NOT_CONFIGURED",
      "Authentication is not configured. Set AUTH_SECRET on the server.",
    );
  }
  const store = await cookies();
  store.set(SESSION_COOKIE, token, cookieOptions());
}

/** Remove the session cookie. */
export async function endSession(): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, "", { ...cookieOptions(), maxAge: 0 });
}

/**
 * Read the session cookie, verify the token and load the matching user.
 * Returns null when there is no valid session. Never reads passwordHash.
 */
export async function getCurrentUser(): Promise<AuthUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const userId = await verifySessionToken(token);
  if (!userId) return null;

  const db = getDb();
  if (!db) return null;

  try {
    const row = await db.user.findUnique({
      where: { id: userId },
      select: userSelect,
    });
    return row ? toAuthUser(row) : null;
  } catch (error) {
    console.error("[auth] Could not load the session user:", error);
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
