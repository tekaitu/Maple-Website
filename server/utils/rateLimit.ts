import type {NextFunction, Request, Response} from 'express';

interface Bucket {
  timestamps: number[];
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
}) {
  const buckets = new Map<string, Bucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${options.keyPrefix}:${ip}`;
    const existing = buckets.get(key) ?? {timestamps: []};
    const cutoff = now - options.windowMs;
    existing.timestamps = existing.timestamps.filter((t) => t > cutoff);

    if (existing.timestamps.length >= options.maxRequests) {
      res.status(429).json({
        error: 'Too many requests. Please wait a minute before trying again.',
      });
      return;
    }

    existing.timestamps.push(now);
    buckets.set(key, existing);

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
