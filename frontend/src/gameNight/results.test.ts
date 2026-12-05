import { describe, expect, it } from 'vitest'

import type { GameOption, Participant } from '../api/types'
import { describeResults, voteShare, votesLabel, type ResultsInput } from './results'

function participant(n: number): Participant {
  return {
    id: `00000000-0000-4000-8000-00000000000${String(n)}`,
    displayName: `Player ${String(n)}`,
    joinedAt: `2026-12-04T18:0${String(n)}:00Z`,
  }
}

function option(name: string, voteCount: number): GameOption {
  return {
    id: `id-${name}`,
    name,
    addedById: participant(1).id,
    addedByDisplayName: participant(1).displayName,
    voteCount,
  }
}

const sam = participant(1)
const alex = participant(2)
const robin = participant(3)

/**
 * An overview with deeply frozen arrays, so any attempt to sort or change them throws. `winners`
 * is passed in, never computed: the API decides who is leading.
 */
function overview(
  gameOptions: GameOption[],
  totalVotes: number,
  winners: GameOption[],
  participants: Participant[] = [sam, alex, robin],
): ResultsInput {
  return {
    participants: Object.freeze([...participants]),
    gameOptions: Object.freeze([...gameOptions]),
    totalVotes,
    winners: Object.freeze([...winners]),
  }
}

describe('describeResults', () => {
  it('is noGames when there are no game options', () => {
    expect(describeResults(overview([], 0, []))).toEqual({
      kind: 'noGames',
      winners: [],
      totalVotes: 0,
      votedCount: 0,
      participantCount: 3,
    })
  })

  it('is noVotes when there are game options but no votes', () => {
    const catan = option('Catan', 0)
    const azul = option('Azul', 0)

    expect(describeResults(overview([catan, azul], 0, []))).toEqual({
      kind: 'noVotes',
      winners: [],
      totalVotes: 0,
      votedCount: 0,
      participantCount: 3,
    })
  })

  it('is leader when the API lists exactly one winner', () => {
    const catan = option('Catan', 2)
    const azul = option('Azul', 1)
    const input = overview([catan, azul], 3, [catan])

    const results = describeResults(input)

    expect(results.kind).toBe('leader')
    expect(results.winners).toEqual([catan])
    expect(results.totalVotes).toBe(3)
    expect(results.votedCount).toBe(3)
    expect(results.participantCount).toBe(3)
  })

  it('is tie for a two-way tie, keeping the winners in API order', () => {
    const catan = option('Catan', 2)
    const azul = option('Azul', 1)
    const wingspan = option('Wingspan', 2)
    const input = overview([catan, azul, wingspan], 5, [catan, wingspan], [sam, alex, robin, participant(4), participant(5)])

    const results = describeResults(input)

    expect(results.kind).toBe('tie')
    expect(results.winners.map((winner) => winner.name)).toEqual(['Catan', 'Wingspan'])
    expect(results.votedCount).toBe(5)
    expect(results.participantCount).toBe(5)
  })

  it('is tie for a three-way tie', () => {
    const catan = option('Catan', 1)
    const azul = option('Azul', 1)
    const wingspan = option('Wingspan', 1)
    const root = option('Root', 0)

    const results = describeResults(overview([catan, azul, wingspan, root], 3, [catan, azul, wingspan]))

    expect(results.kind).toBe('tie')
    expect(results.winners.map((winner) => winner.name)).toEqual(['Catan', 'Azul', 'Wingspan'])
  })

  it('is tie when every option is tied', () => {
    const catan = option('Catan', 1)
    const azul = option('Azul', 1)

    const results = describeResults(overview([catan, azul], 2, [catan, azul]))

    expect(results.kind).toBe('tie')
    expect(results.winners).toHaveLength(2)
  })

  it('returns the API’s winners as they are, without sorting or copying them', () => {
    const catan = option('Catan', 1)
    const azul = option('Azul', 1)
    // Not in gameOptions order: the API's order is kept anyway.
    const input = overview([catan, azul], 2, [azul, catan])

    const results = describeResults(input)

    expect(results.winners).toBe(input.winners)
    expect(results.winners.map((winner) => winner.name)).toEqual(['Azul', 'Catan'])
  })

  it('leaves the overview unchanged', () => {
    const catan = option('Catan', 2)
    const azul = option('Azul', 1)
    const input = overview([catan, azul], 3, [catan])
    const before = structuredClone(input)

    describeResults(input)

    expect(input).toEqual(before)
    expect(Object.isFrozen(input.gameOptions)).toBe(true)
  })

  it('counts participants who have not voted', () => {
    const catan = option('Catan', 1)

    const results = describeResults(overview([catan], 1, [catan], [sam, alex, robin, participant(4)]))

    expect(results.votedCount).toBe(1)
    expect(results.participantCount).toBe(4)
  })

  it('reports zero participants without failing', () => {
    expect(describeResults(overview([], 0, [], [])).participantCount).toBe(0)
  })

  describe('inconsistent input', () => {
    it('does not make up a leader when votes were cast but no winners are listed', () => {
      const catan = option('Catan', 3)

      const results = describeResults(overview([catan], 3, []))

      expect(results.kind).toBe('noVotes')
      expect(results.winners).toEqual([])
      expect(results.totalVotes).toBe(3)
    })

    it('ignores winners listed when no votes were cast', () => {
      const catan = option('Catan', 0)

      const results = describeResults(overview([catan], 0, [catan]))

      expect(results.kind).toBe('noVotes')
      expect(results.winners).toEqual([])
    })

    it('ignores winners and votes listed when there are no game options', () => {
      const ghost = option('Ghost', 1)

      const results = describeResults(overview([], 1, [ghost]))

      expect(results.kind).toBe('noGames')
      expect(results.winners).toEqual([])
      expect(results.totalVotes).toBe(1)
    })
  })
})

describe('voteShare', () => {
  it.each([
    [2, 4, 0.5],
    [1, 3, 1 / 3],
    [3, 3, 1],
    [0, 5, 0],
  ])('is %d of %d votes = %s', (voteCount, totalVotes, share) => {
    expect(voteShare({ voteCount }, totalVotes)).toBeCloseTo(share, 10)
  })

  it('is 0 when no votes have been cast', () => {
    expect(voteShare({ voteCount: 0 }, 0)).toBe(0)
  })

  it.each([
    ['votes counted but a total of 0', 2, 0, 0],
    ['a negative total', 1, -2, 0],
    ['a non-finite total', 1, Number.POSITIVE_INFINITY, 0],
    ['a NaN total', 1, Number.NaN, 0],
    ['a NaN count', Number.NaN, 4, 0],
    ['an infinite count', Number.POSITIVE_INFINITY, 4, 0],
    ['a count above the total', 5, 4, 1],
    ['a negative count', -1, 4, 0],
  ])('stays finite and between 0 and 1 for %s', (_case, voteCount, totalVotes, share) => {
    const result = voteShare({ voteCount }, totalVotes)

    expect(Number.isFinite(result)).toBe(true)
    expect(result).toBe(share)
  })
})

describe('votesLabel', () => {
  it.each([
    [0, '0 votes'],
    [1, '1 vote'],
    [2, '2 votes'],
    [3, '3 votes'],
    [11, '11 votes'],
  ])('labels %d as %j', (count, label) => {
    expect(votesLabel(count)).toBe(label)
  })
})
