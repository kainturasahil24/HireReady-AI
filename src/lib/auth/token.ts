import { SignJWT, jwtVerify } from "jose";
import { SESSION_MAX_AGE } from "@/lib/auth/constants";
import { getAuthSecret } from "@/lib/env";

/**
 * JWT helpers for the session cookie. This file is safe to import from the
 * proxy (edge runtime) because it only uses `jose` and `process.env`.
 */

function secretKey(): Uint8Array | null {
  const secret = getAuthSecret();
  if (!secret) return null;
  return new TextEncoder().encode(secret);
}

export async function signSessionToken(userId: string): Promise<string | null> {
  const key = secretKey();
  if (!key) return null;
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE}s`)
    .sign(key);
}

/** Returns the user id when the token is valid, otherwise null. */
export async function verifySessionToken(token: string): Promise<string | null> {
  const key = secretKey();
  if (!key) return null;
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    return typeof payload.sub === "string" && payload.sub.length > 0
      ? payload.sub
      : null;
  } catch {
    return null;
  }
}
