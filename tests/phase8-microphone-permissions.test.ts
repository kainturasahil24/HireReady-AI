import assert from "node:assert/strict";
import { test } from "node:test";

test("security headers: microphone is same-origin only and other headers stay unchanged", async () => {
  (process.env as { NODE_ENV?: string }).NODE_ENV = "production";
  const { default: nextConfig } = await import("../next.config");
  const entries = await nextConfig.headers!();
  assert.ok(Array.isArray(entries) && entries.length > 0);
  const entry = entries.find((e: { source: string }) => e.source === "/:path*");
  assert.ok(entry, "expected a /:path* header entry");
  const headers = new Map(
    (entry.headers as { key: string; value: string }[]).map((h) => [
      h.key,
      h.value,
    ]),
  );

  const permissionsPolicy = headers.get("Permissions-Policy");
  assert.ok(permissionsPolicy, "Permissions-Policy must be present");
  assert.match(permissionsPolicy!, /microphone=\(self\)/);
  assert.doesNotMatch(permissionsPolicy!, /microphone=\*/);
  assert.match(permissionsPolicy!, /camera=\(\)/);
  assert.match(permissionsPolicy!, /geolocation=\(\)/);
  assert.match(permissionsPolicy!, /payment=\(\)/);
  assert.match(permissionsPolicy!, /usb=\(\)/);

  assert.equal(headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(headers.get("X-Frame-Options"), "DENY");
  assert.equal(
    headers.get("Referrer-Policy"),
    "strict-origin-when-cross-origin",
  );
  assert.equal(
    headers.get("Strict-Transport-Security"),
    "max-age=31536000; includeSubDomains",
  );

  const csp = headers.get("Content-Security-Policy");
  assert.ok(csp);
  assert.match(csp!, /default-src 'self'/);
  assert.match(csp!, /frame-ancestors 'none'/);
});