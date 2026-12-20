import type { Page } from "@playwright/test";

/**
 * Monitoring for critical browser flows. It records unexpected browser errors
 * and failed application requests without logging secrets or request bodies.
 */

export type PageIssue =
  | { kind: "console-error"; message: string; location: string }
  | { kind: "page-error"; message: string }
  | { kind: "request-failed"; method: string; path: string; failure: string }
  | { kind: "http-5xx"; method: string; path: string; status: number };

export type PageMonitor = {
  getIssues(): PageIssue[];
  assertClean(): void;
};

const EXPECTED_RESOURCE_STATUS =
  /Failed to load resource: the server responded with a status of (400|401|403|404|413|422|429)\b/i;
const ABORTED_CONSOLE_ERROR = /(?:net::)?ERR_ABORTED|NS_BINDING_ABORTED/i;
const ABORTED_REQUEST =
  /(?:net::)?ERR_ABORTED|NS_BINDING_ABORTED|Load request cancelled/i;
const CSP_EVAL_PROBE =
  /Content-Security-Policy: The page.s settings blocked a JavaScript eval \(script-src\).*Missing 'unsafe-eval'/i;

/**
 * Expected validation responses, aborted navigations, and the Zod JIT probe
 * that calls `Function("")` inside Next.js chunks are normal browser noise.
 */
export function isExpectedConsoleError(
  text: string,
  locationUrl = "",
): boolean {
  const value = text.trim();
  if (EXPECTED_RESOURCE_STATUS.test(value) || ABORTED_CONSOLE_ERROR.test(value)) {
    return true;
  }
  return (
    CSP_EVAL_PROBE.test(value) &&
    /\/_next\/static\/chunks\//i.test(locationUrl)
  );
}

/** Requests cancelled by a navigation or a deliberate abort are not defects. */
export function isIgnoredRequestFailure(errorText: string | undefined): boolean {
  return Boolean(errorText && ABORTED_REQUEST.test(errorText));
}

/** Remove query strings, fragments and credentials before storing a URL. */
export function safeRequestLocation(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    if (url.protocol === "data:" || url.protocol === "blob:") {
      return url.protocol;
    }
    return `${url.protocol}//${url.host}${url.pathname}`;
  } catch {
    return "[invalid-url]";
  }
}

function redactSensitiveText(text: string): string {
  return text
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]")
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[redacted-token]")
    .replace(/([?&](?:token|password|api[_-]?key|secret|code)=)[^&\s]+/gi, "$1[redacted]")
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[redacted-email]")
    .replace(
      /((?:password|passwd|token|api[_-]?key|cookie|authorization|secret)\s*[:=]\s*)[^\s,;]+/gi,
      "$1[redacted]",
    )
    .replace(/[A-Za-z0-9_-]{48,}/g, "[redacted-token]");
}

/** Keep error text short and free of common secret shapes. */
export function sanitizeText(text: string, maxLength = 300): string {
  const sanitized = redactSensitiveText(text.replace(/\s+/g, " ").trim());
  if (sanitized.length <= maxLength) return sanitized;
  return `${sanitized.slice(0, maxLength - 3)}...`;
}

type MonitorPage = Pick<Page, "on">;

/**
 * Attach listeners to one Playwright page. `assertClean` fails a test with all
 * unexpected issues collected during the flow.
 */
export function createPageMonitor(page: MonitorPage): PageMonitor {
  const issues: PageIssue[] = [];

  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    const location = message.location();
    if (isExpectedConsoleError(text, location.url)) return;
    issues.push({
      kind: "console-error",
      message: sanitizeText(text),
      location: location.url ? safeRequestLocation(location.url) : "[unknown]",
    });
  });

  page.on("pageerror", (error) => {
    issues.push({
      kind: "page-error",
      message: sanitizeText(`${error.name}: ${error.message}`),
    });
  });

  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText;
    if (isIgnoredRequestFailure(failure)) return;
    issues.push({
      kind: "request-failed",
      method: request.method(),
      path: safeRequestLocation(request.url()),
      failure: sanitizeText(failure ?? "unknown"),
    });
  });

  page.on("response", (response) => {
    if (response.status() < 500) return;
    issues.push({
      kind: "http-5xx",
      method: response.request().method(),
      path: safeRequestLocation(response.url()),
      status: response.status(),
    });
  });

  return {
    getIssues: () => [...issues],
    assertClean: () => {
      if (issues.length === 0) return;
      const details = issues
        .map((issue) => {
          switch (issue.kind) {
            case "console-error":
              return `console.error at ${issue.location}: ${issue.message}`;
            case "page-error":
              return `pageerror: ${issue.message}`;
            case "request-failed":
              return `request failed: ${issue.method} ${issue.path} (${issue.failure})`;
            case "http-5xx":
              return `HTTP ${issue.status}: ${issue.method} ${issue.path}`;
          }
        })
        .join("\n");
      throw new Error(`Unexpected browser issues:\n${details}`);
    },
  };
}
