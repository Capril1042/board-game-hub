import { describe, expect, it, vi } from 'vitest'

import {
  abortError,
  emptyResponse,
  failingBodyResponse,
  jsonResponse,
  mockFetch,
  onlyCall,
  problemResponse,
  textResponse,
} from '../test/fetchMock'
import { ApiError } from './ApiError'
import { PARTICIPANT_TOKEN_HEADER, redactToken, request } from './client'

const TOKEN = 'tOkEn-1234567890-abcdefghijklmnopqrstuvw'

/** Runs the request and returns what it rejected with; fails the test if it resolved. */
async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('Expected the request to fail')
}

async function apiErrorOf(promise: Promise<unknown>): Promise<ApiError> {
  const error = await rejectionOf(promise)
  expect(error).toBeInstanceOf(ApiError)
  return error as ApiError
}

describe('request: what is sent', () => {
  it('sends a GET with Accept, no body, no Content-Type, no token, and no-store caching', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }))
    const controller = new AbortController()

    await request('/api/game-nights/ABCDEFGHJK', { method: 'GET', signal: controller.signal })

    const { url, init, headers } = onlyCall(fetchMock)
    expect(url).toBe('/api/game-nights/ABCDEFGHJK')
    expect(init.method).toBe('GET')
    expect(init.body).toBeUndefined()
    expect(init.cache).toBe('no-store')
    expect(init.signal).toBe(controller.signal)
    expect(headers.get('Accept')).toBe('application/json, application/problem+json')
    expect(headers.has('Content-Type')).toBe(false)
    expect(headers.has(PARTICIPANT_TOKEN_HEADER)).toBe(false)
  })

  it('sends a body as JSON with a JSON Content-Type', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(jsonResponse({}, { status: 201 }))

    await request('/api/game-nights', { method: 'POST', body: { title: 'Friday', displayName: 'Sam' } })

    const { init, headers } = onlyCall(fetchMock)
    expect(init.method).toBe('POST')
    expect(init.body).toBe('{"title":"Friday","displayName":"Sam"}')
    expect(headers.get('Content-Type')).toBe('application/json')
  })

  it('sends the token only in the X-Participant-Token header', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(emptyResponse(204))

    await request('/api/game-nights/ABCDEFGHJK/votes', {
      method: 'PUT',
      token: TOKEN,
      body: { gameOptionId: 'a6f1c1de-0000-4000-8000-000000000001' },
    })

    const { url, init, headers } = onlyCall(fetchMock)
    expect(headers.get(PARTICIPANT_TOKEN_HEADER)).toBe(TOKEN)
    expect(url).not.toContain(TOKEN)
    expect(init.body).toBe('{"gameOptionId":"a6f1c1de-0000-4000-8000-000000000001"}')
  })
})

describe('request: success responses', () => {
  it('returns the parsed JSON body', async () => {
    mockFetch().mockResolvedValueOnce(jsonResponse({ shareCode: 'ABCDEFGHJK', totalVotes: 2 }))

    await expect(request('/api/x', { method: 'GET' })).resolves.toEqual({ shareCode: 'ABCDEFGHJK', totalVotes: 2 })
  })

  it('accepts a JSON Content-Type with parameters', async () => {
    mockFetch().mockResolvedValueOnce(
      jsonResponse({ id: 1 }, { status: 201, contentType: 'application/json; charset=UTF-8' }),
    )

    await expect(request('/api/x', { method: 'POST', body: {} })).resolves.toEqual({ id: 1 })
  })

  it('returns undefined for 204 No Content', async () => {
    mockFetch().mockResolvedValueOnce(emptyResponse(204))

    await expect(request('/api/x', { method: 'PUT', body: {} })).resolves.toBeUndefined()
  })

  it.each([
    ['malformed JSON', textResponse(200, '{"shareCode": ', 'application/json')],
    ['an HTML page', textResponse(200, '<!doctype html><title>Hi</title>', 'text/html')],
    ['no Content-Type and no body', emptyResponse(200)],
  ])('rejects %s as UNEXPECTED_RESPONSE', async (_case, response) => {
    mockFetch().mockResolvedValueOnce(response)

    const error = await apiErrorOf(request('/api/x', { method: 'GET' }))

    expect(error).toMatchObject({ status: 200, code: 'UNEXPECTED_RESPONSE', retryable: false })
  })
})

describe('request: problem detail errors', () => {
  it('maps an INVALID_INPUT problem, including its field', async () => {
    mockFetch().mockResolvedValueOnce(
      problemResponse(400, {
        title: 'Bad Request',
        status: 400,
        detail: 'title must not be blank',
        code: 'INVALID_INPUT',
        retryable: false,
        field: 'title',
      }),
    )

    const error = await apiErrorOf(request('/api/game-nights', { method: 'POST', body: {} }))

    expect(error).toMatchObject({
      status: 400,
      code: 'INVALID_INPUT',
      detail: 'title must not be blank',
      field: 'title',
      retryable: false,
    })
  })

  it('maps a retryable conflict', async () => {
    mockFetch().mockResolvedValueOnce(
      problemResponse(409, { status: 409, detail: 'please retry', code: 'VOTE_CONFLICT', retryable: true }),
    )

    const error = await apiErrorOf(request('/api/x', { method: 'PUT', body: {} }))

    expect(error).toMatchObject({ status: 409, code: 'VOTE_CONFLICT', retryable: true, field: undefined })
  })

  it('maps an invalid participant token', async () => {
    mockFetch().mockResolvedValueOnce(
      problemResponse(401, { detail: 'Invalid participant token', code: 'INVALID_PARTICIPANT_TOKEN', retryable: false }),
    )

    const error = await apiErrorOf(request('/api/x', { method: 'PUT', token: TOKEN, body: {} }))

    expect(error).toMatchObject({ status: 401, code: 'INVALID_PARTICIPANT_TOKEN', retryable: false })
  })

  it('keeps a code the frontend does not know', async () => {
    mockFetch().mockResolvedValueOnce(problemResponse(429, { detail: 'slow down', code: 'TOO_MANY_REQUESTS' }))

    const error = await apiErrorOf(request('/api/x', { method: 'GET' }))

    expect(error.code).toBe('TOO_MANY_REQUESTS')
  })

  it.each([
    ['missing', {}],
    ['the string "true"', { retryable: 'true' }],
    ['a number', { retryable: 1 }],
  ])('treats retryable %s as false', async (_case, extra) => {
    mockFetch().mockResolvedValueOnce(problemResponse(409, { code: 'DISPLAY_NAME_TAKEN', detail: 'taken', ...extra }))

    const error = await apiErrorOf(request('/api/x', { method: 'POST', body: {} }))

    expect(error.retryable).toBe(false)
  })

  it('uses a generic detail and no field when they are not strings', async () => {
    mockFetch().mockResolvedValueOnce(problemResponse(400, { code: 'INVALID_INPUT', detail: 42, field: ['title'] }))

    const error = await apiErrorOf(request('/api/x', { method: 'POST', body: {} }))

    expect(error).toMatchObject({ code: 'INVALID_INPUT', detail: 'The request failed.', field: undefined })
  })

  it.each([
    ['malformed JSON', textResponse(400, '{"code": "INVALID', 'application/problem+json')],
    ['a JSON array', textResponse(400, '["INVALID_INPUT"]', 'application/problem+json')],
    ['JSON without a string code', problemResponse(400, { status: 400, error: 'Bad Request', code: 7 })],
    ['an empty JSON body', textResponse(400, '', 'application/json')],
  ])('turns a 400 with %s into UNEXPECTED_RESPONSE', async (_case, response) => {
    mockFetch().mockResolvedValueOnce(response)

    const error = await apiErrorOf(request('/api/x', { method: 'GET' }))

    expect(error).toMatchObject({ status: 400, code: 'UNEXPECTED_RESPONSE', retryable: false })
  })
})

describe('request: non-JSON error responses', () => {
  it.each([
    [502, true, textResponse(502, '<html><body>Bad Gateway</body></html>', 'text/html')],
    [503, true, emptyResponse(503)],
    [504, true, textResponse(504, 'Gateway Timeout', 'text/plain')],
    [500, false, textResponse(500, '<html>Oops</html>', 'text/html')],
    [404, false, textResponse(404, 'Not Found', 'text/plain')],
  ])('maps a %i without JSON to UNEXPECTED_RESPONSE (retryable: %s)', async (status, retryable, response) => {
    mockFetch().mockResolvedValueOnce(response)

    const error = await apiErrorOf(request('/api/x', { method: 'GET' }))

    expect(error).toMatchObject({ status, code: 'UNEXPECTED_RESPONSE', retryable })
  })
})

describe('request: network failures and cancellation', () => {
  it('maps a fetch rejection to a retryable NETWORK_ERROR without the original error', async () => {
    mockFetch().mockRejectedValueOnce(new TypeError('Failed to fetch'))

    const error = await apiErrorOf(request('/api/x', { method: 'GET' }))

    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR', retryable: true })
    expect(error.cause).toBeUndefined()
  })

  it('maps a body that breaks off mid-read to NETWORK_ERROR', async () => {
    mockFetch().mockResolvedValueOnce(failingBodyResponse(new TypeError('terminated')))

    const error = await apiErrorOf(request('/api/x', { method: 'GET' }))

    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR', retryable: true })
  })

  it('maps an error body that breaks off mid-read to UNEXPECTED_RESPONSE with its status', async () => {
    mockFetch().mockResolvedValueOnce(failingBodyResponse(new TypeError('terminated'), 503))

    const error = await apiErrorOf(request('/api/x', { method: 'GET' }))

    expect(error).toMatchObject({ status: 503, code: 'UNEXPECTED_RESPONSE', retryable: true })
  })

  it('re-throws an AbortError from fetch unchanged', async () => {
    const abort = abortError()
    mockFetch().mockRejectedValueOnce(abort)

    await expect(request('/api/x', { method: 'GET' })).rejects.toBe(abort)
  })

  it('re-throws the reason of an aborted signal unchanged', async () => {
    const controller = new AbortController()
    const reason = new Error('navigated away')
    controller.abort(reason)
    mockFetch().mockRejectedValueOnce(reason)

    await expect(request('/api/x', { method: 'GET', signal: controller.signal })).rejects.toBe(reason)
  })

  it('re-throws an AbortError raised while reading the body', async () => {
    const abort = abortError()
    mockFetch().mockResolvedValueOnce(failingBodyResponse(abort))

    await expect(request('/api/x', { method: 'GET' })).rejects.toBe(abort)
  })

  it('re-throws an AbortError raised while reading an error body', async () => {
    const abort = abortError()
    mockFetch().mockResolvedValueOnce(failingBodyResponse(abort, 500))

    await expect(request('/api/x', { method: 'GET' })).rejects.toBe(abort)
  })
})

describe('request: no retries', () => {
  it.each([
    ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a 503', () => Promise.resolve(emptyResponse(503))],
    ['a retryable conflict', () => Promise.resolve(problemResponse(409, { code: 'VOTE_CONFLICT', retryable: true }))],
  ])('calls fetch exactly once on %s', async (_case, respond) => {
    const fetchMock = mockFetch()
    fetchMock.mockImplementation(respond)

    await rejectionOf(request('/api/x', { method: 'PUT', body: {} }))

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('request: token confidentiality', () => {
  it.each([
    ['a 401 problem', () => Promise.resolve(problemResponse(401, { code: 'INVALID_PARTICIPANT_TOKEN', detail: 'Invalid participant token' }))],
    ['a network error', () => Promise.reject(new TypeError(`Failed to fetch with ${TOKEN}`))],
    ['an HTML error page', () => Promise.resolve(textResponse(502, '<html>Bad Gateway</html>', 'text/html'))],
    ['malformed JSON', () => Promise.resolve(textResponse(200, '{', 'application/json'))],
  ])('keeps the token out of the error and the console on %s', async (_case, respond) => {
    mockFetch().mockImplementation(respond)
    const consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    )

    const error = await apiErrorOf(request('/api/x', { method: 'PUT', token: TOKEN, body: {} }))

    expect(error.message).not.toContain(TOKEN)
    expect(String(error)).not.toContain(TOKEN)
    expect(JSON.stringify(error)).not.toContain(TOKEN)
    expect(error.stack ?? '').not.toContain(TOKEN)
    expect(error.cause).toBeUndefined()
    for (const spy of consoleSpies) {
      expect(spy).not.toHaveBeenCalled()
    }
  })
})

describe('request: token redaction in problem details', () => {
  /** Asserts the token appears nowhere on the error: message, String(), JSON, stack, any property, cause. */
  function expectNoToken(error: ApiError): void {
    expect(error.message).not.toContain(TOKEN)
    expect(String(error)).not.toContain(TOKEN)
    expect(JSON.stringify(error)).not.toContain(TOKEN)
    expect(error.stack ?? '').not.toContain(TOKEN)
    for (const value of Object.values(error)) {
      expect(String(value)).not.toContain(TOKEN)
    }
    expect(error.cause).toBeUndefined()
  }

  it('redacts a token echoed in code, detail and field', async () => {
    mockFetch().mockResolvedValueOnce(
      problemResponse(401, {
        code: `BAD_TOKEN_${TOKEN}`,
        detail: `Token ${TOKEN} is invalid (got ${TOKEN})`,
        field: TOKEN,
        retryable: false,
      }),
    )
    const consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    )

    const error = await apiErrorOf(request('/api/x', { method: 'PUT', token: TOKEN, body: {} }))

    expect(error).toMatchObject({
      status: 401,
      code: 'BAD_TOKEN_[redacted]',
      detail: 'Token [redacted] is invalid (got [redacted])',
      field: '[redacted]',
      retryable: false,
    })
    expect(error.message).toBe('BAD_TOKEN_[redacted] (401)')
    expectNoToken(error)
    for (const spy of consoleSpies) {
      expect(spy).not.toHaveBeenCalled()
    }
  })

  it('redacts a problem whose code is exactly the token', async () => {
    mockFetch().mockResolvedValueOnce(problemResponse(400, { code: TOKEN, detail: TOKEN, field: TOKEN }))

    const error = await apiErrorOf(request('/api/x', { method: 'POST', token: TOKEN, body: {} }))

    expect(error).toMatchObject({ code: '[redacted]', detail: '[redacted]', field: '[redacted]' })
    expect(error.message).toBe('[redacted] (400)')
    expectNoToken(error)
  })

  it('leaves backend codes and messages unchanged when they do not contain the token', async () => {
    mockFetch().mockResolvedValueOnce(
      problemResponse(400, {
        code: 'INVALID_INPUT',
        detail: 'displayName must be at most 40 characters',
        field: 'displayName',
        retryable: false,
      }),
    )

    const error = await apiErrorOf(request('/api/x', { method: 'POST', token: TOKEN, body: {} }))

    expect(error).toMatchObject({
      code: 'INVALID_INPUT',
      detail: 'displayName must be at most 40 characters',
      field: 'displayName',
    })
    expect(error.message).toBe('INVALID_INPUT (400)')
  })

  it('changes nothing when the request carried no token', async () => {
    mockFetch().mockResolvedValueOnce(problemResponse(404, { code: 'GAME_NIGHT_NOT_FOUND', detail: `See ${TOKEN}` }))

    const error = await apiErrorOf(request('/api/x', { method: 'GET' }))

    expect(error.detail).toBe(`See ${TOKEN}`)
  })
})

describe('redactToken', () => {
  it('replaces every exact occurrence', () => {
    expect(redactToken('a-SECRET-b-SECRET', 'SECRET')).toBe('a-[redacted]-b-[redacted]')
  })

  it('returns the value unchanged without a match, a token, or with an empty token', () => {
    expect(redactToken('INVALID_INPUT', 'SECRET')).toBe('INVALID_INPUT')
    expect(redactToken('INVALID_INPUT', undefined)).toBe('INVALID_INPUT')
    expect(redactToken('INVALID_INPUT', '')).toBe('INVALID_INPUT')
  })

  it('is case-sensitive, matching the token exactly', () => {
    expect(redactToken('secret', 'SECRET')).toBe('secret')
  })

  it('drops the whole string if the token would survive inside the marker', () => {
    // "redact" is part of "[redacted]", so plain replacement would still contain the token.
    expect(redactToken('please redact this', 'redact')).toBe('')
  })
})
