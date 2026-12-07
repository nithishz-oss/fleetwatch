import { describe, expect, it } from 'vitest';
import { demoPasswordFromEnv, demoPasswordProblem } from './seed.js';

describe('demo user password', () => {
  it('must be set, at least 12 characters and not a published example', () => {
    expect(demoPasswordProblem(undefined)).toBe('is not set');
    expect(demoPasswordProblem('  ')).toBe('is not set');
    expect(demoPasswordProblem('Passw0rd!')).toBe('is a published example password');
    expect(demoPasswordProblem('short-pass')).toBe('is shorter than 12 characters');
    expect(demoPasswordProblem('a-long-enough-password')).toBeNull();
  });

  it('explains how to fix it when the first seed has no usable password', () => {
    expect(() => demoPasswordFromEnv({})).toThrow(/DEMO_USER_PASSWORD is not set.*add DEMO_USER_PASSWORD=/);
    expect(demoPasswordFromEnv({ DEMO_USER_PASSWORD: 'a-long-enough-password' })).toBe('a-long-enough-password');
  });
});
