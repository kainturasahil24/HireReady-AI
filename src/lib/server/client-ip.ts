/**
 * Returns a best-effort client IP. Arbitrary client-supplied headers are only
 * trusted when TRUST_PROXY is enabled, so callers behind a trusted proxy
 * (or Next.js itself) can opt in explicitly.
 */
export function getClientIp(request: Request): string {
  const nextRequest = request as { ip?: string | null };
  if (nextRequest.ip) {
    return nextRequest.ip;
  }

  const trustProxy =
    process.env.TRUST_PROXY === "true" || process.env.TRUST_PROXY === "1";
  if (trustProxy) {
    const forwarded = request.headers.get("x-forwarded-for");
    if (forwarded) {
      const first = forwarded.split(",")[0]?.trim();
      if (first) return first;
    }
    const realIp = request.headers.get("x-real-ip");
    if (realIp) return realIp.trim();
  }

  return "unknown";
}