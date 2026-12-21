import { GoogleGenAI, type Part } from "@google/genai";
import type { z } from "zod";
import {
  getGeminiApiKey,
  getGeminiModel,
  getGeminiTimeoutMs,
  getOcrTimeoutMs,
} from "@/lib/env";
import { AiError, type AiErrorCode } from "./errors";

/**
 * Minimal client surface used by the gateway. The real GoogleGenAI client
 * satisfies it; tests can inject a small fake to exercise timeout and error
 * handling without calling Gemini.
 */
export type GeminiClient = {
  models: {
    generateContent: (params: {
      model: string;
      contents: string | Part[];
      config: {
        systemInstruction: string;
        responseMimeType: string;
        temperature: number;
        abortSignal?: AbortSignal;
        httpOptions?: {
          timeout?: number;
          retryOptions?: { attempts?: number };
        };
      };
    }) => Promise<{ text?: string }>;
  };
};

export type GeminiErrorCategory =
  | "timeout"
  | "rate_limit"
  | "validation"
  | "provider";

export type GenerateStructuredOptions<T> = {
  /** Instructions that define the model's role and rules. */
  system: string;
  /** The user payload, including all data to process. */
  prompt: string;
  /** Schema used to validate the parsed JSON response. */
  schema: z.ZodType<T>;
  temperature?: number;
  /** Optional client override (used by tests). */
  client?: GeminiClient;
  /** Optional timeout override in milliseconds (used by tests). */
  timeoutMs?: number;
};

export type GenerateStructuredFromPartsOptions<T> = {
  /** Instructions that define the model's role and rules. */
  system: string;
  /** Gemini-compatible parts, for example text plus inline PDF data. */
  parts: Part[];
  /** Schema used to validate the parsed JSON response. */
  schema: z.ZodType<T>;
  temperature?: number;
  /** Optional client override (used by tests). */
  client?: GeminiClient;
  /** Optional timeout override in milliseconds (used by tests). */
  timeoutMs?: number;
};

class GeminiTimeoutSignal extends Error {
  constructor() {
    super("Gemini request timed out.");
    this.name = "GeminiTimeoutSignal";
  }
}

function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1] : trimmed;
}

function readStatus(error: unknown): number | undefined {
  if (error && typeof error === "object") {
    for (const key of ["status", "statusCode", "code"] as const) {
      if (key in error) {
        const value = (error as Record<string, unknown>)[key];
        if (typeof value === "number") return value;
      }
    }
  }
  return undefined;
}

function readName(error: unknown): string | undefined {
  if (error instanceof Error && typeof error.name === "string") {
    return error.name;
  }
  if (error && typeof error === "object" && "name" in error) {
    const name = (error as { name?: unknown }).name;
    if (typeof name === "string") return name;
  }
  return undefined;
}

function readCode(error: unknown): string | number | undefined {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string" || typeof code === "number") return code;
  }
  return undefined;
}

function isTimeoutError(error: unknown): boolean {
  const name = readName(error);
  if (
    name === "TimeoutError" ||
    name === "APIConnectionTimeoutError" ||
    name === "GeminiTimeoutSignal"
  ) {
    return true;
  }
  const code = readCode(error);
  if (typeof code === "string") {
    const normalized = code.toLowerCase();
    if (normalized === "etimedout" || normalized === "econnaborted") {
      return true;
    }
  }
  return error instanceof GeminiTimeoutSignal;
}

/**
 * Map a provider failure to a safe application error and a category for
 * server logs. Raw provider messages are never returned or logged.
 */
export function classifyGeminiError(
  error: unknown,
  timedOut = false,
): { category: GeminiErrorCategory; status?: number } {
  if (timedOut || isTimeoutError(error)) {
    return { category: "timeout", status: readStatus(error) };
  }
  const status = readStatus(error);
  if (status === 429) {
    return { category: "rate_limit", status };
  }
  return { category: "provider", status };
}

function aiErrorForCategory(category: GeminiErrorCategory): AiError {
  const spec: Record<GeminiErrorCategory, { code: AiErrorCode; message: string }> =
    {
      timeout: {
        code: "AI_TIMEOUT",
        message: "The AI service took too long to respond. Try again shortly.",
      },
      rate_limit: {
        code: "AI_RATE_LIMITED",
        message: "The AI service is busy. Wait a moment and try again.",
      },
      validation: {
        code: "AI_INVALID_OUTPUT",
        message: "The AI response did not match the expected format. Try again.",
      },
      provider: {
        code: "AI_UPSTREAM_ERROR",
        message: "The AI service could not complete the request. Try again shortly.",
      },
    };
  return new AiError(spec[category].code, spec[category].message);
}

const MAX_NESTED_VALUES = 5;
const MAX_NESTED_VALUE_LENGTH = 100;
const REASON_PATTERN = /^[A-Z][A-Z0-9_]*$/;
const DOMAIN_PATTERN = /^[a-z0-9.-]+$/i;
const STATUS_PATTERN = /^[A-Z][A-Z0-9_]*$/;

/**
 * Extract only allowlisted, structured error fields from a provider error.
 * Raw messages, bodies, headers, metadata and secrets are never read.
 */
export function readGeminiErrorMetadata(error: unknown): {
  errorStatus?: string;
  errorReasons?: string[];
  errorDomains?: string[];
} {
  const result: {
    errorStatus?: string;
    errorReasons?: string[];
    errorDomains?: string[];
  } = {};

  if (!error || typeof error !== "object") return result;

  const record = error as Record<string, unknown>;
  const candidates: unknown[] = [];
  if (record.error && typeof record.error === "object") {
    candidates.push(record.error);
    const inner = (record.error as Record<string, unknown>).error;
    if (inner && typeof inner === "object") candidates.push(inner);
  }
  candidates.push(record);

  const reasons = new Set<string>();
  const domains = new Set<string>();
  let errorStatus: string | undefined;

  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== "object") continue;
    const c = candidate as Record<string, unknown>;
    if (typeof c.status === "string" && !errorStatus) {
      const value = c.status.slice(0, MAX_NESTED_VALUE_LENGTH);
      if (STATUS_PATTERN.test(value)) errorStatus = value;
    }
    if (Array.isArray(c.details)) {
      for (const item of c.details) {
        if (!item || typeof item !== "object") continue;
        const d = item as Record<string, unknown>;
        if (typeof d.reason === "string") {
          const value = d.reason.slice(0, MAX_NESTED_VALUE_LENGTH);
          if (REASON_PATTERN.test(value) && reasons.size < MAX_NESTED_VALUES) {
            reasons.add(value);
          }
        }
        if (typeof d.domain === "string") {
          const value = d.domain.slice(0, MAX_NESTED_VALUE_LENGTH);
          if (DOMAIN_PATTERN.test(value) && domains.size < MAX_NESTED_VALUES) {
            domains.add(value);
          }
        }
      }
    }
  }

  if (errorStatus) result.errorStatus = errorStatus;
  if (reasons.size > 0) result.errorReasons = [...reasons];
  if (domains.size > 0) result.errorDomains = [...domains];
  return result;
}

function logGeminiFailure(
  category: GeminiErrorCategory,
  error: unknown,
  timeoutMs: number,
  durationMs: number,
  attempt = 1,
): void {
  const nested = readGeminiErrorMetadata(error);
  // Log metadata only. Never log the prompt, provider message, request
  // headers, API key or any user content.
  console.error("[gemini] request failed", {
    category,
    status: readStatus(error),
    errorName: readName(error),
    errorCode: readCode(error),
    errorStatus: nested.errorStatus,
    errorReasons: nested.errorReasons,
    errorDomains: nested.errorDomains,
    timeoutMs,
    durationMs,
    attempt,
  });
}

/** Timeout and retry options passed to the Google Gen AI SDK. */
export function geminiHttpOptions(timeoutMs: number) {
  return {
    timeout: timeoutMs,
    // AI calls are expensive. Do not retry them automatically.
    retryOptions: { attempts: 1 },
  };
}

type StructuredRequestOptions<T> = {
  system: string;
  contents: string | Part[];
  schema: z.ZodType<T>;
  temperature: number;
  client?: GeminiClient;
  timeoutMs: number;
};

/**
 * Shared server-side Gemini request. Provider failures become safe AiErrors.
 * Prompts and contents are never logged.
 */
async function generateStructuredContents<T>({
  system,
  contents,
  schema,
  temperature,
  client,
  timeoutMs,
}: StructuredRequestOptions<T>): Promise<T> {
  let ai = client;

  if (!ai) {
    const apiKey = getGeminiApiKey();
    if (!apiKey) {
      throw new AiError(
        "AI_NOT_CONFIGURED",
        "AI is not configured. Add GEMINI_API_KEY and restart the server.",
      );
    }
    const httpOptions = geminiHttpOptions(timeoutMs);
    ai = new GoogleGenAI({
      apiKey,
      httpOptions,
    }) as unknown as GeminiClient;
  }

  const MAX_GEMINI_ATTEMPTS = 2;
  const RETRYABLE_PROVIDER_STATUSES = new Set([502, 503, 504]);
  const INITIAL_RETRY_DELAY_MS = 500;
  const MAX_RETRY_DELAY_MS = 2000;
  const RETRY_JITTER_MS = 500;
  const MIN_RETRY_REMAINING_MS = 1000;

  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new GeminiTimeoutSignal());
    }, timeoutMs);
    timer.unref?.();
  });

  function delay(ms: number): Promise<void> {
    return new Promise((resolve, reject) => {
      if (controller.signal.aborted || timedOut) {
        reject(new GeminiTimeoutSignal());
        return;
      }
      const timeoutHandle = setTimeout(() => {
        controller.signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      timeoutHandle.unref?.();
      const onAbort = () => {
        clearTimeout(timeoutHandle);
        controller.signal.removeEventListener("abort", onAbort);
        reject(new GeminiTimeoutSignal());
      };
      controller.signal.addEventListener("abort", onAbort, { once: true });
    });
  }

  let rawText: string | undefined;
  try {
    for (let attempt = 1; attempt <= MAX_GEMINI_ATTEMPTS; attempt++) {
      if (timedOut || controller.signal.aborted) {
        timedOut = true;
        controller.abort();
        throw new AiError(
          "AI_TIMEOUT",
          "The AI service took too long to respond. Try again shortly.",
        );
      }

      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) {
        timedOut = true;
        controller.abort();
        throw new AiError(
          "AI_TIMEOUT",
          "The AI service took too long to respond. Try again shortly.",
        );
      }

      const attemptTimeoutMs = Math.min(remainingMs, timeoutMs);
      try {
        const response = await Promise.race([
          ai.models.generateContent({
            model: getGeminiModel(),
            contents,
            config: {
              systemInstruction: system,
              responseMimeType: "application/json",
              temperature,
              abortSignal: controller.signal,
              httpOptions: geminiHttpOptions(attemptTimeoutMs),
            },
          }),
          timeoutPromise,
        ]);
        rawText = response.text;
        break;
      } catch (error) {
        const durationMs = Date.now() - startedAt;
        const isTimeout = timedOut || isTimeoutError(error);
        if (isTimeout) {
          timedOut = true;
          controller.abort();
          logGeminiFailure("timeout", error, timeoutMs, durationMs, attempt);
          throw new AiError(
            "AI_TIMEOUT",
            "The AI service took too long to respond. Try again shortly.",
          );
        }

        const { category, status } = classifyGeminiError(error, false);
        logGeminiFailure(category, error, timeoutMs, durationMs, attempt);

        const canRetry =
          attempt < MAX_GEMINI_ATTEMPTS &&
          category === "provider" &&
          typeof status === "number" &&
          RETRYABLE_PROVIDER_STATUSES.has(status) &&
          !timedOut &&
          !controller.signal.aborted;

        if (!canRetry) {
          if (category === "provider" && !status) {
            throw new AiError(
              "AI_UPSTREAM_ERROR",
              "The AI service could not be reached. Try again shortly.",
            );
          }
          throw aiErrorForCategory(category);
        }

        const exponential = Math.min(
          MAX_RETRY_DELAY_MS,
          INITIAL_RETRY_DELAY_MS * 2 ** (attempt - 1),
        );
        const jitter = Math.floor(Math.random() * (RETRY_JITTER_MS + 1));
        const retryDelayMs = exponential + jitter;

        if (deadline - Date.now() - retryDelayMs < MIN_RETRY_REMAINING_MS) {
          if (category === "provider" && !status) {
            throw new AiError(
              "AI_UPSTREAM_ERROR",
              "The AI service could not be reached. Try again shortly.",
            );
          }
          throw aiErrorForCategory(category);
        }

        console.error("[gemini] retrying transient provider failure", {
          attempt,
          nextAttempt: attempt + 1,
          status,
          delayMs: retryDelayMs,
        });

        try {
          await delay(retryDelayMs);
        } catch {
          timedOut = true;
          controller.abort();
          throw new AiError(
            "AI_TIMEOUT",
            "The AI service took too long to respond. Try again shortly.",
          );
        }
      }
    }
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (!rawText) {
    throw new AiError(
      "AI_INVALID_OUTPUT",
      "The AI service returned an empty response.",
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(stripCodeFence(rawText));
  } catch {
    throw new AiError(
      "AI_INVALID_OUTPUT",
      "The AI response was not valid JSON. Try again.",
    );
  }

  const validated = schema.safeParse(parsed);
  if (!validated.success) {
    throw new AiError(
      "AI_INVALID_OUTPUT",
      "The AI response did not match the expected format. Try again.",
    );
  }

  return validated.data;
}

/**
 * Single server-side text gateway to Gemini.
 * Returns validated, typed JSON. It never returns placeholder data on failure:
 * every failure is raised as an AiError so the API can report it honestly.
 */
export async function generateStructured<T>({
  system,
  prompt,
  schema,
  temperature = 0.4,
  client,
  timeoutMs: timeoutOverride,
}: GenerateStructuredOptions<T>): Promise<T> {
  return generateStructuredContents({
    system,
    contents: prompt,
    schema,
    temperature,
    client,
    timeoutMs: timeoutOverride ?? getGeminiTimeoutMs(),
  });
}

/**
 * Separate multimodal gateway for Gemini-compatible parts, such as a text
 * instruction plus inline PDF data. It defaults to the dedicated OCR timeout.
 */
export async function generateStructuredFromParts<T>({
  system,
  parts,
  schema,
  temperature = 0.4,
  client,
  timeoutMs: timeoutOverride,
}: GenerateStructuredFromPartsOptions<T>): Promise<T> {
  if (!Array.isArray(parts) || parts.length === 0) {
    throw new AiError(
      "AI_INVALID_OUTPUT",
      "The AI request contained no content.",
    );
  }
  return generateStructuredContents({
    system,
    contents: parts,
    schema,
    temperature,
    client,
    timeoutMs: timeoutOverride ?? getOcrTimeoutMs(),
  });
}
