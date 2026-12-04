import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { renderRoute } from './test/renderRoute'

describe('app shell', () => {
  it('renders the brand header and the home page at /', async () => {
    renderRoute('/')

    expect(await screen.findByRole('heading', { level: 1, name: /what are we playing/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Board Game Hub home' })).toHaveAttribute('href', '/')
  })

  it('shows the not-found page for an unknown URL', async () => {
    renderRoute('/no-such-page')

    expect(await screen.findByRole('heading', { name: /rolled off the table/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /back to the lobby/i })).toHaveAttribute('href', '/')
  })
})
