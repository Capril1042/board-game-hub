import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import type { GameOption } from '../api/types'
import { describeResults, type GameNightResults } from '../gameNight/results'
import { ResultsSummary } from './ResultsSummary'

function option(name: string, voteCount: number): GameOption {
  return { id: `id-${name}`, name, addedById: 'p-1', addedByDisplayName: 'Sam', voteCount }
}

function participants(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: `p-${String(i + 1)}`,
    displayName: `Player ${String(i + 1)}`,
    joinedAt: '2026-12-04T18:00:00Z',
  }))
}

/** Standings as describeResults gives them; `winners` is the API's, never computed here. */
function results(gameOptions: GameOption[], totalVotes: number, winners: GameOption[], playerCount = 4): GameNightResults {
  return describeResults({ participants: participants(playerCount), gameOptions, totalVotes, winners })
}

function card() {
  return within(screen.getByRole('region', { name: 'Results' }))
}

describe('ResultsSummary', () => {
  it('is a section labelled by its "Results" heading', () => {
    render(<ResultsSummary results={results([], 0, [])} />)

    expect(card().getByRole('heading', { level: 2, name: 'Results' })).toBeInTheDocument()
  })

  it('says there are no games yet', () => {
    render(<ResultsSummary results={results([], 0, [])} />)

    expect(card().getByText('No games on the table yet.')).toBeInTheDocument()
    expect(card().getByText('0 of 4 have voted')).toBeInTheDocument()
    expect(card().queryByText(/leading|tied/i)).not.toBeInTheDocument()
  })

  it('says there are no votes yet when games exist', () => {
    render(<ResultsSummary results={results([option('Catan', 0), option('Azul', 0)], 0, [])} />)

    expect(card().getByText('No votes yet.')).toBeInTheDocument()
    expect(card().getByText('0 of 4 have voted')).toBeInTheDocument()
    expect(card().queryByText('Catan')).not.toBeInTheDocument()
    expect(card().queryByText(/leading|tied/i)).not.toBeInTheDocument()
  })

  it('names the single leader and its votes, as "Leading", never "Winner"', () => {
    const catan = option('Catan', 2)
    render(<ResultsSummary results={results([catan, option('Azul', 1)], 3, [catan])} />)

    expect(card().getByText('Leading')).toBeInTheDocument()
    expect(card().getByText('Catan')).toBeInTheDocument()
    expect(card().getByText('2 votes')).toBeInTheDocument()
    expect(card().queryByText('Azul')).not.toBeInTheDocument()
    expect(card().getByText('3 of 4 have voted')).toBeInTheDocument()
    expect(card().queryByText(/winner/i)).not.toBeInTheDocument()
  })

  it('uses the singular for a leader with one vote', () => {
    const catan = option('Catan', 1)
    render(<ResultsSummary results={results([catan, option('Azul', 0)], 1, [catan])} />)

    expect(card().getByText('1 vote')).toBeInTheDocument()
  })

  it('lists every game tied for the lead, in the API’s order, with their shared count', () => {
    const catan = option('Catan', 2)
    const azul = option('Azul', 1)
    const wingspan = option('Wingspan', 2)
    render(<ResultsSummary results={results([catan, azul, wingspan], 5, [catan, wingspan], 5)} />)

    expect(card().getByText('Tied for the lead')).toBeInTheDocument()
    const tied = within(card().getByRole('list')).getAllByRole('listitem')
    expect(tied.map((item) => item.textContent)).toEqual(['Catan', 'Wingspan'])
    expect(card().getByText('2 votes each')).toBeInTheDocument()
    expect(card().queryByText('Azul')).not.toBeInTheDocument()
    expect(card().getByText('5 of 5 have voted')).toBeInTheDocument()
    expect(card().queryByText(/winner/i)).not.toBeInTheDocument()
  })

  it('lists a three-way tie with one vote each', () => {
    const games = [option('Catan', 1), option('Azul', 1), option('Wingspan', 1)]
    render(<ResultsSummary results={results(games, 3, games, 3)} />)

    expect(within(card().getByRole('list')).getAllByRole('listitem')).toHaveLength(3)
    expect(card().getByText('1 vote each')).toBeInTheDocument()
  })

  it('shows no leader when the API lists none, even if votes were counted', () => {
    render(<ResultsSummary results={results([option('Catan', 2)], 2, [])} />)

    expect(card().getByText('No votes yet.')).toBeInTheDocument()
    expect(card().queryByText('Catan')).not.toBeInTheDocument()
  })

  it('lets a long game name wrap', () => {
    const long = option('A'.repeat(100), 1)
    render(<ResultsSummary results={results([long], 1, [long])} />)

    expect(card().getByText('A'.repeat(100))).toHaveClass('break-words', 'min-w-0')
  })
})
