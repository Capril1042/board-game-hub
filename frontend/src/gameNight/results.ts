import type { GameNightOverview, GameOption } from '../api/types'

/**
 * The current standings of a game night, worked out from its public overview. Voting never
 * closes, so these are standings as they are now, not final winners.
 *
 * Pure functions only: nothing here sorts, copies or changes the overview's arrays, and the API's
 * `winners` decides who is leading. No leader is ever computed here.
 */

/** Which standings a game night is in. */
export type ResultsKind =
  /** No game options have been added. */
  | 'noGames'
  /** There are game options, but no leader yet. */
  | 'noVotes'
  /** Exactly one game option has the most votes. */
  | 'leader'
  /** Two or more game options share the most votes. */
  | 'tie'

export interface GameNightResults {
  readonly kind: ResultsKind
  /**
   * The leading game options, exactly as the API listed them (in its order): one for 'leader',
   * several for 'tie', and none for 'noGames' or 'noVotes'.
   */
  readonly winners: readonly GameOption[]
  /** The number of votes cast, as the API reported it. */
  readonly totalVotes: number
  /** How many participants have voted. Each participant has at most one vote, so this is `totalVotes`. */
  readonly votedCount: number
  /** How many participants have joined. */
  readonly participantCount: number
}

/** The parts of the overview the standings depend on. */
export type ResultsInput = Pick<GameNightOverview, 'participants' | 'gameOptions' | 'totalVotes' | 'winners'>

const NO_WINNERS: readonly GameOption[] = Object.freeze([])

/**
 * Describes a game night's current standings.
 *
 * - 'noGames' when there are no game options.
 * - 'noVotes' when there are game options but no votes.
 * - 'leader' when the API lists exactly one winner, 'tie' when it lists several.
 *
 * If the overview is inconsistent, no leader is made up: votes with no winners listed is
 * 'noVotes', and winners listed with no votes or no game options are ignored.
 */
export function describeResults(overview: ResultsInput): GameNightResults {
  const { participants, gameOptions, totalVotes, winners } = overview
  const counts = { totalVotes, votedCount: totalVotes, participantCount: participants.length }

  if (gameOptions.length === 0) {
    return { kind: 'noGames', winners: NO_WINNERS, ...counts }
  }
  if (totalVotes === 0 || winners.length === 0) {
    return { kind: 'noVotes', winners: NO_WINNERS, ...counts }
  }
  return { kind: winners.length === 1 ? 'leader' : 'tie', winners, ...counts }
}

/**
 * An option's share of the votes cast, from 0 to 1: 0 when no votes have been cast. Always a
 * finite number. Out-of-range input (a count above the total, a negative or non-finite number)
 * is clamped rather than passed on.
 */
export function voteShare(option: Pick<GameOption, 'voteCount'>, totalVotes: number): number {
  if (!Number.isFinite(totalVotes) || totalVotes <= 0 || !Number.isFinite(option.voteCount)) {
    return 0
  }
  return Math.min(1, Math.max(0, option.voteCount / totalVotes))
}

/** A vote count with its noun: "1 vote", otherwise "0 votes", "3 votes". */
export function votesLabel(count: number): string {
  return `${String(count)} ${count === 1 ? 'vote' : 'votes'}`
}
