import { ValidationError } from './errors.js';

/** Parses input with a shared Zod schema; throws a 422 ValidationError with per-field messages. */
export function validate(schema, input) {
  const result = schema.safeParse(input);
  if (!result.success) throw ValidationError.fromZod(result.error);
  return result.data;
}
