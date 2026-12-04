import { participantSessions, type SessionStore } from '../session/participantSession'
import { ApiError, isApiError } from './ApiError'

/**
 * Runs a participant-only API call with the token saved for this game night.
 *
 * - No saved session: throws ApiError NO_PARTICIPANT_SESSION without calling `call`.
 * - The server rejects the token (401 INVALID_PARTICIPANT_TOKEN): clears this game night's saved
 *   session, then re-throws. Only this night's session, and only if it still holds the rejected
 *   token, so a session saved meanwhile (e.g. by re-joining) survives.
 * - Every other outcome, including other errors and cancellation, passes through unchanged and
 *   leaves the session alone.
 *
 * The token goes to `call` and nowhere else: `call` should hand it to the HTTP client's `token`
 * option, which sends it only as the X-Participant-Token header.
 */
export async function withParticipantToken<T>(
  shareCode: string,
  call: (token: string) => Promise<T>,
  sessions: SessionStore = participantSessions,
): Promise<T> {
  const session = sessions.loadSession(shareCode)
  if (session === null) {
    throw new ApiError({
      status: 0,
      code: 'NO_PARTICIPANT_SESSION',
      detail: 'Join this game night first.',
      retryable: false,
    })
  }

  try {
    return await call(session.token)
  } catch (error) {
    if (isApiError(error) && error.code === 'INVALID_PARTICIPANT_TOKEN') {
      if (sessions.loadSession(shareCode)?.token === session.token) {
        sessions.clearSession(shareCode)
      }
    }
    throw error
  }
}
