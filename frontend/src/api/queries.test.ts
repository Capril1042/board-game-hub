import { MutationObserver, QueryObserver, hashKey, type QueryClient } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '../app/queryClient'
import { participantSessions } from '../session/participantSession'
import { emptyResponse, jsonResponse, mockFetch, onlyCall, problemResponse } from '../test/fetchMock'
import { PARTICIPANT_TOKEN_HEADER } from './client'
import { addGame, castVote } from './gameNights'
import { GAME_NIGHT_POLL_INTERVAL_MS, gameNightKeys, gameNightQueryOptions, gameNightRefetchInterval } from './queries'
import type { GameNightOverview, GameOption } from './types'

const CODE_A = 'ABCDEFGHJK'
const CODE_B = '23456789MN'
const TOKEN = 'tokenA-1234567890-abcdefghijklmnopqrstuvwx'
const PARTICIPANT_ID = '11111111-1111-4111-8111-111111111111'

const CATAN: GameOption = {
  id: 'a6f1c1de-0000-4000-8000-000000000001',
  name: 'Catan',
  addedById: PARTICIPANT_ID,
  addedByDisplayName: 'Sam',
  voteCount: 1,
}

function overview(shareCode: string): GameNightOverview {
  return {
    shareCode,
    title: 'Friday night',
    createdAt: '2026-12-04T19:00:00.123456Z',
    participants: [{ id: PARTICIPANT_ID, displayName: 'Sam', joinedAt: '2026-12-04T19:00:00.123456Z' }],
    gameOptions: [CATAN],
    totalVotes: 1,
    winners: [CATAN],
  }
}

describe('gameNightKeys', () => {
  it('keys a game night by its normalized share code only', () => {
    expect(gameNightKeys.all).toEqual(['gameNight'])
    expect(gameNightKeys.detail(CODE_A)).toEqual(['gameNight', 'ABCDEFGHJK'])
  })

  it('gives every spelling of a share code the same key and cache hash', () => {
    const spellings = ['ABCDEFGHJK', 'abcdefghjk', '  AbCdEfGhJk\n']

    for (const spelling of spellings) {
      expect(gameNightKeys.detail(spelling)).toEqual(['gameNight', 'ABCDEFGHJK'])
      expect(hashKey(gameNightKeys.detail(spelling))).toBe(hashKey(gameNightKeys.detail(CODE_A)))
    }
  })

  it('gives different game nights different keys under the shared prefix', () => {
    expect(hashKey(gameNightKeys.detail(CODE_A))).not.toBe(hashKey(gameNightKeys.detail(CODE_B)))
    expect(gameNightKeys.detail(CODE_B).slice(0, gameNightKeys.all.length)).toEqual(gameNightKeys.all)
  })
})

describe('gameNightQueryOptions', () => {
  it('fetches the overview with a GET and no token, and caches it under the normalized key', async () => {
    participantSessions.saveSession({ shareCode: CODE_A, participantId: PARTICIPANT_ID, displayName: 'Sam', token: TOKEN })
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(jsonResponse(overview(CODE_A)))
    const client = createQueryClient()

    const data = await client.query(gameNightQueryOptions(' abcdefghjk '))

    const { url, init, headers } = onlyCall(fetchMock)
    expect(url).toBe('/api/game-nights/ABCDEFGHJK')
    expect(init.method).toBe('GET')
    expect(headers.has(PARTICIPANT_TOKEN_HEADER)).toBe(false)
    expect(data).toEqual(overview(CODE_A))
    expect(client.getQueryData(gameNightKeys.detail(CODE_A))).toEqual(overview(CODE_A))
  })

  it('serves a fresh cached overview without another request', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(jsonResponse(overview(CODE_A)))
    const client = createQueryClient()

    await client.query(gameNightQueryOptions(CODE_A))
    await client.query(gameNightQueryOptions('abcdefghjk'))

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('fails an invalid share code once, without a request', async () => {
    const fetchMock = mockFetch()

    await expect(createQueryClient().query(gameNightQueryOptions('ABCDEFGHJ0'))).rejects.toMatchObject({
      code: 'INVALID_SHARE_CODE',
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('aborts the request when the query is cancelled, and does not retry it', async () => {
    const fetchMock = mockFetch()
    let seenSignal: AbortSignal | undefined
    fetchMock.mockImplementation((_input, init) => {
      const signal = init?.signal ?? undefined
      seenSignal = signal
      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'))
        })
      })
    })
    const client = createQueryClient()

    const pending = client.query(gameNightQueryOptions(CODE_A))
    await vi.waitFor(() => {
      expect(seenSignal).toBeDefined()
    })
    await client.cancelQueries({ queryKey: gameNightKeys.detail(CODE_A) })

    await expect(pending).rejects.toThrow()
    expect(seenSignal?.aborted).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('polling configuration', () => {
  function notFound(): Response {
    return problemResponse(404, { code: 'GAME_NIGHT_NOT_FOUND', detail: 'Game night not found', retryable: false })
  }

  /** The cached query for CODE_A after one fetch answered by `response` (errors are swallowed). */
  async function queryAfter(response: Response) {
    mockFetch().mockResolvedValueOnce(response)
    const client = createQueryClient()
    await client.query(gameNightQueryOptions(CODE_A)).catch(() => undefined)
    const query = client.getQueryCache().find({ queryKey: gameNightKeys.detail(CODE_A) })
    if (query === undefined) throw new Error('No cached query')
    return query
  }

  it('polls every 5 seconds through gameNightRefetchInterval', () => {
    expect(GAME_NIGHT_POLL_INTERVAL_MS).toBe(5_000)
    expect(gameNightQueryOptions(CODE_A).refetchInterval).toBe(gameNightRefetchInterval)
  })

  it('does not poll in the background, here or in the client defaults', () => {
    expect(gameNightQueryOptions(CODE_A).refetchIntervalInBackground).toBeUndefined()
    expect(createQueryClient().getDefaultOptions().queries?.refetchIntervalInBackground).toBeUndefined()
  })

  it('keeps the existing key, client defaults and retry behaviour', () => {
    const options = gameNightQueryOptions('abcdefghjk')
    const defaults = createQueryClient().getDefaultOptions().queries

    expect(options.queryKey).toEqual(['gameNight', 'ABCDEFGHJK'])
    expect(options.staleTime).toBeUndefined()
    expect(options.retry).toBeUndefined()
    expect(defaults?.staleTime).toBe(5_000)
    expect(defaults?.refetchOnWindowFocus).toBe(true)
  })

  it('is 5 seconds for a new query that has not fetched yet', () => {
    const client = createQueryClient()
    // A query that exists in the cache but has never fetched.
    const query = client.getQueryCache().build(client, { queryKey: gameNightKeys.detail(CODE_A) })

    expect(gameNightRefetchInterval(query)).toBe(5_000)
  })

  it('is 5 seconds after a successful fetch', async () => {
    expect(gameNightRefetchInterval(await queryAfter(jsonResponse(overview(CODE_A))))).toBe(5_000)
  })

  it.each([
    ['a server error', () => problemResponse(500, { code: 'INTERNAL_ERROR', retryable: false })],
    ['another 404', () => problemResponse(404, { code: 'NOT_FOUND', retryable: false })],
    ['an unexpected response', () => new Response('<html>', { status: 400, headers: { 'Content-Type': 'text/html' } })],
  ])('stays 5 seconds after %s, so the page can recover', async (_case, response) => {
    const query = await queryAfter(response())

    expect(query.state.status).toBe('error')
    expect(gameNightRefetchInterval(query)).toBe(5_000)
  })

  it('is false after GAME_NIGHT_NOT_FOUND', async () => {
    const query = await queryAfter(notFound())

    expect(query.state.status).toBe('error')
    expect(gameNightRefetchInterval(query)).toBe(false)
  })
})

describe('polling', () => {
  const OVERVIEW_URL = `/api/game-nights/${CODE_A}`
  let client: QueryClient | undefined
  let observer:
    | QueryObserver<GameNightOverview, Error, GameNightOverview, GameNightOverview, ReturnType<typeof gameNightKeys.detail>>
    | undefined
  /** The fake clock when the observer subscribed, which is when its 5-second interval started. */
  let startedAt = 0

  afterEach(() => {
    observer?.destroy()
    observer = undefined
    client?.unmount()
    client = undefined
    vi.useRealTimers()
  })

  /**
   * Fakes only the interval timers and the clock: TanStack's refetchInterval uses setInterval, and
   * staleness (which decides whether returning to the tab refetches) uses Date.now. setTimeout
   * stays real, so TanStack's own scheduling works as usual.
   *
   * TanStack re-arms the interval whenever the query changes (QueryObserver.onQueryUpdate), so the
   * next poll is 5 seconds after the last fetch settled. Waiting uses `until`, which never moves
   * the fake clock (vi.waitFor would advance it 50 ms per check), so a fetch settles at the fake
   * time it started and the next poll is exactly 5 seconds later.
   */
  function fakeIntervals() {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
  }

  /** Waits in real time, without moving the fake clock, until `check` passes. */
  async function until(check: () => void) {
    for (let attempt = 0; ; attempt++) {
      try {
        check()
        return
      } catch (error) {
        if (attempt >= 400) throw error
      }
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
  }

  /** Waits until the observer has no fetch in flight. */
  async function settled() {
    await until(() => {
      expect(observer?.getCurrentResult().fetchStatus).toBe('idle')
    })
  }

  /** Starts one mounted client with one subscribed observer, as a page would, and waits for the first fetch. */
  async function startObserving() {
    client = createQueryClient()
    // Mounting subscribes the client to focus (visibilitychange) events, as QueryClientProvider does.
    client.mount()
    observer = new QueryObserver(client, gameNightQueryOptions(CODE_A))
    const current = observer
    startedAt = Date.now()
    current.subscribe(() => undefined)
    await until(() => {
      expect(current.getCurrentResult().fetchStatus).toBe('idle')
      expect(current.getCurrentResult().status).not.toBe('pending')
    })
  }

  function getsTo(fetchMock: ReturnType<typeof mockFetch>) {
    return fetchMock.mock.calls.filter(([input, init]) => input === OVERVIEW_URL && init?.method === 'GET')
  }

  async function advance(ms: number) {
    await vi.advanceTimersByTimeAsync(ms)
  }

  /** Advances the fake clock to `ms` after the observer subscribed, then lets any fetch settle. */
  async function advanceTo(ms: number) {
    await advance(startedAt + ms - Date.now())
    await settled()
  }

  function hideDocument() {
    return vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  }

  it('fetches once, then once more every 5 seconds', async () => {
    fakeIntervals()
    const fetchMock = mockFetch()
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(overview(CODE_A))))
    await startObserving()
    expect(getsTo(fetchMock)).toHaveLength(1)

    await advanceTo(4_999)
    expect(getsTo(fetchMock)).toHaveLength(1)
    await advanceTo(5_000)
    expect(getsTo(fetchMock)).toHaveLength(2)
    await advanceTo(9_999)
    expect(getsTo(fetchMock)).toHaveLength(2)
    await advanceTo(10_000)
    expect(getsTo(fetchMock)).toHaveLength(3)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('counts the 5 seconds from the latest refresh, so an invalidation pushes the next poll back', async () => {
    fakeIntervals()
    const fetchMock = mockFetch()
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(overview(CODE_A))))
    await startObserving()

    await advanceTo(3_000)
    await client?.invalidateQueries({ queryKey: gameNightKeys.detail(CODE_A) })
    await settled()
    expect(getsTo(fetchMock)).toHaveLength(2)

    // No poll at 5 s: the refresh at 3 s restarted the interval.
    await advanceTo(7_999)
    expect(getsTo(fetchMock)).toHaveLength(2)
    await advanceTo(8_000)
    expect(getsTo(fetchMock)).toHaveLength(3)
  })

  it('sends nothing while the document is hidden, and refetches once as soon as it is visible again', async () => {
    fakeIntervals()
    const fetchMock = mockFetch()
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(overview(CODE_A))))
    await startObserving()

    const hidden = hideDocument()
    await advanceTo(15_000)
    expect(getsTo(fetchMock)).toHaveLength(1)

    hidden.mockRestore()
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    await until(() => {
      expect(getsTo(fetchMock)).toHaveLength(2)
    })
    await settled()
    // Exactly one: the focus refetch, not a burst of the missed ticks.
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(getsTo(fetchMock)).toHaveLength(2)

    // Polling resumes, 5 seconds after that refetch.
    await advanceTo(19_999)
    expect(getsTo(fetchMock)).toHaveLength(2)
    await advanceTo(20_000)
    expect(getsTo(fetchMock)).toHaveLength(3)
  })

  it('stops polling after GAME_NIGHT_NOT_FOUND', async () => {
    fakeIntervals()
    const fetchMock = mockFetch()
    fetchMock.mockImplementation(() =>
      Promise.resolve(problemResponse(404, { code: 'GAME_NIGHT_NOT_FOUND', detail: 'Game night not found', retryable: false })),
    )
    await startObserving()
    expect(observer?.getCurrentResult().status).toBe('error')

    await advanceTo(30_000)

    expect(getsTo(fetchMock)).toHaveLength(1)
  })

  it('keeps polling after another error, and recovers', async () => {
    fakeIntervals()
    const fetchMock = mockFetch()
    fetchMock
      .mockResolvedValueOnce(problemResponse(500, { code: 'INTERNAL_ERROR', retryable: false }))
      .mockImplementation(() => Promise.resolve(jsonResponse(overview(CODE_A))))
    await startObserving()
    expect(observer?.getCurrentResult().status).toBe('error')

    await advanceTo(5_000)

    expect(observer?.getCurrentResult().status).toBe('success')
    expect(getsTo(fetchMock)).toHaveLength(2)
  })

  it('stops polling when the observer is destroyed', async () => {
    fakeIntervals()
    const fetchMock = mockFetch()
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(overview(CODE_A))))
    await startObserving()

    observer?.destroy()
    await advance(30_000)
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(getsTo(fetchMock)).toHaveLength(1)
  })

  it('never sends the token, nor puts it in a URL, the query key or the cached data', async () => {
    fakeIntervals()
    participantSessions.saveSession({ shareCode: CODE_A, participantId: PARTICIPANT_ID, displayName: 'Sam', token: TOKEN })
    const fetchMock = mockFetch()
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(overview(CODE_A))))
    await startObserving()

    await advanceTo(5_000)
    await advanceTo(10_000)
    expect(getsTo(fetchMock)).toHaveLength(3)

    for (const [input, init] of fetchMock.mock.calls) {
      expect(input).not.toContain(TOKEN)
      expect(new Headers(init?.headers).has(PARTICIPANT_TOKEN_HEADER)).toBe(false)
    }
    const queries = client?.getQueryCache().getAll() ?? []
    expect(queries).toHaveLength(1)
    for (const query of queries) {
      expect(JSON.stringify(query.queryKey)).not.toContain(TOKEN)
      expect(query.queryHash).not.toContain(TOKEN)
      expect(JSON.stringify(query.state)).not.toContain(TOKEN)
    }
    participantSessions.clearSession(CODE_A)
  })
})

describe('invalidation', () => {
  async function clientWithBothNights() {
    mockFetch().mockImplementation((input) =>
      Promise.resolve(jsonResponse(overview(typeof input === 'string' && input.endsWith(CODE_B) ? CODE_B : CODE_A))),
    )
    const client = createQueryClient()
    await client.query(gameNightQueryOptions(CODE_A))
    await client.query(gameNightQueryOptions(CODE_B))
    return client
  }

  it("invalidating one game night's key marks only that night stale", async () => {
    const client = await clientWithBothNights()

    await client.invalidateQueries({ queryKey: gameNightKeys.detail('abcdefghjk') })

    expect(client.getQueryState(gameNightKeys.detail(CODE_A))?.isInvalidated).toBe(true)
    expect(client.getQueryState(gameNightKeys.detail(CODE_B))?.isInvalidated).toBe(false)
  })

  it('invalidating the shared prefix marks every game night stale', async () => {
    const client = await clientWithBothNights()

    await client.invalidateQueries({ queryKey: gameNightKeys.all })

    expect(client.getQueryState(gameNightKeys.detail(CODE_A))?.isInvalidated).toBe(true)
    expect(client.getQueryState(gameNightKeys.detail(CODE_B))?.isInvalidated).toBe(true)
  })
})

describe('token confidentiality', () => {
  it('keeps the token out of query keys, cache hashes, cached data, mutation state and the console', async () => {
    const consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    )
    participantSessions.saveSession({ shareCode: CODE_A, participantId: PARTICIPANT_ID, displayName: 'Sam', token: TOKEN })
    const fetchMock = mockFetch()
    fetchMock
      .mockResolvedValueOnce(jsonResponse(overview(CODE_A))) // overview
      .mockResolvedValueOnce(jsonResponse({ ...CATAN, voteCount: 0 }, { status: 201 })) // add game
      .mockResolvedValueOnce(emptyResponse(204)) // vote
      .mockResolvedValueOnce(jsonResponse(overview(CODE_A))) // refetch after invalidation
    const client = createQueryClient()

    await client.query(gameNightQueryOptions(CODE_A))
    await new MutationObserver(client, {
      mutationKey: ['addGame', CODE_A],
      mutationFn: (name: string) => addGame(CODE_A, { name }),
    }).mutate('Catan')
    await new MutationObserver(client, {
      mutationKey: ['castVote', CODE_A],
      mutationFn: (gameOptionId: string) => castVote(CODE_A, { gameOptionId }),
    }).mutate(CATAN.id)
    await client.invalidateQueries({ queryKey: gameNightKeys.detail(CODE_A) })
    await client.refetchQueries({ queryKey: gameNightKeys.detail(CODE_A) })

    // The token was used, in the header only.
    expect(fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers).get(PARTICIPANT_TOKEN_HEADER))).toEqual([
      null,
      TOKEN,
      TOKEN,
      null,
    ])

    const queries = client.getQueryCache().getAll()
    const mutations = client.getMutationCache().getAll()
    expect(queries).toHaveLength(1)
    expect(mutations).toHaveLength(2)
    for (const query of queries) {
      expect(JSON.stringify(query.queryKey)).not.toContain(TOKEN)
      expect(query.queryHash).not.toContain(TOKEN)
      expect(JSON.stringify(query.state)).not.toContain(TOKEN)
    }
    for (const mutation of mutations) {
      expect(JSON.stringify(mutation.options.mutationKey)).not.toContain(TOKEN)
      expect(JSON.stringify(mutation.state)).not.toContain(TOKEN)
    }
    for (const spy of consoleSpies) {
      expect(spy).not.toHaveBeenCalled()
    }
  })
})
