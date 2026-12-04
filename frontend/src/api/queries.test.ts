import { MutationObserver, hashKey } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '../app/queryClient'
import { participantSessions } from '../session/participantSession'
import { emptyResponse, jsonResponse, mockFetch, onlyCall } from '../test/fetchMock'
import { PARTICIPANT_TOKEN_HEADER } from './client'
import { addGame, castVote } from './gameNights'
import { gameNightKeys, gameNightQueryOptions } from './queries'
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
