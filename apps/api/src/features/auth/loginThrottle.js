import { TooManyRequestsError } from '../../shared/errors.js';

/**
 * Counts failed sign-ins per account (email), so password guessing is slowed down for that account only.
 * People who share one network address (an office VPN, a load balancer) are not blocked by someone else's
 * mistakes. Unknown emails are counted the same way, so the answer never reveals which emails exist.
 * In memory, like the other limiters: fine for one API instance (a shared store such as Redis for several).
 */
export function createLoginThrottle({ maxFailures, windowMs, maxTracked = 100_000 }) {
  const failures = new Map();
  const keyOf = (email) => String(email).trim().toLowerCase();

  function current(key, now) {
    const entry = failures.get(key);
    if (entry && now - entry.startedAt >= windowMs) {
      failures.delete(key);
      return null;
    }
    return entry ?? null;
  }

  return {
    /** Throws 429 while this account has too many recent failures; even the right password waits. */
    assertAllowed(email, now = Date.now()) {
      const entry = current(keyOf(email), now);
      if (!entry || entry.count < maxFailures) return;
      const retryAfterSeconds = Math.ceil((entry.startedAt + windowMs - now) / 1000);
      const minutes = Math.ceil(retryAfterSeconds / 60);
      throw new TooManyRequestsError(
        retryAfterSeconds,
        `Too many failed sign-ins for this account. Wait ${minutes} minute${minutes === 1 ? '' : 's'} and try again.`,
      );
    },
    recordFailure(email, now = Date.now()) {
      const key = keyOf(email);
      const entry = current(key, now);
      if (entry) {
        entry.count += 1;
        return;
      }
      // Bounded memory: forget the oldest account when the table is full.
      if (failures.size >= maxTracked) failures.delete(failures.keys().next().value);
      failures.set(key, { startedAt: now, count: 1 });
    },
    /** A successful sign-in starts the account's count again. */
    clear(email) {
      failures.delete(keyOf(email));
    },
  };
}
