import { describe, expect, it, vi } from 'vitest'

import { VOTE_KEY_PREFIX, createVoteStore, myVotes, voteKey, type VoteStore } from './myVote'

const CODE_A = 'ABCDEFGHJK'
const CODE_B = '23456789MN'
const SAM = '11111111-1111-4111-8111-111111111111'
const ALEX = '22222222-2222-4222-8222-222222222222'
const CATAN = '33333333-3333-4333-8333-333333333333'
const AZUL = '44444444-4444-4444-8444-444444444444'

/** A store over jsdom's real localStorage (emptied after each test by setup.ts). */
function realStore(): VoteStore {
  return createVoteStore(() => localStorage)
}

function blocked(): VoteStore {
  return createVoteStore(() => {
    throw new DOMException('The operation is insecure.', 'SecurityError')
  })
}

function failWrites(): void {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
  })
}

describe('voteKey', () => {
  it('is the prefix and the normalized share code', () => {
    expect(VOTE_KEY_PREFIX).toBe('bgh:vote:')
    expect(voteKey(' abcdefghjk ')).toBe('bgh:vote:ABCDEFGHJK')
  })
})

describe('saving and loading', () => {
  it('saves under the canonical key with exactly participantId and gameOptionId', () => {
    realStore().saveVote('abcdefghjk', { participantId: SAM, gameOptionId: CATAN })

    expect(JSON.parse(localStorage.getItem('bgh:vote:ABCDEFGHJK') ?? 'null')).toEqual({
      participantId: SAM,
      gameOptionId: CATAN,
    })
  })

  it('loads by any spelling of the share code, and survives a new store (a reload)', () => {
    realStore().saveVote(CODE_A, { participantId: SAM, gameOptionId: CATAN })

    expect(realStore().loadVote(' abcdefghjk ', SAM)).toBe(CATAN)
  })

  it('replaces an earlier vote for the same game night (a changed vote)', () => {
    const store = realStore()
    store.saveVote(CODE_A, { participantId: SAM, gameOptionId: CATAN })
    store.saveVote(CODE_A, { participantId: SAM, gameOptionId: AZUL })

    expect(store.loadVote(CODE_A, SAM)).toBe(AZUL)
  })

  it('returns null when nothing is saved', () => {
    expect(realStore().loadVote(CODE_A, SAM)).toBeNull()
  })

  it('returns null for another participant (a seat from before re-joining)', () => {
    const store = realStore()
    store.saveVote(CODE_A, { participantId: SAM, gameOptionId: CATAN })

    expect(store.loadVote(CODE_A, ALEX)).toBeNull()
  })

  it('keeps only the two fields of a stored value with extra ones', () => {
    localStorage.setItem(
      'bgh:vote:ABCDEFGHJK',
      JSON.stringify({ participantId: SAM, gameOptionId: CATAN, token: 'should-not-be-here' }),
    )

    expect(realStore().loadVote(CODE_A, SAM)).toBe(CATAN)
  })

  it.each([
    ['an invalid share code', 'nope', { participantId: SAM, gameOptionId: CATAN }],
    ['an empty participantId', CODE_A, { participantId: '', gameOptionId: CATAN }],
    ['an empty gameOptionId', CODE_A, { participantId: SAM, gameOptionId: '' }],
  ])('ignores %s without throwing', (_case, code, vote) => {
    expect(() => {
      realStore().saveVote(code, vote)
    }).not.toThrow()
    expect(localStorage.length).toBe(0)
  })

  it('clears one game night only', () => {
    const store = realStore()
    store.saveVote(CODE_A, { participantId: SAM, gameOptionId: CATAN })
    store.saveVote(CODE_B, { participantId: ALEX, gameOptionId: AZUL })

    store.clearVote(CODE_A)

    expect(store.loadVote(CODE_A, SAM)).toBeNull()
    expect(store.loadVote(CODE_B, ALEX)).toBe(AZUL)
  })
})

describe('isolation between game nights', () => {
  it('keeps votes for different share codes separate', () => {
    const store = realStore()
    store.saveVote(CODE_A, { participantId: SAM, gameOptionId: CATAN })
    store.saveVote(CODE_B, { participantId: SAM, gameOptionId: AZUL })

    expect(store.loadVote(CODE_A, SAM)).toBe(CATAN)
    expect(store.loadVote(CODE_B, SAM)).toBe(AZUL)
  })

  it('leaves session keys and unrelated keys alone', () => {
    localStorage.setItem('bgh:session:ABCDEFGHJK', 'session value')
    localStorage.setItem('other', 'x')
    const store = realStore()
    store.saveVote(CODE_A, { participantId: SAM, gameOptionId: CATAN })
    store.clearVote(CODE_A)

    expect(localStorage.getItem('bgh:session:ABCDEFGHJK')).toBe('session value')
    expect(localStorage.getItem('other')).toBe('x')
  })
})

describe('malformed saved values', () => {
  it.each([
    ['not JSON', '{participantId: oops'],
    ['JSON null', 'null'],
    ['a JSON string', '"vote"'],
    ['a JSON array', JSON.stringify([{ participantId: SAM, gameOptionId: CATAN }])],
    ['a missing gameOptionId', JSON.stringify({ participantId: SAM })],
    ['an empty gameOptionId', JSON.stringify({ participantId: SAM, gameOptionId: '' })],
    ['a numeric participantId', JSON.stringify({ participantId: 7, gameOptionId: CATAN })],
  ])('treats %s as no vote and deletes it', (_case, raw) => {
    localStorage.setItem('bgh:vote:ABCDEFGHJK', raw)

    expect(realStore().loadVote(CODE_A, SAM)).toBeNull()
    expect(localStorage.getItem('bgh:vote:ABCDEFGHJK')).toBeNull()
  })
})

describe('when localStorage is unavailable (SecurityError)', () => {
  it('loads nothing, and saves and clears without throwing', () => {
    const store = blocked()

    expect(store.loadVote(CODE_A, SAM)).toBeNull()
    expect(() => {
      store.saveVote(CODE_A, { participantId: SAM, gameOptionId: CATAN })
      store.clearVote(CODE_B)
    }).not.toThrow()
  })

  it('keeps a saved vote in memory for the current page, per game night', () => {
    const store = blocked()
    store.saveVote(CODE_A, { participantId: SAM, gameOptionId: CATAN })
    store.saveVote(CODE_B, { participantId: SAM, gameOptionId: AZUL })

    store.clearVote(CODE_B)

    expect(store.loadVote(CODE_A, SAM)).toBe(CATAN)
    expect(store.loadVote(CODE_B, SAM)).toBeNull()
    expect(blocked().loadVote(CODE_A, SAM)).toBeNull()
  })
})

describe('when localStorage is full (QuotaExceededError)', () => {
  it('keeps the newer vote in memory and removes the older stored one', () => {
    localStorage.setItem('bgh:vote:ABCDEFGHJK', JSON.stringify({ participantId: SAM, gameOptionId: CATAN }))
    failWrites()
    const store = realStore()

    store.saveVote(CODE_A, { participantId: SAM, gameOptionId: AZUL })

    expect(store.loadVote(CODE_A, SAM)).toBe(AZUL)
    expect(localStorage.getItem('bgh:vote:ABCDEFGHJK')).toBeNull()
  })

  it('persists again, and drops the memory copy, once writes succeed', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    })
    const store = realStore()
    store.saveVote(CODE_A, { participantId: SAM, gameOptionId: CATAN })
    setItem.mockRestore()

    store.saveVote(CODE_A, { participantId: SAM, gameOptionId: AZUL })
    localStorage.removeItem('bgh:vote:ABCDEFGHJK')

    // Had the memory copy survived, it would still answer.
    expect(store.loadVote(CODE_A, SAM)).toBeNull()
  })
})

describe('confidentiality', () => {
  it('never writes to the console, whatever happens', () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    )
    localStorage.setItem('bgh:vote:ABCDEFGHJK', 'garbage')
    realStore().loadVote(CODE_A, SAM)
    blocked().saveVote(CODE_A, { participantId: SAM, gameOptionId: CATAN })
    failWrites()
    realStore().saveVote(CODE_B, { participantId: SAM, gameOptionId: CATAN })

    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
  })

  it('stores no token even when handed an object that has one', () => {
    const withToken = { participantId: SAM, gameOptionId: CATAN, token: 'secret-token-do-not-store' }
    realStore().saveVote(CODE_A, withToken)

    const raw = localStorage.getItem('bgh:vote:ABCDEFGHJK') ?? ''
    expect(raw).not.toContain('secret-token-do-not-store')
    expect(Object.keys(JSON.parse(raw) as object)).toEqual(['participantId', 'gameOptionId'])
  })
})

describe('myVotes', () => {
  it('is a store over window.localStorage', () => {
    myVotes.saveVote(CODE_A, { participantId: SAM, gameOptionId: CATAN })

    expect(localStorage.getItem('bgh:vote:ABCDEFGHJK')).not.toBeNull()
    myVotes.clearVote(CODE_A)
  })
})
