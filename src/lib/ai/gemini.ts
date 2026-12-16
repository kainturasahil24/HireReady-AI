import { GoogleGenAI } from "@google/genai";
import type { z } from "zod";
import { getGeminiApiKey, getGeminiModel } from "@/lib/env";
import { AiError } from "./errors";

type GenerateStructuredOptions<T> = {
  /** Instructions that define the model's role and rules. */
  system: string;
  /** The user payload, including all data to process. */
  prompt: string;
  /** Schema used to validate the parsed JSON response. */
  schema: z.ZodType<T>;
  temperature?: number;
};

function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1] : trimmed;
}

function readStatus(error: unknown): number | undefined {
  if (error && typeof error === "object") {
    if ("status" in error) {
      const status = (error as { status?: unknown }).status;
      if (typeof status === "number") return status;
    }
    if ("statusCode" in error) {
      const statusCode = (error as { statusCode?: unknown }).statusCode;
      if (typeof statusCode === "number") return statusCode;
    }
  }
  return undefined;
}

function readMessage(error: unknown): string | undefined {
  if (error instanceof Error && typeof error.message === "string") {
    return error.message;
  }
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return undefined;
}

function readProviderDetails(error: unknown): unknown {
  if (!error || typeof error !== "object") return undefined;
  const record = error as Record<string, unknown>;
  for (const key of ["error", "details"]) {
    if (key in record && record[key] !== undefined) {
      return record[key];
    }
  }
  if (typeof record.body === "string" && record.body.length > 0) {
    return record.body;
  }
  return undefined;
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
}: GenerateStructuredOptions<T>): Promise<T> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new AiError(
      "AI_NOT_CONFIGURED",
      "AI is not configured. Add GEMINI_API_KEY to .env.local and restart the server.",
    );
  }

  const ai = new GoogleGenAI({ apiKey });

  let rawText: string | undefined;
  try {
    const response = await ai.models.generateContent({
      model: getGeminiModel(),
      contents: prompt,
      config: {
        systemInstruction: system,
        responseMimeType: "application/json",
        temperature,
      },
    });
    rawText = response.text;
  } catch (error) {
    const status = readStatus(error);
    const message = readMessage(error);
    const providerDetails = readProviderDetails(error);
    console.error("[gemini] generateStructured failed:", error);
    console.error("[gemini] status:", status);
    console.error("[gemini] message:", message);
    console.error("[gemini] providerDetails:", providerDetails);
    if (status === 429) {
      throw new AiError(
        "AI_RATE_LIMITED",
        "The AI service is busy. Wait a moment and try again.",
      );
    }
    if (status === 400 || status === 401 || status === 403 || status === 404) {
      throw new AiError(
        "AI_UPSTREAM_ERROR",
        "The AI service rejected the request. Check GEMINI_API_KEY and GEMINI_MODEL.",
      );
    }
    throw new AiError(
      "AI_UPSTREAM_ERROR",
      "The AI service could not be reached. Try again shortly.",
    );
  }

  if (!rawText) {
    throw new AiError("AI_INVALID_OUTPUT", "The AI service returned an empty response.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(stripCodeFence(rawText));
  } catch {
    throw new AiError("AI_INVALID_OUTPUT", "The AI response was not valid JSON. Try again.");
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
