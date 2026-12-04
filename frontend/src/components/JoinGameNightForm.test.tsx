import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'

import { PARTICIPANT_TOKEN_HEADER } from '../api/client'
import { participantSessions, sessionKey } from '../session/participantSession'
import { jsonResponse, mockFetch, problemResponse } from '../test/fetchMock'
import { renderRoute } from '../test/renderRoute'

const SHARE_CODE = 'ABCDEFGHJK'
const OTHER_CODE = '23456789MN'
const TOKEN = 'join-secret-token-9c41d7e2-do-not-render'
const SAVED_TOKEN = 'saved-secret-token-4b17a9f0-do-not-render'
const PARTICIPANT_ID = '22222222-2222-4222-8222-222222222222'
const JOIN_URL = `/api/game-nights/${SHARE_CODE}/participants`

const joinedSession = {
  shareCode: SHARE_CODE,
  participantId: PARTICIPANT_ID,
  displayName: 'Alex',
  token: TOKEN,
}

const overview = {
  shareCode: SHARE_CODE,
  title: 'Friday Night',
  createdAt: '2026-12-04T18:00:00Z',
  participants: [],
  gameOptions: [],
  totalVotes: 0,
  winners: [],
}

afterEach(() => {
  // setup.ts empties localStorage; a session kept in memory must not leak into the next test.
  participantSessions.clearSession(SHARE_CODE)
  participantSessions.clearSession(OTHER_CODE)
})

/** Answers the join POST with `joinResponse` and GET of the overview with `overview`. */
function mockApi(joinResponse: () => Promise<Response>): Mock<typeof fetch> {
  const fetchMock = mockFetch()
  fetchMock.mockImplementation((input, init) => {
    if (init?.method === 'POST' && input === JOIN_URL) {
      return joinResponse()
    }
    if (init?.method === 'GET' && input === `/api/game-nights/${SHARE_CODE}`) {
      return Promise.resolve(jsonResponse(overview))
    }
    return Promise.reject(new Error(`Unexpected request: ${String(init?.method)} ${typeof input === 'string' ? input : 'non-string URL'}`))
  })
  return fetchMock
}

function saveSession(shareCode: string, displayName: string) {
  localStorage.setItem(
    sessionKey(shareCode),
    JSON.stringify({ participantId: '11111111-1111-4111-8111-111111111111', displayName, token: SAVED_TOKEN }),
  )
}

/** The join card. The home page also has a create form with its own "Your name" field. */
function joinForm() {
  return within(screen.getByRole('region', { name: 'Join a game night' }))
}

function codeInput(): HTMLInputElement {
  return joinForm().getByLabelText('Share code')
}

function nameInput(): HTMLInputElement {
  return joinForm().getByLabelText('Your name')
}

function submitButton(): HTMLButtonElement {
  return joinForm().getByRole('button', { name: /join game night|pulling up a chair/i })
}

function fillAndSubmit(shareCode: string, displayName: string) {
  fireEvent.change(codeInput(), { target: { value: shareCode } })
  fireEvent.change(nameInput(), { target: { value: displayName } })
  fireEvent.click(submitButton())
}

function postCalls(fetchMock: Mock<typeof fetch>) {
  return fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')
}

const NAME_NOT_ACCEPTED = 'That name wasn’t accepted. Check it and try again.'
const NAME_TAKEN = 'Someone in this game night already uses that name. Pick another one.'
const CODE_NOT_FOUND = 'We couldn’t find a game night with that code.'

describe('join game night form', () => {
  it('shows the join card below the create card, with labelled fields', () => {
    renderRoute('/')

    const createCard = screen.getByRole('region', { name: 'Start a game night' })
    const joinCard = screen.getByRole('region', { name: 'Join a game night' })
    expect(createCard.compareDocumentPosition(joinCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(joinForm().getByText('Got a share code from a friend?')).toBeInTheDocument()
    expect(codeInput()).toHaveAttribute('autocapitalize', 'characters')
    expect(codeInput()).toHaveAttribute('autocomplete', 'off')
    expect(nameInput()).toHaveAttribute('type', 'text')
    expect(submitButton()).toHaveTextContent('Join game night')
    expect(submitButton()).toBeEnabled()
  })

  it('requires both fields, sends nothing, and focuses the share code', () => {
    const fetchMock = mockFetch()
    renderRoute('/')

    fillAndSubmit('  ', '')

    expect(codeInput()).toHaveAttribute('aria-invalid', 'true')
    expect(codeInput()).toHaveAccessibleDescription('Enter the share code from your invite.')
    expect(nameInput()).toHaveAccessibleDescription('Enter the name your friends will see.')
    expect(codeInput()).toHaveFocus()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ['too short', 'ABC'],
    ['too long', 'ABCDEFGHJKM'],
    ['letters and digits that codes never use', '0OIL1ABCDE'],
    ['a pasted link', `https://example.com/g/${SHARE_CODE}`],
  ])('rejects a share code that is %s, without a request', (_case, code) => {
    const fetchMock = mockFetch()
    renderRoute('/')

    fillAndSubmit(code, 'Alex')

    expect(codeInput()).toHaveAccessibleDescription('Share codes are 10 letters and numbers. Check your invite.')
    expect(nameInput()).not.toHaveAttribute('aria-invalid')
    expect(codeInput()).toHaveFocus()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('checks the display name once the code is valid, and focuses it', () => {
    const fetchMock = mockFetch()
    renderRoute('/')

    fillAndSubmit(SHARE_CODE, 'x'.repeat(41))

    expect(nameInput()).toHaveAccessibleDescription('Keep it to 40 characters or fewer.')
    expect(codeInput()).not.toHaveAttribute('aria-invalid')
    expect(nameInput()).toHaveFocus()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('normalizes the share code and joins with the trimmed name, without a token', async () => {
    const fetchMock = mockApi(() => Promise.resolve(jsonResponse(joinedSession, { status: 201 })))
    renderRoute('/')

    fillAndSubmit(' abcdefghjk ', '  Alex ')

    await waitFor(() => {
      expect(postCalls(fetchMock)).toHaveLength(1)
    })
    const [post] = postCalls(fetchMock)
    expect(post?.[0]).toBe(JOIN_URL)
    const body = post?.[1]?.body
    expect(typeof body).toBe('string')
    expect(JSON.parse(body as string)).toEqual({ displayName: 'Alex' })
    expect(new Headers(post?.[1]?.headers).has(PARTICIPANT_TOKEN_HEADER)).toBe(false)
  })

  it('joins, saves the session and opens the game night', async () => {
    mockApi(() => Promise.resolve(jsonResponse(joinedSession, { status: 201 })))
    const { router } = renderRoute('/')

    fillAndSubmit(SHARE_CODE, 'Alex')

    expect(await screen.findByRole('heading', { level: 1, name: 'Friday Night' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(`/g/${SHARE_CODE}`)
    expect(screen.getByText(/you’re in as/i)).toHaveTextContent('You’re in as Alex')
    expect(JSON.parse(localStorage.getItem(sessionKey(SHARE_CODE)) ?? 'null')).toEqual({
      participantId: PARTICIPANT_ID,
      displayName: 'Alex',
      token: TOKEN,
    })

    // The token stays in storage: not in the page, the URL or the history state.
    expect(document.body.innerHTML).not.toContain(TOKEN)
    expect(router.state.location.search).toBe('')
    expect(router.state.location.hash).toBe('')
    expect(router.state.location.state).toBeNull()
    expect(screen.queryByText(/won’t survive a page reload/i)).not.toBeInTheDocument()
  })

  it('passes only a flag, and shows the quiet notice, when the session cannot be saved', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    })
    mockApi(() => Promise.resolve(jsonResponse(joinedSession, { status: 201 })))
    const { router } = renderRoute('/')

    fillAndSubmit(SHARE_CODE, 'Alex')

    expect(await screen.findByText(/you’re in as/i)).toHaveTextContent('You’re in as Alex')
    expect(screen.getByText('We couldn’t save your seat on this device, so it won’t survive a page reload.')).toBeInTheDocument()
    expect(router.state.location.state).toEqual({ sessionNotSaved: true })
    expect(localStorage.getItem(sessionKey(SHARE_CODE))).toBeNull()
    expect(document.body.innerHTML).not.toContain(TOKEN)
  })

  it('disables the button while joining, so it cannot be sent twice', async () => {
    let respond: (response: Response) => void = () => undefined
    const fetchMock = mockApi(
      () =>
        new Promise<Response>((resolve) => {
          respond = resolve
        }),
    )
    renderRoute('/')

    fillAndSubmit(SHARE_CODE, 'Alex')

    expect(await joinForm().findByRole('button', { name: 'Pulling up a chair…' })).toBeDisabled()
    fireEvent.submit(submitButton())
    fireEvent.click(submitButton())
    expect(postCalls(fetchMock)).toHaveLength(1)

    respond(jsonResponse(joinedSession, { status: 201 }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Friday Night' })).toBeInTheDocument()
  })

  describe('server errors', () => {
    it('shows GAME_NIGHT_NOT_FOUND under the share code', async () => {
      mockApi(() => Promise.resolve(problemResponse(404, { code: 'GAME_NIGHT_NOT_FOUND', detail: 'no such night' })))
      const { router } = renderRoute('/')

      fillAndSubmit(SHARE_CODE, 'Alex')

      await waitFor(() => {
        expect(codeInput()).toHaveAccessibleDescription(CODE_NOT_FOUND)
      })
      expect(codeInput()).toHaveAttribute('aria-invalid', 'true')
      expect(nameInput()).not.toHaveAttribute('aria-invalid')
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(screen.queryByText('no such night')).not.toBeInTheDocument()
      expect(router.state.location.pathname).toBe('/')
    })

    it('shows DISPLAY_NAME_TAKEN under the name and keeps sessions for other game nights', async () => {
      saveSession(OTHER_CODE, 'Sam')
      mockApi(() => Promise.resolve(problemResponse(409, { code: 'DISPLAY_NAME_TAKEN', detail: 'taken' })))
      renderRoute('/')

      fillAndSubmit(SHARE_CODE, 'Alex')

      await waitFor(() => {
        expect(nameInput()).toHaveAccessibleDescription(NAME_TAKEN)
      })
      expect(codeInput()).not.toHaveAttribute('aria-invalid')
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(localStorage.getItem(sessionKey(SHARE_CODE))).toBeNull()
      expect(JSON.parse(localStorage.getItem(sessionKey(OTHER_CODE)) ?? 'null')).toMatchObject({ token: SAVED_TOKEN })
    })

    it('shows INVALID_INPUT for displayName under the name', async () => {
      mockApi(() => Promise.resolve(problemResponse(400, { code: 'INVALID_INPUT', field: 'displayName' })))
      renderRoute('/')

      fillAndSubmit(SHARE_CODE, 'Alex')

      await waitFor(() => {
        expect(nameInput()).toHaveAccessibleDescription(NAME_NOT_ACCEPTED)
      })
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('shows a network failure once, without retrying, and lets the user try again', async () => {
      const fetchMock = mockApi(() => Promise.reject(new TypeError('Failed to fetch')))
      const { router } = renderRoute('/')

      fillAndSubmit(SHARE_CODE, 'Alex')

      expect(await joinForm().findByRole('alert')).toHaveTextContent(
        'We couldn’t reach the server. Check your connection and try again.',
      )
      expect(submitButton()).toBeEnabled()
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(router.state.location.pathname).toBe('/')
      expect(localStorage.getItem(sessionKey(SHARE_CODE))).toBeNull()
    })

    it('shows a generic message for a server error, not its detail', async () => {
      mockApi(() =>
        Promise.resolve(problemResponse(500, { code: 'INTERNAL_ERROR', detail: 'NullPointerException at line 42' })),
      )
      renderRoute('/')

      fillAndSubmit(SHARE_CODE, 'Alex')

      expect(await joinForm().findByRole('alert')).toHaveTextContent(
        'Something went wrong on our side. Please try again in a moment.',
      )
      expect(screen.queryByText(/NullPointerException/)).not.toBeInTheDocument()
    })

    it('shows an alert and saves nothing when the server answers for another game night', async () => {
      mockApi(() => Promise.resolve(jsonResponse({ ...joinedSession, shareCode: OTHER_CODE }, { status: 201 })))
      const { router } = renderRoute('/')

      fillAndSubmit(SHARE_CODE, 'Alex')

      expect(await joinForm().findByRole('alert')).toHaveTextContent(
        'Something went wrong on our side. Please try again in a moment.',
      )
      expect(localStorage).toHaveLength(0)
      expect(router.state.location.pathname).toBe('/')
    })
  })

  describe('clearing server errors on edit', () => {
    it('clears a share-code error when the code is edited, but not when the name is', async () => {
      mockApi(() => Promise.resolve(problemResponse(404, { code: 'GAME_NIGHT_NOT_FOUND' })))
      renderRoute('/')

      fillAndSubmit(SHARE_CODE, 'Alex')
      await waitFor(() => {
        expect(codeInput()).toHaveAttribute('aria-invalid', 'true')
      })

      fireEvent.change(nameInput(), { target: { value: 'Alexis' } })
      expect(codeInput()).toHaveAccessibleDescription(CODE_NOT_FOUND)

      fireEvent.change(codeInput(), { target: { value: OTHER_CODE } })
      expect(codeInput()).not.toHaveAttribute('aria-invalid')
      expect(codeInput()).toHaveAccessibleDescription('')
      expect(nameInput()).not.toHaveAttribute('aria-invalid')
    })

    it('clears a name error when the name is edited, but not when the code is', async () => {
      mockApi(() => Promise.resolve(problemResponse(409, { code: 'DISPLAY_NAME_TAKEN' })))
      renderRoute('/')

      fillAndSubmit(SHARE_CODE, 'Alex')
      await waitFor(() => {
        expect(nameInput()).toHaveAttribute('aria-invalid', 'true')
      })

      fireEvent.change(codeInput(), { target: { value: OTHER_CODE } })
      expect(nameInput()).toHaveAccessibleDescription(NAME_TAKEN)

      fireEvent.change(nameInput(), { target: { value: 'Alexis' } })
      expect(nameInput()).not.toHaveAttribute('aria-invalid')
      expect(nameInput()).toHaveAccessibleDescription('')
      expect(codeInput()).not.toHaveAttribute('aria-invalid')
    })

    it('keeps a client-side error on the other field when a server field error is cleared', async () => {
      mockApi(() => Promise.resolve(problemResponse(409, { code: 'DISPLAY_NAME_TAKEN' })))
      renderRoute('/')

      fillAndSubmit(SHARE_CODE, 'Alex')
      await waitFor(() => {
        expect(nameInput()).toHaveAttribute('aria-invalid', 'true')
      })

      // Only the code is touched: emptied, then submitted, which fails client-side and sends nothing.
      fireEvent.change(codeInput(), { target: { value: '' } })
      fireEvent.click(submitButton())

      expect(codeInput()).toHaveAccessibleDescription('Enter the share code from your invite.')
      expect(nameInput()).toHaveAccessibleDescription(NAME_TAKEN)

      // Only the name is touched now.
      fireEvent.change(nameInput(), { target: { value: 'Alexis' } })

      expect(nameInput()).not.toHaveAttribute('aria-invalid')
      expect(codeInput()).toHaveAttribute('aria-invalid', 'true')
      expect(codeInput()).toHaveAccessibleDescription('Enter the share code from your invite.')
    })
  })

  describe('a game night already joined from this browser', () => {
    it('sends nothing and offers to continue as the saved name', () => {
      saveSession(SHARE_CODE, 'Sam')
      const fetchMock = mockFetch()
      renderRoute('/')

      fillAndSubmit(' abcdefghjk ', 'Alex')

      const notice = joinForm().getByRole('status')
      expect(notice).toHaveTextContent(
        'You’ve already joined this game night as Sam. We’ll take you back to it instead of adding you again.',
      )
      expect(joinForm().getByRole('button', { name: 'Continue as Sam' })).toBeInTheDocument()
      expect(fetchMock).not.toHaveBeenCalled()
      expect(document.body.innerHTML).not.toContain(SAVED_TOKEN)
    })

    it('does not need a display name to continue', () => {
      saveSession(SHARE_CODE, 'Sam')
      const fetchMock = mockFetch()
      renderRoute('/')

      fillAndSubmit(SHARE_CODE, '')

      expect(joinForm().getByRole('button', { name: 'Continue as Sam' })).toBeInTheDocument()
      expect(nameInput()).not.toHaveAttribute('aria-invalid')
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('continues to the game night as the saved participant, keeping the session', async () => {
      saveSession(SHARE_CODE, 'Sam')
      const fetchMock = mockApi(() => Promise.reject(new Error('must not join')))
      const { router } = renderRoute('/')

      fillAndSubmit(SHARE_CODE, 'Alex')
      fireEvent.click(joinForm().getByRole('button', { name: 'Continue as Sam' }))

      expect(await screen.findByRole('heading', { level: 1, name: 'Friday Night' })).toBeInTheDocument()
      expect(router.state.location.pathname).toBe(`/g/${SHARE_CODE}`)
      expect(router.state.location.state).toBeNull()
      expect(screen.getByText(/you’re in as/i)).toHaveTextContent('You’re in as Sam')
      expect(postCalls(fetchMock)).toHaveLength(0)
      expect(JSON.parse(localStorage.getItem(sessionKey(SHARE_CODE)) ?? 'null')).toMatchObject({
        displayName: 'Sam',
        token: SAVED_TOKEN,
      })
      expect(document.body.innerHTML).not.toContain(SAVED_TOKEN)
      expect(screen.queryByText(/won’t survive a page reload/i)).not.toBeInTheDocument()
    })

    it('keeps the not-saved notice when continuing with a seat kept only in memory', async () => {
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
      })
      expect(participantSessions.saveSession({ ...joinedSession, displayName: 'Sam', token: SAVED_TOKEN })).toBe(
        'memoryOnly',
      )
      const fetchMock = mockApi(() => Promise.reject(new Error('must not join')))
      const { router } = renderRoute('/')

      fillAndSubmit(SHARE_CODE, 'Alex')
      fireEvent.click(joinForm().getByRole('button', { name: 'Continue as Sam' }))

      expect(await screen.findByText(/you’re in as/i)).toHaveTextContent('You’re in as Sam')
      expect(router.state.location.pathname).toBe(`/g/${SHARE_CODE}`)
      expect(router.state.location.state).toEqual({ sessionNotSaved: true })
      expect(
        screen.getByText('We couldn’t save your seat on this device, so it won’t survive a page reload.'),
      ).toBeInTheDocument()
      expect(postCalls(fetchMock)).toHaveLength(0)
      expect(document.body.innerHTML).not.toContain(SAVED_TOKEN)
    })

    it('hides the offer once the share code is edited', () => {
      saveSession(SHARE_CODE, 'Sam')
      mockFetch()
      renderRoute('/')

      fillAndSubmit(SHARE_CODE, 'Alex')
      fireEvent.change(codeInput(), { target: { value: OTHER_CODE } })

      expect(joinForm().queryByRole('status')).not.toBeInTheDocument()
      expect(joinForm().queryByRole('button', { name: /continue as/i })).not.toBeInTheDocument()
    })

    it('still joins a different game night normally', async () => {
      saveSession(OTHER_CODE, 'Sam')
      const fetchMock = mockApi(() => Promise.resolve(jsonResponse(joinedSession, { status: 201 })))
      renderRoute('/')

      fillAndSubmit(SHARE_CODE, 'Alex')

      expect(await screen.findByText(/you’re in as/i)).toHaveTextContent('You’re in as Alex')
      expect(postCalls(fetchMock)).toHaveLength(1)
    })
  })
})
