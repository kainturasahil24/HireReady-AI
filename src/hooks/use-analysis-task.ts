"use client";

import * as React from "react";
import { ApiRequestError, apiFetch, errorMessage } from "@/lib/api-client";
import type { SavedAnalysis } from "@/lib/api-types";

export type TaskStatus = "idle" | "loading" | "success" | "error";

export type TaskError = {
  message: string;
  code?: string;
  fieldErrors?: Record<string, string[]>;
};

/**
 * Runs one AI request and exposes loading, success and error state.
 * The UI never creates results itself: everything shown comes from the API.
 */
export function useAnalysisTask<TResult>() {
  const [status, setStatus] = React.useState<TaskStatus>("idle");
  const [data, setData] = React.useState<SavedAnalysis<TResult> | null>(null);
  const [error, setError] = React.useState<TaskError | null>(null);
  const requestId = React.useRef(0);

  const run = React.useCallback(async (url: string, body: unknown): Promise<boolean> => {
    const id = ++requestId.current;
    setStatus("loading");
    setError(null);
    setData(null);
    try {
      const result = await apiFetch<SavedAnalysis<TResult>>(url, {
        method: "POST",
        body,
      });
      if (id !== requestId.current) return false;
      setData(result);
      setStatus("success");
      return true;
    } catch (caught) {
      if (id !== requestId.current) return false;
      if (caught instanceof ApiRequestError) {
        setError({
          message: caught.message,
          code: caught.code,
          fieldErrors: caught.fieldErrors,
        });
      } else {
        setError({ message: errorMessage(caught), code: "UNKNOWN_ERROR" });
      }
      setStatus("error");
      return false;
    }
  }, []);

  const reset = React.useCallback(() => {
    requestId.current += 1;
    setStatus("idle");
    setData(null);
    setError(null);
  }, []);

  return { status, data, error, run, reset };
}
