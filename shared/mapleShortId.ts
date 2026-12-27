import crypto from 'node:crypto';

/**
 * Unambiguous uppercase alphanumeric alphabet (excludes 0/O, 1/I/L)
 * for short, readable, easy-to-share Maple IDs.
 */
export const MAPLE_SHORT_ID_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const MAPLE_SHORT_ID_LENGTH = 6;
export const MAPLE_SHORT_ID_PREFIX = 'M-';
export const MAPLE_SHORT_ID_REGEX = /^M-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/;

/**
 * Generates a short human-friendly Maple ID like `M-7K4P9X`.
 * Internal `maple_users.id` UUIDs remain untouched as relational foreign keys.
 */
export function generateMapleShortId(randomBytesFn?: (size: number) => Uint8Array): string {
  const bytes = randomBytesFn
    ? randomBytesFn(MAPLE_SHORT_ID_LENGTH)
    : crypto.randomBytes(MAPLE_SHORT_ID_LENGTH);
  let body = '';
  for (let i = 0; i < MAPLE_SHORT_ID_LENGTH; i += 1) {
    const idx = bytes[i]! % MAPLE_SHORT_ID_ALPHABET.length;
    body += MAPLE_SHORT_ID_ALPHABET[idx];
  }
  return `${MAPLE_SHORT_ID_PREFIX}${body}`;
}

/**
 * Normalizes user-entered short Maple IDs (trims, uppercases, tolerates missing dash).
 */
export function normalizeMapleShortId(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!cleaned) return '';
  if (MAPLE_SHORT_ID_REGEX.test(cleaned)) return cleaned;
  const stripped = cleaned.replace(/^M-?/, '');
  if (stripped.length === MAPLE_SHORT_ID_LENGTH && /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]+$/.test(stripped)) {
    return `${MAPLE_SHORT_ID_PREFIX}${stripped}`;
  }
  return cleaned;
}

export function isValidMapleShortId(raw: string): boolean {
  return MAPLE_SHORT_ID_REGEX.test(raw.trim().toUpperCase());
}

/**
 * Deterministic short ID derived from an internal user ID, used for safe idempotent backfills.
 */
export function deriveFallbackMapleShortId(userId: string, attempt = 0): string {
  const digest = crypto
    .createHash('sha256')
    .update(`${userId}:${attempt}`)
    .digest();
  let body = '';
  for (let i = 0; i < MAPLE_SHORT_ID_LENGTH; i += 1) {
    const idx = digest[i]! % MAPLE_SHORT_ID_ALPHABET.length;
    body += MAPLE_SHORT_ID_ALPHABET[idx];
  }
  return `${MAPLE_SHORT_ID_PREFIX}${body}`;
}
