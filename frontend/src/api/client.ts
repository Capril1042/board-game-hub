import { ApiError } from './ApiError'

/** The header participants authenticate with. Tokens are never sent any other way. */
export const PARTICIPANT_TOKEN_HEADER = 'X-Participant-Token'

const ACCEPT = 'application/json, application/problem+json'

const NETWORK_ERROR_DETAIL = 'The server could not be reached.'
const UNEXPECTED_RESPONSE_DETAIL = 'The server returned an unexpected response.'
const MISSING_DETAIL = 'The request failed.'

/** Gateway statuses: a proxy or load balancer could not reach a healthy backend, so a retry may work. */
const RETRYABLE_GATEWAY_STATUSES: ReadonlySet<number> = new Set([502, 503, 504])

export interface RequestOptions {
  readonly method: 'GET' | 'POST' | 'PUT'
  /** Sent as JSON. Omit for requests without a body. */
  readonly body?: unknown
  /** The participant token, sent only as the X-Participant-Token header. */
  readonly token?: string
  readonly signal?: AbortSignal | undefined
}

/**
 * Sends one request to the API and returns the parsed JSON body (`undefined` for 204 No Content).
 *
 * Every failure becomes an {@link ApiError}, except cancellation: an AbortError (or the reason of
 * an aborted `signal`) is re-thrown unchanged so callers such as TanStack Query see a cancel, not a
 * failure. The client never retries; retry decisions belong to the caller, which can use
 * `ApiError.retryable`.
 *
 * The result is `unknown` on purpose: the endpoint functions state each response's type.
 */
export async function request(path: string, options: RequestOptions): Promise<unknown> {
  const headers = new Headers({ Accept: ACCEPT })
  let body: string | undefined
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(options.body)
  }
  if (options.token !== undefined) {
    headers.set(PARTICIPANT_TOKEN_HEADER, options.token)
  }

  let response: Response
  try {
    response = await fetch(path, {
      method: options.method,
      headers,
      body,
      signal: options.signal,
      // Overviews are polled; always ask the server, never a cached copy.
      cache: 'no-store',
    })
  } catch (error) {
    throw toNetworkError(error, options.signal)
  }

  if (!response.ok) {
    throw await errorFromResponse(response, options.signal, options.token)
  }
  if (response.status === 204) {
    return undefined
  }

  if (!isJsonMediaType(response.headers.get('Content-Type'))) {
    throw unexpectedResponse(response.status, false)
  }
  const text = await readBody(response, options.signal)
  const parsed = parseJson(text)
  if (parsed === INVALID_JSON) {
    throw unexpectedResponse(response.status, false)
  }
  return parsed
}

/**
 * Builds the ApiError for a non-2xx response. `token` is the request's participant token, used
 * only to redact it from the server's strings; it is never stored.
 */
async function errorFromResponse(
  response: Response,
  signal: AbortSignal | undefined,
  token: string | undefined,
): Promise<ApiError> {
  const { status } = response
  const gatewayRetryable = RETRYABLE_GATEWAY_STATUSES.has(status)

  if (!isJsonMediaType(response.headers.get('Content-Type'))) {
    return unexpectedResponse(status, gatewayRetryable)
  }

  let text: string
  try {
    text = await readBody(response, signal)
  } catch (error) {
    // A cancel stays a cancel; a body that broke off just means we cannot read the problem.
    if (isCancellation(error, signal)) throw error
    return unexpectedResponse(status, gatewayRetryable)
  }

  const problem = parseJson(text)
  if (!isRecord(problem) || typeof problem.code !== 'string') {
    return unexpectedResponse(status, gatewayRetryable)
  }
  // Every server string that enters the ApiError is redacted. The message (and so the stack) is
  // built from the redacted code, so none of them can carry the token either.
  return new ApiError({
    status,
    code: redactToken(problem.code, token),
    detail: typeof problem.detail === 'string' ? redactToken(problem.detail, token) : MISSING_DETAIL,
    field: typeof problem.field === 'string' ? redactToken(problem.field, token) : undefined,
    retryable: problem.retryable === true,
  })
}

const REDACTED = '[redacted]'

/**
 * Replaces every exact occurrence of the token in a server-provided string. If the token could
 * still be found afterwards (only possible when the token overlaps the marker itself), the whole
 * string is dropped rather than risk leaking it.
 */
export function redactToken(value: string, token: string | undefined): string {
  if (token === undefined || token === '' || !value.includes(token)) {
    return value
  }
  const redacted = value.replaceAll(token, REDACTED)
  return redacted.includes(token) ? '' : redacted
}

/** Reads the body as text; a failure mid-body is a network error unless it is a cancel. */
async function readBody(response: Response, signal: AbortSignal | undefined): Promise<string> {
  try {
    return await response.text()
  } catch (error) {
    throw toNetworkError(error, signal)
  }
}

/** Re-throwable value for a failed fetch or body read: the cancel itself, or a NETWORK_ERROR. */
function toNetworkError(error: unknown, signal: AbortSignal | undefined): unknown {
  if (isCancellation(error, signal)) {
    return error
  }
  // The original error is deliberately not attached as `cause`: only status and body may
  // reach an ApiError, so nothing from the request (such as its headers) can leak through it.
  return new ApiError({ status: 0, code: 'NETWORK_ERROR', detail: NETWORK_ERROR_DETAIL, retryable: true })
}

/**
 * True for an AbortError, or for whatever an aborted signal rejected with (abort(reason) makes
 * fetch reject with that reason). Checks `name` rather than `instanceof DOMException`, because
 * fetch's DOMException and the page's can be different classes (as under jsdom).
 */
function isCancellation(error: unknown, signal: AbortSignal | undefined): boolean {
  if (signal?.aborted === true) {
    return true
  }
  return isRecord(error) && error.name === 'AbortError'
}

function unexpectedResponse(status: number, retryable: boolean): ApiError {
  return new ApiError({ status, code: 'UNEXPECTED_RESPONSE', detail: UNEXPECTED_RESPONSE_DETAIL, retryable })
}

/** application/json, application/problem+json and any other +json type, ignoring parameters. */
function isJsonMediaType(contentType: string | null): boolean {
  const mediaType = contentType?.split(';')[0]?.trim().toLowerCase()
  if (mediaType === undefined) {
    return false
  }
  return mediaType === 'application/json' || (mediaType.startsWith('application/') && mediaType.endsWith('+json'))
}

const INVALID_JSON: unique symbol = Symbol('invalid JSON')

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return INVALID_JSON
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
