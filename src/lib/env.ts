/**
 * Server-side environment access.
 * Never import this file from a client component.
 */

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

/** Default timeout for one Gemini request, in milliseconds. */
export const DEFAULT_GEMINI_TIMEOUT_MS = 60_000;
const MAX_GEMINI_TIMEOUT_MS = 600_000;

export function getGeminiApiKey(): string | undefined {
  const key = process.env.GEMINI_API_KEY?.trim();
  return key ? key : undefined;
}

export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

/** Configurable Gemini request timeout in milliseconds. */
export function getGeminiTimeoutMs(): number {
  const raw = process.env.GEMINI_TIMEOUT_MS?.trim();
  if (!raw) return DEFAULT_GEMINI_TIMEOUT_MS;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value <= 0) {
    return DEFAULT_GEMINI_TIMEOUT_MS;
  }
  return Math.min(value, MAX_GEMINI_TIMEOUT_MS);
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

/** Email provider name (e.g. "resend"). Optional; defaults to "resend". */
export function getEmailProviderName(): string | undefined {
  const value = process.env.EMAIL_PROVIDER?.trim().toLowerCase();
  return value ? value : undefined;
}

/** Email provider API key. Never exposed to the client. */
export function getEmailApiKey(): string | undefined {
  const value = process.env.EMAIL_API_KEY?.trim();
  return value ? value : undefined;
}

/** Sender address for outgoing email. */
export function getEmailFrom(): string | undefined {
  const value = process.env.EMAIL_FROM?.trim();
  return value ? value : undefined;
}

/** Base URL used to build verification and reset links. */
export function getAppUrl(): string {
  const value = process.env.APP_URL?.trim();
  if (value) return value.replace(/\/$/, "");
  return "http://localhost:3000";
}

export function isEmailConfigured(): boolean {
  return Boolean(getEmailApiKey() && getEmailFrom());
}
