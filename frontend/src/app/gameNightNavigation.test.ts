import { describe, expect, it } from 'vitest'

import { SESSION_NOT_SAVED_STATE, gameNightPath, isSessionNotSavedState } from './gameNightNavigation'

describe('gameNightPath', () => {
  it('is /g/ and the share code', () => {
    expect(gameNightPath('ABCDEFGHJK')).toBe('/g/ABCDEFGHJK')
  })
})

describe('session-not-saved state', () => {
  it('holds only the flag', () => {
    expect(SESSION_NOT_SAVED_STATE).toEqual({ sessionNotSaved: true })
  })

  it.each([
    [{ sessionNotSaved: true }, true],
    [{ sessionNotSaved: 'true' }, false],
    [{ sessionNotSaved: false }, false],
    [{}, false],
    [null, false],
    [undefined, false],
    ['sessionNotSaved', false],
  ])('recognizes %j: %s', (state, expected) => {
    expect(isSessionNotSavedState(state)).toBe(expected)
  })
})
