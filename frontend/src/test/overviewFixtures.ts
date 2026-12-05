import type { GameNightOverview, GameOption, Participant } from '../api/types'

/**
 * Builders for game night overviews as the backend returns them. `totalVotes` and `winners` are
 * derived the way the backend does (GameNightService.assembleOverview): the total is the sum of
 * the options' votes, and the winners are every option with the highest count, in option order,
 * or none when nobody has voted.
 */

export const FIXTURE_SHARE_CODE = 'ABCDEFGHJK'

/** A participant. Pass `id` to match a saved session's participantId. */
export function makeParticipant(displayName: string, options: { id?: string; minute?: number } = {}): Participant {
  const minute = String(options.minute ?? 0).padStart(2, '0')
  return {
    id: options.id ?? `participant-${displayName}`,
    displayName,
    joinedAt: `2026-12-04T18:${minute}:00Z`,
  }
}

/** A game option, added by `addedBy`, with `voteCount` votes. */
export function makeGameOption(name: string, voteCount: number, addedBy: Participant): GameOption {
  return {
    id: `option-${name}`,
    name,
    addedById: addedBy.id,
    addedByDisplayName: addedBy.displayName,
    voteCount,
  }
}

interface OverviewInput {
  readonly shareCode?: string
  readonly title?: string
  /** Oldest first, as the backend orders them. */
  readonly participants?: readonly Participant[]
  /** Oldest first, as the backend orders them. */
  readonly gameOptions?: readonly GameOption[]
}

/** An overview with totals and winners derived from the options' vote counts. */
export function buildOverview(input: OverviewInput = {}): GameNightOverview {
  const gameOptions = input.gameOptions ?? []
  const totalVotes = gameOptions.reduce((sum, option) => sum + option.voteCount, 0)
  const highest = Math.max(0, ...gameOptions.map((option) => option.voteCount))
  return {
    shareCode: input.shareCode ?? FIXTURE_SHARE_CODE,
    title: input.title ?? 'Friday Night',
    createdAt: '2026-12-04T18:00:00Z',
    participants: input.participants ?? [],
    gameOptions,
    totalVotes,
    winners: highest === 0 ? [] : gameOptions.filter((option) => option.voteCount === highest),
  }
}
