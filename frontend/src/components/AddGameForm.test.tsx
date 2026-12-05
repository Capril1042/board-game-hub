import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

import { PARTICIPANT_TOKEN_HEADER } from '../api/client'
import type { GameOption } from '../api/types'
import { createQueryClient } from '../app/queryClient'
import { participantSessions, sessionKey } from '../session/participantSession'
import { jsonResponse, mockFetch, onlyCall, problemResponse } from '../test/fetchMock'
import { AddGameForm } from './AddGameForm'

const SHARE_CODE = 'ABCDEFGHJK'
const GAMES_URL = `/api/game-nights/${SHARE_CODE}/games`
const TOKEN = 'add-game-secret-token-5b81e2c7-do-not-render'
const PARTICIPANT_ID = '11111111-1111-4111-8111-111111111111'

const NAME_REQUIRED = 'Enter a game name.'
const NAME_TOO_LONG = 'Keep it to 100 characters or fewer.'
const NAME_TAKEN = 'That game is already on the list.'
const NAME_NOT_ACCEPTED = 'That name wasn’t accepted. Check it and try again.'
const REJOIN = 'Join this game night again to continue.'
const CODE_NOT_FOUND = 'We couldn’t find a game night with that code.'
const NO_CONNECTION = 'We couldn’t reach the server. Check your connection and try again.'
const SERVER_TROUBLE = 'Something went wrong on our side. Please try again in a moment.'

function option(name: string): GameOption {
  return {
    id: `option-${name}`,
    name,
    addedById: PARTICIPANT_ID,
    addedByDisplayName: 'Alex',
    voteCount: 0,
  }
}

function created(name: string): Response {
  return jsonResponse(option(name), { status: 201 })
}

function saveSession() {
  localStorage.setItem(
    sessionKey(SHARE_CODE),
    JSON.stringify({ participantId: PARTICIPANT_ID, displayName: 'Alex', token: TOKEN }),
  )
}

beforeEach(() => {
  saveSession()
})

afterEach(() => {
  // setup.ts empties localStorage; a session kept in memory must not leak into the next test.
  participantSessions.clearSession(SHARE_CODE)
})

/** Answers each POST to the games endpoint with the next response from `respond`. */
function mockAddGame(respond: () => Promise<Response>): Mock<typeof fetch> {
  const fetchMock = mockFetch()
  fetchMock.mockImplementation((input, init) => {
    if (init?.method === 'POST' && input === GAMES_URL) {
      return respond()
    }
    return Promise.reject(
      new Error(`Unexpected request: ${String(init?.method)} ${typeof input === 'string' ? input : 'non-string URL'}`),
    )
  })
  return fetchMock
}

/** Responds to successive requests with each factory in turn; fails any request after the last. */
function inOrder(...responders: ReadonlyArray<() => Promise<Response>>): () => Promise<Response> {
  let next = 0
  return () => responders[next++]?.() ?? Promise.reject(new Error('No more responses'))
}

/** A response that arrives only when the returned `respond` is called. */
function deferredResponse() {
  let respond: (response: Response) => void = () => undefined
  const pending = new Promise<Response>((resolve) => {
    respond = resolve
  })
  return { pending: () => pending, respond: (response: Response) => { respond(response) } }
}

/** Renders the form alone, with the app's query-client defaults (mutations are never retried). */
function renderForm() {
  const onAdded = vi.fn<(option: GameOption) => void>()
  const onSeatLost = vi.fn<() => void>()
  const onListStale = vi.fn<() => void>()
  render(
    <QueryClientProvider client={createQueryClient()}>
      <AddGameForm shareCode={SHARE_CODE} onAdded={onAdded} onSeatLost={onSeatLost} onListStale={onListStale} />
    </QueryClientProvider>,
  )
  return { onAdded, onSeatLost, onListStale }
}

function nameInput(): HTMLInputElement {
  return screen.getByLabelText('Add a game')
}

function submitButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: /add game|adding…/i })
}

function status() {
  return screen.getByRole('status')
}

function typeName(name: string) {
  fireEvent.change(nameInput(), { target: { value: name } })
}

/** Types a name and submits, with focus moved off the field as a click on the button would. */
function submitName(name: string) {
  typeName(name)
  nameInput().blur()
  fireEvent.click(submitButton())
}

function postCalls(fetchMock: Mock<typeof fetch>) {
  return fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')
}

function expectNoTokenAnywhere(fetchMock: Mock<typeof fetch>) {
  expect(document.body.innerHTML).not.toContain(TOKEN)
  // The client always sends a string URL and a JSON string body.
  for (const [input, init] of fetchMock.mock.calls) {
    expect(typeof input).toBe('string')
    expect(typeof init?.body).toBe('string')
    expect(input as string).not.toContain(TOKEN)
    expect(init?.body as string).not.toContain(TOKEN)
  }
}

describe('AddGameForm', () => {
  describe('rendering', () => {
    it('shows a labelled field, its placeholder, the button and an empty status region', () => {
      renderForm()

      expect(nameInput()).toHaveAttribute('placeholder', 'e.g. Ticket to Ride')
      expect(nameInput()).toHaveValue('')
      expect(screen.getByRole('button', { name: 'Add game' })).toBeEnabled()
      expect(status()).toBeEmptyDOMElement()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
  })

  describe('submitting', () => {
    it("POSTs the trimmed name with this game night's token in the header only", async () => {
      const fetchMock = mockAddGame(() => Promise.resolve(created('Catan')))
      renderForm()

      submitName('  Catan  ')

      await waitFor(() => {
        expect(postCalls(fetchMock)).toHaveLength(1)
      })
      const { url, init, headers } = onlyCall(fetchMock)
      expect(url).toBe(GAMES_URL)
      expect(init.method).toBe('POST')
      expect(init.body).toBe('{"name":"Catan"}')
      expect(headers.get(PARTICIPANT_TOKEN_HEADER)).toBe(TOKEN)
      expect(url).not.toContain(TOKEN)
      expect(init.body).not.toContain(TOKEN)
    })

    it('keeps the token out of the page after a success and after an error', async () => {
      const fetchMock = mockAddGame(
        inOrder(
          () => Promise.resolve(created('Catan')),
          () => Promise.resolve(problemResponse(500, { code: 'INTERNAL_ERROR', detail: `boom ${TOKEN}` })),
        ),
      )
      renderForm()

      submitName('Catan')
      expect(await screen.findByText('Added Catan.')).toBeInTheDocument()
      expectNoTokenAnywhere(fetchMock)

      submitName('Azul')
      expect(await screen.findByRole('alert')).toHaveTextContent(SERVER_TROUBLE)
      expectNoTokenAnywhere(fetchMock)
    })
  })

  describe('validation', () => {
    it.each([
      ['empty', ''],
      ['only spaces', '   '],
      ['only a no-break space and a tab', ' \t'],
    ])('requires a name (%s), sends nothing, and focuses the field', (_case, name) => {
      const fetchMock = mockAddGame(() => Promise.reject(new Error('No request expected')))
      renderForm()

      submitName(name)

      expect(nameInput()).toHaveAccessibleDescription(NAME_REQUIRED)
      expect(nameInput()).toHaveAttribute('aria-invalid', 'true')
      expect(nameInput()).toHaveFocus()
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('rejects a name over 100 characters, counting code points, and sends nothing', () => {
      const fetchMock = mockAddGame(() => Promise.reject(new Error('No request expected')))
      renderForm()

      submitName('😀'.repeat(101))

      expect(nameInput()).toHaveAccessibleDescription(NAME_TOO_LONG)
      expect(nameInput()).toHaveFocus()
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('sends a name of exactly 100 emoji (200 UTF-16 units)', async () => {
      const name = '😀'.repeat(100)
      const fetchMock = mockAddGame(() => Promise.resolve(created(name)))
      renderForm()

      submitName(name)

      await waitFor(() => {
        expect(postCalls(fetchMock)).toHaveLength(1)
      })
      expect(nameInput()).not.toHaveAttribute('aria-invalid')
      expect(fetchMock.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ name }))
    })

    it('clears the field error once the name is edited', () => {
      mockAddGame(() => Promise.reject(new Error('No request expected')))
      renderForm()

      submitName('  ')
      expect(nameInput()).toHaveAccessibleDescription(NAME_REQUIRED)
      typeName('C')

      expect(nameInput()).not.toHaveAttribute('aria-invalid')
      expect(screen.queryByText(NAME_REQUIRED)).not.toBeInTheDocument()
    })
  })

  describe('while adding', () => {
    it('disables the button and says "Adding…", so it cannot be sent twice', async () => {
      const response = deferredResponse()
      const fetchMock = mockAddGame(response.pending)
      renderForm()

      submitName('Catan')

      expect(await screen.findByRole('button', { name: 'Adding…' })).toBeDisabled()
      fireEvent.submit(submitButton())
      fireEvent.click(submitButton())
      expect(postCalls(fetchMock)).toHaveLength(1)

      response.respond(created('Catan'))
      expect(await screen.findByRole('button', { name: 'Add game' })).toBeEnabled()
      expect(postCalls(fetchMock)).toHaveLength(1)
    })

    it('sends one request for two submits in a row', async () => {
      const fetchMock = mockAddGame(() => Promise.resolve(created('Catan')))
      const { onAdded } = renderForm()

      typeName('Catan')
      fireEvent.submit(submitButton())
      fireEvent.submit(submitButton())

      await waitFor(() => {
        expect(onAdded).toHaveBeenCalledTimes(1)
      })
      expect(postCalls(fetchMock)).toHaveLength(1)
    })

    it('keeps a name typed while the request was in flight', async () => {
      const response = deferredResponse()
      mockAddGame(response.pending)
      const { onAdded } = renderForm()

      submitName('Catan')
      await screen.findByRole('button', { name: 'Adding…' })
      typeName('Azul')
      response.respond(created('Catan'))

      await waitFor(() => {
        expect(onAdded).toHaveBeenCalledTimes(1)
      })
      expect(nameInput()).toHaveValue('Azul')
      expect(status()).toHaveTextContent('Added Catan.')
    })

    it('still clears the field when only surrounding spaces were added in flight', async () => {
      const response = deferredResponse()
      mockAddGame(response.pending)
      const { onAdded } = renderForm()

      submitName('Catan')
      await screen.findByRole('button', { name: 'Adding…' })
      typeName(' Catan ')
      response.respond(created('Catan'))

      await waitFor(() => {
        expect(onAdded).toHaveBeenCalledTimes(1)
      })
      expect(nameInput()).toHaveValue('')
    })
  })

  describe('success', () => {
    it('passes the new game on, clears the field, refocuses it and announces it', async () => {
      mockAddGame(() => Promise.resolve(created('Catan')))
      const { onAdded, onSeatLost, onListStale } = renderForm()

      submitName('  Catan ')

      await waitFor(() => {
        expect(onAdded).toHaveBeenCalledTimes(1)
      })
      expect(onAdded).toHaveBeenCalledWith(option('Catan'))
      expect(nameInput()).toHaveValue('')
      expect(nameInput()).toHaveFocus()
      expect(status()).toHaveTextContent('Added Catan.')
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(onSeatLost).not.toHaveBeenCalled()
      expect(onListStale).not.toHaveBeenCalled()
    })

    it('announces the name the server returned', async () => {
      mockAddGame(() => Promise.resolve(created('Ticket to Ride')))
      renderForm()

      submitName('ticket to ride')

      await waitFor(() => {
        expect(status()).toHaveTextContent('Added Ticket to Ride.')
      })
    })

    it('lets another game be added straight after', async () => {
      const fetchMock = mockAddGame(
        inOrder(
          () => Promise.resolve(created('Catan')),
          () => Promise.resolve(created('Azul')),
        ),
      )
      const { onAdded } = renderForm()

      submitName('Catan')
      await waitFor(() => {
        expect(status()).toHaveTextContent('Added Catan.')
      })
      submitName('Azul')

      await waitFor(() => {
        expect(status()).toHaveTextContent('Added Azul.')
      })
      expect(onAdded).toHaveBeenNthCalledWith(1, option('Catan'))
      expect(onAdded).toHaveBeenNthCalledWith(2, option('Azul'))
      expect(postCalls(fetchMock)).toHaveLength(2)
      expect(nameInput()).toHaveValue('')
    })

    it('clears the success message once the field is edited', async () => {
      mockAddGame(() => Promise.resolve(created('Catan')))
      renderForm()

      submitName('Catan')
      await waitFor(() => {
        expect(status()).toHaveTextContent('Added Catan.')
      })
      typeName('A')

      expect(status()).toBeEmptyDOMElement()
    })
  })

  describe('name errors from the server', () => {
    it('shows GAME_OPTION_NAME_TAKEN under the field, keeps the text, and asks for a refresh', async () => {
      mockAddGame(() => Promise.resolve(problemResponse(409, { code: 'GAME_OPTION_NAME_TAKEN', detail: 'taken detail' })))
      const { onAdded, onSeatLost, onListStale } = renderForm()

      submitName('CATAN')

      await waitFor(() => {
        expect(nameInput()).toHaveAccessibleDescription(NAME_TAKEN)
      })
      expect(nameInput()).toHaveAttribute('aria-invalid', 'true')
      expect(nameInput()).toHaveValue('CATAN')
      expect(nameInput()).toHaveFocus()
      expect(onListStale).toHaveBeenCalledTimes(1)
      expect(onAdded).not.toHaveBeenCalled()
      expect(onSeatLost).not.toHaveBeenCalled()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(screen.queryByText('taken detail')).not.toBeInTheDocument()
    })

    it('clears GAME_OPTION_NAME_TAKEN once the name is edited', async () => {
      mockAddGame(() => Promise.resolve(problemResponse(409, { code: 'GAME_OPTION_NAME_TAKEN' })))
      renderForm()

      submitName('Catan')
      await waitFor(() => {
        expect(nameInput()).toHaveAccessibleDescription(NAME_TAKEN)
      })
      typeName('Catan: Seafarers')

      expect(nameInput()).not.toHaveAttribute('aria-invalid')
      expect(screen.queryByText(NAME_TAKEN)).not.toBeInTheDocument()
    })

    it('shows an INVALID_INPUT name error under the field, without asking for a refresh', async () => {
      mockAddGame(() =>
        Promise.resolve(problemResponse(400, { code: 'INVALID_INPUT', field: 'name', detail: 'bad name detail' })),
      )
      const { onListStale } = renderForm()

      submitName('Catan')

      await waitFor(() => {
        expect(nameInput()).toHaveAccessibleDescription(NAME_NOT_ACCEPTED)
      })
      expect(nameInput()).toHaveValue('Catan')
      expect(nameInput()).toHaveFocus()
      expect(onListStale).not.toHaveBeenCalled()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(screen.queryByText('bad name detail')).not.toBeInTheDocument()
    })
  })

  describe('a lost seat', () => {
    it('reports a rejected token, which clears the saved session', async () => {
      mockAddGame(() =>
        Promise.resolve(problemResponse(401, { code: 'INVALID_PARTICIPANT_TOKEN', detail: 'Invalid participant token' })),
      )
      const { onSeatLost, onAdded, onListStale } = renderForm()

      submitName('Catan')

      await waitFor(() => {
        expect(onSeatLost).toHaveBeenCalledTimes(1)
      })
      expect(participantSessions.loadSession(SHARE_CODE)).toBeNull()
      expect(onAdded).not.toHaveBeenCalled()
      expect(onListStale).not.toHaveBeenCalled()
      expect(screen.getByRole('alert')).toHaveTextContent(REJOIN)
      expect(nameInput()).not.toHaveFocus()
    })

    it('reports a missing session without sending a request', async () => {
      localStorage.clear()
      const fetchMock = mockAddGame(() => Promise.reject(new Error('No request expected')))
      const { onSeatLost } = renderForm()

      submitName('Catan')

      await waitFor(() => {
        expect(onSeatLost).toHaveBeenCalledTimes(1)
      })
      expect(fetchMock).not.toHaveBeenCalled()
      expect(screen.getByRole('alert')).toHaveTextContent(REJOIN)
      expect(nameInput()).toHaveValue('Catan')
    })
  })

  describe('other errors', () => {
    it.each([
      ['404 GAME_NIGHT_NOT_FOUND', () => Promise.resolve(problemResponse(404, { code: 'GAME_NIGHT_NOT_FOUND', detail: 'gone' })), CODE_NOT_FOUND],
      ['500 INTERNAL_ERROR', () => Promise.resolve(problemResponse(500, { code: 'INTERNAL_ERROR', detail: 'boom' })), SERVER_TROUBLE],
      ['a network error', () => Promise.reject(new TypeError('Failed to fetch')), NO_CONNECTION],
      ['a malformed 201', () => Promise.resolve(jsonResponse({ id: 'option-Catan', name: 'Catan' }, { status: 201 })), SERVER_TROUBLE],
    ])('shows %s as a form-level alert and keeps the text', async (_case, respond, message) => {
      mockAddGame(respond)
      const { onAdded, onSeatLost, onListStale } = renderForm()

      submitName('Catan')

      expect(await screen.findByRole('alert')).toHaveTextContent(message)
      expect(nameInput()).toHaveValue('Catan')
      expect(nameInput()).not.toHaveAttribute('aria-invalid')
      expect(nameInput()).toHaveFocus()
      expect(status()).toBeEmptyDOMElement()
      expect(onAdded).not.toHaveBeenCalled()
      expect(onSeatLost).not.toHaveBeenCalled()
      expect(onListStale).not.toHaveBeenCalled()
    })

    it('does not retry a failed request', async () => {
      const fetchMock = mockAddGame(() =>
        Promise.resolve(problemResponse(503, { code: 'INTERNAL_ERROR', detail: 'unavailable' })),
      )
      renderForm()

      submitName('Catan')

      expect(await screen.findByRole('alert')).toHaveTextContent(SERVER_TROUBLE)
      expect(postCalls(fetchMock)).toHaveLength(1)
    })

    it('keeps a form-level alert while the name is edited, and adds the game on the next try', async () => {
      const fetchMock = mockAddGame(
        inOrder(
          () => Promise.reject(new TypeError('Failed to fetch')),
          () => Promise.resolve(created('Azul')),
        ),
      )
      const { onAdded } = renderForm()

      submitName('Catan')
      expect(await screen.findByRole('alert')).toHaveTextContent(NO_CONNECTION)
      typeName('Azul')
      expect(screen.getByRole('alert')).toHaveTextContent(NO_CONNECTION)

      fireEvent.click(submitButton())

      await waitFor(() => {
        expect(onAdded).toHaveBeenCalledWith(option('Azul'))
      })
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(status()).toHaveTextContent('Added Azul.')
      expect(postCalls(fetchMock)).toHaveLength(2)
    })
  })
})
