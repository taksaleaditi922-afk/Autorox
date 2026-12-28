import ApiError from '../utils/ApiError.js';

/**
 * Small in-memory fixed-window rate limiter for login and signup.
 *
 * Counts per client IP (set TRUST_PROXY behind nginx so req.ip is the real
 * client). Memory-only: with several API processes each keeps its own count,
 * which is fine for brute-force protection at this scale.
 */
export function rateLimit({ windowMs, max, name }: { windowMs: number; max: number; name: string }) {
  const hits = new Map<string, { count: number; resetAt: number }>();

  return (req, res, next) => {
    const now = Date.now();
    if (hits.size > 10000) {
      for (const [key, entry] of hits) if (entry.resetAt <= now) hits.delete(key);
    }
    const key = `${name}:${req.ip || req.socket?.remoteAddress || 'unknown'}`;
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    entry.count += 1;
    if (entry.count > max) {
      res.setHeader('Retry-After', Math.ceil((entry.resetAt - now) / 1000));
      return next(new ApiError(429, 'Too many attempts. Please wait a few minutes and try again.'));
    }
    return next();
  };
}

export default rateLimit;
