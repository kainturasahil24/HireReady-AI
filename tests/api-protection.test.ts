import assert from "node:assert/strict";
import { test } from "node:test";

import { readJsonBody } from "../src/lib/http";
import { BODY_LIMITS, readLimitedBody } from "../src/lib/server/body-size";
import { checkCsrf } from "../src/lib/server/csrf";

test("readJsonBody parses a small JSON body", async () => {
  const request = new Request("http://localhost/api/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ hello: "world" }),
  });
  const result = await readJsonBody(request, 1024);
  assert.equal(result.ok, true);
  if (result.ok) assert.deepEqual(result.data, { hello: "world" });
});

test("readJsonBody returns 413 for a body over the limit", async () => {
  const request = new Request("http://localhost/api/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: "x".repeat(2000) }),
  });
  const result = await readJsonBody(request, 100);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.response.status, 413);
    const body = (await result.response.json()) as {
      error: { code: string };
    };
    assert.equal(body.error.code, "PAYLOAD_TOO_LARGE");
  }
});

test("readJsonBody rejects a large Content-Length before reading", async () => {
  const request = new Request("http://localhost/api/test", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "content-length": "999999",
    },
    body: "{}",
  });
  const result = await readJsonBody(request, 100);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.response.status, 413);
});

test("chunked stream without Content-Length is still bounded", async () => {
  const encoder = new TextEncoder();
  const chunk = encoder.encode("x".repeat(600));
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < 10; i += 1) controller.enqueue(chunk);
      controller.close();
    },
  });
  const request = new Request("http://localhost/api/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: stream,
    duplex: "half",
  } as unknown as RequestInit);

  const result = await readLimitedBody(request, 1024);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "too_large");
});

test("readJsonBody returns 400 for malformed JSON", async () => {
  const request = new Request("http://localhost/api/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{not json",
  });
  const result = await readJsonBody(request, 1024);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.response.status, 400);
    const body = (await result.response.json()) as {
      error: { code: string };
    };
    assert.equal(body.error.code, "INVALID_JSON");
  }
});

test("body limits increase for AI routes", () => {
  assert.ok(BODY_LIMITS.auth < BODY_LIMITS.standard);
  assert.ok(BODY_LIMITS.standard < BODY_LIMITS.large);
});

test("CSRF check rejects cross-origin mutations", () => {
  const crossOrigin = new Request("http://localhost/api/settings", {
    method: "PUT",
    headers: { origin: "https://evil.example" },
  });
  const rejected = checkCsrf(crossOrigin);
  assert.ok(rejected);
  assert.equal(rejected?.status, 403);

  const nullOrigin = new Request("http://localhost/api/settings", {
    method: "POST",
    headers: { origin: "null" },
  });
  assert.equal(checkCsrf(nullOrigin)?.status, 403);

  const crossSite = new Request("http://localhost/api/settings", {
    method: "POST",
    headers: { "sec-fetch-site": "cross-site" },
  });
  assert.equal(checkCsrf(crossSite)?.status, 403);

  const badReferer = new Request("http://localhost/api/settings", {
    method: "PUT",
    headers: { referer: "https://evil.example/page" },
  });
  assert.equal(checkCsrf(badReferer)?.status, 403);
});

test("CSRF check allows same-origin and non-browser requests", () => {
  const sameOrigin = new Request("http://localhost/api/settings", {
    method: "PUT",
    headers: { origin: "http://localhost" },
  });
  assert.equal(checkCsrf(sameOrigin), null);

  const sameSite = new Request("http://localhost/api/settings", {
    method: "POST",
    headers: { "sec-fetch-site": "same-origin" },
  });
  assert.equal(checkCsrf(sameSite), null);

  const noOrigin = new Request("http://localhost/api/settings", {
    method: "POST",
  });
  assert.equal(checkCsrf(noOrigin), null);

  const readOnly = new Request("http://localhost/api/settings", {
    method: "GET",
    headers: { origin: "https://evil.example" },
  });
  assert.equal(checkCsrf(readOnly), null);
});

test("login route rejects cross-origin requests before rate limiting", async () => {
  const { POST: loginPOST } = await import(
    "../src/app/api/auth/login/route"
  );
  const response = await loginPOST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://evil.example",
      },
      body: JSON.stringify({ email: "a@b.com", password: "x" }),
    }),
  );
  assert.equal(response.status, 403);
  const body = (await response.json()) as { error: { code: string } };
  assert.equal(body.error.code, "CSRF_REJECTED");
});
