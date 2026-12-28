/**
 * The form in which emails are stored and compared in D1: trimmed and
 * lowercase. Returns `undefined` for anything that is not a plausible email.
 */
export function normalizeEmail(email: string): string | undefined {
  const normalized = email.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+$/.test(normalized) ? normalized : undefined;
}
