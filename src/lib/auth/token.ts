import { SignJWT, jwtVerify } from "jose";
import { SESSION_MAX_AGE } from "@/lib/auth/constants";
import { getAuthSecret } from "@/lib/env";

/**
 * JWT helpers for the session cookie. This file is safe to import from the
 * proxy (edge runtime) because it only uses `jose` and `process.env`.
 *
 * The token carries the user id (`sub`) and the server-side session id
 * (`sid`). The sid is only inside the HttpOnly cookie, never in responses
 * or logs. Session validity is checked against the Session table.
 */

export type SessionTokenPayload = {
  userId: string;
  sessionId: string;
};

function secretKey(): Uint8Array | null {
  const secret = getAuthSecret();
  if (!secret) return null;
  return new TextEncoder().encode(secret);
}

export async function signSessionToken(
  userId: string,
  sessionId: string,
): Promise<string | null> {
  const key = secretKey();
  if (!key) return null;
  return new SignJWT({ sid: sessionId })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE}s`)
    .sign(key);
}

/** Returns the token payload when the signature and expiry are valid. */
export async function verifySessionToken(
  token: string,
): Promise<SessionTokenPayload | null> {
  const key = secretKey();
  if (!key) return null;
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    if (
      typeof payload.sub === "string" &&
      payload.sub.length > 0 &&
      typeof payload.sid === "string" &&
      payload.sid.length > 0
    ) {
      return { userId: payload.sub, sessionId: payload.sid };
    }
    return null;
  } catch {
    return null;
  }
}
