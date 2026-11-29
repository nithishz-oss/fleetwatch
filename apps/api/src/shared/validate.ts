import type { ZodTypeAny, z } from 'zod';
import { ValidationError } from './errors';

/** Parses input with a shared Zod schema; throws a 422 ValidationError with per-field messages. */
export function validate<Schema extends ZodTypeAny>(schema: Schema, input: unknown): z.infer<Schema> {
  const result = schema.safeParse(input);
  if (!result.success) throw ValidationError.fromZod(result.error);
  return result.data;
}
