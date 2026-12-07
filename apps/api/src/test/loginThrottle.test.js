import { describe, expect, it } from 'vitest';
import { createLoginThrottle } from '../features/auth/loginThrottle.js';

const MINUTE = 60_000;

describe('per-account sign-in throttle', () => {
  it('blocks an account after too many failures and lets it try again when the window ends', () => {
    const throttle = createLoginThrottle({ maxFailures: 3, windowMs: 15 * MINUTE });
    for (let i = 0; i < 3; i += 1) throttle.recordFailure('Ops@Fleet.local', 0);
    expect(() => throttle.assertAllowed('ops@fleet.local', MINUTE)).toThrow(/Wait 14 minutes/);
    expect(() => throttle.assertAllowed('ops@fleet.local', 14.5 * MINUTE)).toThrow(/Wait 1 minute and/);
    expect(() => throttle.assertAllowed('ops@fleet.local', 15 * MINUTE)).not.toThrow();
    expect(() => throttle.assertAllowed('other@fleet.local', MINUTE)).not.toThrow();
  });

  it('forgets an account after a successful sign-in', () => {
    const throttle = createLoginThrottle({ maxFailures: 2, windowMs: MINUTE });
    throttle.recordFailure('a@fleet.local', 0);
    throttle.clear('A@fleet.local');
    throttle.recordFailure('a@fleet.local', 1);
    expect(() => throttle.assertAllowed('a@fleet.local', 2)).not.toThrow();
  });

  it('keeps memory bounded by forgetting the oldest account', () => {
    const throttle = createLoginThrottle({ maxFailures: 1, windowMs: MINUTE, maxTracked: 2 });
    throttle.recordFailure('first@fleet.local', 0);
    throttle.recordFailure('second@fleet.local', 0);
    throttle.recordFailure('third@fleet.local', 0);
    expect(() => throttle.assertAllowed('first@fleet.local', 1)).not.toThrow();
    expect(() => throttle.assertAllowed('third@fleet.local', 1)).toThrow();
  });
});
