import { createHash, randomBytes } from "node:crypto";

/**
 * Number of random bytes in a generated token.
 * 32 bytes = 256 bits of entropy, encoded as 64 hex characters.
 */
const TOKEN_BYTES = 32;

/**
 * Generate a cryptographically secure token.
 * Returns the raw token (to be sent by email) and its SHA-256 hash
 * (to be stored in the database). The raw token is never persisted.
 */
export function generateToken(): { raw: string; hash: string } {
  const raw = randomBytes(TOKEN_BYTES).toString("hex");
  const hash = hashToken(raw);
  return { raw, hash };
}

/**
 * Hash a raw token using SHA-256.
 * Used to verify a token from an email link against the stored hash.
 */
export function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

/**
 * Token expiry durations in milliseconds.
 */
export const TOKEN_EXPIRY = {
  emailVerification: 24 * 60 * 60 * 1000, // 24 hours
  passwordReset: 60 * 60 * 1000, // 1 hour
} as const;