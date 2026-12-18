import type { ApiErrorBody, ApiSuccessBody } from "@/lib/api-types";

export class ApiRequestError extends Error {
  readonly code: string;
  readonly status: number;
  readonly fieldErrors?: Record<string, string[]>;

  constructor(
    message: string,
    options: { code: string; status: number; fieldErrors?: Record<string, string[]> },
  ) {
    super(message);
    this.name = "ApiRequestError";
    this.code = options.code;
    this.status = options.status;
    this.fieldErrors = options.fieldErrors;
  }
}

type ApiFetchOptions = {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
};

/**
 * Typed JSON fetch for the app's own API routes.
 * Throws ApiRequestError with the server's safe message on any failure.
 */
export async function apiFetch<T>(
  url: string,
  { method = "GET", body, signal }: ApiFetchOptions = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      signal,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiRequestError("Could not reach the server. Check your connection and try again.", {
      code: "NETWORK_ERROR",
      status: 0,
    });
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiRequestError(`The server returned an unexpected response (HTTP ${response.status}).`, {
      code: "INVALID_RESPONSE",
      status: response.status,
    });
  }

  if (!response.ok) {
    const errorBody = payload as Partial<ApiErrorBody>;
    const error = errorBody?.ok === false ? errorBody.error : undefined;
    throw new ApiRequestError(
      error?.message ?? `The request failed (HTTP ${response.status}).`,
      {
        code: error?.code ?? "REQUEST_FAILED",
        status: response.status,
        fieldErrors: error?.fieldErrors,
      },
    );
  }

  const successBody = payload as ApiSuccessBody<T>;
  if (successBody?.ok !== true) {
    throw new ApiRequestError("The server returned an unexpected response.", {
      code: "INVALID_RESPONSE",
      status: response.status,
    });
  }
  return successBody.data;
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong. Try again.";
}

type UploadOptions = {
  /** Called with a 0 to 100 percentage while the file uploads. */
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
};

/**
 * Multipart file upload with progress events.
 * Uses XMLHttpRequest because fetch does not report upload progress in browsers.
 * Throws ApiRequestError with the server's safe message on any failure.
 */
export function uploadFileWithProgress<T>(
  url: string,
  formData: FormData,
  { onProgress, signal }: UploadOptions = {},
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let settled = false;

    const finishError = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    const cleanup = () => {
      if (signal) signal.removeEventListener("abort", onAbort);
    };

    const onAbort = () => xhr.abort();

    if (signal) {
      if (signal.aborted) {
        finishError(new DOMException("The upload was cancelled.", "AbortError"));
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }

    xhr.open("POST", url);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };

    xhr.onload = () => {
      cleanup();

      let payload: unknown;
      try {
        payload = JSON.parse(xhr.responseText);
      } catch {
        finishError(
          new ApiRequestError(
            `The server returned an unexpected response (HTTP ${xhr.status}).`,
            { code: "INVALID_RESPONSE", status: xhr.status },
          ),
        );
        return;
      }

      if (xhr.status < 200 || xhr.status >= 300) {
        const errorBody = payload as Partial<ApiErrorBody>;
        const error = errorBody?.ok === false ? errorBody.error : undefined;
        finishError(
          new ApiRequestError(
            error?.message ?? `The request failed (HTTP ${xhr.status}).`,
            {
              code: error?.code ?? "REQUEST_FAILED",
              status: xhr.status,
              fieldErrors: error?.fieldErrors,
            },
          ),
        );
        return;
      }

      const successBody = payload as ApiSuccessBody<T>;
      if (successBody?.ok !== true) {
        finishError(
          new ApiRequestError("The server returned an unexpected response.", {
            code: "INVALID_RESPONSE",
            status: xhr.status,
          }),
        );
        return;
      }

      if (settled) return;
      settled = true;
      onProgress?.(100);
      resolve(successBody.data);
    };

    xhr.onerror = () => {
      cleanup();
      finishError(
        new ApiRequestError(
          "Could not reach the server. Check your connection and try again.",
          { code: "NETWORK_ERROR", status: 0 },
        ),
      );
    };

    xhr.onabort = () => {
      cleanup();
      finishError(new DOMException("The upload was cancelled.", "AbortError"));
    };

    xhr.send(formData);
  });
}
