import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { readBoundedInteger } from "@/lib/env";

/** Result returned by every rate-limit consume call. */
export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: Date;
  retryAfterSeconds: number;
}

/** Storage contract. Production uses PostgreSQL; tests may use in-memory. */
export interface RateLimitStore {
  consume(
    key: string,
    limit: number,
    windowSeconds: number,
  ): Promise<RateLimitResult>;
}

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  try {
    return readBoundedInteger(name, raw, fallback, 1, Number.MAX_SAFE_INTEGER);
  } catch {
    console.warn(`[rate-limit] ${name} is invalid; using default ${fallback}.`);
    return fallback;
  }
}

/** PostgreSQL-backed store. Shared across all server instances. */
class PostgresRateLimitStore implements RateLimitStore {
  async consume(
    key: string,
    limit: number,
    windowSeconds: number,
  ): Promise<RateLimitResult> {
    const db = getDb();
    if (!db) {
      throw new Error("Database is not configured.");
    }

    const rows = await db.$queryRaw<
      { count: number; expiresAt: Date }[]
    >`
      INSERT INTO "public"."RateLimit" ("key", "count", "windowStart", "expiresAt")
      VALUES (${key}, 1, NOW(), NOW() + ${windowSeconds}::int * INTERVAL '1 second')
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE
          WHEN "RateLimit"."expiresAt" <= NOW() THEN 1
          ELSE "RateLimit"."count" + 1
        END,
        "windowStart" = CASE
          WHEN "RateLimit"."expiresAt" <= NOW() THEN NOW()
          ELSE "RateLimit"."windowStart"
        END,
        "expiresAt" = CASE
          WHEN "RateLimit"."expiresAt" <= NOW() THEN NOW() + ${windowSeconds}::int * INTERVAL '1 second'
          ELSE "RateLimit"."expiresAt"
        END
      RETURNING "count", "expiresAt"
    `;

    const row = rows[0];
    if (!row) {
      throw new Error("Rate limit storage returned no row.");
    }

    const resetAt = new Date(row.expiresAt);
    const now = Date.now();
    const allowed = row.count <= limit;
    const remaining = Math.max(0, limit - row.count);
    const retryAfterSeconds = allowed
      ? 0
      : Math.max(1, Math.ceil((resetAt.getTime() - now) / 1000));

    // Lazy, probabilistic cleanup so the table cannot grow without bounds.
    if (Math.random() < 0.01) {
      db.$executeRaw`DELETE FROM "public"."RateLimit" WHERE "expiresAt" < NOW()`.catch(
        () => {},
      );
    }

    return { allowed, remaining, resetAt, retryAfterSeconds };
  }
}

/** In-memory store. Used by tests; not the production solution. */
class InMemoryRateLimitStore implements RateLimitStore {
  private buckets = new Map<
    string,
    { count: number; expiresAt: number }
  >();

  async consume(
    key: string,
    limit: number,
    windowSeconds: number,
  ): Promise<RateLimitResult> {
    const now = Date.now();
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.expiresAt <= now) {
      bucket = { count: 0, expiresAt: now + windowSeconds * 1000 };
      this.buckets.set(key, bucket);
    }
    bucket.count += 1;
    const resetAt = new Date(bucket.expiresAt);
    const allowed = bucket.count <= limit;
    const remaining = Math.max(0, limit - bucket.count);
    const retryAfterSeconds = allowed
      ? 0
      : Math.max(1, Math.ceil((resetAt.getTime() - now) / 1000));

    if (Math.random() < 0.01) {
      for (const [k, v] of this.buckets) {
        if (v.expiresAt <= now) this.buckets.delete(k);
      }
    }
    return { allowed, remaining, resetAt, retryAfterSeconds };
  }
}

export function createInMemoryRateLimitStore(): RateLimitStore {
  return new InMemoryRateLimitStore();
}

let storeOverride: RateLimitStore | null = null;

/** Override the store (used by tests). Pass null to restore default. */
export function setRateLimitStore(store: RateLimitStore | null): void {
  storeOverride = store;
}

export function getRateLimitStore(): RateLimitStore {
  if (storeOverride) return storeOverride;
  return new PostgresRateLimitStore();
}

export async function consumeRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  return getRateLimitStore().consume(key, limit, windowSeconds);
}

/** Build a 429 response with a safe Retry-After header. */
export function rateLimitedResponse(retryAfterSeconds: number): NextResponse {
  const response = jsonError(
    429,
    "RATE_LIMITED",
    "Too many requests. Please try again later.",
  );
  if (retryAfterSeconds > 0) {
    response.headers.set("Retry-After", String(retryAfterSeconds));
  }
  return response;
}

/**
 * Consume a rate-limit bucket, failing closed if storage is unavailable.
 * Returns either the successful result or a ready-to-return error response.
 */
export async function tryConsumeRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<
  | { ok: true; result: RateLimitResult }
  | { ok: false; response: NextResponse }
> {
  try {
    const result = await consumeRateLimit(key, limit, windowSeconds);
    if (!result.allowed) {
      return { ok: false, response: rateLimitedResponse(result.retryAfterSeconds) };
    }
    return { ok: true, result };
  } catch {
    return {
      ok: false,
      response: jsonError(
        503,
        "RATE_LIMIT_UNAVAILABLE",
        "Rate limiting is temporarily unavailable. Try again later.",
      ),
    };
  }
}

/** Environment-configured auth rate limits. */
export function getAuthRateLimits() {
  return {
    login: {
      ip: {
        limit: envInt("RATE_LIMIT_LOGIN_IP_MAX", 10),
        windowSeconds: envInt("RATE_LIMIT_LOGIN_IP_WINDOW_SECONDS", 900),
      },
      email: {
        limit: envInt("RATE_LIMIT_LOGIN_EMAIL_MAX", 5),
        windowSeconds: envInt("RATE_LIMIT_LOGIN_EMAIL_WINDOW_SECONDS", 900),
      },
    },
    signup: {
      ip: {
        limit: envInt("RATE_LIMIT_SIGNUP_IP_MAX", 5),
        windowSeconds: envInt("RATE_LIMIT_SIGNUP_IP_WINDOW_SECONDS", 900),
      },
    },
    forgotPassword: {
      ip: {
        limit: envInt("RATE_LIMIT_FORGOT_PASSWORD_IP_MAX", 5),
        windowSeconds: envInt("RATE_LIMIT_FORGOT_PASSWORD_IP_WINDOW_SECONDS", 900),
      },
    },
    resetPassword: {
      ip: {
        limit: envInt("RATE_LIMIT_RESET_PASSWORD_IP_MAX", 10),
        windowSeconds: envInt("RATE_LIMIT_RESET_PASSWORD_IP_WINDOW_SECONDS", 900),
      },
    },
    verifyEmail: {
      ip: {
        limit: envInt("RATE_LIMIT_VERIFY_EMAIL_IP_MAX", 20),
        windowSeconds: envInt("RATE_LIMIT_VERIFY_EMAIL_IP_WINDOW_SECONDS", 900),
      },
    },
    resendVerification: {
      ip: {
        limit: envInt("RATE_LIMIT_RESEND_VERIFICATION_IP_MAX", 10),
        windowSeconds: envInt("RATE_LIMIT_RESEND_VERIFICATION_IP_WINDOW_SECONDS", 900),
      },
      user: {
        limit: envInt("RATE_LIMIT_RESEND_VERIFICATION_USER_MAX", 5),
        windowSeconds: envInt("RATE_LIMIT_RESEND_VERIFICATION_USER_WINDOW_SECONDS", 900),
      },
    },
  };
}

/** Environment-configured AI rate limits. */
export function getAiRateLimits(kind: "heavy" | "medium") {
  if (kind === "heavy") {
    return {
      user: {
        limit: envInt("RATE_LIMIT_AI_HEAVY_USER_MAX", 10),
        windowSeconds: envInt("RATE_LIMIT_AI_HEAVY_USER_WINDOW_SECONDS", 3600),
      },
      ip: {
        limit: envInt("RATE_LIMIT_AI_HEAVY_IP_MAX", 30),
        windowSeconds: envInt("RATE_LIMIT_AI_HEAVY_IP_WINDOW_SECONDS", 3600),
      },
    };
  }
  return {
    user: {
      limit: envInt("RATE_LIMIT_AI_MEDIUM_USER_MAX", 30),
      windowSeconds: envInt("RATE_LIMIT_AI_MEDIUM_USER_WINDOW_SECONDS", 3600),
    },
    ip: {
      limit: envInt("RATE_LIMIT_AI_MEDIUM_IP_MAX", 60),
      windowSeconds: envInt("RATE_LIMIT_AI_MEDIUM_IP_WINDOW_SECONDS", 3600),
    },
  };
}
/** Environment-configured limits for non-AI write operations. */
export function getWriteRateLimits(kind: "upload" | "write") {
  if (kind === "upload") {
    return {
      user: {
        limit: envInt("RATE_LIMIT_UPLOAD_USER_MAX", 10),
        windowSeconds: envInt("RATE_LIMIT_UPLOAD_USER_WINDOW_SECONDS", 900),
      },
      ip: {
        limit: envInt("RATE_LIMIT_UPLOAD_IP_MAX", 30),
        windowSeconds: envInt("RATE_LIMIT_UPLOAD_IP_WINDOW_SECONDS", 900),
      },
    };
  }
  return {
    user: {
      limit: envInt("RATE_LIMIT_WRITE_USER_MAX", 60),
      windowSeconds: envInt("RATE_LIMIT_WRITE_USER_WINDOW_SECONDS", 600),
    },
    ip: {
      limit: envInt("RATE_LIMIT_WRITE_IP_MAX", 120),
      windowSeconds: envInt("RATE_LIMIT_WRITE_IP_WINDOW_SECONDS", 600),
    },
  };
}

/**
 * Apply per-user and per-IP limits to a non-AI write route.
 * Returns a ready-to-return response when blocked, otherwise null.
 */
export async function enforceWriteRateLimit(
  scope: string,
  userId: string,
  ip: string,
  kind: "upload" | "write",
): Promise<NextResponse | null> {
  const limits = getWriteRateLimits(kind);

  const userCheck = await tryConsumeRateLimit(
    `write:${scope}:user:${userId}`,
    limits.user.limit,
    limits.user.windowSeconds,
  );
  if (!userCheck.ok) return userCheck.response;

  const ipCheck = await tryConsumeRateLimit(
    `write:${scope}:ip:${ip}`,
    limits.ip.limit,
    limits.ip.windowSeconds,
  );
  if (!ipCheck.ok) return ipCheck.response;

  return null;
}
