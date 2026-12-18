const WINDOW_MS = 60_000;
const MAX_TRACKED_KEYS = 10_000;

const requestTimestamps = new Map<string, number[]>();

export type RpmCheckResult =
  | { allowed: true; limit: number | null; remaining: number | null; retryAfterSec: 0 }
  | { allowed: false; limit: number; remaining: 0; retryAfterSec: number };

function pruneExpiredKeys(now: number): void {
  const cutoff = now - WINDOW_MS;
  for (const [key, stamps] of requestTimestamps.entries()) {
    const active = stamps.filter((ts) => ts > cutoff);
    if (active.length === 0) {
      requestTimestamps.delete(key);
    } else if (active.length !== stamps.length) {
      requestTimestamps.set(key, active);
    }
  }
}

export function consumeVirtualKeyRpm(
  virtualKeyId: string,
  limitRpm: number | null | undefined,
  now = Date.now()
): RpmCheckResult {
  if (limitRpm === null || limitRpm === undefined || limitRpm <= 0) {
    return { allowed: true, limit: null, remaining: null, retryAfterSec: 0 };
  }

  const cutoff = now - WINDOW_MS;
  const existing = requestTimestamps.get(virtualKeyId) ?? [];
  const active = existing.filter((ts) => ts > cutoff);

  if (active.length >= limitRpm) {
    requestTimestamps.set(virtualKeyId, active);
    const oldest = active[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000));
    return {
      allowed: false,
      limit: limitRpm,
      remaining: 0,
      retryAfterSec,
    };
  }

  if (!requestTimestamps.has(virtualKeyId) && requestTimestamps.size >= MAX_TRACKED_KEYS) {
    pruneExpiredKeys(now);
    if (requestTimestamps.size >= MAX_TRACKED_KEYS) {
      const oldestKey = requestTimestamps.keys().next().value;
      if (oldestKey !== undefined) {
        requestTimestamps.delete(oldestKey);
      }
    }
  }

  active.push(now);
  requestTimestamps.set(virtualKeyId, active);

  return {
    allowed: true,
    limit: limitRpm,
    remaining: Math.max(0, limitRpm - active.length),
    retryAfterSec: 0,
  };
}

export function buildRateLimitHeaders(rpm: RpmCheckResult): Record<string, string> {
  if (rpm.limit === null) return {};
  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(rpm.limit),
    "X-RateLimit-Remaining": String(rpm.remaining ?? 0),
  };
  if (!rpm.allowed) {
    headers["Retry-After"] = String(rpm.retryAfterSec);
  }
  return headers;
}

export function clearVirtualKeyRpm(virtualKeyId?: string): void {
  if (virtualKeyId) {
    requestTimestamps.delete(virtualKeyId);
  } else {
    requestTimestamps.clear();
  }
}
