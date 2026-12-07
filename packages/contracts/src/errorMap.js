import { ZodIssueCode, ZodParsedType } from 'zod';

/**
 * Plain-English messages for Zod's built-in checks, so neither the API nor the web forms ever show
 * Zod wording such as "Required" or "Invalid enum value. Expected …".
 * Messages written on a schema itself (e.g. `.min(2, 'Enter …')`) always win over these.
 */

const NOT_VALID = 'This value is not valid.';

/** Zod describes an enum's expected type as "'A' | 'B'". */
const isEnumDescription = (expected) => expected.includes("'");

function wrongTypeMessage(expected) {
  if (isEnumDescription(expected)) return 'Pick one of the options.';
  switch (expected) {
    case ZodParsedType.number:
      return 'Enter a number.';
    case ZodParsedType.integer:
      return 'Enter a whole number.';
    case ZodParsedType.string:
      return 'Enter text for this field.';
    case ZodParsedType.boolean:
      return 'Choose yes or no.';
    case ZodParsedType.array:
      return 'This field should be a list.';
    case ZodParsedType.date:
      return 'Enter a valid date.';
    default:
      return 'This request is not in the expected format.';
  }
}

function tooSmallMessage(issue) {
  const min = Number(issue.minimum);
  if (issue.type === 'string') return min <= 1 ? 'Fill in this field.' : `Use at least ${min} characters.`;
  if (issue.type === 'array') return min <= 1 ? 'Pick at least one.' : `Pick at least ${min}.`;
  if (issue.type === 'number')
    return issue.inclusive ? `Enter a number of ${min} or more.` : `Enter a number greater than ${min}.`;
  return NOT_VALID;
}

function tooBigMessage(issue) {
  const max = Number(issue.maximum);
  if (issue.type === 'string') return `Use ${max} characters or fewer.`;
  if (issue.type === 'array') return `You can add up to ${max}.`;
  if (issue.type === 'number')
    return issue.inclusive ? `Enter a number of ${max} or less.` : `Enter a number less than ${max}.`;
  return NOT_VALID;
}

function badFormatMessage(validation) {
  if (validation === 'email') return 'Enter a valid email address, like name@company.com.';
  if (validation === 'datetime') return 'Use a date and time like 2026-11-24T14:00:00Z.';
  if (validation === 'uuid') return 'This link looks broken. Go back and try again.';
  return 'This value is not in the right format.';
}

function unknownFieldsMessage(keys) {
  const noun = keys.length === 1 ? 'a field' : 'fields';
  return `This request has ${noun} we don't recognise: ${keys.join(', ')}.`;
}

/** Problems whose message never depends on the details. */
const FIXED_MESSAGES = {
  [ZodIssueCode.invalid_enum_value]: 'Pick one of the options.',
  [ZodIssueCode.invalid_literal]: 'Pick one of the options.',
  [ZodIssueCode.invalid_union]: 'Pick one of the options.',
  [ZodIssueCode.invalid_union_discriminator]: 'Pick one of the options.',
  [ZodIssueCode.invalid_date]: 'Enter a valid date.',
};

function missingOrWrongTypeMessage(issue) {
  const isMissing = issue.received === ZodParsedType.undefined || issue.received === ZodParsedType.null;
  if (!isMissing) return wrongTypeMessage(issue.expected);
  return isEnumDescription(issue.expected) ? 'Pick one of the options.' : 'Fill in this field.';
}

function plainMessage(issue) {
  switch (issue.code) {
    case ZodIssueCode.invalid_type:
      return missingOrWrongTypeMessage(issue);
    case ZodIssueCode.unrecognized_keys:
      return unknownFieldsMessage(issue.keys);
    case ZodIssueCode.too_small:
      return tooSmallMessage(issue);
    case ZodIssueCode.too_big:
      return tooBigMessage(issue);
    case ZodIssueCode.invalid_string:
      return badFormatMessage(issue.validation);
    case ZodIssueCode.not_multiple_of:
      return `Enter a multiple of ${String(issue.multipleOf)}.`;
    default:
      return FIXED_MESSAGES[issue.code] ?? NOT_VALID;
  }
}

export const plainErrorMap = (issue) => ({ message: plainMessage(issue) });
