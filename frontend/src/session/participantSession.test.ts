import { describe, expect, it, vi } from 'vitest'

import type { ParticipantSession } from '../api/types'
import {
  SESSION_KEY_PREFIX,
  createSessionStore,
  participantSessions,
  sessionKey,
  type SessionStore,
} from './participantSession'

const TOKEN_A = 'tokenA-1234567890-abcdefghijklmnopqrstuvwx'
const TOKEN_B = 'tokenB-0987654321-zyxwvutsrqponmlkjihgfedc'

const SESSION_A: ParticipantSession = {
  shareCode: 'ABCDEFGHJK',
  participantId: '11111111-1111-4111-8111-111111111111',
  displayName: 'Sam',
  token: TOKEN_A,
}
const SESSION_B: ParticipantSession = {
  shareCode: '23456789MN',
  participantId: '22222222-2222-4222-8222-222222222222',
  displayName: 'Alex',
  token: TOKEN_B,
}

const storedA = { participantId: SESSION_A.participantId, displayName: 'Sam', token: TOKEN_A }

/** A store over jsdom's real localStorage (emptied after each test by setup.ts). */
function realStore(): SessionStore {
  return createSessionStore(() => localStorage)
}

function securityError(): DOMException {
  return new DOMException('The operation is insecure.', 'SecurityError')
}

function quotaExceededError(): DOMException {
  return new DOMException('The quota has been exceeded.', 'QuotaExceededError')
}

/** Spies on every console method; returns a check that none was called. */
function silenceAndWatchConsole(): () => void {
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => undefined),
  )
  return () => {
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
  }
}

describe('sessionKey', () => {
  it('is the prefix and the normalized share code', () => {
    expect(SESSION_KEY_PREFIX).toBe('bgh:session:')
    expect(sessionKey('ABCDEFGHJK')).toBe('bgh:session:ABCDEFGHJK')
    expect(sessionKey('  abcdefghjk\n')).toBe('bgh:session:ABCDEFGHJK')
  })
})

describe('saving and loading', () => {
  it('saves under the canonical key with exactly participantId, displayName and token', () => {
    const store = realStore()

    expect(store.saveSession(SESSION_A)).toBe('persisted')

    const raw = localStorage.getItem('bgh:session:ABCDEFGHJK')
    expect(raw).not.toBeNull()
    const parsed: unknown = JSON.parse(raw ?? '')
    expect(parsed).toEqual(storedA)
    expect(Object.keys(parsed as object).sort()).toEqual(['displayName', 'participantId', 'token'])
    expect(localStorage).toHaveLength(1)
  })

  it('loads a saved session by any spelling of its share code', () => {
    const store = realStore()
    store.saveSession(SESSION_A)

    expect(store.loadSession('ABCDEFGHJK')).toEqual(storedA)
    expect(store.loadSession(' abcdefghjk ')).toEqual(storedA)
  })

  it('survives a new store (a page reload)', () => {
    realStore().saveSession(SESSION_A)

    expect(realStore().loadSession('ABCDEFGHJK')).toEqual(storedA)
  })

  it('returns null when nothing is saved', () => {
    expect(realStore().loadSession('ABCDEFGHJK')).toBeNull()
  })

  it('replaces an earlier session for the same game night', () => {
    const store = realStore()
    store.saveSession(SESSION_A)
    store.saveSession({ ...SESSION_A, participantId: '33333333-3333-4333-8333-333333333333', token: 'newer-token' })

    expect(store.loadSession('ABCDEFGHJK')).toEqual({
      participantId: '33333333-3333-4333-8333-333333333333',
      displayName: 'Sam',
      token: 'newer-token',
    })
  })

  it('returns only the three fields from a stored value with extra ones', () => {
    localStorage.setItem('bgh:session:ABCDEFGHJK', JSON.stringify({ ...storedA, extra: 'ignored' }))

    expect(realStore().loadSession('ABCDEFGHJK')).toEqual(storedA)
  })

  it.each([
    ['a missing share code', { ...SESSION_A, shareCode: '' }],
    ['an invalid share code', { ...SESSION_A, shareCode: 'ABCDEFGHJ0' }],
    ['an empty token', { ...SESSION_A, token: '' }],
    ['an empty participantId', { ...SESSION_A, participantId: '' }],
    ['an empty displayName', { ...SESSION_A, displayName: '' }],
  ])('refuses to save a session with %s, without revealing its values', (_case, session) => {
    const store = realStore()

    expect(() => store.saveSession(session)).toThrow(new TypeError('Cannot save an invalid participant session'))
    expect(localStorage).toHaveLength(0)
  })
})

describe('isolation between game nights', () => {
  it('keeps sessions for different share codes separate', () => {
    const store = realStore()
    store.saveSession(SESSION_A)
    store.saveSession(SESSION_B)

    expect(store.loadSession('ABCDEFGHJK')?.token).toBe(TOKEN_A)
    expect(store.loadSession('23456789MN')?.token).toBe(TOKEN_B)
  })

  it('clears only the given game night', () => {
    const store = realStore()
    store.saveSession(SESSION_A)
    store.saveSession(SESSION_B)

    store.clearSession(' abcdefghjk ')

    expect(store.loadSession('ABCDEFGHJK')).toBeNull()
    expect(localStorage.getItem('bgh:session:ABCDEFGHJK')).toBeNull()
    expect(store.loadSession('23456789MN')?.token).toBe(TOKEN_B)
  })

  it('leaves unrelated localStorage keys alone', () => {
    localStorage.setItem('other-app', 'keep me')
    const store = realStore()
    store.saveSession(SESSION_A)
    store.clearSession('ABCDEFGHJK')

    expect(localStorage.getItem('other-app')).toBe('keep me')
  })
})

describe('malformed saved values', () => {
  it.each([
    ['not JSON', '{participantId: oops'],
    ['JSON null', 'null'],
    ['a JSON string', '"token"'],
    ['a JSON array', JSON.stringify([storedA])],
    ['a missing token', JSON.stringify({ participantId: storedA.participantId, displayName: 'Sam' })],
    ['an empty token', JSON.stringify({ ...storedA, token: '' })],
    ['a numeric token', JSON.stringify({ ...storedA, token: 42 })],
    ['a missing participantId', JSON.stringify({ displayName: 'Sam', token: TOKEN_A })],
    ['a non-string displayName', JSON.stringify({ ...storedA, displayName: null })],
  ])('treats %s as no session and deletes it', (_case, raw) => {
    localStorage.setItem('bgh:session:ABCDEFGHJK', raw)

    expect(realStore().loadSession('ABCDEFGHJK')).toBeNull()
    expect(localStorage.getItem('bgh:session:ABCDEFGHJK')).toBeNull()
  })

  it('deletes only the malformed session', () => {
    const store = realStore()
    store.saveSession(SESSION_B)
    localStorage.setItem('bgh:session:ABCDEFGHJK', 'garbage')

    store.loadSession('ABCDEFGHJK')

    expect(store.loadSession('23456789MN')?.token).toBe(TOKEN_B)
  })
})

describe('when localStorage is unavailable (SecurityError)', () => {
  const blocked = (): SessionStore =>
    createSessionStore(() => {
      throw securityError()
    })

  it('loads nothing and clears without throwing', () => {
    const store = blocked()

    expect(store.loadSession('ABCDEFGHJK')).toBeNull()
    expect(() => {
      store.clearSession('ABCDEFGHJK')
    }).not.toThrow()
  })

  it('keeps a saved session in memory for the current page', () => {
    const store = blocked()

    expect(store.saveSession(SESSION_A)).toBe('memoryOnly')
    expect(store.loadSession(' abcdefghjk ')).toEqual(storedA)
  })

  it('keeps in-memory sessions isolated and clears them per game night', () => {
    const store = blocked()
    store.saveSession(SESSION_A)
    store.saveSession(SESSION_B)

    store.clearSession('ABCDEFGHJK')

    expect(store.loadSession('ABCDEFGHJK')).toBeNull()
    expect(store.loadSession('23456789MN')?.token).toBe(TOKEN_B)
  })

  it('does not share the in-memory fallback between stores (it lasts one page)', () => {
    blocked().saveSession(SESSION_A)

    expect(blocked().loadSession('ABCDEFGHJK')).toBeNull()
  })

  it('treats getItem and removeItem throwing like blocked storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw securityError()
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw securityError()
    })
    const store = realStore()

    expect(store.loadSession('ABCDEFGHJK')).toBeNull()
    expect(() => {
      store.clearSession('ABCDEFGHJK')
    }).not.toThrow()
  })
})

describe('when localStorage is full (QuotaExceededError)', () => {
  function failWrites(): void {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw quotaExceededError()
    })
  }

  it('keeps the session in memory and reports memoryOnly', () => {
    failWrites()
    const store = realStore()

    expect(store.saveSession(SESSION_A)).toBe('memoryOnly')
    expect(store.loadSession('ABCDEFGHJK')).toEqual(storedA)
  })

  it('prefers the newer in-memory session over an older stored one, and removes the stale one', () => {
    localStorage.setItem('bgh:session:ABCDEFGHJK', JSON.stringify({ ...storedA, token: 'older-token' }))
    failWrites()
    const store = realStore()

    store.saveSession(SESSION_A)

    expect(store.loadSession('ABCDEFGHJK')?.token).toBe(TOKEN_A)
    expect(localStorage.getItem('bgh:session:ABCDEFGHJK')).toBeNull()
  })

  it('persists again, and drops the memory copy, once writes succeed', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw quotaExceededError()
    })
    const store = realStore()
    expect(store.saveSession(SESSION_A)).toBe('memoryOnly')

    setItem.mockRestore()
    expect(store.saveSession(SESSION_A)).toBe('persisted')

    localStorage.removeItem('bgh:session:ABCDEFGHJK') // e.g. cleared by another tab
    expect(store.loadSession('ABCDEFGHJK')).toBeNull()
  })

  it('clears an in-memory session', () => {
    failWrites()
    const store = realStore()
    store.saveSession(SESSION_A)

    store.clearSession('ABCDEFGHJK')

    expect(store.loadSession('ABCDEFGHJK')).toBeNull()
  })
})

describe('isMemoryOnly', () => {
  function failWrites() {
    return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw quotaExceededError()
    })
  }

  it('is false when nothing is saved', () => {
    expect(realStore().isMemoryOnly('ABCDEFGHJK')).toBe(false)
  })

  it('is false for a session persisted to localStorage', () => {
    const store = realStore()
    store.saveSession(SESSION_A)

    expect(store.isMemoryOnly('ABCDEFGHJK')).toBe(false)
  })

  it('is true for a session that could only be kept in memory, by any spelling of its code', () => {
    failWrites()
    const store = realStore()
    store.saveSession(SESSION_A)

    expect(store.isMemoryOnly('ABCDEFGHJK')).toBe(true)
    expect(store.isMemoryOnly(' abcdefghjk ')).toBe(true)
    expect(store.isMemoryOnly('23456789MN')).toBe(false)
  })

  it('is true when localStorage is blocked altogether', () => {
    const store = createSessionStore(() => {
      throw securityError()
    })
    store.saveSession(SESSION_A)

    expect(store.isMemoryOnly('ABCDEFGHJK')).toBe(true)
  })

  it('becomes false once the session is persisted again, or cleared', () => {
    const setItem = failWrites()
    const store = realStore()
    store.saveSession(SESSION_A)
    store.saveSession(SESSION_B)

    setItem.mockRestore()
    store.saveSession(SESSION_A)
    store.clearSession('23456789MN')

    expect(store.isMemoryOnly('ABCDEFGHJK')).toBe(false)
    expect(store.isMemoryOnly('23456789MN')).toBe(false)
  })

  it('returns only a boolean, never session values', () => {
    failWrites()
    const store = realStore()
    store.saveSession(SESSION_A)

    expect(JSON.stringify(store.isMemoryOnly('ABCDEFGHJK'))).toBe('true')
  })
})

describe('token confidentiality', () => {
  it('never writes to the console, whatever happens', () => {
    const expectQuietConsole = silenceAndWatchConsole()
    const store = realStore()
    store.saveSession(SESSION_A)
    store.loadSession('ABCDEFGHJK')
    localStorage.setItem('bgh:session:23456789MN', 'garbage')
    store.loadSession('23456789MN')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw quotaExceededError()
    })
    store.saveSession(SESSION_B)
    store.clearSession('ABCDEFGHJK')
    expect(() => store.saveSession({ ...SESSION_A, shareCode: 'bad' })).toThrow()

    expectQuietConsole()
  })

  it('does not put the token in the error for an invalid session', () => {
    const store = realStore()

    let caught: unknown
    try {
      store.saveSession({ ...SESSION_A, participantId: '' })
    } catch (error) {
      caught = error
    }

    expect(caught).toBeInstanceOf(TypeError)
    const error = caught as TypeError
    expect(error.message).not.toContain(TOKEN_A)
    expect(String(error)).not.toContain(TOKEN_A)
    expect(JSON.stringify(error)).not.toContain(TOKEN_A)
    expect(error.stack ?? '').not.toContain(TOKEN_A)
  })
})

describe('participantSessions', () => {
  it('is a store over window.localStorage', () => {
    participantSessions.saveSession(SESSION_A)

    expect(localStorage.getItem('bgh:session:ABCDEFGHJK')).not.toBeNull()
    expect(participantSessions.loadSession('ABCDEFGHJK')).toEqual(storedA)
    participantSessions.clearSession('ABCDEFGHJK')
  })
})
