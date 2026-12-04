import { participantSessions, type SaveResult, type SessionStore } from '../session/participantSession'
import { ApiError } from './ApiError'
import { request } from './client'
import { parseShareCode } from './shareCode'
import type {
  AddGameOptionRequest,
  CastVoteRequest,
  CreateGameNightRequest,
  GameNightOverview,
  GameOption,
  JoinGameNightRequest,
  Participant,
  ParticipantSession,
} from './types'
import { trimInput } from './validation'
import { withParticipantToken } from './withParticipantToken'

/**
 * The five game night endpoints. Each makes exactly one request through the HTTP client (no
 * retries) and either returns typed data or throws ApiError (cancellation is re-thrown as is).
 *
 * Share codes are normalized and validated before any URL is built; an invalid one fails with
 * INVALID_SHARE_CODE (status 0) without a request. Participant tokens never
 * leave this layer: create and join save the session and return it without its token, and add and
 * vote read the token from the saved session for that game night.
 */

const BASE_PATH = '/api/game-nights'

export interface CallOptions {
  readonly signal?: AbortSignal
  /** The session store to read from and save to; the app's localStorage store by default. */
  readonly sessions?: SessionStore
}

/** The result of creating or joining: who you are in the game night, without the token. */
export interface JoinedGameNight {
  /** The canonical share code; use it in links and routes. */
  readonly shareCode: string
  readonly participantId: string
  readonly displayName: string
  /** 'memoryOnly' when the session could not be saved in localStorage and will not survive a reload. */
  readonly storage: SaveResult
}

/** POST /api/game-nights: creates a game night with you as its first participant, and saves your session. */
export async function createGameNight(
  input: CreateGameNightRequest,
  options: CallOptions = {},
): Promise<JoinedGameNight> {
  const body = await request(BASE_PATH, {
    method: 'POST',
    body: { title: trimInput(input.title), displayName: trimInput(input.displayName) },
    signal: options.signal,
  })
  return saveSession(asParticipantSession(body, 201), options)
}

/** GET /api/game-nights/{shareCode}: the public overview. Sends no token. */
export async function getGameNight(shareCode: string, options: CallOptions = {}): Promise<GameNightOverview> {
  const code = requireShareCode(shareCode)
  const body = await request(gameNightPath(code), { method: 'GET', signal: options.signal })
  return asOverview(body)
}

/** POST /api/game-nights/{shareCode}/participants: joins with a display name, and saves your session. */
export async function joinGameNight(
  shareCode: string,
  input: JoinGameNightRequest,
  options: CallOptions = {},
): Promise<JoinedGameNight> {
  const code = requireShareCode(shareCode)
  const body = await request(`${gameNightPath(code)}/participants`, {
    method: 'POST',
    body: { displayName: trimInput(input.displayName) },
    signal: options.signal,
  })
  const session = asParticipantSession(body, 201)
  if (session.shareCode !== code) {
    // The server answered for another game night; do not save a session under either code.
    throw unexpectedResponse(201)
  }
  return saveSession(session, options)
}

/** POST /api/game-nights/{shareCode}/games: adds a game, as the participant saved for this game night. */
export async function addGame(
  shareCode: string,
  input: AddGameOptionRequest,
  options: CallOptions = {},
): Promise<GameOption> {
  const code = requireShareCode(shareCode)
  const body = await withParticipantToken(
    code,
    (token) =>
      request(`${gameNightPath(code)}/games`, {
        method: 'POST',
        token,
        body: { name: trimInput(input.name) },
        signal: options.signal,
      }),
    options.sessions,
  )
  return asGameOption(body, 201)
}

/**
 * PUT /api/game-nights/{shareCode}/votes: casts or changes your vote, as the participant saved for
 * this game night. The server answers 204 No Content; the new totals come from getGameNight.
 */
export async function castVote(shareCode: string, input: CastVoteRequest, options: CallOptions = {}): Promise<void> {
  const code = requireShareCode(shareCode)
  await withParticipantToken(
    code,
    (token) =>
      request(`${gameNightPath(code)}/votes`, {
        method: 'PUT',
        token,
        body: { gameOptionId: input.gameOptionId },
        signal: options.signal,
      }),
    options.sessions,
  )
}

// ----- Helpers -----

/** The canonical share code, or ApiError INVALID_SHARE_CODE (status 0), thrown before any request is made. */
function requireShareCode(raw: string): string {
  const code = parseShareCode(raw)
  if (code === null) {
    throw new ApiError({ status: 0, code: 'INVALID_SHARE_CODE', detail: 'Invalid share code.', retryable: false })
  }
  return code
}

function gameNightPath(code: string): string {
  return `${BASE_PATH}/${encodeURIComponent(code)}`
}

function saveSession(session: ParticipantSession, options: CallOptions): JoinedGameNight {
  const storage = (options.sessions ?? participantSessions).saveSession(session)
  return {
    shareCode: session.shareCode,
    participantId: session.participantId,
    displayName: session.displayName,
    storage,
  }
}

/**
 * For a 2xx body that is not what the endpoint returns. `status` is the status the endpoint
 * answers with on success (the client resolves only for 2xx responses).
 */
function unexpectedResponse(status: number): ApiError {
  return new ApiError({
    status,
    code: 'UNEXPECTED_RESPONSE',
    detail: 'The server returned an unexpected response.',
    retryable: false,
  })
}

function asParticipantSession(body: unknown, status: number): ParticipantSession {
  if (
    isRecord(body) &&
    typeof body.shareCode === 'string' &&
    parseShareCode(body.shareCode) === body.shareCode &&
    isNonEmptyString(body.participantId) &&
    isNonEmptyString(body.displayName) &&
    isNonEmptyString(body.token)
  ) {
    return {
      shareCode: body.shareCode,
      participantId: body.participantId,
      displayName: body.displayName,
      token: body.token,
    }
  }
  throw unexpectedResponse(status)
}

function asOverview(body: unknown): GameNightOverview {
  if (
    isRecord(body) &&
    typeof body.shareCode === 'string' &&
    typeof body.title === 'string' &&
    typeof body.createdAt === 'string' &&
    typeof body.totalVotes === 'number' &&
    isArrayOf(body.participants, isParticipant) &&
    isArrayOf(body.gameOptions, isGameOption) &&
    isArrayOf(body.winners, isGameOption)
  ) {
    return body as unknown as GameNightOverview
  }
  throw unexpectedResponse(200)
}

function asGameOption(body: unknown, status: number): GameOption {
  if (isGameOption(body)) {
    return body
  }
  throw unexpectedResponse(status)
}

function isParticipant(value: unknown): value is Participant {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.displayName === 'string' &&
    typeof value.joinedAt === 'string'
  )
}

function isGameOption(value: unknown): value is GameOption {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.addedById === 'string' &&
    typeof value.addedByDisplayName === 'string' &&
    typeof value.voteCount === 'number'
  )
}

function isArrayOf<T>(value: unknown, isItem: (item: unknown) => item is T): value is T[] {
  return Array.isArray(value) && value.every(isItem)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}
