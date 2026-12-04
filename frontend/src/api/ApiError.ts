/** Error codes the backend sends in the `code` property of its problem details. */
export type ServerErrorCode =
  | 'INVALID_INPUT'
  | 'INVALID_REQUEST'
  | 'INVALID_PARTICIPANT_TOKEN'
  | 'GAME_NIGHT_NOT_FOUND'
  | 'GAME_OPTION_NOT_FOUND'
  | 'DISPLAY_NAME_TAKEN'
  | 'GAME_OPTION_NAME_TAKEN'
  | 'VOTE_CONFLICT'
  | 'SHARE_CODE_TAKEN'
  | 'NOT_FOUND'
  | 'METHOD_NOT_ALLOWED'
  | 'NOT_ACCEPTABLE'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'INTERNAL_ERROR'

/** Error codes produced in the browser, when there is no usable problem detail. */
export type ClientErrorCode =
  /** The request never got an HTTP response (offline, DNS, connection refused, dropped body). */
  | 'NETWORK_ERROR'
  /** An HTTP response arrived but was not what the API sends (HTML error page, bad JSON). */
  | 'UNEXPECTED_RESPONSE'
  /** A participant-only action was attempted with no saved session (used from step 2c). */
  | 'NO_PARTICIPANT_SESSION'

/**
 * A known code, or any other string the server may add later. `(string & {})` keeps
 * autocompletion for the known codes while still accepting unknown ones.
 */
export type ApiErrorCode = ServerErrorCode | ClientErrorCode | (string & {})

export interface ApiErrorInit {
  /** The HTTP status, or 0 when no response was received. */
  readonly status: number
  readonly code: ApiErrorCode
  readonly detail: string
  readonly field?: string | undefined
  readonly retryable: boolean
}

/**
 * Every failure of an API call, whether the server answered with a problem detail, answered with
 * something unexpected, or could not be reached.
 *
 * Built only from the response status and body, never from the request, and the API client
 * redacts the request's participant token from every server-provided string (code, detail,
 * field), so it cannot carry the token: not in `message`, not in its properties, not in its JSON
 * form, not in its stack. It has no `cause`. The message is
 * just "<code> (<status>)"; user-facing text should be chosen from `code` and `field`, not `detail`.
 */
export class ApiError extends Error {
  override readonly name = 'ApiError'
  /** The HTTP status, or 0 when no response was received. */
  readonly status: number
  readonly code: ApiErrorCode
  /** The server's explanation (written for developers), or a generic one for client errors. */
  readonly detail: string
  /** For INVALID_INPUT: the request property at fault ("title", "displayName" or "name"). */
  readonly field: string | undefined
  /** True only when repeating the same request may succeed. */
  readonly retryable: boolean

  constructor(init: ApiErrorInit) {
    super(`${init.code} (${String(init.status)})`)
    this.status = init.status
    this.code = init.code
    this.detail = init.detail
    this.field = init.field
    this.retryable = init.retryable
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}
