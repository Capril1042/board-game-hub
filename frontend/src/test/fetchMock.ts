import { vi, type Mock } from 'vitest'

/**
 * Replaces the global fetch with a mock for the current test. setup.ts restores the real one
 * after each test (vi.unstubAllGlobals).
 */
export function mockFetch(): Mock<typeof fetch> {
  const fetchMock = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

/** A JSON success response (application/json by default). */
export function jsonResponse(body: unknown, init: { status?: number; contentType?: string } = {}): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { 'Content-Type': init.contentType ?? 'application/json' },
  })
}

/** An RFC 9457 problem detail, as the backend's ApiExceptionHandler sends it. */
export function problemResponse(status: number, problem: Record<string, unknown>): Response {
  return new Response(JSON.stringify(problem), {
    status,
    headers: { 'Content-Type': 'application/problem+json' },
  })
}

/** A response with a raw text body, e.g. an HTML error page or broken JSON. */
export function textResponse(status: number, text: string, contentType: string | null): Response {
  const headers = new Headers()
  if (contentType !== null) {
    headers.set('Content-Type', contentType)
  }
  return new Response(text, { status, headers })
}

/** A response without a body (204 No Content, or an empty error). */
export function emptyResponse(status: number): Response {
  return new Response(null, { status })
}

/** A successful-looking response whose body read fails with `error`. */
export function failingBodyResponse(error: unknown, status = 200): Response {
  const response = new Response('{}', { status, headers: { 'Content-Type': 'application/json' } })
  vi.spyOn(response, 'text').mockRejectedValue(error)
  return response
}

/** A DOMException-like AbortError, as fetch rejects with when its signal is aborted. */
export function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError')
}

/** The single call made to the fetch mock, with its headers as a Headers object. */
export function onlyCall(fetchMock: Mock<typeof fetch>): { url: string; init: RequestInit; headers: Headers } {
  if (fetchMock.mock.calls.length !== 1) {
    throw new Error(`Expected exactly one fetch call, got ${String(fetchMock.mock.calls.length)}`)
  }
  const [input, init = {}] = fetchMock.mock.calls[0] ?? []
  if (typeof input !== 'string') {
    throw new Error('Expected fetch to be called with a string URL')
  }
  return { url: input, init, headers: new Headers(init.headers) }
}
