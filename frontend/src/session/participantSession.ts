import { normalizeShareCode, isValidShareCode } from '../api/shareCode'
import type { ParticipantSession, Uuid } from '../api/types'

/**
 * Saved participant sessions, one per game night, under `bgh:session:<SHARECODE>`.
 *
 * localStorage can be missing or unusable: reading `window.localStorage` itself throws a
 * SecurityError when storage is blocked, and writes throw a QuotaExceededError when it is full.
 * Every access is guarded, and a session that cannot be persisted is kept in memory instead, so a
 * game night just created or joined stays usable until the page is reloaded.
 *
 * Nothing here logs, and no error thrown here contains a session's values.
 */

export const SESSION_KEY_PREFIX = 'bgh:session:'

/** What is stored for a game night: exactly these three fields. */
export interface StoredParticipantSession {
  readonly participantId: Uuid
  readonly displayName: string
  readonly token: string
}

/** Where a saved session ended up. */
export type SaveResult =
  /** Written to localStorage; it survives reloads. */
  | 'persisted'
  /** localStorage was unavailable or full; kept in memory for this page only. */
  | 'memoryOnly'

export interface SessionStore {
  /** The session saved for this game night, or null. Deletes a malformed saved value. */
  loadSession(shareCode: string): StoredParticipantSession | null
  /** Saves the session returned by creating or joining a game night, under its canonical code. */
  saveSession(session: ParticipantSession): SaveResult
  /** Forgets this game night's session (both in localStorage and in memory). */
  clearSession(shareCode: string): void
  /**
   * True if this game night's session is held only in memory, because its latest save could not
   * be written to localStorage; it will not survive a reload. False when it is persisted or absent.
   */
  isMemoryOnly(shareCode: string): boolean
}

/** The localStorage key for a game night: the prefix and the normalized share code. */
export function sessionKey(shareCode: string): string {
  return SESSION_KEY_PREFIX + normalizeShareCode(shareCode)
}

/**
 * Creates a session store over the storage `getStorage` returns. A function rather than a
 * Storage, because merely reading `window.localStorage` can throw.
 */
export function createSessionStore(getStorage: () => Storage = () => window.localStorage): SessionStore {
  /** Sessions that could not be persisted. Holds an entry only while its write is failing. */
  const memory = new Map<string, StoredParticipantSession>()

  function loadSession(shareCode: string): StoredParticipantSession | null {
    const key = sessionKey(shareCode)
    // A memory entry exists only when the latest save could not be persisted, so it is newer
    // than anything localStorage may still hold for this key.
    const inMemory = memory.get(key)
    if (inMemory !== undefined) {
      return inMemory
    }

    let raw: string | null
    try {
      raw = getStorage().getItem(key)
    } catch {
      return null
    }
    if (raw === null) {
      return null
    }

    const stored = parseStoredSession(raw)
    if (stored === null) {
      removeQuietly(key)
    }
    return stored
  }

  function saveSession(session: ParticipantSession): SaveResult {
    if (!isValidShareCode(session.shareCode) || !hasSessionFields(session)) {
      // Deliberately generic: the message must not repeat any of the session's values.
      throw new TypeError('Cannot save an invalid participant session')
    }
    const key = sessionKey(session.shareCode)
    const stored: StoredParticipantSession = {
      participantId: session.participantId,
      displayName: session.displayName,
      token: session.token,
    }

    try {
      getStorage().setItem(key, JSON.stringify(stored))
    } catch {
      memory.set(key, stored)
      // An older session for this night may still be in storage; it must not come back later.
      removeQuietly(key)
      return 'memoryOnly'
    }
    memory.delete(key)
    return 'persisted'
  }

  function clearSession(shareCode: string): void {
    const key = sessionKey(shareCode)
    memory.delete(key)
    removeQuietly(key)
  }

  function isMemoryOnly(shareCode: string): boolean {
    // Memory holds an entry exactly while the latest save of that session is failing to persist.
    return memory.has(sessionKey(shareCode))
  }

  function removeQuietly(key: string): void {
    try {
      getStorage().removeItem(key)
    } catch {
      // Storage is unavailable; there is nothing more to remove.
    }
  }

  return { loadSession, saveSession, clearSession, isMemoryOnly }
}

/** The app's session store, over window.localStorage. */
export const participantSessions: SessionStore = createSessionStore()

/** Parses a stored value; null if it is not JSON or not a valid session. Keeps only the three fields. */
function parseStoredSession(raw: string): StoredParticipantSession | null {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  if (!hasSessionFields(value)) {
    return null
  }
  return { participantId: value.participantId, displayName: value.displayName, token: value.token }
}

/** True if participantId, displayName and token are all non-empty strings. */
function hasSessionFields(value: unknown): value is StoredParticipantSession {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false
  }
  const record = value as Record<string, unknown>
  return isNonEmptyString(record.participantId) && isNonEmptyString(record.displayName) && isNonEmptyString(record.token)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}
