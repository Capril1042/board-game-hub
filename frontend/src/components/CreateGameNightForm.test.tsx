import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'

import { participantSessions, sessionKey } from '../session/participantSession'
import { jsonResponse, mockFetch, problemResponse } from '../test/fetchMock'
import { renderRoute } from '../test/renderRoute'

const SHARE_CODE = 'ABCDEFGHJK'
const TOKEN = 'secret-token-5f8e2a71-do-not-render'
const PARTICIPANT_ID = '11111111-1111-4111-8111-111111111111'

const createdSession = {
  shareCode: SHARE_CODE,
  participantId: PARTICIPANT_ID,
  displayName: 'Sam',
  token: TOKEN,
}

const overview = {
  shareCode: SHARE_CODE,
  title: 'Friday Night',
  createdAt: '2026-12-04T18:00:00Z',
  participants: [{ id: PARTICIPANT_ID, displayName: 'Sam', joinedAt: '2026-12-04T18:00:00Z' }],
  gameOptions: [],
  totalVotes: 0,
  winners: [],
}

afterEach(() => {
  // setup.ts empties localStorage; a session kept in memory must not leak into the next test.
  participantSessions.clearSession(SHARE_CODE)
})

/** Answers POST /api/game-nights with `createResponse` and GET of the overview with `overview`. */
function mockApi(createResponse: () => Promise<Response>): Mock<typeof fetch> {
  const fetchMock = mockFetch()
  fetchMock.mockImplementation((input, init) => {
    if (init?.method === 'POST' && input === '/api/game-nights') {
      return createResponse()
    }
    if (init?.method === 'GET' && input === `/api/game-nights/${SHARE_CODE}`) {
      return Promise.resolve(jsonResponse(overview))
    }
    return Promise.reject(new Error(`Unexpected request: ${String(init?.method)} ${typeof input === 'string' ? input : 'non-string URL'}`))
  })
  return fetchMock
}

/** The create card. The home page also has a join form with its own "Your name" field. */
function createForm() {
  return within(screen.getByRole('region', { name: 'Start a game night' }))
}

function titleInput(): HTMLInputElement {
  return createForm().getByLabelText('Game night title')
}

function nameInput(): HTMLInputElement {
  return createForm().getByLabelText('Your name')
}

function submitButton(): HTMLButtonElement {
  return createForm().getByRole('button', { name: /create game night|setting the table/i })
}

function fillAndSubmit(title: string, displayName: string) {
  fireEvent.change(titleInput(), { target: { value: title } })
  fireEvent.change(nameInput(), { target: { value: displayName } })
  fireEvent.click(submitButton())
}

function postCalls(fetchMock: Mock<typeof fetch>) {
  return fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')
}

describe('create game night form', () => {
  it('shows the form on the home page with labelled fields', () => {
    renderRoute('/')

    expect(screen.getByRole('heading', { name: 'Start a game night' })).toBeInTheDocument()
    expect(titleInput()).toHaveAttribute('type', 'text')
    expect(nameInput()).toHaveAttribute('type', 'text')
    expect(submitButton()).toHaveTextContent('Create game night')
    expect(submitButton()).toBeEnabled()
  })

  it('requires both fields, sends nothing, and focuses the title', () => {
    const fetchMock = mockFetch()
    renderRoute('/')

    fillAndSubmit('   ', '')

    expect(screen.getByText('Give your game night a title.')).toBeInTheDocument()
    expect(screen.getByText('Enter the name your friends will see.')).toBeInTheDocument()
    expect(titleInput()).toHaveAttribute('aria-invalid', 'true')
    expect(titleInput()).toHaveAccessibleDescription('Give your game night a title.')
    expect(nameInput()).toHaveAccessibleDescription('Enter the name your friends will see.')
    expect(titleInput()).toHaveFocus()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('focuses the display name when only it is invalid', () => {
    const fetchMock = mockFetch()
    renderRoute('/')

    fillAndSubmit('Friday Night', 'x'.repeat(41))

    expect(nameInput()).toHaveAccessibleDescription('Keep it to 40 characters or fewer.')
    expect(titleInput()).not.toHaveAttribute('aria-invalid')
    expect(nameInput()).toHaveFocus()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('counts length in code points, as the backend does', async () => {
    const fetchMock = mockApi(() => Promise.resolve(jsonResponse(createdSession, { status: 201 })))
    renderRoute('/')

    fillAndSubmit('🎲'.repeat(101), 'Sam')
    expect(titleInput()).toHaveAccessibleDescription('Keep it to 100 characters or fewer.')
    expect(fetchMock).not.toHaveBeenCalled()

    fillAndSubmit('🎲'.repeat(100), 'Sam')
    await waitFor(() => {
      expect(postCalls(fetchMock)).toHaveLength(1)
    })
  })

  it('clears a field’s error once it is edited', () => {
    mockFetch()
    renderRoute('/')

    fillAndSubmit('', '')
    fireEvent.change(titleInput(), { target: { value: 'F' } })

    expect(titleInput()).not.toHaveAttribute('aria-invalid')
    expect(nameInput()).toHaveAttribute('aria-invalid', 'true')
  })

  it('creates the game night, saves the session and opens its page', async () => {
    const fetchMock = mockApi(() => Promise.resolve(jsonResponse(createdSession, { status: 201 })))
    const { router } = renderRoute('/')

    fillAndSubmit('  Friday Night  ', ' Sam ')

    expect(await screen.findByRole('heading', { level: 1, name: 'Friday Night' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(`/g/${SHARE_CODE}`)
    expect(screen.getByText(SHARE_CODE)).toBeInTheDocument()
    expect(screen.getByText(/you’re in as/i)).toHaveTextContent('You’re in as Sam')

    const [post] = postCalls(fetchMock)
    const body = post?.[1]?.body
    expect(typeof body).toBe('string')
    expect(JSON.parse(body as string)).toEqual({ title: 'Friday Night', displayName: 'Sam' })
    expect(JSON.parse(localStorage.getItem(sessionKey(SHARE_CODE)) ?? 'null')).toEqual({
      participantId: PARTICIPANT_ID,
      displayName: 'Sam',
      token: TOKEN,
    })

    // The token stays in storage: not in the page, the URL or the history state.
    expect(document.body.innerHTML).not.toContain(TOKEN)
    expect(router.state.location.search).toBe('')
    expect(router.state.location.hash).toBe('')
    expect(router.state.location.state).toBeNull()
    expect(screen.queryByText(/won’t survive a page reload/i)).not.toBeInTheDocument()
  })

  it('disables the button while creating, so it cannot be sent twice', async () => {
    let respond: (response: Response) => void = () => undefined
    const fetchMock = mockApi(
      () =>
        new Promise<Response>((resolve) => {
          respond = resolve
        }),
    )
    renderRoute('/')

    fillAndSubmit('Friday Night', 'Sam')

    expect(await screen.findByRole('button', { name: 'Setting the table…' })).toBeDisabled()
    fireEvent.submit(submitButton())
    fireEvent.click(submitButton())
    expect(postCalls(fetchMock)).toHaveLength(1)

    respond(jsonResponse(createdSession, { status: 201 }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Friday Night' })).toBeInTheDocument()
  })

  it('shows a server INVALID_INPUT under the field it names', async () => {
    mockApi(() => Promise.resolve(problemResponse(400, { code: 'INVALID_INPUT', field: 'title', detail: 'title is bad' })))
    const { router } = renderRoute('/')

    fillAndSubmit('Friday Night', 'Sam')

    await waitFor(() => {
      expect(titleInput()).toHaveAccessibleDescription('That title wasn’t accepted. Check it and try again.')
    })
    expect(titleInput()).toHaveAttribute('aria-invalid', 'true')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText('title is bad')).not.toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/')
  })

  it('clears a server title error when the title is edited, but not when the name is', async () => {
    mockApi(() => Promise.resolve(problemResponse(400, { code: 'INVALID_INPUT', field: 'title' })))
    renderRoute('/')

    fillAndSubmit('Friday Night', 'Sam')
    await waitFor(() => {
      expect(titleInput()).toHaveAttribute('aria-invalid', 'true')
    })

    fireEvent.change(nameInput(), { target: { value: 'Samantha' } })
    expect(titleInput()).toHaveAccessibleDescription('That title wasn’t accepted. Check it and try again.')

    fireEvent.change(titleInput(), { target: { value: 'Friday Night!' } })
    expect(titleInput()).not.toHaveAttribute('aria-invalid')
    expect(titleInput()).toHaveAccessibleDescription('')
    expect(screen.queryByText('That title wasn’t accepted. Check it and try again.')).not.toBeInTheDocument()
    expect(nameInput()).not.toHaveAttribute('aria-invalid')
  })

  it('clears a server display-name error when the name is edited, but not when the title is', async () => {
    mockApi(() => Promise.resolve(problemResponse(400, { code: 'INVALID_INPUT', field: 'displayName' })))
    renderRoute('/')

    fillAndSubmit('Friday Night', 'Sam')
    await waitFor(() => {
      expect(nameInput()).toHaveAttribute('aria-invalid', 'true')
    })

    fireEvent.change(titleInput(), { target: { value: 'Saturday Night' } })
    expect(nameInput()).toHaveAccessibleDescription('That name wasn’t accepted. Check it and try again.')

    fireEvent.change(nameInput(), { target: { value: 'Sammy' } })
    expect(nameInput()).not.toHaveAttribute('aria-invalid')
    expect(nameInput()).toHaveAccessibleDescription('')
    expect(screen.queryByText('That name wasn’t accepted. Check it and try again.')).not.toBeInTheDocument()
    expect(titleInput()).not.toHaveAttribute('aria-invalid')
  })

  it('keeps a client-side error on the other field when a server field error is cleared', async () => {
    mockApi(() => Promise.resolve(problemResponse(400, { code: 'INVALID_INPUT', field: 'title' })))
    renderRoute('/')

    fillAndSubmit('Friday Night', 'Sam')
    await waitFor(() => {
      expect(titleInput()).toHaveAttribute('aria-invalid', 'true')
    })
    // Only the name is touched: emptied, then submitted, which fails client-side and sends nothing.
    fireEvent.change(nameInput(), { target: { value: '' } })
    fireEvent.click(submitButton())

    expect(nameInput()).toHaveAttribute('aria-invalid', 'true')
    expect(nameInput()).toHaveAccessibleDescription('Enter the name your friends will see.')
    expect(titleInput()).toHaveAttribute('aria-invalid', 'true')
    expect(titleInput()).toHaveAccessibleDescription('That title wasn’t accepted. Check it and try again.')

    // Only the title is touched now.
    fireEvent.change(titleInput(), { target: { value: 'Friday Night!' } })

    expect(titleInput()).not.toHaveAttribute('aria-invalid')
    expect(titleInput()).toHaveAccessibleDescription('')
    expect(nameInput()).toHaveAttribute('aria-invalid', 'true')
    expect(nameInput()).toHaveAccessibleDescription('Enter the name your friends will see.')
  })

  it('shows a network failure once, without retrying, and lets the user try again', async () => {
    const fetchMock = mockApi(() => Promise.reject(new TypeError('Failed to fetch')))
    const { router } = renderRoute('/')

    fillAndSubmit('Friday Night', 'Sam')

    expect(await screen.findByRole('alert')).toHaveTextContent(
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

    fillAndSubmit('Friday Night', 'Sam')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Something went wrong on our side. Please try again in a moment.',
    )
    expect(screen.queryByText(/NullPointerException/)).not.toBeInTheDocument()
  })

  it('passes only a flag, and shows a quiet notice, when the session cannot be saved', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    })
    mockApi(() => Promise.resolve(jsonResponse(createdSession, { status: 201 })))
    const { router } = renderRoute('/')

    fillAndSubmit('Friday Night', 'Sam')

    expect(await screen.findByText(/you’re in as/i)).toHaveTextContent('You’re in as Sam')
    expect(screen.getByText('We couldn’t save your seat on this device, so it won’t survive a page reload.')).toBeInTheDocument()
    expect(router.state.location.state).toEqual({ sessionNotSaved: true })
    expect(localStorage.getItem(sessionKey(SHARE_CODE))).toBeNull()
    expect(document.body.innerHTML).not.toContain(TOKEN)
  })
})
