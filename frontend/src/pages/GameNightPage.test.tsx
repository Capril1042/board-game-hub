import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { PARTICIPANT_TOKEN_HEADER } from '../api/client'
import { sessionKey } from '../session/participantSession'
import { jsonResponse, mockFetch, onlyCall, problemResponse } from '../test/fetchMock'
import { renderRoute } from '../test/renderRoute'

const SHARE_CODE = 'ABCDEFGHJK'
const TOKEN = 'secret-token-5f8e2a71-do-not-render'

const overview = {
  shareCode: SHARE_CODE,
  title: 'Friday Night',
  createdAt: '2026-12-04T18:00:00Z',
  participants: [],
  gameOptions: [],
  totalVotes: 0,
  winners: [],
}

function saveSession(displayName = 'Sam') {
  localStorage.setItem(
    sessionKey(SHARE_CODE),
    JSON.stringify({ participantId: '11111111-1111-4111-8111-111111111111', displayName, token: TOKEN }),
  )
}

const NOT_SAVED_NOTICE = /won’t survive a page reload/i

describe('game night page', () => {
  it('shows the title, the share code and who you are, without sending the token', async () => {
    saveSession()
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValue(jsonResponse(overview))

    renderRoute(`/g/${SHARE_CODE}`)

    expect(screen.getByRole('status')).toHaveTextContent('Loading game night…')
    expect(await screen.findByRole('heading', { level: 1, name: 'Friday Night' })).toBeInTheDocument()
    expect(screen.getByText(SHARE_CODE)).toBeInTheDocument()
    expect(screen.getByText(/you’re in as/i)).toHaveTextContent('You’re in as Sam')
    expect(document.body.innerHTML).not.toContain(TOKEN)

    const { url, headers } = onlyCall(fetchMock)
    expect(url).toBe(`/api/game-nights/${SHARE_CODE}`)
    expect(headers.has(PARTICIPANT_TOKEN_HEADER)).toBe(false)
  })

  it('says you have not joined when there is no saved session', async () => {
    mockFetch().mockResolvedValue(jsonResponse(overview))

    renderRoute(`/g/${SHARE_CODE}`)

    expect(await screen.findByText('You haven’t joined this game night yet.')).toBeInTheDocument()
    expect(screen.queryByText(/you’re in as/i)).not.toBeInTheDocument()
  })

  it('shows the not-saved notice when navigated to with the flag and the session is present', async () => {
    saveSession()
    mockFetch().mockResolvedValue(jsonResponse(overview))

    renderRoute({ pathname: `/g/${SHARE_CODE}`, state: { sessionNotSaved: true } })

    expect(await screen.findByText(NOT_SAVED_NOTICE)).toBeInTheDocument()
  })

  it('hides the notice after a reload, when the in-memory session is gone', async () => {
    mockFetch().mockResolvedValue(jsonResponse(overview))

    renderRoute({ pathname: `/g/${SHARE_CODE}`, state: { sessionNotSaved: true } })

    expect(await screen.findByText('You haven’t joined this game night yet.')).toBeInTheDocument()
    expect(screen.queryByText(NOT_SAVED_NOTICE)).not.toBeInTheDocument()
  })

  it.each([
    ['no state', undefined],
    ['a non-true flag', { sessionNotSaved: 'yes' }],
    ['another shape', 'sessionNotSaved'],
  ])('shows no notice for %s', async (_case, state) => {
    saveSession()
    mockFetch().mockResolvedValue(jsonResponse(overview))

    renderRoute({ pathname: `/g/${SHARE_CODE}`, state })

    expect(await screen.findByText(/you’re in as/i)).toBeInTheDocument()
    expect(screen.queryByText(NOT_SAVED_NOTICE)).not.toBeInTheDocument()
  })

  it('redirects a lower-case share code to the canonical one', async () => {
    mockFetch().mockResolvedValue(jsonResponse(overview))

    const { router } = renderRoute(`/g/${SHARE_CODE.toLowerCase()}`)

    expect(await screen.findByRole('heading', { level: 1, name: 'Friday Night' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(`/g/${SHARE_CODE}`)
  })

  it('rejects an invalid share code without a request', async () => {
    const fetchMock = mockFetch()

    renderRoute('/g/not-a-code')

    expect(await screen.findByRole('heading', { name: 'That link doesn’t look right' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /back to the lobby/i })).toHaveAttribute('href', '/')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('says so when no game night has the code', async () => {
    mockFetch().mockResolvedValue(problemResponse(404, { code: 'GAME_NIGHT_NOT_FOUND' }))

    renderRoute(`/g/${SHARE_CODE}`)

    expect(await screen.findByRole('heading', { name: 'No game night with that code' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /back to the lobby/i })).toHaveAttribute('href', '/')
  })

  it('offers to try again after a server error', async () => {
    const fetchMock = mockFetch()
    fetchMock
      .mockResolvedValueOnce(problemResponse(500, { code: 'INTERNAL_ERROR', detail: 'boom' }))
      .mockResolvedValueOnce(jsonResponse(overview))

    renderRoute(`/g/${SHARE_CODE}`)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Something went wrong on our side. Please try again in a moment.',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Friday Night' })).toBeInTheDocument()
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })
  })
})
