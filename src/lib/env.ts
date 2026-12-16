/**
 * Server-side environment access.
 * Never import this file from a client component.
 */

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

export function getGeminiApiKey(): string | undefined {
  const key = process.env.GEMINI_API_KEY?.trim();
  return key ? key : undefined;
}

export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

export function isAiConfigured(): boolean {
  return Boolean(getGeminiApiKey());
}

export function getDatabaseUrl(): string | undefined {
  const url = process.env.DATABASE_URL?.trim();
  return url ? url : undefined;
}

export function isDatabaseConfigured(): boolean {
  return Boolean(getDatabaseUrl());
}

/** Secret used to sign the session cookie. Must be at least 32 characters. */
export function getAuthSecret(): string | undefined {
  const secret = process.env.AUTH_SECRET?.trim();
  return secret && secret.length >= 32 ? secret : undefined;
}

export function isAuthConfigured(): boolean {
  return Boolean(getAuthSecret());
}
