/**
 * Links to a game night's page, and the navigation state that may accompany them.
 *
 * Navigation state is kept in the browser's history, so it must never hold a participant token or
 * any other session value: only the single flag below.
 */

/** The app path of a game night's page. Pass the canonical (upper-case) share code. */
export function gameNightPath(shareCode: string): string {
  return `/g/${encodeURIComponent(shareCode)}`
}

/** State passed when navigating to a game night whose session could only be kept in memory. */
export interface SessionNotSavedState {
  readonly sessionNotSaved: true
}

export const SESSION_NOT_SAVED_STATE: SessionNotSavedState = { sessionNotSaved: true }

/** True if a location's state says the session was not saved to localStorage. */
export function isSessionNotSavedState(state: unknown): state is SessionNotSavedState {
  return (
    typeof state === 'object' &&
    state !== null &&
    (state as Record<string, unknown>).sessionNotSaved === true
  )
}
