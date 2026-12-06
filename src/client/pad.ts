export const MAX_DIGITS = 4;

export function padAppend(digits: string, key: string): string {
  if (!/^[0-9]$/.test(key) || digits.length >= MAX_DIGITS) return digits;
  return digits + key;
}

export function padBackspace(digits: string): string {
  return digits.slice(0, -1);
}

/** The guess to send, or null while nothing is typed. */
export function padValue(digits: string): number | null {
  return digits === '' ? null : Number(digits);
}
