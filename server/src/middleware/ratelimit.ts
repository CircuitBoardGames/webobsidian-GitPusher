import type { Request, Response, NextFunction } from 'express';

/**
 * In-memory sliding-window brute-force guards for the login and share-unlock
 * endpoints. Keyed by client IP. Single-process app (no DB), so an in-memory map is sufficient; it
 * resets on restart, which is fine for throttling interactive guessing.
 */
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_ATTEMPTS = 10; // per window per IP

function clientIp(req: Request): string {
  // Key on the real TCP peer address, NOT req.ip. req.ip derives from
  // X-Forwarded-For when `trust proxy` is enabled, which a directly-connected
  // attacker can spoof per request to get a fresh bucket and bypass the limit
  // (security report F-03). The socket address can't be forged at this layer,
  // so the throttle holds regardless of how `trust proxy` is configured.
  return req.socket.remoteAddress || 'unknown';
}

/**
 * A sliding-window limiter with its own buckets: at most `max` requests per `windowMs` per client IP, then 429
 * with `message`. Each endpoint gets its own, so guessing one secret does not spend another's budget.
 */
export function slidingWindowLimit(max: number, windowMs: number, message: string) {
  const attempts = new Map<string, number[]>();
  return function limit(req: Request, res: Response, next: NextFunction): void {
    const ip = clientIp(req);
    const now = Date.now();
    const recent = (attempts.get(ip) ?? []).filter((t) => t > now - windowMs);
    if (recent.length >= max) {
      const retryAfter = Math.ceil((recent[0] + windowMs - now) / 1000);
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({ error: message, retryAfter });
      return;
    }
    recent.push(now);
    attempts.set(ip, recent);
    // Opportunistic cleanup so the map can't grow unbounded across many IPs.
    if (attempts.size > 10_000) {
      for (const [k, v] of attempts) {
        if (v.every((t) => t <= now - windowMs)) attempts.delete(k);
      }
    }
    next();
  };
}

export const loginRateLimit = slidingWindowLimit(MAX_ATTEMPTS, WINDOW_MS, 'Too many login attempts. Try again later.');

/**
 * The public share-password unlock (webobsidian-GitPusher#30): unauthenticated, and each guess costs a scrypt
 * verify, so without a limit it is both a brute-force oracle and a CPU sink.
 */
export const shareUnlockRateLimit = slidingWindowLimit(
  MAX_ATTEMPTS,
  WINDOW_MS,
  'Too many unlock attempts. Try again later.',
);
