import { describe, expect, it } from 'vitest'

import { ApiError } from './ApiError'
import { apiErrorMessage, shareCodeMessage, validationMessage } from './errorMessages'

function apiError(code: string, status = 400): ApiError {
  return new ApiError({ status, code, detail: 'developer detail, never shown', retryable: false })
}

const SERVER_TROUBLE = 'Something went wrong on our side. Please try again in a moment.'
const GENERIC = 'Something went wrong. Please try again.'

describe('apiErrorMessage', () => {
  it.each([
    ['INVALID_INPUT', 'Something in the form isn’t quite right. Check it and try again.'],
    ['DISPLAY_NAME_TAKEN', 'Someone in this game night already uses that name. Pick another one.'],
    ['GAME_OPTION_NAME_TAKEN', 'That game is already on the list.'],
    ['GAME_OPTION_NOT_FOUND', 'That game isn’t on this list any more.'],
    ['VOTE_CONFLICT', 'Your vote didn’t go through. Try again.'],
    ['INVALID_PARTICIPANT_TOKEN', 'Join this game night again to continue.'],
    ['NO_PARTICIPANT_SESSION', 'Join this game night again to continue.'],
    ['GAME_NIGHT_NOT_FOUND', 'We couldn’t find a game night with that code.'],
    ['INVALID_SHARE_CODE', 'That share code doesn’t look right.'],
    ['NETWORK_ERROR', 'We couldn’t reach the server. Check your connection and try again.'],
    ['SHARE_CODE_TAKEN', SERVER_TROUBLE],
    ['INTERNAL_ERROR', SERVER_TROUBLE],
    ['UNEXPECTED_RESPONSE', SERVER_TROUBLE],
  ])('describes %s', (code, message) => {
    expect(apiErrorMessage(apiError(code))).toBe(message)
  })

  it.each([
    ['an unknown code', apiError('SOMETHING_NEW')],
    ['an inherited property name as code', apiError('toString')],
    ['a plain Error', new Error('NETWORK_ERROR')],
    ['a non-error value', 'INTERNAL_ERROR'],
  ])('falls back to a generic message for %s', (_case, error) => {
    expect(apiErrorMessage(error)).toBe(GENERIC)
  })

  it('never uses the error’s detail', () => {
    expect(apiErrorMessage(apiError('INTERNAL_ERROR', 500))).not.toContain('developer detail')
  })
})

describe('validationMessage', () => {
  it('asks for a missing title or display name', () => {
    expect(validationMessage('title', { ok: false, error: 'required' })).toBe('Give your game night a title.')
    expect(validationMessage('displayName', { ok: false, error: 'required' })).toBe(
      'Enter the name your friends will see.',
    )
  })

  it('asks for a missing game name', () => {
    expect(validationMessage('gameName', { ok: false, error: 'required' })).toBe('Enter a game name.')
  })

  it('states the game name limit for one that is too long', () => {
    expect(validationMessage('gameName', { ok: false, error: 'tooLong', maxLength: 100 })).toBe(
      'Keep it to 100 characters or fewer.',
    )
  })

  it('states the limit for a value that is too long', () => {
    expect(validationMessage('title', { ok: false, error: 'tooLong', maxLength: 100 })).toBe(
      'Keep it to 100 characters or fewer.',
    )
    expect(validationMessage('displayName', { ok: false, error: 'tooLong', maxLength: 40 })).toBe(
      'Keep it to 40 characters or fewer.',
    )
  })
})

describe('shareCodeMessage', () => {
  it.each(['', '   ', '\u00a0\t'])('asks for a missing share code (%j)', (raw) => {
    expect(shareCodeMessage(raw)).toBe('Enter the share code from your invite.')
  })

  it.each(['ABC', 'ABCDEFGHJKM', '0OIL1ABCDE', 'https://example.com/g/ABCDEFGHJK'])(
    'explains the format for an invalid share code (%j)',
    (raw) => {
      expect(shareCodeMessage(raw)).toBe('Share codes are 10 letters and numbers. Check your invite.')
    },
  )
})
