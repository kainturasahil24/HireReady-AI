/**
 * Server-side environment access.
 * Never import this file from a client component.
 */

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

/** Default timeout for one Gemini request, in milliseconds. */
export const DEFAULT_GEMINI_TIMEOUT_MS = 60_000;
const MAX_GEMINI_TIMEOUT_MS = 600_000;

/**
 * Default PostgreSQL operation-lock lease: the current 60-second Gemini
 * timeout plus a 30-second buffer for validation and database writes.
 */
export const DEFAULT_OPERATION_LOCK_LEASE_MS = 90_000;
/** Vercel Hobby functions have a 300-second maximum execution time. */
export const MAX_OPERATION_LOCK_LEASE_MS = 300_000;
const MIN_OPERATION_LOCK_LEASE_MS = 1_000;

/** OCR is off by default. Keep server-only; never use NEXT_PUBLIC_ names. */
export const DEFAULT_OCR_ENABLED = false;
/** Default timeout for one OCR request, in milliseconds. */
export const DEFAULT_OCR_TIMEOUT_MS = 45_000;
const MIN_OCR_TIMEOUT_MS = 1_000;
const MAX_OCR_TIMEOUT_MS = 120_000;
/** Default maximum characters accepted from an OCR result. */
export const DEFAULT_OCR_MAX_OUTPUT_CHARS = 50_000;
const MIN_OCR_MAX_OUTPUT_CHARS = 150;
const MAX_OCR_MAX_OUTPUT_CHARS = 100_000;

export type OcrConfig = {
  enabled: boolean;
  timeoutMs: number;
  maxOutputChars: number;
};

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

/**
 * Configurable operation-lock lease in milliseconds.
 * If the configured AI timeout can exceed this lease, the caller must renew
 * the lock while the operation is still running.
 */
export function getOperationLockLeaseMs(): number {
  const raw = process.env.OPERATION_LOCK_LEASE_MS?.trim();
  if (!raw) return DEFAULT_OPERATION_LOCK_LEASE_MS;
  try {
    return readBoundedInteger(
      "OPERATION_LOCK_LEASE_MS",
      raw,
      DEFAULT_OPERATION_LOCK_LEASE_MS,
      MIN_OPERATION_LOCK_LEASE_MS,
      MAX_OPERATION_LOCK_LEASE_MS,
    );
  } catch {
    console.warn(
      `[operation-lock] OPERATION_LOCK_LEASE_MS is invalid; using default ${DEFAULT_OPERATION_LOCK_LEASE_MS}.`,
    );
    return DEFAULT_OPERATION_LOCK_LEASE_MS;
  }
}

export function readBoundedInteger(
  name: string,
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return fallback;
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`${name} must be a whole number between ${min} and ${max}.`);
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be a whole number between ${min} and ${max}.`);
  }
  return value;
}

/** Read OCR_ENABLED strictly. Unset or empty means disabled. */
export function isOcrEnabled(): boolean {
  const raw = process.env.OCR_ENABLED?.trim().toLowerCase() ?? "";
  if (!raw) return DEFAULT_OCR_ENABLED;
  if (raw === "true" || raw === "1") return true;
  if (raw === "false" || raw === "0") return false;
  throw new Error("OCR_ENABLED must be true or false.");
}

/** Read OCR_TIMEOUT_MS strictly. Invalid or unsafe values throw. */
export function getOcrTimeoutMs(): number {
  return readBoundedInteger(
    "OCR_TIMEOUT_MS",
    process.env.OCR_TIMEOUT_MS,
    DEFAULT_OCR_TIMEOUT_MS,
    MIN_OCR_TIMEOUT_MS,
    MAX_OCR_TIMEOUT_MS,
  );
}

/** Read OCR_MAX_OUTPUT_CHARS strictly. Invalid or unsafe values throw. */
export function getOcrMaxOutputChars(): number {
  return readBoundedInteger(
    "OCR_MAX_OUTPUT_CHARS",
    process.env.OCR_MAX_OUTPUT_CHARS,
    DEFAULT_OCR_MAX_OUTPUT_CHARS,
    MIN_OCR_MAX_OUTPUT_CHARS,
    MAX_OCR_MAX_OUTPUT_CHARS,
  );
}

/** Read and validate all OCR settings together. */
export function getOcrConfig(): OcrConfig {
  return {
    enabled: isOcrEnabled(),
    timeoutMs: getOcrTimeoutMs(),
    maxOutputChars: getOcrMaxOutputChars(),
  };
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
  const isProduction = process.env.NODE_ENV === "production";

  if (value) {
    const normalized = value.replace(/\/$/, "");
    if (isProduction) {
      let parsed: URL;
      try {
        parsed = new URL(normalized);
      } catch {
        throw new Error("APP_URL must be a valid HTTPS URL in production.");
      }
      if (parsed.protocol !== "https:") {
        throw new Error("APP_URL must use HTTPS in production.");
      }
      if (
        parsed.hostname === "localhost" ||
        parsed.hostname === "127.0.0.1" ||
        parsed.hostname === "::1"
      ) {
        throw new Error("APP_URL must not point to localhost in production.");
      }
    }
    return normalized;
  }

  if (isProduction) {
    throw new Error("APP_URL is required in production.");
  }
  return "http://localhost:3000";
}

/** Supported email providers. Unknown values are rejected in production. */
export function isSupportedEmailProvider(name: string | undefined): boolean {
  return name === undefined || name === "resend";
}

export function isEmailConfigured(): boolean {
  const provider = getEmailProviderName();
  if (!isSupportedEmailProvider(provider)) return false;
  return Boolean(getEmailApiKey() && getEmailFrom());
}

/** Check whether a connection string uses a PostgreSQL scheme. */
export function isValidPostgresUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "postgres:" || parsed.protocol === "postgresql:";
  } catch {
    return false;
  }
}

/**
 * AUTH_SECRET strength policy:
 * - At least 32 characters.
 * - At least 16 distinct characters.
 * - Shannon entropy of at least 3.0 bits per character.
 * - No common weak substring.
 *
 * Character diversity alone is not treated as proof of entropy. Both distinct
 * character count and Shannon entropy are checked.
 */
export function isAuthSecretStrong(secret: string): {
  ok: boolean;
  reason?: string;
} {
  if (secret.length < 32) {
    return { ok: false, reason: "AUTH_SECRET must be at least 32 characters." };
  }

  const distinct = new Set(secret).size;
  if (distinct < 16) {
    return {
      ok: false,
      reason: "AUTH_SECRET must contain at least 16 distinct characters.",
    };
  }

  const counts = new Map<string, number>();
  for (const char of secret) {
    counts.set(char, (counts.get(char) ?? 0) + 1);
  }
  let entropy = 0;
  for (const count of counts.values()) {
    const probability = count / secret.length;
    entropy -= probability * Math.log2(probability);
  }
  if (entropy < 3) {
    return {
      ok: false,
      reason: "AUTH_SECRET must have at least 3.0 bits of entropy per character.",
    };
  }

  const lower = secret.toLowerCase();
  const weakSubstrings = [
    "password",
    "secret",
    "changeme",
    "letmein",
    "123456",
    "qwerty",
    "admin",
  ];
  if (weakSubstrings.some((value) => lower.includes(value))) {
    return {
      ok: false,
      reason: "AUTH_SECRET must not contain a common weak value.",
    };
  }

  return { ok: true };
}

export type ProductionEnvValidation = {
  ok: boolean;
  errors: string[];
};

/**
 * Validate production configuration. This function does not connect to any
 * database and does not print secret values or connection strings.
 */
export function validateProductionEnv(): ProductionEnvValidation {
  const errors: string[] = [];

  if (process.env.NODE_ENV !== "production") {
    return { ok: true, errors };
  }

  const databaseUrl = getDatabaseUrl();
  if (!databaseUrl) {
    errors.push("DATABASE_URL is required in production.");
  } else if (!isValidPostgresUrl(databaseUrl)) {
    errors.push("DATABASE_URL must be a postgres:// or postgresql:// URL.");
  }

  const authSecret = getAuthSecret();
  if (!authSecret) {
    errors.push("AUTH_SECRET is required in production and must be at least 32 characters.");
  } else {
    const strength = isAuthSecretStrong(authSecret);
    if (!strength.ok && strength.reason) {
      errors.push(strength.reason);
    }
  }

  try {
    getAppUrl();
  } catch (error) {
    errors.push(error instanceof Error ? error.message : "APP_URL is required in production.");
  }

  const emailProvider = getEmailProviderName();
  if (emailProvider && !isSupportedEmailProvider(emailProvider)) {
    errors.push('EMAIL_PROVIDER must be unset or "resend" in production.');
  }

  if (getEmailApiKey() || getEmailFrom()) {
    if (!getEmailApiKey()) {
      errors.push("EMAIL_API_KEY is required when email is partially configured.");
    }
    if (!getEmailFrom()) {
      errors.push("EMAIL_FROM is required when email is partially configured.");
    }
  }

  return { ok: errors.length === 0, errors };
}
