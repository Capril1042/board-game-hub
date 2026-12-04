import { trimInput } from './validation'

/** The backend's share-code alphabet (ShareCodeGenerator): no 0, 1, I, L or O. */
export const SHARE_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
export const SHARE_CODE_LENGTH = 10

const SHARE_CODE_PATTERN = new RegExp(`^[${SHARE_CODE_ALPHABET}]{${String(SHARE_CODE_LENGTH)}}$`)

/**
 * Normalizes a share code as the backend does: trimmed and upper-cased. Does not validate, so
 * the result may still be an invalid code. (String.prototype.toUpperCase is locale-independent,
 * like Java's toUpperCase(Locale.ROOT).)
 */
export function normalizeShareCode(raw: string): string {
  return trimInput(raw).toUpperCase()
}

/** True if `raw`, once normalized, is exactly 10 characters from the share-code alphabet. */
export function isValidShareCode(raw: string): boolean {
  return SHARE_CODE_PATTERN.test(normalizeShareCode(raw))
}

/** The normalized share code, or null if it is not a valid one. */
export function parseShareCode(raw: string): string | null {
  const code = normalizeShareCode(raw)
  return SHARE_CODE_PATTERN.test(code) ? code : null
}
