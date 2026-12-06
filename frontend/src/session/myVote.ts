import { isValidShareCode, normalizeShareCode } from '../api/shareCode'
import type { Uuid } from '../api/types'

/**
 * The last vote this browser saw the server confirm, one per game night, under
 * `bgh:vote:<SHARECODE>`.
 *
 * The public overview has vote totals only; no endpoint tells a participant which game they voted
 * for. So after a vote is accepted (204), the page records it here to mark "Your vote". It is a
 * convenience, not the server's state: it can be missing (for example after storage was cleared)
 * and is only shown for the participant it was recorded for, and only while that game is listed.
 *
 * It holds two public ids and nothing else: never a token. Storage access is guarded as in
 * participantSession.ts, with the same in-memory fallback when localStorage refuses writes. Nothing
 * here logs or throws.
 */

export const VOTE_KEY_PREFIX = 'bgh:vote:'

/** What is stored for a game night: exactly these two fields. */
export interface StoredVote {
  /** The participant who voted; the record means nothing for anyone else. */
  readonly participantId: Uuid
  readonly gameOptionId: Uuid
}

export interface VoteStore {
  /** The game option `participantId` last voted for here, or null (none, malformed, or another participant's). */
  loadVote(shareCode: string, participantId: Uuid): Uuid | null
  /** Records a vote the server has just accepted. Invalid input is ignored. */
  saveVote(shareCode: string, vote: StoredVote): void
  /** Forgets this game night's vote record (both in localStorage and in memory). */
  clearVote(shareCode: string): void
}

/** The localStorage key for a game night: the prefix and the normalized share code. */
export function voteKey(shareCode: string): string {
  return VOTE_KEY_PREFIX + normalizeShareCode(shareCode)
}

/**
 * Creates a vote store over the storage `getStorage` returns. A function rather than a Storage,
 * because merely reading `window.localStorage` can throw.
 */
export function createVoteStore(getStorage: () => Storage = () => window.localStorage): VoteStore {
  /** Records that could not be persisted. Holds an entry only while its write is failing. */
  const memory = new Map<string, StoredVote>()

  function loadVote(shareCode: string, participantId: Uuid): Uuid | null {
    const stored = loadRecord(voteKey(shareCode))
    return stored !== null && stored.participantId === participantId ? stored.gameOptionId : null
  }

  function loadRecord(key: string): StoredVote | null {
    // A memory entry exists only when the latest save could not be persisted, so it is newer.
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

    const stored = parseStoredVote(raw)
    if (stored === null) {
      removeQuietly(key)
    }
    return stored
  }

  function saveVote(shareCode: string, vote: StoredVote): void {
    if (!isValidShareCode(shareCode) || !hasVoteFields(vote)) {
      return
    }
    const key = voteKey(shareCode)
    const stored: StoredVote = { participantId: vote.participantId, gameOptionId: vote.gameOptionId }

    try {
      getStorage().setItem(key, JSON.stringify(stored))
    } catch {
      memory.set(key, stored)
      // An older record for this night may still be in storage; it must not come back later.
      removeQuietly(key)
      return
    }
    memory.delete(key)
  }

  function clearVote(shareCode: string): void {
    const key = voteKey(shareCode)
    memory.delete(key)
    removeQuietly(key)
  }

  function removeQuietly(key: string): void {
    try {
      getStorage().removeItem(key)
    } catch {
      // Storage is unavailable; there is nothing more to remove.
    }
  }

  return { loadVote, saveVote, clearVote }
}

/** The app's vote store, over window.localStorage. */
export const myVotes: VoteStore = createVoteStore()

/** Parses a stored value; null if it is not JSON or not a valid record. Keeps only the two fields. */
function parseStoredVote(raw: string): StoredVote | null {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  if (!hasVoteFields(value)) {
    return null
  }
  return { participantId: value.participantId, gameOptionId: value.gameOptionId }
}

/** True if participantId and gameOptionId are both non-empty strings. */
function hasVoteFields(value: unknown): value is StoredVote {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false
  }
  const record = value as Record<string, unknown>
  return isNonEmptyString(record.participantId) && isNonEmptyString(record.gameOptionId)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}
