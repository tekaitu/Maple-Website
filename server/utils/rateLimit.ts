import type {NextFunction, Request, Response} from 'express';

interface Bucket {
  timestamps: number[];
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  keyFn?: (req: Request) => string;
}) {
  const buckets = new Map<string, Bucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const subject = options.keyFn ? options.keyFn(req) : (req.ip || req.socket?.remoteAddress || 'unknown');
    const key = `${options.keyPrefix}:${subject}`;
    const existing = buckets.get(key) ?? {timestamps: []};
    const cutoff = now - options.windowMs;
    existing.timestamps = existing.timestamps.filter((t) => t > cutoff);

    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));

    if (existing.timestamps.length >= options.maxRequests) {
      const oldest = existing.timestamps[0] ?? now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
      res.setHeader('X-RateLimit-Remaining', '0');
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({
        error: 'Too many requests. Please wait before trying again.',
        code: 'RATE_LIMITED',
        status: 429,
        retryAfterSeconds,
      });
      return;
    }

    existing.timestamps.push(now);
    buckets.set(key, existing);
    const remaining = Math.max(0, options.maxRequests - existing.timestamps.length);
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (buckets.size > 5000) {
      for (const [entryKey, bucket] of buckets.entries()) {
        if (bucket.timestamps.every((t) => t <= cutoff)) {
          buckets.delete(entryKey);
        }
      }
    }

    next();
  };
}
