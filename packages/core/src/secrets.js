/** Secrets shorter than this are refused at startup. */
export const MIN_SECRET_LENGTH = 32;

/** Example or old default values that appear in docs and code, so anyone could know them. */
const PUBLISHED_VALUES = new Set([
  'change-me',
  'changeme',
  'dev-ingest-key',
  'secret',
  'password',
  'passw0rd!',
  'vessel',
]);

/** True when the value is one of the published example values (case-insensitive). */
export function isPublishedValue(value) {
  return typeof value === 'string' && PUBLISHED_VALUES.has(value.trim().toLowerCase());
}

/** Why a secret can't be used ("is not set", ...), or null when it is fine. */
export function secretProblem(value) {
  if (typeof value !== 'string' || value.trim() === '') return 'is not set';
  if (isPublishedValue(value)) return 'is a published example value';
  if (value.length < MIN_SECRET_LENGTH) return `is shorter than ${MIN_SECRET_LENGTH} characters`;
  return null;
}

/** A plain-English startup error for a secret that can't be used. */
export function secretErrorMessage(name, problem) {
  return `${name} ${problem}. Set it in .env to a random value of at least ${MIN_SECRET_LENGTH} characters (for example the output of: openssl rand -hex 32).`;
}
