import { describe, expect, it, vi } from 'vitest'

import { createSessionStore, type SessionStore } from '../session/participantSession'
import { ApiError } from './ApiError'
import type { ParticipantSession } from './types'
import { withParticipantToken } from './withParticipantToken'

const SESSION_A: ParticipantSession = {
  shareCode: 'ABCDEFGHJK',
  participantId: '11111111-1111-4111-8111-111111111111',
  displayName: 'Sam',
  token: 'tokenA-1234567890-abcdefghijklmnopqrstuvwx',
}
const SESSION_B: ParticipantSession = {
  shareCode: '23456789MN',
  participantId: '22222222-2222-4222-8222-222222222222',
  displayName: 'Alex',
  token: 'tokenB-0987654321-zyxwvutsrqponmlkjihgfedc',
}

function storeWith(...sessions: ParticipantSession[]): SessionStore {
  const store = createSessionStore(() => localStorage)
  for (const session of sessions) store.saveSession(session)
  return store
}

function apiError(status: number, code: string): ApiError {
  return new ApiError({ status, code, detail: 'x', retryable: false })
}

describe('withParticipantToken', () => {
  it('calls with the token saved for the given game night and returns its result', async () => {
    const store = storeWith(SESSION_A, SESSION_B)
    const call = vi.fn((token: string) => Promise.resolve(`used ${token}`))

    await expect(withParticipantToken(' 23456789mn ', call, store)).resolves.toBe(`used ${SESSION_B.token}`)
    expect(call).toHaveBeenCalledExactlyOnceWith(SESSION_B.token)
  })

  it('throws NO_PARTICIPANT_SESSION without calling when nothing is saved for that game night', async () => {
    const store = storeWith(SESSION_B)
    const call = vi.fn(() => Promise.resolve('never'))

    const error: unknown = await withParticipantToken('ABCDEFGHJK', call, store).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 0, code: 'NO_PARTICIPANT_SESSION', retryable: false })
    expect(call).not.toHaveBeenCalled()
  })

  it('clears only this game night on INVALID_PARTICIPANT_TOKEN and re-throws the same error', async () => {
    const store = storeWith(SESSION_A, SESSION_B)
    const rejected = apiError(401, 'INVALID_PARTICIPANT_TOKEN')

    await expect(withParticipantToken('ABCDEFGHJK', () => Promise.reject(rejected), store)).rejects.toBe(rejected)

    expect(store.loadSession('ABCDEFGHJK')).toBeNull()
    expect(store.loadSession('23456789MN')).not.toBeNull()
  })

  it('keeps a session saved while the rejected request was in flight', async () => {
    const store = storeWith(SESSION_A)
    const newer = { ...SESSION_A, participantId: '33333333-3333-4333-8333-333333333333', token: 'newer-token' }

    await expect(
      withParticipantToken(
        'ABCDEFGHJK',
        () => {
          store.saveSession(newer) // e.g. the user re-joined in another tab
          return Promise.reject(apiError(401, 'INVALID_PARTICIPANT_TOKEN'))
        },
        store,
      ),
    ).rejects.toMatchObject({ code: 'INVALID_PARTICIPANT_TOKEN' })

    expect(store.loadSession('ABCDEFGHJK')?.token).toBe('newer-token')
  })

  it.each([
    ['404 GAME_NIGHT_NOT_FOUND', apiError(404, 'GAME_NIGHT_NOT_FOUND')],
    ['404 GAME_OPTION_NOT_FOUND', apiError(404, 'GAME_OPTION_NOT_FOUND')],
    ['409 VOTE_CONFLICT', apiError(409, 'VOTE_CONFLICT')],
    ['a 401 that is not a problem detail', apiError(401, 'UNEXPECTED_RESPONSE')],
    ['NETWORK_ERROR', apiError(0, 'NETWORK_ERROR')],
    ['an AbortError', new DOMException('aborted', 'AbortError')],
    ['a plain Error', new Error('INVALID_PARTICIPANT_TOKEN')],
  ])('re-throws %s unchanged and keeps the session', async (_case, thrown) => {
    const store = storeWith(SESSION_A)

    await expect(withParticipantToken('ABCDEFGHJK', () => Promise.reject(thrown), store)).rejects.toBe(thrown)

    expect(store.loadSession('ABCDEFGHJK')?.token).toBe(SESSION_A.token)
  })
})
