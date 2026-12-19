export type RateLimitResult = { ok: boolean; limit: number; remaining: number; resetAt: number };

/**
 * In-memory sliding-window limiter: at most `limit` hits per `windowMs` per key. Per process,
 * which is fine for a single self-hosted app server.
 */
export function createRateLimiter(limit: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  let lastSweep = 0;

  function sweep(now: number) {
    if (now - lastSweep < windowMs) return;
    lastSweep = now;
    for (const [k, list] of hits) if (!list.length || now - list[list.length - 1] >= windowMs) hits.delete(k);
  }

  return {
    hit(key: string, now = Date.now()): RateLimitResult {
      sweep(now);
      const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
      if (list.length >= limit) {
        hits.set(key, list);
        return { ok: false, limit, remaining: 0, resetAt: list[0] + windowMs };
      }
      list.push(now);
      hits.set(key, list);
      return { ok: true, limit, remaining: limit - list.length, resetAt: list[0] + windowMs };
    },
  };
}

export const API_RATE_LIMIT = 120;
export const API_RATE_WINDOW_MS = 60_000;
