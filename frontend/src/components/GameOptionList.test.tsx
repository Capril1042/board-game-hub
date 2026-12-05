import { render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'

import type { GameOption } from '../api/types'
import { describeResults } from '../gameNight/results'
import { GameOptionList } from './GameOptionList'

function option(name: string, voteCount: number, addedByDisplayName = 'Sam'): GameOption {
  return { id: `id-${name}`, name, addedById: `p-${addedByDisplayName}`, addedByDisplayName, voteCount }
}

const players = [{ id: 'p-Sam', displayName: 'Sam', joinedAt: '2026-12-04T18:00:00Z' }]

/** Renders the list with standings from describeResults; `winners` is the API's, never computed here. */
function renderList(gameOptions: GameOption[], totalVotes: number, winners: GameOption[], footer?: ReactNode) {
  const results = describeResults({ participants: players, gameOptions, totalVotes, winners })
  return render(<GameOptionList gameOptions={gameOptions} results={results} footer={footer} />)
}

function card() {
  return within(screen.getByRole('region', { name: 'Games' }))
}

function rows() {
  return within(card().getByRole('list')).getAllByRole('listitem')
}

function row(name: string) {
  const match = rows().find((item) => within(item).queryByText(name) !== null)
  if (match === undefined) {
    throw new Error(`No row for ${name}`)
  }
  return within(match)
}

function barWidth(name: string): string {
  return row(name).getByTestId('vote-share-bar').style.width
}

describe('GameOptionList', () => {
  it('is a section labelled "Games", with the number of games', () => {
    renderList([option('Catan', 0), option('Azul', 0)], 0, [])

    expect(card().getByRole('heading', { level: 2, name: 'Games' })).toBeInTheDocument()
    expect(card().getByText('2 games')).toBeInTheDocument()
  })

  it('uses the singular for one game', () => {
    renderList([option('Catan', 0)], 0, [])

    expect(card().getByText('1 game')).toBeInTheDocument()
  })

  it('shows an empty state when there are no games', () => {
    renderList([], 0, [])

    expect(card().getByText('0 games')).toBeInTheDocument()
    expect(card().getByText('Games added to this game night will show up here.')).toBeInTheDocument()
    expect(card().queryByRole('list')).not.toBeInTheDocument()
  })

  it('lists games in the API’s order, not by votes', () => {
    renderList([option('Azul', 0), option('Catan', 3), option('Root', 1)], 4, [option('Catan', 3)])

    expect(rows().map((item) => item.querySelector('p')?.textContent)).toEqual(['Azul', 'Catan', 'Root'])
  })

  it('shows who added each game and its votes, singular or plural', () => {
    renderList([option('Catan', 1, 'Sam'), option('Azul', 2, 'Alex'), option('Root', 0, 'Robin')], 3, [
      option('Azul', 2, 'Alex'),
    ])

    expect(row('Catan').getByText('Added by Sam')).toBeInTheDocument()
    expect(row('Catan').getByText('1 vote')).toBeInTheDocument()
    expect(row('Azul').getByText('Added by Alex')).toBeInTheDocument()
    expect(row('Azul').getByText('2 votes')).toBeInTheDocument()
    expect(row('Root').getByText('Added by Robin')).toBeInTheDocument()
    expect(row('Root').getByText('0 votes')).toBeInTheDocument()
  })

  it('labels only the single leader "Leading"', () => {
    const catan = option('Catan', 2)
    renderList([catan, option('Azul', 1)], 3, [catan])

    expect(row('Catan').getByText('Leading')).toBeInTheDocument()
    expect(row('Azul').queryByText(/leading|tied/i)).not.toBeInTheDocument()
    expect(card().getAllByText('Leading')).toHaveLength(1)
    expect(card().queryByText('Tied')).not.toBeInTheDocument()
  })

  it('labels every game in a tie "Tied"', () => {
    const catan = option('Catan', 1)
    const azul = option('Azul', 0)
    const root = option('Root', 1)
    const wingspan = option('Wingspan', 1)
    renderList([catan, azul, root, wingspan], 3, [catan, root, wingspan])

    for (const name of ['Catan', 'Root', 'Wingspan']) {
      expect(row(name).getByText('Tied')).toBeInTheDocument()
    }
    expect(row('Azul').queryByText(/leading|tied/i)).not.toBeInTheDocument()
    expect(card().queryByText('Leading')).not.toBeInTheDocument()
  })

  it('labels no game when nobody has voted', () => {
    renderList([option('Catan', 0), option('Azul', 0)], 0, [])

    expect(card().queryByText(/leading|tied/i)).not.toBeInTheDocument()
  })

  it('sizes each bar by its share of the votes, and empties them with no votes', () => {
    const catan = option('Catan', 3)
    renderList([catan, option('Azul', 1), option('Root', 0)], 4, [catan])

    expect(barWidth('Catan')).toBe('75%')
    expect(barWidth('Azul')).toBe('25%')
    expect(barWidth('Root')).toBe('0%')
  })

  it('shows empty bars when no votes have been cast', () => {
    renderList([option('Catan', 0)], 0, [])

    expect(barWidth('Catan')).toBe('0%')
  })

  it('hides the decorative bars from screen readers', () => {
    const catan = option('Catan', 1)
    renderList([catan, option('Azul', 0)], 1, [catan])

    for (const bar of card().getAllByTestId('vote-share-bar')) {
      expect(bar.parentElement).toHaveAttribute('aria-hidden', 'true')
    }
  })

  it('lets long game and contributor names wrap', () => {
    const longGame = 'W'.repeat(100)
    const longName = 'N'.repeat(40)
    renderList([option(longGame, 0, longName)], 0, [])

    expect(card().getByText(longGame)).toHaveClass('break-words')
    expect(card().getByText(`Added by ${longName}`)).toHaveClass('break-words')
    expect(card().getByText(longGame).parentElement).toHaveClass('min-w-0')
  })

  describe('footer', () => {
    function follows(first: Element, second: Element): boolean {
      return (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    }

    it('is rendered inside the Games card, after the list', () => {
      renderList([option('Catan', 0)], 0, [], <p>Footer content</p>)

      const footer = card().getByText('Footer content')
      expect(screen.getByRole('region', { name: 'Games' })).toContainElement(footer)
      expect(follows(card().getByRole('list'), footer)).toBe(true)
    })

    it('is rendered inside the Games card, after the empty state', () => {
      renderList([], 0, [], <p>Footer content</p>)

      const footer = card().getByText('Footer content')
      expect(card().getByText('Games added to this game night will show up here.')).toBeInTheDocument()
      expect(follows(card().getByText('Games added to this game night will show up here.'), footer)).toBe(true)
    })

    it('sits below a separator', () => {
      renderList([option('Catan', 0)], 0, [], <p>Footer content</p>)

      expect(card().getByText('Footer content').parentElement).toHaveClass('border-t')
    })

    it('adds nothing to the card without a footer', () => {
      const { container: withList } = renderList([option('Catan', 0)], 0, [])
      const section = withList.querySelector('section')

      // Heading row and list only: no separator or footer wrapper.
      expect(section?.children).toHaveLength(2)
      expect(section?.querySelector('.border-t')).toBeNull()
    })

    it('adds nothing to the empty state without a footer', () => {
      const { container } = renderList([], 0, [])
      const section = container.querySelector('section')

      // Heading row and empty state only.
      expect(section?.children).toHaveLength(2)
    })
  })
})
