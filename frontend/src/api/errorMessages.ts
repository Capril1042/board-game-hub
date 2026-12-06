import { isApiError } from './ApiError'
import { trimInput, type TextValidationResult } from './validation'

/**
 * User-facing text for failures. Chosen from an ApiError's `code` only, never from its `detail`
 * (which is written for developers and comes from the server).
 */

const GENERIC = 'Something went wrong. Please try again.'
const SERVER_TROUBLE = 'Something went wrong on our side. Please try again in a moment.'
const REJOIN = 'Join this game night again to continue.'

const MESSAGES: Readonly<Record<string, string>> = {
  INVALID_INPUT: 'Something in the form isn’t quite right. Check it and try again.',
  DISPLAY_NAME_TAKEN: 'Someone in this game night already uses that name. Pick another one.',
  GAME_OPTION_NAME_TAKEN: 'That game is already on the list.',
  GAME_OPTION_NOT_FOUND: 'That game isn’t on this list any more.',
  VOTE_CONFLICT: 'Your vote didn’t go through. Try again.',
  INVALID_PARTICIPANT_TOKEN: REJOIN,
  NO_PARTICIPANT_SESSION: REJOIN,
  GAME_NIGHT_NOT_FOUND: 'We couldn’t find a game night with that code.',
  INVALID_SHARE_CODE: 'That share code doesn’t look right.',
  NETWORK_ERROR: 'We couldn’t reach the server. Check your connection and try again.',
  SHARE_CODE_TAKEN: SERVER_TROUBLE,
  INTERNAL_ERROR: SERVER_TROUBLE,
  UNEXPECTED_RESPONSE: SERVER_TROUBLE,
}

/** A message for any error thrown by an API call. Unknown codes and non-API errors get a generic one. */
export function apiErrorMessage(error: unknown): string {
  if (!isApiError(error)) {
    return GENERIC
  }
  return Object.hasOwn(MESSAGES, error.code) ? (MESSAGES[error.code] ?? GENERIC) : GENERIC
}

/** The text fields validated before a request. */
export type TextFieldName = 'title' | 'displayName' | 'gameName'

const REQUIRED_MESSAGES: Readonly<Record<TextFieldName, string>> = {
  title: 'Give your game night a title.',
  displayName: 'Enter the name your friends will see.',
  gameName: 'Enter a game name.',
}

/** A message for a failed client-side check of a text field. */
export function validationMessage(
  field: TextFieldName,
  result: Exclude<TextValidationResult, { ok: true }>,
): string {
  if (result.error === 'required') {
    return REQUIRED_MESSAGES[field]
  }
  return `Keep it to ${String(result.maxLength)} characters or fewer.`
}

/**
 * A message for a share code that parseShareCode rejected: missing (empty after trimming) or not
 * 10 characters from the share-code alphabet.
 */
export function shareCodeMessage(raw: string): string {
  return trimInput(raw) === ''
    ? 'Enter the share code from your invite.'
    : 'Share codes are 10 letters and numbers. Check your invite.'
}
