/**
 * TypeScript models of the backend's JSON (the Java records in com.boardgamehub.api.dto).
 * Field names and nesting match the backend exactly; see the comments for value formats.
 */

/** A UUID in its canonical string form, e.g. "3f2b8c1e-...". */
export type Uuid = string

/** An ISO-8601 UTC timestamp as Java's Instant writes it, e.g. "2026-12-04T15:09:05.123456Z". */
export type IsoInstant = string

// ----- Responses -----

/**
 * Returned when a game night is created or joined (ParticipantSessionResponse). `token` is the
 * participant's secret: it is returned only here, cannot be recovered later, and must only ever
 * be sent back in the X-Participant-Token header.
 */
export interface ParticipantSession {
  /** The canonical (upper-case) share code. */
  readonly shareCode: string
  readonly participantId: Uuid
  readonly displayName: string
  readonly token: string
}

/** A participant as shown in the public overview (ParticipantResponse). */
export interface Participant {
  readonly id: Uuid
  readonly displayName: string
  readonly joinedAt: IsoInstant
}

/** A game option with its vote total (GameOptionResponse). */
export interface GameOption {
  readonly id: Uuid
  readonly name: string
  readonly addedById: Uuid
  readonly addedByDisplayName: string
  /** A Java long; always a safe integer in practice. */
  readonly voteCount: number
}

/** The public overview anyone with the share code may see (GameNightOverviewResponse). */
export interface GameNightOverview {
  /** The canonical (upper-case) share code. */
  readonly shareCode: string
  readonly title: string
  readonly createdAt: IsoInstant
  /** Every participant, oldest first. */
  readonly participants: readonly Participant[]
  /** Every game option, oldest first, each with its vote total. */
  readonly gameOptions: readonly GameOption[]
  /** The number of votes cast. */
  readonly totalVotes: number
  /**
   * The game options with the highest vote total, in `gameOptions` order: several when tied,
   * empty when nobody has voted.
   */
  readonly winners: readonly GameOption[]
}

// ----- Requests -----

/** Body of POST /api/game-nights. */
export interface CreateGameNightRequest {
  readonly title: string
  readonly displayName: string
}

/** Body of POST /api/game-nights/{shareCode}/participants. */
export interface JoinGameNightRequest {
  readonly displayName: string
}

/** Body of POST /api/game-nights/{shareCode}/games. */
export interface AddGameOptionRequest {
  readonly name: string
}

/** Body of PUT /api/game-nights/{shareCode}/votes. */
export interface CastVoteRequest {
  readonly gameOptionId: Uuid
}
