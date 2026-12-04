import { describe, expect, it, vi } from 'vitest'

import { createSessionStore, participantSessions, type SessionStore } from '../session/participantSession'
import {
  abortError,
  emptyResponse,
  jsonResponse,
  mockFetch,
  onlyCall,
  problemResponse,
  textResponse,
} from '../test/fetchMock'
import { ApiError } from './ApiError'
import { PARTICIPANT_TOKEN_HEADER } from './client'
import { addGame, castVote, createGameNight, getGameNight, joinGameNight } from './gameNights'
import type { GameNightOverview, GameOption, ParticipantSession } from './types'

const CODE_A = 'ABCDEFGHJK'
const CODE_B = '23456789MN'
const TOKEN_A = 'tokenA-1234567890-abcdefghijklmnopqrstuvwx'
const TOKEN_B = 'tokenB-0987654321-zyxwvutsrqponmlkjihgfedc'
const OPTION_ID = 'a6f1c1de-0000-4000-8000-000000000001'

const SESSION_A: ParticipantSession = {
  shareCode: CODE_A,
  participantId: '11111111-1111-4111-8111-111111111111',
  displayName: 'Sam',
  token: TOKEN_A,
}
const SESSION_B: ParticipantSession = {
  shareCode: CODE_B,
  participantId: '22222222-2222-4222-8222-222222222222',
  displayName: 'Alex',
  token: TOKEN_B,
}

const CATAN: GameOption = {
  id: OPTION_ID,
  name: 'Catan',
  addedById: SESSION_A.participantId,
  addedByDisplayName: 'Sam',
  voteCount: 2,
}
const OVERVIEW: GameNightOverview = {
  shareCode: CODE_A,
  title: 'Friday night',
  createdAt: '2026-12-04T19:00:00.123456Z',
  participants: [{ id: SESSION_A.participantId, displayName: 'Sam', joinedAt: '2026-12-04T19:00:00.123456Z' }],
  gameOptions: [CATAN],
  totalVotes: 2,
  winners: [CATAN],
}

/** A session store over jsdom's localStorage (emptied after each test by setup.ts). */
function storeWith(...sessions: ParticipantSession[]): SessionStore {
  const store = createSessionStore(() => localStorage)
  for (const session of sessions) store.saveSession(session)
  return store
}

async function apiErrorOf(promise: Promise<unknown>): Promise<ApiError> {
  const error: unknown = await promise.then(
    () => {
      throw new Error('Expected the call to fail')
    },
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(ApiError)
  return error as ApiError
}

/** Every request made to the fetch mock, as plain strings. */
function sentRequests(fetchMock: ReturnType<typeof mockFetch>): { url: string; body: string; token: string | null }[] {
  return fetchMock.mock.calls.map(([input, init]) => {
    if (typeof input !== 'string') throw new Error('Expected fetch to be called with a string URL')
    return {
      url: input,
      body: typeof init?.body === 'string' ? init.body : '',
      token: new Headers(init?.headers).get(PARTICIPANT_TOKEN_HEADER),
    }
  })
}

describe('createGameNight', () => {
  it('POSTs the trimmed title and display name without a token', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(jsonResponse(SESSION_A, { status: 201 }))

    await createGameNight({ title: '  Friday night ', displayName: ' Sam\n' }, { sessions: storeWith() })

    const { url, init, headers } = onlyCall(fetchMock)
    expect(url).toBe('/api/game-nights')
    expect(init.method).toBe('POST')
    expect(init.body).toBe('{"title":"Friday night","displayName":"Sam"}')
    expect(headers.get('Content-Type')).toBe('application/json')
    expect(headers.has(PARTICIPANT_TOKEN_HEADER)).toBe(false)
  })

  it('saves the session under its share code and returns it without the token', async () => {
    mockFetch().mockResolvedValueOnce(jsonResponse(SESSION_A, { status: 201 }))
    const store = storeWith()

    const result = await createGameNight({ title: 'Friday night', displayName: 'Sam' }, { sessions: store })

    expect(result).toEqual({
      shareCode: CODE_A,
      participantId: SESSION_A.participantId,
      displayName: 'Sam',
      storage: 'persisted',
    })
    expect(JSON.stringify(result)).not.toContain(TOKEN_A)
    expect(store.loadSession(CODE_A)?.token).toBe(TOKEN_A)
  })

  it('reports memoryOnly when localStorage is unavailable', async () => {
    mockFetch().mockResolvedValueOnce(jsonResponse(SESSION_A, { status: 201 }))
    const blocked = createSessionStore(() => {
      throw new DOMException('blocked', 'SecurityError')
    })

    const result = await createGameNight({ title: 'Friday night', displayName: 'Sam' }, { sessions: blocked })

    expect(result.storage).toBe('memoryOnly')
    expect(blocked.loadSession(CODE_A)?.token).toBe(TOKEN_A)
  })

  it('uses the app session store by default', async () => {
    mockFetch().mockResolvedValueOnce(jsonResponse(SESSION_A, { status: 201 }))

    await createGameNight({ title: 'Friday night', displayName: 'Sam' })

    expect(participantSessions.loadSession(CODE_A)?.token).toBe(TOKEN_A)
  })

  it.each([
    ['a missing token', { ...SESSION_A, token: undefined }],
    ['an empty token', { ...SESSION_A, token: '' }],
    ['an invalid share code', { ...SESSION_A, shareCode: 'nope' }],
    ['a lower-case share code', { ...SESSION_A, shareCode: 'abcdefghjk' }],
    ['a JSON array', [SESSION_A]],
  ])('rejects a response with %s as UNEXPECTED_RESPONSE and saves nothing', async (_case, body) => {
    mockFetch().mockResolvedValueOnce(jsonResponse(body, { status: 201 }))
    const store = storeWith()

    const error = await apiErrorOf(createGameNight({ title: 'Friday night', displayName: 'Sam' }, { sessions: store }))

    expect(error).toMatchObject({ status: 201, code: 'UNEXPECTED_RESPONSE' })
    expect(error.message).not.toContain(TOKEN_A)
    expect(localStorage).toHaveLength(0)
  })

  it('passes a problem detail through and saves nothing', async () => {
    mockFetch().mockResolvedValueOnce(
      problemResponse(400, { code: 'INVALID_INPUT', field: 'title', detail: 'title must not be blank' }),
    )
    const store = storeWith()

    const error = await apiErrorOf(createGameNight({ title: ' ', displayName: 'Sam' }, { sessions: store }))

    expect(error).toMatchObject({ status: 400, code: 'INVALID_INPUT', field: 'title' })
    expect(localStorage).toHaveLength(0)
  })
})

describe('getGameNight', () => {
  it('GETs the overview by its normalized share code, without a token even when a session exists', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(jsonResponse(OVERVIEW))
    storeWith(SESSION_A)

    const overview = await getGameNight('  abcdefghjk ')

    const { url, init, headers } = onlyCall(fetchMock)
    expect(url).toBe('/api/game-nights/ABCDEFGHJK')
    expect(init.method).toBe('GET')
    expect(init.body).toBeUndefined()
    expect(headers.has(PARTICIPANT_TOKEN_HEADER)).toBe(false)
    expect(overview).toEqual(OVERVIEW)
  })

  it('returns tied winners and an empty winners list unchanged', async () => {
    const tied = { ...OVERVIEW, gameOptions: [CATAN, { ...CATAN, id: 'b', name: 'Azul' }], winners: [CATAN, { ...CATAN, id: 'b', name: 'Azul' }] }
    const none = { ...OVERVIEW, totalVotes: 0, gameOptions: [{ ...CATAN, voteCount: 0 }], winners: [] }
    mockFetch().mockResolvedValueOnce(jsonResponse(tied)).mockResolvedValueOnce(jsonResponse(none))

    expect((await getGameNight(CODE_A)).winners).toHaveLength(2)
    expect((await getGameNight(CODE_A)).winners).toEqual([])
  })

  it('passes the signal to fetch', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(jsonResponse(OVERVIEW))
    const controller = new AbortController()

    await getGameNight(CODE_A, { signal: controller.signal })

    expect(onlyCall(fetchMock).init.signal).toBe(controller.signal)
  })

  it.each([
    ['a missing title', { ...OVERVIEW, title: undefined }],
    ['totalVotes as a string', { ...OVERVIEW, totalVotes: '2' }],
    ['a malformed participant', { ...OVERVIEW, participants: [{ id: 1 }] }],
    ['a malformed game option', { ...OVERVIEW, gameOptions: [{ ...CATAN, voteCount: '2' }] }],
    ['winners missing', { ...OVERVIEW, winners: undefined }],
  ])('rejects an overview with %s as UNEXPECTED_RESPONSE', async (_case, body) => {
    mockFetch().mockResolvedValueOnce(jsonResponse(body))

    const error = await apiErrorOf(getGameNight(CODE_A))

    expect(error).toMatchObject({ status: 200, code: 'UNEXPECTED_RESPONSE' })
  })

  it('passes GAME_NIGHT_NOT_FOUND through', async () => {
    mockFetch().mockResolvedValueOnce(problemResponse(404, { code: 'GAME_NIGHT_NOT_FOUND', detail: 'Game night not found' }))

    const error = await apiErrorOf(getGameNight(CODE_A))

    expect(error).toMatchObject({ status: 404, code: 'GAME_NIGHT_NOT_FOUND' })
  })
})

describe('joinGameNight', () => {
  it('POSTs the trimmed display name to the participants of the normalized share code, without a token', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(jsonResponse(SESSION_B, { status: 201 }))

    await joinGameNight(' 23456789mn', { displayName: '  Alex ' }, { sessions: storeWith() })

    const { url, init, headers } = onlyCall(fetchMock)
    expect(url).toBe('/api/game-nights/23456789MN/participants')
    expect(init.method).toBe('POST')
    expect(init.body).toBe('{"displayName":"Alex"}')
    expect(headers.has(PARTICIPANT_TOKEN_HEADER)).toBe(false)
  })

  it('saves the session for that game night only and returns it without the token', async () => {
    mockFetch().mockResolvedValueOnce(jsonResponse(SESSION_B, { status: 201 }))
    const store = storeWith(SESSION_A)

    const result = await joinGameNight(CODE_B, { displayName: 'Alex' }, { sessions: store })

    expect(result).toEqual({ shareCode: CODE_B, participantId: SESSION_B.participantId, displayName: 'Alex', storage: 'persisted' })
    expect(JSON.stringify(result)).not.toContain(TOKEN_B)
    expect(store.loadSession(CODE_B)?.token).toBe(TOKEN_B)
    expect(store.loadSession(CODE_A)?.token).toBe(TOKEN_A)
  })

  it('replaces an earlier session for the same game night', async () => {
    const rejoined = { ...SESSION_A, participantId: '33333333-3333-4333-8333-333333333333', token: 'rejoined-token' }
    mockFetch().mockResolvedValueOnce(jsonResponse(rejoined, { status: 201 }))
    const store = storeWith(SESSION_A)

    await joinGameNight(CODE_A, { displayName: 'Sam' }, { sessions: store })

    expect(store.loadSession(CODE_A)?.token).toBe('rejoined-token')
  })

  it('rejects a session for a different game night and saves nothing', async () => {
    mockFetch().mockResolvedValueOnce(jsonResponse(SESSION_B, { status: 201 }))
    const store = storeWith()

    const error = await apiErrorOf(joinGameNight(CODE_A, { displayName: 'Alex' }, { sessions: store }))

    expect(error).toMatchObject({ status: 201, code: 'UNEXPECTED_RESPONSE' })
    expect(localStorage).toHaveLength(0)
  })

  it('passes DISPLAY_NAME_TAKEN through and keeps any existing session', async () => {
    mockFetch().mockResolvedValueOnce(
      problemResponse(409, { code: 'DISPLAY_NAME_TAKEN', detail: 'Display name is already taken in this game night' }),
    )
    const store = storeWith(SESSION_A)

    const error = await apiErrorOf(joinGameNight(CODE_A, { displayName: 'Sam' }, { sessions: store }))

    expect(error).toMatchObject({ status: 409, code: 'DISPLAY_NAME_TAKEN', retryable: false })
    expect(store.loadSession(CODE_A)?.token).toBe(TOKEN_A)
  })
})

describe('addGame', () => {
  it("POSTs the trimmed name with this game night's token in the header only", async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(jsonResponse({ ...CATAN, voteCount: 0 }, { status: 201 }))

    const option = await addGame(' abcdefghjk ', { name: '  Catan ' }, { sessions: storeWith(SESSION_A, SESSION_B) })

    const { url, init, headers } = onlyCall(fetchMock)
    expect(url).toBe('/api/game-nights/ABCDEFGHJK/games')
    expect(init.method).toBe('POST')
    expect(init.body).toBe('{"name":"Catan"}')
    expect(headers.get('Content-Type')).toBe('application/json')
    expect(headers.get(PARTICIPANT_TOKEN_HEADER)).toBe(TOKEN_A)
    expect(url).not.toContain(TOKEN_A)
    expect(option).toEqual({ ...CATAN, voteCount: 0 })
  })

  it('rejects a malformed game option as UNEXPECTED_RESPONSE', async () => {
    mockFetch().mockResolvedValueOnce(jsonResponse({ id: OPTION_ID, name: 'Catan' }, { status: 201 }))

    const error = await apiErrorOf(addGame(CODE_A, { name: 'Catan' }, { sessions: storeWith(SESSION_A) }))

    expect(error).toMatchObject({ status: 201, code: 'UNEXPECTED_RESPONSE' })
  })
})

describe('castVote', () => {
  it("PUTs the game option id with this game night's token and resolves to undefined on 204", async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(emptyResponse(204))

    await expect(
      castVote(CODE_B, { gameOptionId: OPTION_ID }, { sessions: storeWith(SESSION_A, SESSION_B) }),
    ).resolves.toBeUndefined()

    const { url, init, headers } = onlyCall(fetchMock)
    expect(url).toBe('/api/game-nights/23456789MN/votes')
    expect(init.method).toBe('PUT')
    expect(init.body).toBe(`{"gameOptionId":"${OPTION_ID}"}`)
    expect(headers.get(PARTICIPANT_TOKEN_HEADER)).toBe(TOKEN_B)
  })
})

describe('invalid share codes', () => {
  const functionsTakingAShareCode = [
    ['getGameNight', (code: string, store: SessionStore) => getGameNight(code, { sessions: store })],
    ['joinGameNight', (code: string, store: SessionStore) => joinGameNight(code, { displayName: 'Sam' }, { sessions: store })],
    ['addGame', (code: string, store: SessionStore) => addGame(code, { name: 'Catan' }, { sessions: store })],
    ['castVote', (code: string, store: SessionStore) => castVote(code, { gameOptionId: OPTION_ID }, { sessions: store })],
  ] as const

  const invalidCodes = [
    ['a look-alike character', 'ABCDEFGHJ0'],
    ['9 characters', 'ABCDEFGHJ'],
    ['11 characters', 'ABCDEFGHJK2'],
    ['a path segment', '../ABCDEFGHJK'],
    ['an inner space', 'ABCDE FGHJ'],
    ['a blank code', '   '],
  ] as const

  describe.each(functionsTakingAShareCode)('%s', (_name, call) => {
    it.each(invalidCodes)('fails with INVALID_SHARE_CODE for %s, without a request', async (_case, code) => {
      const fetchMock = mockFetch()
      const store = storeWith(SESSION_A)

      const error = await apiErrorOf(call(code, store))

      expect(error).toMatchObject({ status: 0, code: 'INVALID_SHARE_CODE', retryable: false, field: undefined })
      expect(error.message).toBe('INVALID_SHARE_CODE (0)')
      expect(fetchMock).not.toHaveBeenCalled()
      expect(store.loadSession(CODE_A)?.token).toBe(TOKEN_A)
      expect(localStorage).toHaveLength(1)
    })

    it('is not reported as the server-side GAME_NIGHT_NOT_FOUND', async () => {
      mockFetch()

      const error = await apiErrorOf(call('ABCDEFGHJ0', storeWith(SESSION_A)))

      expect(error.code).not.toBe('GAME_NIGHT_NOT_FOUND')
    })
  })
})

describe('missing session', () => {
  it.each([
    ['addGame', (store: SessionStore) => addGame(CODE_A, { name: 'Catan' }, { sessions: store })],
    ['castVote', (store: SessionStore) => castVote(CODE_A, { gameOptionId: OPTION_ID }, { sessions: store })],
  ])('%s fails with NO_PARTICIPANT_SESSION without a request, even with another night saved', async (_case, call) => {
    const fetchMock = mockFetch()

    const error = await apiErrorOf(call(storeWith(SESSION_B)))

    expect(error).toMatchObject({ status: 0, code: 'NO_PARTICIPANT_SESSION', retryable: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('session handling on errors', () => {
  const authenticatedCalls = [
    ['addGame', (store: SessionStore) => addGame(CODE_A, { name: 'Catan' }, { sessions: store })],
    ['castVote', (store: SessionStore) => castVote(CODE_A, { gameOptionId: OPTION_ID }, { sessions: store })],
  ] as const

  it.each(authenticatedCalls)('%s clears only this game night on 401 INVALID_PARTICIPANT_TOKEN', async (_case, call) => {
    mockFetch().mockResolvedValueOnce(
      problemResponse(401, { code: 'INVALID_PARTICIPANT_TOKEN', detail: 'Invalid participant token', retryable: false }),
    )
    const store = storeWith(SESSION_A, SESSION_B)

    const error = await apiErrorOf(call(store))

    expect(error).toMatchObject({ status: 401, code: 'INVALID_PARTICIPANT_TOKEN' })
    expect(store.loadSession(CODE_A)).toBeNull()
    expect(localStorage.getItem('bgh:session:ABCDEFGHJK')).toBeNull()
    expect(store.loadSession(CODE_B)?.token).toBe(TOKEN_B)
  })

  const keptOn = [
    ['404 GAME_NIGHT_NOT_FOUND', () => Promise.resolve(problemResponse(404, { code: 'GAME_NIGHT_NOT_FOUND' }))],
    ['404 GAME_OPTION_NOT_FOUND', () => Promise.resolve(problemResponse(404, { code: 'GAME_OPTION_NOT_FOUND' }))],
    ['409 VOTE_CONFLICT', () => Promise.resolve(problemResponse(409, { code: 'VOTE_CONFLICT', retryable: true }))],
    ['409 GAME_OPTION_NAME_TAKEN', () => Promise.resolve(problemResponse(409, { code: 'GAME_OPTION_NAME_TAKEN' }))],
    ['400 INVALID_INPUT', () => Promise.resolve(problemResponse(400, { code: 'INVALID_INPUT', field: 'name' }))],
    ['500 INTERNAL_ERROR', () => Promise.resolve(problemResponse(500, { code: 'INTERNAL_ERROR' }))],
    ['a 401 HTML page', () => Promise.resolve(textResponse(401, '<html>Unauthorized</html>', 'text/html'))],
    ['a 502 from a proxy', () => Promise.resolve(textResponse(502, '<html>Bad Gateway</html>', 'text/html'))],
    ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
  ] as const

  describe.each(authenticatedCalls)('%s', (_name, call) => {
    it.each(keptOn)('keeps the session on %s, and makes exactly one request', async (_case, respond) => {
      const fetchMock = mockFetch()
      fetchMock.mockImplementation(respond)
      const store = storeWith(SESSION_A, SESSION_B)

      await apiErrorOf(call(store))

      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(store.loadSession(CODE_A)?.token).toBe(TOKEN_A)
      expect(store.loadSession(CODE_B)?.token).toBe(TOKEN_B)
    })

    it('re-throws a cancellation unchanged and keeps the session', async () => {
      const abort = abortError()
      mockFetch().mockRejectedValueOnce(abort)
      const store = storeWith(SESSION_A)

      await expect(call(store)).rejects.toBe(abort)
      expect(store.loadSession(CODE_A)?.token).toBe(TOKEN_A)
    })
  })
})

describe('isolation between game nights', () => {
  it('sends each game night its own token', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockImplementation(() => Promise.resolve(emptyResponse(204)))
    const store = storeWith(SESSION_A, SESSION_B)

    await castVote(CODE_A, { gameOptionId: OPTION_ID }, { sessions: store })
    await castVote(CODE_B, { gameOptionId: OPTION_ID }, { sessions: store })

    expect(sentRequests(fetchMock).map(({ url, token }) => ({ url, token }))).toEqual([
      { url: '/api/game-nights/ABCDEFGHJK/votes', token: TOKEN_A },
      { url: '/api/game-nights/23456789MN/votes', token: TOKEN_B },
    ])
  })
})

describe('token confidentiality', () => {
  it('keeps tokens out of URLs, request bodies, results, errors and the console', async () => {
    const consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    )
    const fetchMock = mockFetch()
    const store = storeWith(SESSION_B)
    fetchMock
      .mockResolvedValueOnce(jsonResponse(SESSION_A, { status: 201 })) // create
      .mockResolvedValueOnce(jsonResponse(OVERVIEW)) // get
      .mockResolvedValueOnce(jsonResponse({ ...CATAN, voteCount: 0 }, { status: 201 })) // add
      .mockResolvedValueOnce(
        problemResponse(401, { code: `BAD_${TOKEN_A}`, detail: `token ${TOKEN_A} rejected`, field: TOKEN_A }),
      ) // vote, echoing the token

    const created = await createGameNight({ title: 'Friday night', displayName: 'Sam' }, { sessions: store })
    const overview = await getGameNight(CODE_A)
    const option = await addGame(CODE_A, { name: 'Catan' }, { sessions: store })
    const error = await apiErrorOf(castVote(CODE_A, { gameOptionId: OPTION_ID }, { sessions: store }))

    const sent = sentRequests(fetchMock)
    expect(sent).toHaveLength(4)
    for (const { url, body } of sent) {
      for (const token of [TOKEN_A, TOKEN_B]) {
        expect(url).not.toContain(token)
        expect(body).not.toContain(token)
      }
    }
    for (const value of [created, overview, option]) {
      expect(JSON.stringify(value)).not.toContain(TOKEN_A)
    }
    expect(error.message).not.toContain(TOKEN_A)
    expect(String(error)).not.toContain(TOKEN_A)
    expect(JSON.stringify(error)).not.toContain(TOKEN_A)
    expect(error.stack ?? '').not.toContain(TOKEN_A)
    for (const spy of consoleSpies) {
      expect(spy).not.toHaveBeenCalled()
    }
  })
})
