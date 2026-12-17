/**
 * Small in-process lock that stops two identical analysis/interview requests
 * from calling Gemini at the same time. It does not replace the database check:
 * completed analyses are reused from PostgreSQL instead of being generated again.
 *
 * Single-instance limitation: this map lives in one Node.js process. It does
 * not coordinate across multiple server instances, workers or serverless
 * function instances. In those deployments, the database checks remain the
 * durable guard and a duplicate request may still run once per instance.
 */

type LockEntry = {
  startedAt: number;
  token: symbol;
};

const inFlight = new Map<string, LockEntry>();

/** A lock older than this is treated as stale (for example after a crash). */
export const ANALYSIS_LOCK_TTL_MS = 2 * 60 * 1000;

/** Hard cap on active lock entries per process. */
export const MAX_ANALYSIS_LOCKS = 500;

export type AnalysisLockHandle = {
  key: string;
  token: symbol;
};

/** Remove expired entries. Active locks are never removed. */
export function cleanupExpiredAnalysisLocks(now = Date.now()): number {
  let removed = 0;
  for (const [key, entry] of inFlight) {
    if (now - entry.startedAt >= ANALYSIS_LOCK_TTL_MS) {
      inFlight.delete(key);
      removed += 1;
    }
  }
  return removed;
}

/**
 * Try to take a lock. Returns a handle on success, or null when the key is
 * already running or the map is full of active locks.
 *
 * `now` is injectable for tests so expiry logic can be checked without waits.
 */
export function tryAcquireAnalysisLock(
  key: string,
  now = Date.now(),
): AnalysisLockHandle | null {
  cleanupExpiredAnalysisLocks(now);

  const existing = inFlight.get(key);
  if (existing && now - existing.startedAt < ANALYSIS_LOCK_TTL_MS) {
    return null;
  }

  if (inFlight.size >= MAX_ANALYSIS_LOCKS) {
    // Do not evict active locks. Treat this request as busy.
    return null;
  }

  const token = Symbol(key);
  inFlight.set(key, { startedAt: now, token });
  return { key, token };
}

/**
 * Release a lock only if the handle still owns it. This stops a slow request
 * whose lock expired from deleting a newer request's lock.
 */
export function releaseAnalysisLock(handle: AnalysisLockHandle): boolean {
  const entry = inFlight.get(handle.key);
  if (!entry || entry.token !== handle.token) return false;
  inFlight.delete(handle.key);
  return true;
}

/**
 * Run a task while holding a lock. The lock is always released in `finally`,
 * on success, validation failure, exception or timeout.
 */
export async function withAnalysisLock<T>(
  key: string,
  task: () => Promise<T>,
): Promise<{ acquired: true; value: T } | { acquired: false }> {
  const handle = tryAcquireAnalysisLock(key);
  if (!handle) return { acquired: false };
  try {
    return { acquired: true, value: await task() };
  } finally {
    releaseAnalysisLock(handle);
  }
}

/** Test helper: current number of tracked entries. */
export function getAnalysisLockCount(): number {
  return inFlight.size;
}

/** Test helper: drop all entries. Not for production use. */
export function resetAnalysisLocks(): void {
  inFlight.clear();
}
