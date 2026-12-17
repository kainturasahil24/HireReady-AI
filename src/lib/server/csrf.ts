import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";

/**
 * Same-origin check for state-changing API requests (defense in depth on top
 * of SameSite=Lax cookies). Browsers send Origin on POST/PUT/PATCH/DELETE.
 *
 * Intentional compatibility exception: requests with no Origin and no Referer
 * are allowed when Sec-Fetch-Site is absent, "same-origin" or "none". This
 * keeps curl, automated tests and server-to-server calls working. Cross-site
 * browser requests are rejected. A "same-site" fetch with no verifiable source
 * is also rejected because another subdomain may not be trusted.
 */

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function trustProxyEnabled(): boolean {
  return process.env.TRUST_PROXY === "true" || process.env.TRUST_PROXY === "1";
}

function firstHeaderValue(value: string | null): string | null {
  if (!value) return null;
  const first = value.split(",")[0]?.trim();
  return first ? first : null;
}

function normalizeHost(host: string): string | null {
  try {
    return new URL(`http://${host}`).host.toLowerCase();
  } catch {
    return null;
  }
}

function allowedOrigins(request: Request): Set<string> {
  const origins = new Set<string>();
  let requestUrl: URL | null = null;

  try {
    requestUrl = new URL(request.url);
    origins.add(requestUrl.origin.toLowerCase());
  } catch {
    // Ignore a malformed request URL.
  }

  const protocol = requestUrl?.protocol ?? "http:";
  const hostHeader = firstHeaderValue(request.headers.get("host"));
  if (hostHeader) {
    const host = normalizeHost(hostHeader);
    if (host) origins.add(`${protocol}//${host}`);
  }

  if (trustProxyEnabled()) {
    const forwardedHostRaw = firstHeaderValue(
      request.headers.get("x-forwarded-host"),
    );
    const forwardedHost = forwardedHostRaw
      ? normalizeHost(forwardedHostRaw)
      : null;
    if (forwardedHost) {
      const forwardedProtoRaw = firstHeaderValue(
        request.headers.get("x-forwarded-proto"),
      )?.toLowerCase();
      const forwardedProto =
        forwardedProtoRaw === "http" || forwardedProtoRaw === "https"
          ? `${forwardedProtoRaw}:`
          : protocol;
      origins.add(`${forwardedProto}//${forwardedHost}`);
    }
  }

  return origins;
}

function originOf(value: string): string | null {
  try {
    return new URL(value).origin.toLowerCase();
  } catch {
    return null;
  }
}

/** Returns a 403 response for cross-origin mutations, otherwise null. */
export function checkCsrf(request: Request): NextResponse | null {
  const method = request.method.toUpperCase();
  if (!MUTATING_METHODS.has(method)) return null;

  const reject = () =>
    jsonError(
      403,
      "CSRF_REJECTED",
      "This request came from an untrusted origin.",
    );

  const fetchSite = request.headers.get("sec-fetch-site")?.toLowerCase() ?? null;
  if (fetchSite === "cross-site") {
    return reject();
  }

  const origin = request.headers.get("origin");
  const referer = origin ? null : request.headers.get("referer");
  const source = origin ?? referer;

  if (source) {
    const sourceOrigin = originOf(source);
    if (!sourceOrigin || !allowedOrigins(request).has(sourceOrigin)) {
      return reject();
    }
    return null;
  }

  // No Origin and no Referer. Allow non-browser clients and same-origin/none
  // fetch metadata, but reject a same-site request that cannot be verified.
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    return reject();
  }

  return null;
}
