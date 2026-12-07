import { TOO_MANY_REQUESTS_MESSAGE, TooManyRequestsError } from './errors.js';

/**
 * Fixed-window in-memory counter. Fine for one API instance;
 * a Redis-backed limiter is listed as future work for several instances.
 */
export class RateCounter {
  windows = new Map();

  constructor(limit, windowMs, message = TOO_MANY_REQUESTS_MESSAGE) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.message = message;
  }

  /** Counts one hit; throws 429 when the key is over its limit. */
  hit(key, now = Date.now()) {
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

  removeExpired(now) {
    if (this.windows.size < 10_000) return;
    for (const [key, window] of this.windows) if (now - window.startedAt >= this.windowMs) this.windows.delete(key);
  }
}

const requestKey = (req) => req.actor?.id ?? req.ip ?? 'unknown';

/** Express middleware for one rate-limit group, with a plain message saying why the request was refused. */
export function rateLimit(group, limit, message, windowMs = 60_000) {
  const counter = new RateCounter(limit, windowMs, message);
  return (req, _res, next) => {
    try {
      counter.hit(`${group}:${requestKey(req)}`);
      next();
    } catch (error) {
      next(error);
    }
  };
}

/** Reads limited at 120/min and writes at 30/min per user (PLAN §18.3). */
export function readWriteRateLimit(readsPerMinute, writesPerMinute) {
  const reads = new RateCounter(readsPerMinute, 60_000);
  const writes = new RateCounter(writesPerMinute, 60_000);
  return (req, _res, next) => {
    try {
      const isRead = req.method === 'GET' || req.method === 'HEAD';
      (isRead ? reads : writes).hit(requestKey(req));
      next();
    } catch (error) {
      next(error);
    }
  };
}
