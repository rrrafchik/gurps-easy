const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_MAX_ATTEMPTS = 8;
const MAX_BUCKETS = 10_000;

export function createCodeAttemptLimiter({ windowMs = DEFAULT_WINDOW_MS, maxAttempts = DEFAULT_MAX_ATTEMPTS } = {}) {
  if (!Number.isFinite(windowMs) || windowMs <= 0) throw new RangeError('Окно ограничения должно быть положительным.');
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) throw new RangeError('Лимит попыток должен быть положительным.');

  const buckets = new Map();

  function getClientAddress(request) {
    return request.socket?.remoteAddress ?? 'unknown';
  }

  function prune(now) {
    for (const [key, timestamps] of buckets) {
      const active = timestamps.filter((timestamp) => now - timestamp < windowMs);
      if (active.length) buckets.set(key, active);
      else buckets.delete(key);
    }
    while (buckets.size > MAX_BUCKETS) buckets.delete(buckets.keys().next().value);
  }

  return {
    allow(request, userId, now = Date.now()) {
      prune(now);
      const keys = [`ip:${getClientAddress(request)}`, `user:${userId}`];
      if (keys.some((key) => (buckets.get(key)?.length ?? 0) >= maxAttempts)) return false;
      for (const key of keys) {
        const timestamps = buckets.get(key) ?? [];
        timestamps.push(now);
        buckets.set(key, timestamps);
      }
      return true;
    },
    reset() {
      buckets.clear();
    }
  };
}

export const codeAttemptLimiter = createCodeAttemptLimiter();
