import { MutationObserver } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'

import { ApiError } from '../api/ApiError'
import { request } from '../api/client'
import { emptyResponse, jsonResponse, mockFetch, problemResponse, textResponse } from '../test/fetchMock'
import { MAX_QUERY_RETRIES, createQueryClient, shouldRetryQuery } from './queryClient'

function apiError(status: number, code: string, retryable: boolean): ApiError {
  return new ApiError({ status, code, detail: 'x', retryable })
}

describe('createQueryClient defaults', () => {
  it('keeps the existing query and mutation settings', () => {
    const { queries, mutations } = createQueryClient().getDefaultOptions()

    expect(queries?.staleTime).toBe(5_000)
    expect(queries?.refetchOnWindowFocus).toBe(true)
    expect(queries?.retry).toBe(shouldRetryQuery)
    expect(mutations?.retry).toBe(false)
  })

  it('creates a separate client, with an empty cache, each time', () => {
    expect(createQueryClient()).not.toBe(createQueryClient())
    expect(createQueryClient().getQueryCache().getAll()).toEqual([])
  })
})

describe('shouldRetryQuery', () => {
  it('allows at most 2 retries', () => {
    expect(MAX_QUERY_RETRIES).toBe(2)
  })

  it.each([
    ['a network error', apiError(0, 'NETWORK_ERROR', true)],
    ['a 502 gateway page', apiError(502, 'UNEXPECTED_RESPONSE', true)],
    ['a 503 gateway page', apiError(503, 'UNEXPECTED_RESPONSE', true)],
    ['a 504 gateway page', apiError(504, 'UNEXPECTED_RESPONSE', true)],
  ])('retries %s twice, then stops', (_case, error) => {
    expect(shouldRetryQuery(0, error)).toBe(true)
    expect(shouldRetryQuery(1, error)).toBe(true)
    expect(shouldRetryQuery(2, error)).toBe(false)
    expect(shouldRetryQuery(3, error)).toBe(false)
  })

  it.each([
    ['500 INTERNAL_ERROR', apiError(500, 'INTERNAL_ERROR', false)],
    ['a 500 HTML page', apiError(500, 'UNEXPECTED_RESPONSE', false)],
    ['400 INVALID_INPUT', apiError(400, 'INVALID_INPUT', false)],
    ['401 INVALID_PARTICIPANT_TOKEN', apiError(401, 'INVALID_PARTICIPANT_TOKEN', false)],
    ['404 GAME_NIGHT_NOT_FOUND', apiError(404, 'GAME_NIGHT_NOT_FOUND', false)],
    ['409 DISPLAY_NAME_TAKEN', apiError(409, 'DISPLAY_NAME_TAKEN', false)],
    ['409 VOTE_CONFLICT, although marked retryable', apiError(409, 'VOTE_CONFLICT', true)],
    ['a 4xx marked retryable', apiError(429, 'TOO_MANY_REQUESTS', true)],
    ['INVALID_SHARE_CODE', apiError(0, 'INVALID_SHARE_CODE', false)],
    ['NO_PARTICIPANT_SESSION', apiError(0, 'NO_PARTICIPANT_SESSION', false)],
    ['UNEXPECTED_RESPONSE for a malformed 200', apiError(200, 'UNEXPECTED_RESPONSE', false)],
    ['a plain Error', new Error('NETWORK_ERROR (0)')],
    ['an AbortError', new DOMException('The operation was aborted.', 'AbortError')],
    ['a non-error value', 'NETWORK_ERROR'],
  ])('never retries %s', (_case, error) => {
    expect(shouldRetryQuery(0, error)).toBe(false)
  })
})

describe('retry wiring', () => {
  const query = (retryDelay = 0) => ({
    queryKey: ['retry-test'],
    queryFn: ({ signal }: { signal: AbortSignal }) => request('/api/x', { method: 'GET', signal }),
    retryDelay,
  })

  it('retries a query after network errors and returns the data', async () => {
    const fetchMock = mockFetch()
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(jsonResponse({ ok: true }))

    await expect(createQueryClient().query(query())).resolves.toEqual({ ok: true })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('gives up after 3 attempts in total', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockImplementation(() => Promise.resolve(textResponse(503, 'Service Unavailable', 'text/plain')))

    await expect(createQueryClient().query(query())).rejects.toMatchObject({ status: 503, code: 'UNEXPECTED_RESPONSE' })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it.each([
    ['a 404', () => problemResponse(404, { code: 'GAME_NIGHT_NOT_FOUND' })],
    ['a 500', () => problemResponse(500, { code: 'INTERNAL_ERROR', retryable: false })],
    ['a retryable 409', () => problemResponse(409, { code: 'VOTE_CONFLICT', retryable: true })],
  ])('makes a single attempt for %s', async (_case, respond) => {
    const fetchMock = mockFetch()
    fetchMock.mockImplementation(() => Promise.resolve(respond()))

    await expect(createQueryClient().query(query())).rejects.toBeInstanceOf(ApiError)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['a retryable VOTE_CONFLICT', () => Promise.resolve(problemResponse(409, { code: 'VOTE_CONFLICT', retryable: true }))],
    ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a 503', () => Promise.resolve(emptyResponse(503))],
  ])('never retries a mutation, even on %s', async (_case, respond) => {
    const fetchMock = mockFetch()
    fetchMock.mockImplementation(respond)
    const observer = new MutationObserver(createQueryClient(), {
      mutationFn: () => request('/api/x', { method: 'PUT', body: {} }),
      retryDelay: 0,
    })

    await expect(observer.mutate()).rejects.toBeInstanceOf(ApiError)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
