const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const MAX_ENTRIES = 10_000;

interface AttemptRecord {
  count: number;
  resetAt: number;
}

const attempts = new Map<string, AttemptRecord>();

function pruneExpiredAttempts(now: number): void {
  for (const [key, record] of attempts) {
    if (record.resetAt <= now) {
      attempts.delete(key);
    }
  }
}

export function checkLoginRateLimit(key: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const record = attempts.get(key);
  if (!record) {
    return { allowed: true, retryAfterSec: 0 };
  }
  if (record.resetAt <= now) {
    attempts.delete(key);
    return { allowed: true, retryAfterSec: 0 };
  }
  if (record.count >= MAX_FAILED_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSec: Math.ceil((record.resetAt - now) / 1000),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordFailedLogin(key: string): void {
  const now = Date.now();
  const record = attempts.get(key);
  if (!record || record.resetAt <= now) {
    if (record) {
      attempts.delete(key);
    }
    if (attempts.size >= MAX_ENTRIES) {
      pruneExpiredAttempts(now);
    }
    if (attempts.size >= MAX_ENTRIES) {
      const oldestKey = attempts.keys().next().value;
      if (oldestKey !== undefined) {
        attempts.delete(oldestKey);
      }
    }
    attempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return;
  }
  record.count += 1;
}

export function clearLoginFailures(key: string): void {
  attempts.delete(key);
}
