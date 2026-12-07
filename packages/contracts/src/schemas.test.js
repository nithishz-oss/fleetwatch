import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createAlertRuleSchema, createUserSchema, createVesselSchema, loginSchema, updateMeSchema } from './schemas.js';

const validVessel = {
  name: 'MV Test',
  imo: '9074729',
  vesselType: 'TUG',
  flag: 'UAE',
  homePort: 'Dubai',
  links: [{ provider: 'STARLINK', technology: 'LEO', role: 'PRIMARY', expectedReportIntervalSec: 30 }],
};

/** field → messages, in order. */
function problems(schema, input) {
  const result = schema.safeParse(input);
  if (result.success) return {};
  const byField = {};
  for (const issue of result.error.issues) (byField[issue.path.join('.') || 'body'] ??= []).push(issue.message);
  return byField;
}

describe('plain-English validation messages', () => {
  it('asks to fill in an empty text field with exactly one message', () => {
    for (const name of ['', '   ', null, undefined]) {
      expect(problems(createVesselSchema, { ...validVessel, name }).name).toEqual(['Enter the vessel name.']);
    }
    expect(problems(createVesselSchema, { ...validVessel, name: '!' }).name).toEqual([
      'The vessel name must be at least 2 characters.',
    ]);
    expect(problems(createVesselSchema, { ...validVessel, name: 'M!' }).name).toEqual([
      "Use only letters, numbers, spaces and . - ' in the vessel name.",
    ]);
    expect(problems(updateMeSchema, { name: ' ' }).name).toEqual(['Enter a name.']);
  });

  it('asks for an email address and a password when they are empty', () => {
    expect(problems(loginSchema, { email: '', password: '' })).toEqual({
      email: ['Enter an email address.'],
      password: ['Enter your password.'],
    });
    expect(problems(loginSchema, {})).toEqual({
      email: ['Enter an email address.'],
      password: ['Enter your password.'],
    });
    expect(problems(loginSchema, { email: 'nope', password: 'x' }).email).toEqual([
      'Enter a valid email address, like name@company.com.',
    ]);
    expect(problems(createUserSchema, { name: 'Al', email: 'a@b.co', role: 'VIEWER' }).password).toEqual([
      'Enter a password.',
    ]);
  });

  it('never shows Zod wording', () => {
    const all = [
      ...Object.values(
        problems(createVesselSchema, { ...validVessel, vesselType: 'YACHT', links: 'none', extra: 1 }),
      ).flat(),
      ...Object.values(
        problems(createAlertRuleSchema, { name: 'Rule', events: ['FIRE'], recipients: ['a@b.co'], scope: 'VESSELS' }),
      ).flat(),
      ...Object.values(
        problems(
          z.object({ count: z.number(), when: z.string().datetime(), tags: z.array(z.string()).max(1) }).strict(),
          { count: 'x', tags: ['a', 'b'] },
        ),
      ).flat(),
    ];
    expect(all.length).toBeGreaterThan(5);
    for (const message of all)
      expect(message).not.toMatch(/Expected|received|^Required$|Invalid enum|Unrecognized|must contain/);
  });

  it('names fields it does not recognise', () => {
    expect(problems(loginSchema, { email: 'a@b.co', password: 'x', hacker: true }).body).toEqual([
      "This request has a field we don't recognise: hacker.",
    ]);
  });
});
