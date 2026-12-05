import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import type { Participant } from '../api/types'
import { ParticipantList } from './ParticipantList'

function participant(id: string, displayName: string): Participant {
  return { id, displayName, joinedAt: '2026-12-04T18:00:00Z' }
}

const sam = participant('11111111-1111-4111-8111-111111111111', 'Sam')
const alex = participant('22222222-2222-4222-8222-222222222222', 'Alex')
const robin = participant('33333333-3333-4333-8333-333333333333', 'Robin')

function card() {
  return within(screen.getByRole('region', { name: 'Players' }))
}

function names() {
  return within(card().getByRole('list'))
    .getAllByRole('listitem')
    .map((item) => item.textContent)
}

describe('ParticipantList', () => {
  it('is a section labelled "Players", with the number of players', () => {
    render(<ParticipantList participants={[sam, alex, robin]} currentParticipantId={null} />)

    expect(card().getByRole('heading', { level: 2, name: 'Players' })).toBeInTheDocument()
    expect(card().getByText('3 players')).toBeInTheDocument()
  })

  it('uses the singular for one player', () => {
    render(<ParticipantList participants={[sam]} currentParticipantId={null} />)

    expect(card().getByText('1 player')).toBeInTheDocument()
  })

  it('lists names in the API’s order', () => {
    render(<ParticipantList participants={[robin, sam, alex]} currentParticipantId={null} />)

    expect(names()).toEqual(['Robin', 'Sam', 'Alex'])
  })

  it('marks only the current participant with "(you)"', () => {
    render(<ParticipantList participants={[sam, alex, robin]} currentParticipantId={alex.id} />)

    expect(names()).toEqual(['Sam', 'Alex (you)', 'Robin'])
    expect(card().getAllByText(/\(you\)/)).toHaveLength(1)
  })

  it('marks nobody when this browser has not joined', () => {
    render(<ParticipantList participants={[sam, alex]} currentParticipantId={null} />)

    expect(card().queryByText(/\(you\)/)).not.toBeInTheDocument()
  })

  it('marks nobody when the current id is not in the list', () => {
    render(<ParticipantList participants={[sam, alex]} currentParticipantId="99999999-9999-4999-8999-999999999999" />)

    expect(card().queryByText(/\(you\)/)).not.toBeInTheDocument()
  })

  it('matches by id, not by display name', () => {
    const otherSam = participant('44444444-4444-4444-8444-444444444444', 'Sam')
    render(<ParticipantList participants={[sam, otherSam]} currentParticipantId={otherSam.id} />)

    expect(names()).toEqual(['Sam', 'Sam (you)'])
  })

  it('shows an empty state when there are no players', () => {
    render(<ParticipantList participants={[]} currentParticipantId={null} />)

    expect(card().getByText('0 players')).toBeInTheDocument()
    expect(card().getByText('No one has joined yet.')).toBeInTheDocument()
    expect(card().queryByRole('list')).not.toBeInTheDocument()
  })

  it('lets a long name wrap', () => {
    const longName = 'N'.repeat(40)
    render(<ParticipantList participants={[participant(sam.id, longName)]} currentParticipantId={null} />)

    expect(card().getByText(longName)).toHaveClass('break-words', 'min-w-0')
  })
})
