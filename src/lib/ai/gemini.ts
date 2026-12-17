import { GoogleGenAI } from "@google/genai";
import type { z } from "zod";
import {
  getGeminiApiKey,
  getGeminiModel,
  getGeminiTimeoutMs,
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
      contents: string;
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

function logGeminiFailure(
  category: GeminiErrorCategory,
  error: unknown,
  timeoutMs: number,
  durationMs: number,
): void {
  // Log metadata only. Never log the prompt, provider message, request
  // headers, API key or any user content.
  console.error("[gemini] request failed", {
    category,
    status: readStatus(error),
    errorName: readName(error),
    errorCode: readCode(error),
    timeoutMs,
    durationMs,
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

/**
 * Single server-side gateway to Gemini.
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
  const timeoutMs = timeoutOverride ?? getGeminiTimeoutMs();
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

  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const startedAt = Date.now();

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new GeminiTimeoutSignal());
    }, timeoutMs);
    timer.unref?.();
  });

  let rawText: string | undefined;
  try {
    const response = await Promise.race([
      ai.models.generateContent({
        model: getGeminiModel(),
        contents: prompt,
        config: {
          systemInstruction: system,
          responseMimeType: "application/json",
          temperature,
          abortSignal: controller.signal,
          httpOptions: geminiHttpOptions(timeoutMs),
        },
      }),
      timeoutPromise,
    ]);
    rawText = response.text;
  } catch (error) {
    const durationMs = Date.now() - startedAt;
    const { category, status } = timedOut
      ? { category: "timeout" as const, status: undefined }
      : classifyGeminiError(error, timedOut);
    logGeminiFailure(category, error, timeoutMs, durationMs);
    if (category === "provider" && !status) {
      throw new AiError(
        "AI_UPSTREAM_ERROR",
        "The AI service could not be reached. Try again shortly.",
      );
    }
    throw aiErrorForCategory(category);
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
