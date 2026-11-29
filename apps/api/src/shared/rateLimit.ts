import type { NextFunction, Request, Response } from 'express';
import { TOO_MANY_REQUESTS_MESSAGE, TooManyRequestsError } from './errors';
import type { AuthedRequest } from './http';

/**
 * Fixed-window in-memory counter. Fine for one API instance;
 * a Redis-backed limiter is listed as future work for several instances.
 */
export class RateCounter {
  private readonly windows = new Map<string, { startedAt: number; count: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly message: string = TOO_MANY_REQUESTS_MESSAGE,
  ) {}

  /** Counts one hit; throws 429 when the key is over its limit. */
  hit(key: string, now = Date.now()): void {
    const window = this.windows.get(key);
    if (!window || now - window.startedAt >= this.windowMs) {
      this.windows.set(key, { startedAt: now, count: 1 });
      this.removeExpired(now);
      return;
    }
    window.count += 1;
    if (window.count > this.limit) {
      throw new TooManyRequestsError(Math.ceil((window.startedAt + this.windowMs - now) / 1000), this.message);
    }
  }

  private removeExpired(now: number): void {
    if (this.windows.size < 10_000) return;
    for (const [key, window] of this.windows) if (now - window.startedAt >= this.windowMs) this.windows.delete(key);
  }
}

const requestKey = (req: AuthedRequest) => req.actor?.id ?? req.ip ?? 'unknown';

/** Express middleware for one rate-limit group, with a plain message saying why the request was refused. */
export function rateLimit(group: string, limit: number, message?: string, windowMs = 60_000) {
  const counter = new RateCounter(limit, windowMs, message);
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      counter.hit(`${group}:${requestKey(req as AuthedRequest)}`);
      next();
    } catch (error) {
      next(error);
    }
  };
}

/** Reads limited at 120/min and writes at 30/min per user (PLAN §18.3). */
export function readWriteRateLimit(readsPerMinute: number, writesPerMinute: number) {
  const reads = new RateCounter(readsPerMinute, 60_000);
  const writes = new RateCounter(writesPerMinute, 60_000);
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      const isRead = req.method === 'GET' || req.method === 'HEAD';
      (isRead ? reads : writes).hit(requestKey(req as AuthedRequest));
      next();
    } catch (error) {
      next(error);
    }
  };
}
