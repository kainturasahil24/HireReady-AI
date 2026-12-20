import { NextResponse } from "next/server";
import { AiError } from "@/lib/ai/errors";
import { AuthError } from "@/lib/auth/errors";
import { DocxError, OcrError, PdfError } from "@/lib/resume/errors";
import type { ApiErrorBody, ApiSuccessBody } from "@/lib/api-types";
import { BODY_LIMITS, readLimitedBody } from "@/lib/server/body-size";
import { safeErrorMetadata } from "@/lib/server/safe-log";
import {
  OperationLockConfigurationError,
  OperationLockOwnershipLostError,
  OperationLockUnavailableError,
} from "@/lib/server/operation-lock";

export function jsonOk<T>(data: T, status = 200): NextResponse<ApiSuccessBody<T>> {
  return NextResponse.json({ ok: true, data }, { status });
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  fieldErrors?: Record<string, string[]>,
): NextResponse<ApiErrorBody> {
  return NextResponse.json(
    {
      ok: false,
      error: fieldErrors ? { code, message, fieldErrors } : { code, message },
    },
    { status },
  );
}

type ReadJsonResult =
  | { ok: true; data: unknown }
  | { ok: false; response: NextResponse<ApiErrorBody> };

export async function readJsonBody(
  request: Request,
  maxBytes: number = BODY_LIMITS.standard,
): Promise<ReadJsonResult> {
  const read = await readLimitedBody(request, maxBytes);
  if (!read.ok) {
    if (read.reason === "too_large") {
      return {
        ok: false,
        response: jsonError(413, "PAYLOAD_TOO_LARGE", "Request body is too large."),
      };
    }
    return {
      ok: false,
      response: jsonError(400, "INVALID_JSON", "Request body must be valid JSON."),
    };
  }

  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(read.bytes);
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return {
      ok: false,
      response: jsonError(400, "INVALID_JSON", "Request body must be valid JSON."),
    };
  }
}

/** Map any route-handler failure to a safe, honest JSON error response. */
export function handleRouteError(error: unknown): NextResponse<ApiErrorBody> {
  if (error instanceof AuthError) {
    return jsonError(
      error.code === "UNAUTHENTICATED" ? 401 : 503,
      error.code,
      error.message,
    );
  }

  if (error instanceof PdfError || error instanceof DocxError || error instanceof OcrError) {
    return jsonError(error.status, error.code, error.message);
  }

  if (error instanceof OperationLockUnavailableError) {
    return jsonError(503, error.code, error.message);
  }

  if (error instanceof OperationLockConfigurationError) {
    return jsonError(503, error.code, error.message);
  }

  if (error instanceof OperationLockOwnershipLostError) {
    return jsonError(409, error.code, error.message);
  }

  if (error instanceof AiError) {
    switch (error.code) {
      case "AI_NOT_CONFIGURED":
        return jsonError(503, error.code, error.message);
      case "AI_RATE_LIMITED":
        return jsonError(429, error.code, error.message);
      case "AI_TIMEOUT":
        return jsonError(504, error.code, error.message);
      default:
        return jsonError(502, error.code, error.message);
    }
  }

  console.error("[api] Unhandled route error:", safeErrorMetadata(error));
  const message = error instanceof Error ? error.message : "";
  if (/Database is not configured/i.test(message)) {
    return jsonError(
      503,
      "DATABASE_NOT_CONFIGURED",
      "The database is not configured. Set DATABASE_URL and try again.",
    );
  }
  if (/ECONNREFUSED|P1001|P1002|Can't reach|connect/i.test(message)) {
    return jsonError(
      503,
      "DATABASE_UNAVAILABLE",
      "The database is not reachable. Check DATABASE_URL and start PostgreSQL.",
    );
  }
  return jsonError(500, "INTERNAL_ERROR", "Something went wrong on the server.");
}
