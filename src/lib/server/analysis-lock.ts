/**
 * Small in-process lock that stops two identical analysis requests from
 * calling Gemini at the same time. It does not replace the database check:
 * completed analyses are reused from PostgreSQL instead of being generated again.
 */

const inFlight = new Map<string, number>();

/** A lock older than this is treated as stale (for example after a crash). */
const LOCK_TTL_MS = 2 * 60 * 1000;

/** Try to take a lock. Returns false when the same key is already running. */
export function tryAcquireAnalysisLock(key: string): boolean {
  const now = Date.now();
  const startedAt = inFlight.get(key);
  if (startedAt !== undefined && now - startedAt < LOCK_TTL_MS) {
    return false;
  }
  inFlight.set(key, now);
  return true;
}

export function releaseAnalysisLock(key: string): void {
  inFlight.delete(key);
}
