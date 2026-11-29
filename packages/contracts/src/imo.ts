/**
 * IMO numbers are 7 digits; the last digit is a check digit:
 * sum of the first six digits multiplied by 7,6,5,4,3,2 — its last digit must equal digit seven.
 */
export function isValidImo(imo: string): boolean {
  if (!/^\d{7}$/.test(imo)) return false;
  const digits = imo.split('').map(Number);
  const weightedSum = digits.slice(0, 6).reduce((sum, digit, index) => sum + digit * (7 - index), 0);
  return weightedSum % 10 === digits[6];
}

/** Builds a valid IMO number from any six leading digits (used by the seed). */
export function imoWithCheckDigit(firstSixDigits: string): string {
  const digits = firstSixDigits.split('').map(Number);
  const weightedSum = digits.reduce((sum, digit, index) => sum + digit * (7 - index), 0);
  return `${firstSixDigits}${weightedSum % 10}`;
}
