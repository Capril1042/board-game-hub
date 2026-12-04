/**
 * Client-side checks that mirror the backend's TextInput rules, so most invalid input is caught
 * before a request. The backend stays the authority; these only save a round trip.
 */

/** Backend limits, in Unicode code points (GameNightService, ParticipantService, GameOptionService). */
export const TITLE_MAX_LENGTH = 100
export const DISPLAY_NAME_MAX_LENGTH = 40
export const GAME_NAME_MAX_LENGTH = 100

/**
 * The characters the backend trims: Java's Character.isWhitespace or Character.isSpaceChar.
 * That is every Unicode space separator (Zs, including the no-break spaces U+00A0, U+2007 and
 * U+202F), the line and paragraph separators (Zl, Zp), the ASCII controls \t \n \v \f \r and the
 * information separators U+001C to U+001F. Unlike String.prototype.trim, U+FEFF is kept, as the
 * backend keeps it.
 */
const SPACE = String.raw`[\p{Zs}\p{Zl}\p{Zp}\t\n\v\f\r\x1C-\x1F]`
const LEADING_OR_TRAILING_SPACE = new RegExp(`^${SPACE}+|${SPACE}+$`, 'gu')

/** Trims leading and trailing spaces exactly as the backend does. */
export function trimInput(value: string): string {
  return value.replace(LEADING_OR_TRAILING_SPACE, '')
}

/**
 * Length in Unicode code points, as the backend (and PostgreSQL VARCHAR) counts it. An emoji
 * such as 😀 counts 1, although it is 2 UTF-16 units in `string.length`; a sequence joined with
 * U+200D (👨‍👩‍👧) counts each of its code points.
 */
export function codePointLength(value: string): number {
  // A string's iterator yields one element per code point.
  return Array.from(value).length
}

export type TextValidationResult =
  /** Valid; `value` is the trimmed text to send. */
  | { readonly ok: true; readonly value: string }
  /** Empty after trimming (the backend's "is required" and "must not be blank"). */
  | { readonly ok: false; readonly error: 'required' }
  /** Longer than `maxLength` code points after trimming. */
  | { readonly ok: false; readonly error: 'tooLong'; readonly maxLength: number }

function validateText(raw: string, maxLength: number): TextValidationResult {
  const value = trimInput(raw)
  if (value === '') {
    return { ok: false, error: 'required' }
  }
  if (codePointLength(value) > maxLength) {
    return { ok: false, error: 'tooLong', maxLength }
  }
  return { ok: true, value }
}

/** A game night's title: required, at most 100 code points after trimming. */
export function validateTitle(raw: string): TextValidationResult {
  return validateText(raw, TITLE_MAX_LENGTH)
}

/** A participant's display name: required, at most 40 code points after trimming. */
export function validateDisplayName(raw: string): TextValidationResult {
  return validateText(raw, DISPLAY_NAME_MAX_LENGTH)
}

/** A game option's name: required, at most 100 code points after trimming. */
export function validateGameName(raw: string): TextValidationResult {
  return validateText(raw, GAME_NAME_MAX_LENGTH)
}
