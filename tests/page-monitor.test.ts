import test from "node:test";
import assert from "node:assert/strict";

import {
  createPageMonitor,
  isExpectedConsoleError,
  isIgnoredRequestFailure,
  safeRequestLocation,
  sanitizeText,
} from "../e2e/helpers/page-monitor";

type Handler = (...args: unknown[]) => void;

function createFakePage() {
  const handlers = new Map<string, Handler[]>();
  const page = {
    on(event: string, handler: Handler) {
      const current = handlers.get(event) ?? [];
      current.push(handler);
      handlers.set(event, current);
    },
  };
  return {
    page: page as unknown as Parameters<typeof createPageMonitor>[0],
    emit(event: string, ...args: unknown[]) {
      for (const handler of handlers.get(event) ?? []) {
        handler(...args);
      }
    },
  };
}

test("console monitor ignores expected validation noise and aborted navigations", () => {
  assert.equal(
    isExpectedConsoleError(
      "Failed to load resource: the server responded with a status of 422 (Unprocessable Content)",
    ),
    true,
  );
  assert.equal(
    isExpectedConsoleError("Failed to load resource: the server responded with a status of 413"),
    true,
  );
  assert.equal(isExpectedConsoleError("Failed to load resource: net::ERR_ABORTED"), true);
  assert.equal(
    isExpectedConsoleError(
      "Content-Security-Policy: The page’s settings blocked a JavaScript eval (script-src) from being executed because it violates the following directive: “script-src 'self' 'unsafe-inline'” (Missing 'unsafe-eval')",
      "https://127.0.0.1:3101/_next/static/chunks/app.js",
    ),
    true,
  );
  assert.equal(
    isExpectedConsoleError(
      "Content-Security-Policy: The page’s settings blocked a JavaScript eval (script-src) from being executed because it violates the following directive: “script-src 'self' 'unsafe-inline'” (Missing 'unsafe-eval')",
      "https://127.0.0.1:3101/dashboard",
    ),
    false,
  );
  assert.equal(
    isExpectedConsoleError("Failed to load resource: the server responded with a status of 500"),
    false,
  );
  assert.equal(isExpectedConsoleError("TypeError: Cannot read properties of undefined"), false);
});

test("request monitor ignores deliberate aborts only", () => {
  assert.equal(isIgnoredRequestFailure("net::ERR_ABORTED"), true);
  assert.equal(isIgnoredRequestFailure("NS_BINDING_ABORTED"), true);
  assert.equal(isIgnoredRequestFailure("Load request cancelled"), true);
  assert.equal(isIgnoredRequestFailure("net::ERR_CONNECTION_REFUSED"), false);
  assert.equal(isIgnoredRequestFailure(undefined), false);
});

test("URLs drop queries, fragments and credentials", () => {
  assert.equal(
    safeRequestLocation("https://user:pass@127.0.0.1:3101/reset-password?token=secret#part"),
    "https://127.0.0.1:3101/reset-password",
  );
  assert.equal(safeRequestLocation("data:text/plain,secret"), "data:");
  assert.equal(safeRequestLocation("not a url"), "[invalid-url]");
});

test("console text redacts common secret shapes", () => {
  const text = sanitizeText(
    "Failed for jane@example.com with Bearer abc.def and password=Password123 token=abc123 " +
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signature",
  );
  assert.equal(text.includes("jane@example.com"), false);
  assert.equal(text.includes("Password123"), false);
  assert.equal(text.includes("abc123"), false);
  assert.equal(text.includes("abc.def"), false);
  assert.equal(text.includes("eyJhbGci"), false);
});

test("monitor records unexpected issues and allows 4xx responses", () => {
  const fake = createFakePage();
  const monitor = createPageMonitor(fake.page);

  fake.emit("console", {
    type: () => "error",
    text: () =>
      "Failed to load resource: the server responded with a status of 413 (Content Too Large)",
    location: () => ({ url: "https://127.0.0.1:3101/api/resume/upload?token=secret" }),
  });
  fake.emit("response", {
    status: () => 422,
    url: () => "https://127.0.0.1:3101/api/resume/upload",
    request: () => ({ method: () => "POST" }),
  });
  fake.emit("requestfailed", {
    method: () => "GET",
    url: () => "https://127.0.0.1:3101/dashboard?_rsc=abc",
    failure: () => ({ errorText: "net::ERR_ABORTED" }),
  });
  assert.deepEqual(monitor.getIssues(), []);
  monitor.assertClean();

  fake.emit("console", {
    type: () => "error",
    text: () => "Uncaught error for jane@example.com token=secret-token",
    location: () => ({ url: "https://127.0.0.1:3101/dashboard?token=secret" }),
  });
  fake.emit("pageerror", new TypeError("Cannot read properties of undefined"));
  fake.emit("requestfailed", {
    method: () => "POST",
    url: () => "https://127.0.0.1:3101/api/settings?key=secret",
    failure: () => ({ errorText: "net::ERR_CONNECTION_REFUSED" }),
  });
  fake.emit("response", {
    status: () => 503,
    url: () => "https://127.0.0.1:3101/api/resumes?token=secret",
    request: () => ({ method: () => "GET" }),
  });

  assert.equal(monitor.getIssues().length, 4);
  assert.throws(() => monitor.assertClean(), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /console\.error at https:\/\/127\.0\.0\.1:3101\/dashboard/);
    assert.match(error.message, /pageerror: TypeError/);
    assert.match(error.message, /request failed: POST https:\/\/127\.0\.0\.1:3101\/api\/settings/);
    assert.match(error.message, /HTTP 503: GET https:\/\/127\.0\.0\.1:3101\/api\/resumes/);
    assert.equal(error.message.includes("jane@example.com"), false);
    assert.equal(error.message.includes("secret-token"), false);
    assert.equal(error.message.includes("token=secret"), false);
    assert.equal(error.message.includes("key=secret"), false);
    return true;
  });
});
