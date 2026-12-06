import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { PARTICIPANT_TOKEN_HEADER } from '../api/client'
import type { GameNightOverview, Participant } from '../api/types'
import { myVotes, voteKey } from '../session/myVote'
import { participantSessions, sessionKey } from '../session/participantSession'
import { jsonResponse, mockFetch, onlyCall, problemResponse } from '../test/fetchMock'
import { buildOverview, makeGameOption, makeParticipant } from '../test/overviewFixtures'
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

const SAVED_PARTICIPANT_ID = '11111111-1111-4111-8111-111111111111'

afterEach(() => {
  // setup.ts empties localStorage; a session kept in memory must not leak into the next test.
  participantSessions.clearSession(SHARE_CODE)
})

function saveSession(displayName = 'Sam', participantId = SAVED_PARTICIPANT_ID) {
  localStorage.setItem(sessionKey(SHARE_CODE), JSON.stringify({ participantId, displayName, token: TOKEN }))
}

/** Saves a session the way the app does when localStorage refuses writes: in memory only. */
function saveMemoryOnlySession(displayName = 'Sam') {
  const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Quota exceeded', 'QuotaExceededError')
  })
  participantSessions.saveSession({ shareCode: SHARE_CODE, participantId: SAVED_PARTICIPANT_ID, displayName, token: TOKEN })
  setItem.mockRestore()
  expect(participantSessions.isMemoryOnly(SHARE_CODE)).toBe(true)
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

  it('shows the not-saved notice when navigated to with the flag and the session is kept in memory', async () => {
    saveMemoryOnlySession()
    mockFetch().mockResolvedValue(jsonResponse(overview))

    renderRoute({ pathname: `/g/${SHARE_CODE}`, state: { sessionNotSaved: true } })

    expect(await screen.findByText(NOT_SAVED_NOTICE)).toBeInTheDocument()
    expect(screen.getByText(/you’re in as/i)).toHaveTextContent('You’re in as Sam')
    expect(document.body.innerHTML).not.toContain(TOKEN)
  })

  it('shows no notice for a stale flag when the session is persisted', async () => {
    saveSession()
    mockFetch().mockResolvedValue(jsonResponse(overview))

    renderRoute({ pathname: `/g/${SHARE_CODE}`, state: { sessionNotSaved: true } })

    expect(await screen.findByText(/you’re in as/i)).toBeInTheDocument()
    expect(screen.queryByText(NOT_SAVED_NOTICE)).not.toBeInTheDocument()
  })

  it('shows no notice for a memory-only session reached without the flag', async () => {
    saveMemoryOnlySession()
    mockFetch().mockResolvedValue(jsonResponse(overview))

    renderRoute(`/g/${SHARE_CODE}`)

    expect(await screen.findByText(/you’re in as/i)).toBeInTheDocument()
    expect(screen.queryByText(NOT_SAVED_NOTICE)).not.toBeInTheDocument()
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

// ----- Dashboard -----

const sam = makeParticipant('Sam', { id: SAVED_PARTICIPANT_ID, minute: 0 })
const alex = makeParticipant('Alex', { minute: 1 })
const robin = makeParticipant('Robin', { minute: 2 })

function region(name: string) {
  return within(screen.getByRole('region', { name }))
}

function listItems(name: string): string[] {
  return within(region(name).getByRole('list'))
    .getAllByRole('listitem')
    .map((item) => item.textContent)
}

function gameNames(): string[] {
  return within(region('Games').getByRole('list'))
    .getAllByRole('listitem')
    .map((item) => item.querySelector('p')?.textContent ?? '')
}

async function openDashboard(data: GameNightOverview) {
  mockFetch().mockResolvedValue(jsonResponse(data))
  const result = renderRoute(`/g/${SHARE_CODE}`)
  await screen.findByRole('heading', { level: 1, name: data.title })
  return result
}

describe('game night dashboard', () => {
  const filled = buildOverview({
    participants: [sam, alex, robin],
    // API order, which is not vote order.
    gameOptions: [makeGameOption('Azul', 1, alex), makeGameOption('Catan', 2, sam), makeGameOption('Root', 0, robin)],
  })

  it('shows results, games and players from the API, in its order', async () => {
    saveSession()
    await openDashboard(filled)

    expect(screen.getByText(SHARE_CODE)).toBeInTheDocument()
    expect(region('Results').getByText('Leading')).toBeInTheDocument()
    expect(region('Results').getByText('Catan')).toBeInTheDocument()
    expect(region('Results').getByText('3 of 3 have voted')).toBeInTheDocument()
    expect(region('Games').getByText('3 games')).toBeInTheDocument()
    expect(gameNames()).toEqual(['Azul', 'Catan', 'Root'])
    expect(region('Games').getByText('Added by Alex')).toBeInTheDocument()
    expect(region('Players').getByText('3 players')).toBeInTheDocument()
    expect(listItems('Players')).toEqual(['Sam (you)', 'Alex', 'Robin'])
  })

  it('places the seat first, then Results, Games and Players, in the DOM (the mobile order)', async () => {
    saveSession()
    await openDashboard(filled)

    const order = [
      screen.getByText(/you’re in as/i),
      screen.getByRole('region', { name: 'Results' }),
      screen.getByRole('region', { name: 'Games' }),
      screen.getByRole('region', { name: 'Players' }),
    ]
    for (let i = 1; i < order.length; i++) {
      const previous = order[i - 1]
      const current = order[i]
      if (previous === undefined || current === undefined) {
        throw new Error('missing element')
      }
      expect(previous.compareDocumentPosition(current) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  it('places the join card before the results when there is no seat', async () => {
    await openDashboard(filled)

    const joinCard = screen.getByRole('region', { name: 'Join this game night' })
    const results = screen.getByRole('region', { name: 'Results' })
    expect(joinCard.compareDocumentPosition(results) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it.each([
    ['no games', buildOverview({ participants: [sam] }), 'No games on the table yet.'],
    ['no votes', buildOverview({ participants: [sam], gameOptions: [makeGameOption('Catan', 0, sam)] }), 'No votes yet.'],
    [
      'a leader',
      buildOverview({ participants: [sam, alex], gameOptions: [makeGameOption('Catan', 2, sam), makeGameOption('Azul', 0, sam)] }),
      'Leading',
    ],
    [
      'a tie',
      buildOverview({
        participants: [sam, alex, robin],
        gameOptions: [makeGameOption('Catan', 1, sam), makeGameOption('Azul', 1, alex), makeGameOption('Root', 0, robin)],
      }),
      'Tied for the lead',
    ],
  ])('shows the results for %s', async (_case, data, text) => {
    await openDashboard(data)

    expect(region('Results').getByText(text)).toBeInTheDocument()
  })

  it('labels every tied game in the Games list, in API order', async () => {
    await openDashboard(
      buildOverview({
        participants: [sam, alex, robin],
        gameOptions: [makeGameOption('Catan', 1, sam), makeGameOption('Azul', 0, alex), makeGameOption('Root', 1, robin)],
      }),
    )

    expect(within(region('Results').getByRole('list')).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Catan',
      'Root',
    ])
    expect(region('Games').getAllByText('Tied')).toHaveLength(2)
    expect(region('Results').getByText('1 vote each')).toBeInTheDocument()
  })

  it('marks "(you)" by the saved participant id, not the display name', async () => {
    // The saved name is Sam, but the saved id belongs to Alex: the id decides.
    saveSession('Sam', alex.id)
    await openDashboard(filled)

    expect(listItems('Players')).toEqual(['Sam', 'Alex (you)', 'Robin'])
  })

  it('marks nobody without a saved session', async () => {
    await openDashboard(filled)

    expect(region('Players').queryByText(/\(you\)/)).not.toBeInTheDocument()
    expect(listItems('Players')).toEqual(['Sam', 'Alex', 'Robin'])
  })

  it('keeps the token out of the page and its requests with a full dashboard', async () => {
    saveSession()
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValue(jsonResponse(filled))

    renderRoute(`/g/${SHARE_CODE}`)

    expect(await screen.findByRole('region', { name: 'Players' })).toBeInTheDocument()
    expect(document.body.innerHTML).not.toContain(TOKEN)
    expect(new Headers(onlyCall(fetchMock).init.headers).has(PARTICIPANT_TOKEN_HEADER)).toBe(false)
  })

  it.each([
    ['loading', () => new Promise<Response>(() => undefined), 'Loading game night…'],
    ['not found', () => Promise.resolve(problemResponse(404, { code: 'GAME_NIGHT_NOT_FOUND' })), 'No game night with that code'],
    ['a server error', () => Promise.resolve(problemResponse(500, { code: 'INTERNAL_ERROR' })), 'We couldn’t load this game night'],
  ])('shows no dashboard while %s', async (_case, respond, text) => {
    mockFetch().mockImplementation(respond)

    renderRoute(`/g/${SHARE_CODE}`)

    expect(await screen.findByText(text)).toBeInTheDocument()
    for (const name of ['Results', 'Games', 'Players']) {
      expect(screen.queryByRole('region', { name })).not.toBeInTheDocument()
    }
  })

  it('shows no dashboard for an invalid share code', async () => {
    mockFetch()

    renderRoute('/g/not-a-code')

    expect(await screen.findByRole('heading', { name: 'That link doesn’t look right' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Results' })).not.toBeInTheDocument()
  })
})

// ----- Adding games -----

describe('invite link', () => {
  const INVITE_URL = `${window.location.origin}/g/${SHARE_CODE}`

  afterEach(() => {
    // jsdom has no Clipboard API; remove the mock installed by a test.
    Reflect.deleteProperty(navigator, 'clipboard')
  })

  function inviteField(): HTMLInputElement {
    return screen.getByLabelText('Invite link')
  }

  it('shows the full invite link in the share card, before your seat', async () => {
    saveSession()
    await openDashboard(buildOverview({ participants: [sam] }))

    expect(inviteField()).toHaveValue(INVITE_URL)
    expect(screen.getByRole('button', { name: 'Copy invite link' })).toBeInTheDocument()
    const seatText = screen.getByText(/you’re in as/i)
    expect(inviteField().compareDocumentPosition(seatText) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('shows the invite link to a visitor who has not joined, before the join card', async () => {
    await openDashboard(buildOverview({ participants: [sam] }))

    expect(inviteField()).toHaveValue(INVITE_URL)
    const joinCard = screen.getByRole('region', { name: 'Join this game night' })
    expect(inviteField().compareDocumentPosition(joinCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('uses the canonical share code when the page was opened with a lower-case one', async () => {
    mockFetch().mockResolvedValue(jsonResponse(buildOverview({ participants: [sam] })))
    renderRoute(`/g/${SHARE_CODE.toLowerCase()}`)
    await screen.findByRole('heading', { level: 1, name: 'Friday Night' })

    expect(inviteField()).toHaveValue(INVITE_URL)
  })

  it('copies a link with no token or session value in it, and announces "Copied"', async () => {
    saveSession()
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await openDashboard(buildOverview({ participants: [sam] }))

    fireEvent.click(screen.getByRole('button', { name: 'Copy invite link' }))

    expect(await screen.findByText('Copied')).toHaveAttribute('role', 'status')
    expect(writeText).toHaveBeenCalledExactlyOnceWith(INVITE_URL)
    for (const value of [TOKEN, SAVED_PARTICIPANT_ID, 'Sam']) {
      expect(INVITE_URL).not.toContain(value)
      expect(inviteField().value).not.toContain(value)
    }
    expect(document.body.innerHTML).not.toContain(TOKEN)
  })
})

describe('adding games', () => {
  const GAMES_URL = `/api/game-nights/${SHARE_CODE}/games`
  const OVERVIEW_URL = `/api/game-nights/${SHARE_CODE}`
  const JOIN_URL = `${OVERVIEW_URL}/participants`
  const NEW_TOKEN = 'rejoined-secret-token-91c0d4e2-do-not-render'
  const JOIN_HELPER = 'Join this game night to add games and vote.'
  const SEAT_LOST = 'Your seat on this device is no longer valid. Join again to add games and vote.'
  const NOT_JOINED = 'You haven’t joined this game night yet.'

  // Catan leads with the only vote, so the results are easy to check for changes.
  const catan = makeGameOption('Catan', 1, sam)
  const azul = makeGameOption('Azul', 0, alex)
  const root = makeGameOption('Root', 0, sam)
  const base = buildOverview({ participants: [sam, alex], gameOptions: [azul, catan] })

  type Respond = () => Promise<Response>

  /** A response that arrives only when `release` is called. */
  function held() {
    let resolve: (response: Response) => void = () => undefined
    const pending = new Promise<Response>((r) => {
      resolve = r
    })
    return { respond: () => pending, release: (response: Response) => { resolve(response) } }
  }

  function overviewOf(data: GameNightOverview): Respond {
    return () => Promise.resolve(jsonResponse(data))
  }

  /**
   * Routes the page's requests. GETs of the overview are answered from `overviews` in order (the
   * last one repeats); the add-game and join POSTs and the vote PUT by their own responders;
   * anything else fails.
   */
  function mockApi(script: { overviews: readonly Respond[]; addGame?: Respond; join?: Respond; vote?: Respond }) {
    const fetchMock = mockFetch()
    let gets = 0
    fetchMock.mockImplementation((input, init) => {
      if (init?.method === 'GET' && input === OVERVIEW_URL) {
        const respond = script.overviews[Math.min(gets, script.overviews.length - 1)]
        gets++
        if (respond !== undefined) return respond()
      }
      if (init?.method === 'POST' && input === GAMES_URL && script.addGame !== undefined) {
        return script.addGame()
      }
      if (init?.method === 'POST' && input === JOIN_URL && script.join !== undefined) {
        return script.join()
      }
      if (init?.method === 'PUT' && input === `${OVERVIEW_URL}/votes` && script.vote !== undefined) {
        return script.vote()
      }
      return Promise.reject(
        new Error(`Unexpected request: ${String(init?.method)} ${typeof input === 'string' ? input : 'non-string URL'}`),
      )
    })
    return fetchMock
  }

  function callsTo(fetchMock: ReturnType<typeof mockFetch>, method: string, url: string) {
    return fetchMock.mock.calls.filter(([input, init]) => init?.method === method && input === url)
  }

  async function openPage() {
    const result = renderRoute(`/g/${SHARE_CODE}`)
    await screen.findByRole('heading', { level: 1, name: 'Friday Night' })
    return result
  }

  function addGameInput(): HTMLInputElement {
    return region('Games').getByLabelText('Add a game')
  }

  function submitGame(name: string) {
    fireEvent.change(addGameInput(), { target: { value: name } })
    fireEvent.click(region('Games').getByRole('button', { name: 'Add game' }))
  }

  function follows(first: Element, second: Element): boolean {
    return (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
  }

  function rowFor(name: string) {
    const item = within(region('Games').getByRole('list'))
      .getAllByRole('listitem')
      .find((row) => row.querySelector('p')?.textContent === name)
    if (item === undefined) {
      throw new Error(`No row for ${name}`)
    }
    return within(item)
  }

  /** The page after the seat is lost: the form is gone and the join card is back, with the notice. */
  async function expectSeatLost() {
    const joinCard = await screen.findByRole('region', { name: 'Join this game night' })
    expect(within(joinCard).getByRole('alert')).toHaveTextContent(SEAT_LOST)
    expect(screen.queryByLabelText('Add a game')).not.toBeInTheDocument()
    expect(region('Games').getByText(JOIN_HELPER)).toBeInTheDocument()
    expect(screen.getByText(NOT_JOINED)).toBeInTheDocument()
    expect(region('Players').queryByText(/\(you\)/)).not.toBeInTheDocument()
    expect(participantSessions.loadSession(SHARE_CODE)).toBeNull()
    expect(document.body.innerHTML).not.toContain(TOKEN)
  }

  describe('the Games card footer', () => {
    it('holds the add-game form, after the list, when you have a seat', async () => {
      saveSession()
      mockApi({ overviews: [overviewOf(base)] })
      await openPage()

      expect(follows(region('Games').getByRole('list'), addGameInput())).toBe(true)
      expect(region('Games').getByRole('button', { name: 'Add game' })).toBeEnabled()
      expect(screen.queryByText(JOIN_HELPER)).not.toBeInTheDocument()
    })

    it('says to join first, after the empty state, when you have no seat', async () => {
      mockApi({ overviews: [overviewOf(buildOverview({ participants: [sam] }))] })
      await openPage()

      const emptyState = region('Games').getByText('Games added to this game night will show up here.')
      const helper = region('Games').getByText(JOIN_HELPER)
      expect(follows(emptyState, helper)).toBe(true)
      expect(screen.queryByLabelText('Add a game')).not.toBeInTheDocument()
    })

    it('keeps the not-saved notice and shows the form for a memory-only seat', async () => {
      saveMemoryOnlySession()
      mockApi({ overviews: [overviewOf(base)] })

      renderRoute({ pathname: `/g/${SHARE_CODE}`, state: { sessionNotSaved: true } })

      expect(await screen.findByText(NOT_SAVED_NOTICE)).toBeInTheDocument()
      expect(addGameInput()).toBeInTheDocument()
    })
  })

  describe('a successful addition', () => {
    it('shows the new game at once, before the refetch arrives, then refetches', async () => {
      saveSession()
      const refetch = held()
      const fetchMock = mockApi({
        overviews: [overviewOf(base), refetch.respond],
        addGame: () => Promise.resolve(jsonResponse(root, { status: 201 })),
      })
      await openPage()

      submitGame('Root')

      await waitFor(() => {
        expect(gameNames()).toEqual(['Azul', 'Catan', 'Root'])
      })
      expect(region('Games').getByText('3 games')).toBeInTheDocument()
      expect(rowFor('Root').getByText('Added by Sam')).toBeInTheDocument()
      expect(rowFor('Root').getByText('0 votes')).toBeInTheDocument()
      // The refetch has been sent but has not answered: the new row came from the cache update.
      expect(callsTo(fetchMock, 'GET', OVERVIEW_URL)).toHaveLength(2)
    })

    it('adds nothing before the server answers', async () => {
      saveSession()
      const post = held()
      mockApi({
        overviews: [overviewOf(base), overviewOf(buildOverview({ participants: [sam, alex], gameOptions: [azul, catan, root] }))],
        addGame: post.respond,
      })
      await openPage()

      submitGame('Root')

      expect(await region('Games').findByRole('button', { name: 'Adding…' })).toBeDisabled()
      expect(gameNames()).toEqual(['Azul', 'Catan'])
      expect(region('Games').getByText('2 games')).toBeInTheDocument()

      post.release(jsonResponse(root, { status: 201 }))
      await waitFor(() => {
        expect(gameNames()).toEqual(['Azul', 'Catan', 'Root'])
      })
    })

    it('leaves totals and leaders unchanged when it appends the game', async () => {
      saveSession()
      const refetch = held()
      mockApi({
        overviews: [overviewOf(base), refetch.respond],
        addGame: () => Promise.resolve(jsonResponse(root, { status: 201 })),
      })
      await openPage()
      expect(region('Results').getByText('Leading')).toBeInTheDocument()
      expect(region('Results').getByText('1 of 2 have voted')).toBeInTheDocument()

      submitGame('Root')

      await waitFor(() => {
        expect(gameNames()).toEqual(['Azul', 'Catan', 'Root'])
      })
      expect(region('Results').getByText('Leading')).toBeInTheDocument()
      expect(region('Results').getByText('Catan')).toBeInTheDocument()
      expect(region('Results').getByText('1 of 2 have voted')).toBeInTheDocument()
      expect(rowFor('Catan').getByText('Leading')).toBeInTheDocument()
      expect(rowFor('Root').queryByText('Leading')).not.toBeInTheDocument()
    })

    it("lets the refetch replace the appended game with the server's list", async () => {
      saveSession()
      const refetch = held()
      const brass = makeGameOption('Brass', 0, alex)
      mockApi({
        overviews: [overviewOf(base), refetch.respond],
        addGame: () => Promise.resolve(jsonResponse(root, { status: 201 })),
      })
      await openPage()

      submitGame('Root')
      await waitFor(() => {
        expect(gameNames()).toEqual(['Azul', 'Catan', 'Root'])
      })
      refetch.release(jsonResponse(buildOverview({ participants: [sam, alex], gameOptions: [azul, catan, root, brass] })))

      await waitFor(() => {
        expect(gameNames()).toEqual(['Azul', 'Catan', 'Root', 'Brass'])
      })
      expect(region('Games').getByText('4 games')).toBeInTheDocument()
    })

    it('does not list a game twice when the cached overview already has its id', async () => {
      saveSession()
      const refetch = held()
      mockApi({
        overviews: [overviewOf(buildOverview({ participants: [sam, alex], gameOptions: [azul, catan, root] })), refetch.respond],
        addGame: () => Promise.resolve(jsonResponse(root, { status: 201 })),
      })
      await openPage()

      submitGame('Root')

      expect(await region('Games').findByText('Added Root.')).toBeInTheDocument()
      expect(gameNames()).toEqual(['Azul', 'Catan', 'Root'])
      expect(region('Games').getByText('3 games')).toBeInTheDocument()
    })

    it('does not list a game twice when the refreshed overview already has its id', async () => {
      saveSession()
      const fetchMock = mockApi({
        overviews: [overviewOf(base), overviewOf(buildOverview({ participants: [sam, alex], gameOptions: [azul, catan, root] }))],
        addGame: () => Promise.resolve(jsonResponse(root, { status: 201 })),
      })
      await openPage()

      submitGame('Root')

      await waitFor(() => {
        expect(callsTo(fetchMock, 'GET', OVERVIEW_URL)).toHaveLength(2)
      })
      await waitFor(() => {
        expect(gameNames()).toEqual(['Azul', 'Catan', 'Root'])
      })
      expect(region('Games').getByText('3 games')).toBeInTheDocument()
    })
  })

  describe('a duplicate name', () => {
    it('keeps the field error and refetches, so the existing game appears', async () => {
      saveSession()
      const refetch = held()
      const rootByAlex = makeGameOption('Root', 0, alex)
      const fetchMock = mockApi({
        overviews: [overviewOf(base), refetch.respond],
        addGame: () => Promise.resolve(problemResponse(409, { code: 'GAME_OPTION_NAME_TAKEN', retryable: false })),
      })
      await openPage()

      submitGame('root')

      await waitFor(() => {
        expect(addGameInput()).toHaveAccessibleDescription('That game is already on the list.')
      })
      expect(callsTo(fetchMock, 'GET', OVERVIEW_URL)).toHaveLength(2)
      // Nothing is appended from a 409.
      expect(gameNames()).toEqual(['Azul', 'Catan'])

      refetch.release(jsonResponse(buildOverview({ participants: [sam, alex], gameOptions: [azul, catan, rootByAlex] })))

      await waitFor(() => {
        expect(gameNames()).toEqual(['Azul', 'Catan', 'Root'])
      })
      expect(rowFor('Root').getByText('Added by Alex')).toBeInTheDocument()
      expect(addGameInput()).toHaveValue('root')
      expect(addGameInput()).toHaveAccessibleDescription('That game is already on the list.')
    })
  })

  describe('a lost seat', () => {
    it('drops the seat on 401: the form goes, the join card returns with the notice', async () => {
      saveSession()
      const fetchMock = mockApi({
        overviews: [overviewOf(base)],
        addGame: () =>
          Promise.resolve(problemResponse(401, { code: 'INVALID_PARTICIPANT_TOKEN', detail: 'Invalid participant token' })),
      })
      await openPage()
      expect(listItems('Players')).toEqual(['Sam (you)', 'Alex'])

      submitGame('Root')

      await expectSeatLost()
      expect(callsTo(fetchMock, 'POST', GAMES_URL)).toHaveLength(1)
      expect(gameNames()).toEqual(['Azul', 'Catan'])
    })

    it('drops the seat without a request when the session was removed meanwhile', async () => {
      saveSession()
      const fetchMock = mockApi({ overviews: [overviewOf(base)] })
      await openPage()
      // Another tab forgot this game night after the page loaded.
      participantSessions.clearSession(SHARE_CODE)

      submitGame('Root')

      await expectSeatLost()
      expect(callsTo(fetchMock, 'POST', GAMES_URL)).toHaveLength(0)
    })

    it('places the notice inside the join card, which comes before the results', async () => {
      saveSession()
      mockApi({
        overviews: [overviewOf(base)],
        addGame: () => Promise.resolve(problemResponse(401, { code: 'INVALID_PARTICIPANT_TOKEN' })),
      })
      await openPage()

      submitGame('Root')

      const joinCard = await screen.findByRole('region', { name: 'Join this game night' })
      const notice = within(joinCard).getByRole('alert')
      expect(follows(within(joinCard).getByRole('heading', { name: 'Join this game night' }), notice)).toBe(true)
      expect(follows(notice, within(joinCard).getByLabelText('Your name'))).toBe(true)
      expect(follows(joinCard, screen.getByRole('region', { name: 'Results' }))).toBe(true)
    })

    it('clears the notice and brings the form back after joining again', async () => {
      saveSession()
      mockApi({
        overviews: [overviewOf(base)],
        addGame: () => Promise.resolve(problemResponse(401, { code: 'INVALID_PARTICIPANT_TOKEN' })),
        join: () =>
          Promise.resolve(
            jsonResponse(
              { shareCode: SHARE_CODE, participantId: '44444444-4444-4444-8444-444444444444', displayName: 'Sammy', token: NEW_TOKEN },
              { status: 201 },
            ),
          ),
      })
      await openPage()
      submitGame('Root')
      const joinCard = await screen.findByRole('region', { name: 'Join this game night' })

      fireEvent.change(within(joinCard).getByLabelText('Your name'), { target: { value: 'Sammy' } })
      fireEvent.click(within(joinCard).getByRole('button', { name: 'Join game night' }))

      await waitFor(() => {
        expect(screen.getByText(/you’re in as/i)).toHaveTextContent('You’re in as Sammy')
      })
      expect(screen.queryByText(SEAT_LOST)).not.toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Join this game night' })).not.toBeInTheDocument()
      expect(addGameInput()).toHaveValue('')
      expect(screen.queryByText(JOIN_HELPER)).not.toBeInTheDocument()
      expect(document.body.innerHTML).not.toContain(NEW_TOKEN)
    })
  })

  describe('token safety', () => {
    it('sends the token only in the add-game header, and never renders it', async () => {
      saveSession()
      const fetchMock = mockApi({
        overviews: [overviewOf(base)],
        addGame: () => Promise.resolve(jsonResponse(root, { status: 201 })),
      })
      await openPage()

      submitGame('Root')
      expect(await region('Games').findByText('Added Root.')).toBeInTheDocument()
      await waitFor(() => {
        expect(callsTo(fetchMock, 'GET', OVERVIEW_URL)).toHaveLength(2)
      })

      const [post] = callsTo(fetchMock, 'POST', GAMES_URL)
      expect(new Headers(post?.[1]?.headers).get(PARTICIPANT_TOKEN_HEADER)).toBe(TOKEN)
      expect(post?.[1]?.body).toBe('{"name":"Root"}')
      for (const [input, init] of fetchMock.mock.calls) {
        expect(input).not.toContain(TOKEN)
        if (init?.method === 'GET') {
          expect(new Headers(init.headers).has(PARTICIPANT_TOKEN_HEADER)).toBe(false)
        }
      }
      expect(document.body.innerHTML).not.toContain(TOKEN)
    })
  })

  describe('voting', () => {
    const VOTES_URL = `${OVERVIEW_URL}/votes`
    const REJOINED_ID = '44444444-4444-4444-8444-444444444444'

    afterEach(() => {
      // setup.ts empties localStorage; a vote kept in memory must not leak into the next test.
      myVotes.clearVote(SHARE_CODE)
      vi.useRealTimers()
    })

    /** The overview with these vote counts for Azul and Catan (API order: Azul, Catan). */
    function counts(azulVotes: number, catanVotes: number): GameNightOverview {
      return buildOverview({
        participants: [sam, alex],
        gameOptions: [makeGameOption('Azul', azulVotes, alex), makeGameOption('Catan', catanVotes, sam)],
      })
    }

    const accepted: Respond = () => Promise.resolve(new Response(null, { status: 204 }))

    function problem(status: number, code: string): Respond {
      return () => Promise.resolve(problemResponse(status, { code, detail: 'developer detail', retryable: false }))
    }

    /** Records, as an earlier visit would have, that Sam voted for `name`. */
    function saveVoteRecord(name: string, participantId = SAVED_PARTICIPANT_ID) {
      localStorage.setItem(voteKey(SHARE_CODE), JSON.stringify({ participantId, gameOptionId: `option-${name}` }))
    }

    function voteButton(name: string) {
      return region('Games').getByRole('button', { name: `Vote for ${name}` })
    }

    function voteFor(name: string) {
      fireEvent.click(voteButton(name))
    }

    function pressed(): string[] {
      return ['Azul', 'Catan'].filter((name) => voteButton(name).getAttribute('aria-pressed') === 'true')
    }

    /** The vote status: the card's first status region (the add-game form's comes after it, in the footer). */
    function statusText(): string {
      return region('Games').getAllByRole('status')[0]?.textContent ?? ''
    }

    async function settled() {
      await waitFor(() => {
        expect(voteButton('Catan')).not.toHaveAttribute('aria-disabled')
      })
    }

    it('sends one PUT with the game id for a joined participant, then refetches the overview', async () => {
      saveSession()
      const fetchMock = mockApi({ overviews: [overviewOf(base), overviewOf(counts(0, 2))], vote: accepted })
      await openPage()

      voteFor('Catan')
      await settled()

      const puts = callsTo(fetchMock, 'PUT', VOTES_URL)
      expect(puts).toHaveLength(1)
      expect(puts[0]?.[1]?.body).toBe('{"gameOptionId":"option-Catan"}')
      expect(callsTo(fetchMock, 'GET', OVERVIEW_URL)).toHaveLength(2)
    })

    it('marks the vote and shows the server’s new counts and standings', async () => {
      saveSession()
      mockApi({ overviews: [overviewOf(base), overviewOf(counts(0, 2))], vote: accepted })
      await openPage()

      voteFor('Catan')

      await waitFor(() => {
        expect(rowFor('Catan').getByText('2 votes')).toBeInTheDocument()
      })
      await settled()
      expect(pressed()).toEqual(['Catan'])
      expect(rowFor('Catan').getByText('Your vote')).toBeInTheDocument()
      expect(rowFor('Catan').getByText('Leading')).toBeInTheDocument()
      expect(region('Results').getByText('Catan')).toBeInTheDocument()
      expect(region('Results').getByText('2 of 2 have voted')).toBeInTheDocument()
      expect(statusText()).toBe('You voted for Catan.')
      expect(JSON.parse(localStorage.getItem(voteKey(SHARE_CODE)) ?? 'null')).toEqual({
        participantId: SAVED_PARTICIPANT_ID,
        gameOptionId: 'option-Catan',
      })
    })

    it('locks the buttons until the vote and its refetch have both settled, sending one PUT', async () => {
      saveSession()
      const put = held()
      const refetch = held()
      const fetchMock = mockApi({ overviews: [overviewOf(base), refetch.respond], vote: put.respond })
      await openPage()

      voteFor('Catan')
      await waitFor(() => {
        expect(voteButton('Catan')).toHaveAttribute('aria-disabled', 'true')
      })
      expect(voteButton('Azul')).toHaveAttribute('aria-disabled', 'true')
      expect(statusText()).toBe('Saving your vote…')
      expect(rowFor('Catan').getByText('Saving…')).toBeInTheDocument()
      voteFor('Catan')
      voteFor('Azul')
      // No optimistic change while the PUT is held.
      expect(rowFor('Catan').getByText('1 vote')).toBeInTheDocument()

      put.release(new Response(null, { status: 204 }))
      await waitFor(() => {
        expect(callsTo(fetchMock, 'GET', OVERVIEW_URL)).toHaveLength(2)
      })
      // 204 received, refetch held: still locked, counts and marker unchanged.
      expect(voteButton('Azul')).toHaveAttribute('aria-disabled', 'true')
      voteFor('Azul')
      expect(rowFor('Catan').getByText('1 vote')).toBeInTheDocument()
      expect(region('Games').queryByText('Your vote')).not.toBeInTheDocument()

      refetch.release(jsonResponse(counts(0, 2)))
      await settled()
      expect(rowFor('Catan').getByText('2 votes')).toBeInTheDocument()
      expect(pressed()).toEqual(['Catan'])
      expect(callsTo(fetchMock, 'PUT', VOTES_URL)).toHaveLength(1)
    })

    it('changes the vote: the new game is marked, the old one is not, and the totals are the server’s', async () => {
      saveSession()
      saveVoteRecord('Catan')
      const fetchMock = mockApi({ overviews: [overviewOf(base), overviewOf(counts(1, 0))], vote: accepted })
      await openPage()
      expect(pressed()).toEqual(['Catan'])

      voteFor('Azul')
      await waitFor(() => {
        expect(pressed()).toEqual(['Azul'])
      })

      expect(callsTo(fetchMock, 'PUT', VOTES_URL)[0]?.[1]?.body).toBe('{"gameOptionId":"option-Azul"}')
      expect(rowFor('Azul').getByText('Your vote')).toBeInTheDocument()
      expect(rowFor('Catan').queryByText('Your vote')).not.toBeInTheDocument()
      expect(rowFor('Azul').getByText('1 vote')).toBeInTheDocument()
      expect(rowFor('Catan').getByText('0 votes')).toBeInTheDocument()
      expect(region('Results').getByText('1 of 2 have voted')).toBeInTheDocument()
      expect(JSON.parse(localStorage.getItem(voteKey(SHARE_CODE)) ?? 'null')).toMatchObject({ gameOptionId: 'option-Azul' })
    })

    it('shows a tie when the server reports one', async () => {
      saveSession()
      mockApi({ overviews: [overviewOf(base), overviewOf(counts(1, 1))], vote: accepted })
      await openPage()

      voteFor('Azul')
      await waitFor(() => {
        expect(rowFor('Azul').getByText('Tied')).toBeInTheDocument()
      })
      expect(rowFor('Catan').getByText('Tied')).toBeInTheDocument()
      expect(region('Results').getByText('Tied for the lead')).toBeInTheDocument()
    })

    it('marks the recorded vote after a reload, without sending anything', async () => {
      saveSession()
      saveVoteRecord('Catan')
      const fetchMock = mockApi({ overviews: [overviewOf(base)] })
      await openPage()

      expect(pressed()).toEqual(['Catan'])
      expect(rowFor('Catan').getByText('Your vote')).toBeInTheDocument()
      expect(statusText()).toBe('')
      expect(callsTo(fetchMock, 'PUT', VOTES_URL)).toHaveLength(0)
    })

    it('ignores a record for another participant, or for a game that is not listed', async () => {
      saveSession()
      saveVoteRecord('Catan', alex.id)
      mockApi({ overviews: [overviewOf(base)] })
      const { unmount } = await openPage()

      expect(pressed()).toEqual([])
      expect(region('Games').queryByText('Your vote')).not.toBeInTheDocument()
      unmount()

      saveVoteRecord('Brass')
      await openPage()
      expect(pressed()).toEqual([])
      expect(region('Games').queryByText('Your vote')).not.toBeInTheDocument()
    })

    it('shows no vote buttons without a seat, and says to join to vote', async () => {
      saveVoteRecord('Catan')
      const fetchMock = mockApi({ overviews: [overviewOf(base)] })
      await openPage()

      expect(region('Games').queryByRole('button', { name: /^Vote for/ })).not.toBeInTheDocument()
      expect(region('Games').queryByText('Your vote')).not.toBeInTheDocument()
      expect(region('Games').getByText(JOIN_HELPER)).toBeInTheDocument()
      expect(callsTo(fetchMock, 'PUT', VOTES_URL)).toHaveLength(0)
    })

    it('drops the seat without a request when the session was removed after the page loaded', async () => {
      saveSession()
      const fetchMock = mockApi({ overviews: [overviewOf(base)], vote: accepted })
      await openPage()
      participantSessions.clearSession(SHARE_CODE)

      voteFor('Catan')

      await expectSeatLost()
      expect(callsTo(fetchMock, 'PUT', VOTES_URL)).toHaveLength(0)
      expect(region('Games').queryByRole('button', { name: /^Vote for/ })).not.toBeInTheDocument()
    })

    it('drops the seat on 401, like adding a game does', async () => {
      saveSession()
      const fetchMock = mockApi({ overviews: [overviewOf(base)], vote: problem(401, 'INVALID_PARTICIPANT_TOKEN') })
      await openPage()

      voteFor('Catan')

      await expectSeatLost()
      expect(callsTo(fetchMock, 'PUT', VOTES_URL)).toHaveLength(1)
      expect(region('Games').queryByRole('button', { name: /^Vote for/ })).not.toBeInTheDocument()
      expect(region('Games').queryByRole('alert')).not.toBeInTheDocument()
      expect(localStorage.getItem(voteKey(SHARE_CODE))).toBeNull()
    })

    it('shows nothing of the previous seat’s vote after joining again', async () => {
      saveSession()
      saveVoteRecord('Catan')
      mockApi({
        overviews: [overviewOf(base)],
        vote: problem(401, 'INVALID_PARTICIPANT_TOKEN'),
        join: () =>
          Promise.resolve(
            jsonResponse(
              { shareCode: SHARE_CODE, participantId: REJOINED_ID, displayName: 'Sammy', token: NEW_TOKEN },
              { status: 201 },
            ),
          ),
      })
      await openPage()
      expect(pressed()).toEqual(['Catan'])

      voteFor('Azul')
      const joinCard = await screen.findByRole('region', { name: 'Join this game night' })
      fireEvent.change(within(joinCard).getByLabelText('Your name'), { target: { value: 'Sammy' } })
      fireEvent.click(within(joinCard).getByRole('button', { name: 'Join game night' }))

      await waitFor(() => {
        expect(voteButton('Catan')).toBeInTheDocument()
      })
      expect(pressed()).toEqual([])
      expect(region('Games').queryByText('Your vote')).not.toBeInTheDocument()
      expect(region('Games').queryByRole('alert')).not.toBeInTheDocument()
      expect(statusText()).toBe('')
      expect(document.body.innerHTML).not.toContain(NEW_TOKEN)
    })

    it('handles GAME_OPTION_NOT_FOUND: an alert, a refetch, and nothing recorded', async () => {
      saveSession()
      const fetchMock = mockApi({ overviews: [overviewOf(base)], vote: problem(404, 'GAME_OPTION_NOT_FOUND') })
      await openPage()

      voteFor('Catan')

      expect(await region('Games').findByRole('alert')).toHaveTextContent('That game isn’t on this list any more.')
      await waitFor(() => {
        expect(callsTo(fetchMock, 'GET', OVERVIEW_URL)).toHaveLength(2)
      })
      expect(pressed()).toEqual([])
      expect(localStorage.getItem(voteKey(SHARE_CODE))).toBeNull()
      expect(voteButton('Catan')).not.toHaveAttribute('aria-disabled')
    })

    it('handles VOTE_CONFLICT: an alert, no retry, and the previous vote still marked', async () => {
      saveSession()
      saveVoteRecord('Catan')
      const fetchMock = mockApi({ overviews: [overviewOf(base)], vote: problem(409, 'VOTE_CONFLICT') })
      await openPage()

      voteFor('Azul')

      expect(await region('Games').findByRole('alert')).toHaveTextContent('Your vote didn’t go through. Try again.')
      expect(callsTo(fetchMock, 'PUT', VOTES_URL)).toHaveLength(1)
      expect(pressed()).toEqual(['Catan'])
      expect(statusText()).toBe('')
    })

    it('shows a network failure and unlocks the buttons, so the vote can be tried again', async () => {
      saveSession()
      let attempts = 0
      const fetchMock = mockApi({
        overviews: [overviewOf(base), overviewOf(counts(0, 2))],
        vote: () => {
          attempts++
          return attempts === 1 ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve(new Response(null, { status: 204 }))
        },
      })
      await openPage()

      voteFor('Catan')
      expect(await region('Games').findByRole('alert')).toHaveTextContent(
        'We couldn’t reach the server. Check your connection and try again.',
      )
      expect(voteButton('Catan')).not.toHaveAttribute('aria-disabled')
      expect(pressed()).toEqual([])

      voteFor('Catan')
      await waitFor(() => {
        expect(pressed()).toEqual(['Catan'])
      })
      expect(region('Games').queryByRole('alert')).not.toBeInTheDocument()
      expect(callsTo(fetchMock, 'PUT', VOTES_URL)).toHaveLength(2)
    })

    it('keeps a confirmed vote when the refetch after it fails, shows the last counts, and computes none', async () => {
      // Intervals are fake so the next poll can be triggered without waiting 5 real seconds.
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
      saveSession()
      mockApi({
        overviews: [overviewOf(base), problem(500, 'INTERNAL_ERROR'), overviewOf(counts(0, 2))],
        vote: accepted,
      })
      await openPage()

      voteFor('Catan')

      // The refetch after the 204 fails: the dashboard stays, with the last loaded counts.
      expect(await screen.findByText('Reconnecting…')).toBeInTheDocument()
      await waitFor(() => {
        expect(pressed()).toEqual(['Catan'])
      })
      expect(rowFor('Catan').getByText('1 vote')).toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: 'We couldn’t load this game night' })).not.toBeInTheDocument()
      expect(JSON.parse(localStorage.getItem(voteKey(SHARE_CODE)) ?? 'null')).toEqual({
        participantId: SAVED_PARTICIPANT_ID,
        gameOptionId: 'option-Catan',
      })

      // The next poll succeeds: the server's counts, and the notice is gone.
      await vi.advanceTimersByTimeAsync(5_000)
      expect(await rowFor('Catan').findByText('2 votes')).toBeInTheDocument()
      await waitFor(() => {
        expect(screen.queryByText('Reconnecting…')).not.toBeInTheDocument()
      })
      expect(pressed()).toEqual(['Catan'])
    })

    it('shows a failed vote or game as that form’s own error, never as "Reconnecting…"', async () => {
      saveSession()
      mockApi({
        overviews: [overviewOf(base)],
        vote: problem(409, 'VOTE_CONFLICT'),
        addGame: problem(500, 'INTERNAL_ERROR'),
      })
      await openPage()

      voteFor('Catan')
      expect(await region('Games').findByText('Your vote didn’t go through. Try again.')).toHaveAttribute('role', 'alert')
      submitGame('Root')
      expect(
        await region('Games').findByText('Something went wrong on our side. Please try again in a moment.'),
      ).toHaveAttribute('role', 'alert')

      expect(screen.queryByText('Reconnecting…')).not.toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: 'We couldn’t load this game night' })).not.toBeInTheDocument()
      expect(gameNames()).toEqual(['Azul', 'Catan'])
    })

    it('sends the token only in the vote header, and keeps it out of URLs, the page and the vote record', async () => {
      saveSession()
      const fetchMock = mockApi({ overviews: [overviewOf(base), overviewOf(counts(0, 2))], vote: accepted })
      await openPage()

      voteFor('Catan')
      await waitFor(() => {
        expect(pressed()).toEqual(['Catan'])
      })

      const [put] = callsTo(fetchMock, 'PUT', VOTES_URL)
      expect(new Headers(put?.[1]?.headers).get(PARTICIPANT_TOKEN_HEADER)).toBe(TOKEN)
      expect(put?.[1]?.body).toBe('{"gameOptionId":"option-Catan"}')
      for (const [input, init] of fetchMock.mock.calls) {
        expect(input).not.toContain(TOKEN)
        if (init?.method === 'GET') {
          expect(new Headers(init.headers).has(PARTICIPANT_TOKEN_HEADER)).toBe(false)
        }
      }
      expect(document.body.innerHTML).not.toContain(TOKEN)
      expect(localStorage.getItem(voteKey(SHARE_CODE))).not.toContain(TOKEN)
    })

    it('works alongside adding games, and for a memory-only seat with its notice', async () => {
      saveMemoryOnlySession()
      const withRoot = buildOverview({
        participants: [sam, alex],
        gameOptions: [makeGameOption('Azul', 0, alex), makeGameOption('Catan', 2, sam), root],
      })
      const fetchMock = mockApi({
        overviews: [overviewOf(base), overviewOf(counts(0, 2)), overviewOf(withRoot)],
        vote: accepted,
        addGame: () => Promise.resolve(jsonResponse(root, { status: 201 })),
      })
      renderRoute({ pathname: `/g/${SHARE_CODE}`, state: { sessionNotSaved: true } })
      expect(await screen.findByText(NOT_SAVED_NOTICE)).toBeInTheDocument()

      voteFor('Catan')
      await waitFor(() => {
        expect(pressed()).toEqual(['Catan'])
      })
      submitGame('Root')

      expect(await region('Games').findByText('Added Root.')).toBeInTheDocument()
      expect(screen.getByText(NOT_SAVED_NOTICE)).toBeInTheDocument()
      expect(pressed()).toEqual(['Catan'])
      expect(region('Games').getByRole('button', { name: 'Vote for Root' })).toHaveAttribute('aria-pressed', 'false')
      expect(callsTo(fetchMock, 'PUT', VOTES_URL)).toHaveLength(1)
      expect(callsTo(fetchMock, 'POST', GAMES_URL)).toHaveLength(1)
    })
  })

  describe('polling', () => {
    const VOTES_URL = `${OVERVIEW_URL}/votes`
    const NO_SUCH_NIGHT = 'No game night with that code'
    const LOAD_FAILED = 'We couldn’t load this game night'

    afterEach(() => {
      vi.useRealTimers()
      myVotes.clearVote(SHARE_CODE)
    })

    /**
     * Fakes only setInterval (TanStack's refetchInterval) and Date (staleness). setTimeout stays real,
     * so React, TanStack's scheduling and Testing Library's timeouts are unaffected. Nothing moves the
     * fake clock except `nextPoll`/`advance`, so each poll comes exactly 5 seconds after the last
     * refresh settled (TanStack re-arms the interval on every query update).
     */
    function fakeIntervals() {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    }

    /** Waits in real time, without moving the fake clock, until `check` passes. */
    async function until(check: () => void) {
      for (let attempt = 0; ; attempt++) {
        try {
          check()
          return
        } catch (error) {
          if (attempt >= 400) throw error
        }
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
    }

    /** Lets in-flight requests and renders finish, in real time. */
    async function quiet() {
      await new Promise((resolve) => setTimeout(resolve, 30))
    }

    function gets(fetchMock: ReturnType<typeof mockFetch>) {
      return callsTo(fetchMock, 'GET', OVERVIEW_URL).length
    }

    async function advance(ms: number) {
      await vi.advanceTimersByTimeAsync(ms)
    }

    /** Moves the clock 5 seconds and waits for the one poll it should send to settle. */
    async function nextPoll(fetchMock: ReturnType<typeof mockFetch>) {
      const before = gets(fetchMock)
      await advance(5_000)
      await until(() => {
        expect(gets(fetchMock)).toBe(before + 1)
      })
      await quiet()
    }

    function night(participants: readonly Participant[], games: [string, number][]) {
      return buildOverview({
        participants,
        gameOptions: games.map(([name, votes]) => makeGameOption(name, votes, name === 'Azul' ? alex : sam)),
      })
    }

    function pressed(): string[] {
      return gameNames().filter(
        (name) => region('Games').getByRole('button', { name: `Vote for ${name}` }).getAttribute('aria-pressed') === 'true',
      )
    }

    it('shows other people’s votes without any action: counts, leaders, ties, results and voted totals', async () => {
      fakeIntervals()
      saveSession()
      const players = [sam, alex, robin]
      const fetchMock = mockApi({
        overviews: [
          overviewOf(night(players, [['Azul', 0], ['Catan', 1]])),
          overviewOf(night(players, [['Azul', 1], ['Catan', 1]])),
          overviewOf(night(players, [['Azul', 2], ['Catan', 1]])),
        ],
      })
      await openPage()
      expect(rowFor('Catan').getByText('Leading')).toBeInTheDocument()
      expect(region('Results').getByText('1 of 3 have voted')).toBeInTheDocument()

      await nextPoll(fetchMock)
      expect(await region('Results').findByText('Tied for the lead')).toBeInTheDocument()
      expect(rowFor('Azul').getByText('Tied')).toBeInTheDocument()
      expect(rowFor('Catan').getByText('Tied')).toBeInTheDocument()
      expect(rowFor('Azul').getByText('1 vote')).toBeInTheDocument()
      expect(region('Results').getByText('2 of 3 have voted')).toBeInTheDocument()

      await nextPoll(fetchMock)
      expect(await region('Results').findByText('3 of 3 have voted')).toBeInTheDocument()
      expect(rowFor('Azul').getByText('Leading')).toBeInTheDocument()
      expect(rowFor('Azul').getByText('2 votes')).toBeInTheDocument()
      expect(rowFor('Catan').queryByText(/leading|tied/i)).not.toBeInTheDocument()
      expect(region('Results').getByText('Azul')).toBeInTheDocument()
    })

    it('shows new players and games without any action', async () => {
      fakeIntervals()
      saveSession()
      const fetchMock = mockApi({
        overviews: [
          overviewOf(night([sam, alex], [['Azul', 0], ['Catan', 1]])),
          overviewOf(night([sam, alex, robin], [['Azul', 0], ['Catan', 1], ['Root', 0]])),
        ],
      })
      await openPage()
      expect(listItems('Players')).toEqual(['Sam (you)', 'Alex'])

      await nextPoll(fetchMock)

      await waitFor(() => {
        expect(listItems('Players')).toEqual(['Sam (you)', 'Alex', 'Robin'])
      })
      expect(gameNames()).toEqual(['Azul', 'Catan', 'Root'])
      expect(region('Games').getByText('3 games')).toBeInTheDocument()
      expect(region('Games').getByRole('button', { name: 'Vote for Root' })).toHaveAttribute('aria-pressed', 'false')
    })

    it('keeps the local "Your vote" marker through polls, and never adds one for votes cast elsewhere', async () => {
      fakeIntervals()
      saveSession()
      localStorage.setItem(voteKey(SHARE_CODE), JSON.stringify({ participantId: SAVED_PARTICIPANT_ID, gameOptionId: 'option-Catan' }))
      const fetchMock = mockApi({
        overviews: [
          overviewOf(night([sam, alex, robin], [['Azul', 0], ['Catan', 1]])),
          overviewOf(night([sam, alex, robin], [['Azul', 2], ['Catan', 1]])),
        ],
      })
      await openPage()
      expect(pressed()).toEqual(['Catan'])

      await nextPoll(fetchMock)

      expect(await rowFor('Azul').findByText('2 votes')).toBeInTheDocument()
      expect(pressed()).toEqual(['Catan'])
      expect(rowFor('Catan').getByText('Your vote')).toBeInTheDocument()
      expect(rowFor('Azul').queryByText('Your vote')).not.toBeInTheDocument()
      expect(region('Games').getAllByText('Your vote')).toHaveLength(1)
    })

    it('adds no marker when the only change is someone else’s vote and this seat has not voted', async () => {
      fakeIntervals()
      saveSession()
      const fetchMock = mockApi({
        overviews: [
          overviewOf(night([sam, alex], [['Azul', 0], ['Catan', 0]])),
          overviewOf(night([sam, alex], [['Azul', 0], ['Catan', 1]])),
        ],
      })
      await openPage()

      await nextPoll(fetchMock)

      expect(await rowFor('Catan').findByText('1 vote')).toBeInTheDocument()
      expect(pressed()).toEqual([])
      expect(region('Games').queryByText('Your vote')).not.toBeInTheDocument()
    })

    it('sends exactly one GET per 5-second interval (a single polling loop)', async () => {
      fakeIntervals()
      saveSession()
      const fetchMock = mockApi({ overviews: [overviewOf(base)] })
      await openPage()
      await quiet()
      expect(gets(fetchMock)).toBe(1)

      await advance(4_999)
      await quiet()
      expect(gets(fetchMock)).toBe(1)

      await advance(1)
      await until(() => {
        expect(gets(fetchMock)).toBe(2)
      })
      await quiet()

      for (const expected of [3, 4, 5]) {
        await nextPoll(fetchMock)
        expect(gets(fetchMock)).toBe(expected)
      }
      expect(fetchMock).toHaveBeenCalledTimes(5)
    })

    it('does not unlock the buttons or move the marker when a poll lands during a held vote', async () => {
      fakeIntervals()
      saveSession()
      const put = held()
      const afterVote = night([sam, alex], [['Azul', 0], ['Catan', 2]])
      const fetchMock = mockApi({ overviews: [overviewOf(base), overviewOf(afterVote)], vote: put.respond })
      await openPage()

      fireEvent.click(region('Games').getByRole('button', { name: 'Vote for Catan' }))
      await waitFor(() => {
        expect(region('Games').getByRole('button', { name: 'Vote for Catan' })).toHaveAttribute('aria-disabled', 'true')
      })

      // A poll arrives while the PUT is still held: the server's counts show, nothing else changes.
      await nextPoll(fetchMock)
      expect(await rowFor('Catan').findByText('2 votes')).toBeInTheDocument()
      for (const name of ['Azul', 'Catan']) {
        expect(region('Games').getByRole('button', { name: `Vote for ${name}` })).toHaveAttribute('aria-disabled', 'true')
      }
      expect(pressed()).toEqual([])
      expect(region('Games').queryByText('Your vote')).not.toBeInTheDocument()
      expect(region('Games').getAllByRole('status')[0]).toHaveTextContent('Saving your vote…')

      put.release(new Response(null, { status: 204 }))
      await waitFor(() => {
        expect(pressed()).toEqual(['Catan'])
      })
      expect(region('Games').getByRole('button', { name: 'Vote for Catan' })).not.toHaveAttribute('aria-disabled')
      expect(callsTo(fetchMock, 'PUT', VOTES_URL)).toHaveLength(1)
      // Initial load, the poll, and the vote's own refetch.
      expect(gets(fetchMock)).toBe(3)
    })

    it('sends nothing while the tab is hidden, and refreshes once when it is shown again', async () => {
      fakeIntervals()
      saveSession()
      const fetchMock = mockApi({
        overviews: [overviewOf(base), overviewOf(night([sam, alex], [['Azul', 1], ['Catan', 1]]))],
      })
      await openPage()
      await quiet()

      const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
      for (let tick = 0; tick < 3; tick++) {
        await advance(5_000)
        await quiet()
      }
      expect(gets(fetchMock)).toBe(1)

      hidden.mockRestore()
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))

      expect(await rowFor('Azul').findByText('Tied')).toBeInTheDocument()
      await quiet()
      expect(gets(fetchMock)).toBe(2)
    })

    it('stops polling once the server says the game night does not exist', async () => {
      fakeIntervals()
      saveSession()
      const fetchMock = mockApi({
        overviews: [
          overviewOf(base),
          () => Promise.resolve(problemResponse(404, { code: 'GAME_NIGHT_NOT_FOUND', retryable: false })),
        ],
      })
      await openPage()

      await nextPoll(fetchMock)
      expect(await screen.findByRole('heading', { name: NO_SUCH_NIGHT })).toBeInTheDocument()

      for (let tick = 0; tick < 3; tick++) {
        await advance(5_000)
        await quiet()
      }
      expect(gets(fetchMock)).toBe(2)
    })

    describe('when a poll fails after the overview has loaded', () => {
      const RECONNECTING = 'Reconnecting…'
      const failure: Respond = () => Promise.resolve(problemResponse(500, { code: 'INTERNAL_ERROR', retryable: false }))

      afterEach(() => {
        Reflect.deleteProperty(navigator, 'clipboard')
      })

      /** The status region under the title that announces reconnecting. */
      function reconnectStatus(): HTMLElement {
        const status = screen.getByRole('heading', { level: 1 }).nextElementSibling
        if (!(status instanceof HTMLElement)) throw new Error('No status region after the title')
        return status
      }

      /** Advances to the next poll and waits, on the request count only, until it has been sent. */
      async function pollOnce(fetchMock: ReturnType<typeof mockFetch>) {
        const before = gets(fetchMock)
        await advance(5_000)
        await until(() => {
          expect(gets(fetchMock)).toBe(before + 1)
        })
      }

      it('keeps the whole dashboard, says "Reconnecting…", and recovers on the next successful poll', async () => {
        fakeIntervals()
        saveSession()
        localStorage.setItem(voteKey(SHARE_CODE), JSON.stringify({ participantId: SAVED_PARTICIPANT_ID, gameOptionId: 'option-Catan' }))
        const fetchMock = mockApi({
          overviews: [overviewOf(base), failure, overviewOf(night([sam, alex, robin], [['Azul', 1], ['Catan', 1]]))],
        })
        await openPage()
        expect(reconnectStatus()).toHaveAttribute('role', 'status')
        expect(reconnectStatus()).toHaveTextContent('')

        await pollOnce(fetchMock)

        // Announced in the status region that was already mounted.
        await waitFor(() => {
          expect(reconnectStatus()).toHaveTextContent(RECONNECTING)
        })
        // Everything from the last overview is still there.
        expect(screen.getByRole('heading', { level: 1, name: 'Friday Night' })).toBeInTheDocument()
        expect(gameNames()).toEqual(['Azul', 'Catan'])
        expect(rowFor('Catan').getByText('1 vote')).toBeInTheDocument()
        expect(rowFor('Catan').getByText('Leading')).toBeInTheDocument()
        expect(rowFor('Catan').getByText('Your vote')).toBeInTheDocument()
        expect(region('Games').getByRole('button', { name: 'Vote for Catan' })).toHaveAttribute('aria-pressed', 'true')
        expect(region('Results').getByText('1 of 2 have voted')).toBeInTheDocument()
        expect(listItems('Players')).toEqual(['Sam (you)', 'Alex'])
        expect(screen.getByLabelText('Invite link')).toHaveValue(`${window.location.origin}/g/${SHARE_CODE}`)
        expect(screen.getByLabelText('Add a game')).toBeInTheDocument()
        // Not the blocking error screen.
        expect(screen.queryByRole('heading', { name: LOAD_FAILED })).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()

        await pollOnce(fetchMock)

        await waitFor(() => {
          expect(reconnectStatus()).toHaveTextContent('')
        })
        expect(rowFor('Azul').getByText('Tied')).toBeInTheDocument()
        expect(listItems('Players')).toEqual(['Sam (you)', 'Alex', 'Robin'])
        expect(region('Results').getByText('2 of 3 have voted')).toBeInTheDocument()
        expect(rowFor('Catan').getByText('Your vote')).toBeInTheDocument()
        expect(screen.queryByText(RECONNECTING)).not.toBeInTheDocument()
      })

      it('stays on the dashboard through several failed polls in a row', async () => {
        fakeIntervals()
        saveSession()
        const fetchMock = mockApi({ overviews: [overviewOf(base), failure, failure, failure, overviewOf(base)] })
        await openPage()

        for (let poll = 0; poll < 3; poll++) {
          await pollOnce(fetchMock)
          await waitFor(() => {
            expect(reconnectStatus()).toHaveTextContent(RECONNECTING)
          })
          expect(gameNames()).toEqual(['Azul', 'Catan'])
        }

        await pollOnce(fetchMock)
        await waitFor(() => {
          expect(reconnectStatus()).toHaveTextContent('')
        })
        expect(gets(fetchMock)).toBe(5)
      })

      it('keeps the invite link working while reconnecting', async () => {
        fakeIntervals()
        saveSession()
        const writeText = vi.fn(() => Promise.resolve())
        Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
        const fetchMock = mockApi({ overviews: [overviewOf(base), failure] })
        await openPage()

        await pollOnce(fetchMock)
        await waitFor(() => {
          expect(reconnectStatus()).toHaveTextContent(RECONNECTING)
        })
        fireEvent.click(screen.getByRole('button', { name: 'Copy invite link' }))

        expect(await screen.findByText('Copied')).toHaveAttribute('role', 'status')
        expect(writeText).toHaveBeenCalledExactlyOnceWith(`${window.location.origin}/g/${SHARE_CODE}`)
      })

      it('still shows the blocking error screen, without "Reconnecting…", when the first load fails', async () => {
        fakeIntervals()
        mockApi({ overviews: [failure] })

        renderRoute(`/g/${SHARE_CODE}`)

        expect(await screen.findByRole('heading', { name: LOAD_FAILED })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
        expect(screen.queryByText(RECONNECTING)).not.toBeInTheDocument()
        expect(screen.queryByRole('region', { name: 'Games' })).not.toBeInTheDocument()
      })

      it('shows the not-found screen, not "Reconnecting…", when the game night has gone (polling has stopped)', async () => {
        fakeIntervals()
        saveSession()
        const fetchMock = mockApi({
          overviews: [overviewOf(base), () => Promise.resolve(problemResponse(404, { code: 'GAME_NIGHT_NOT_FOUND', retryable: false }))],
        })
        await openPage()

        await pollOnce(fetchMock)

        expect(await screen.findByRole('heading', { name: NO_SUCH_NIGHT })).toBeInTheDocument()
        expect(screen.queryByText(RECONNECTING)).not.toBeInTheDocument()
      })
    })

    it('never sends the token with a poll, nor renders it', async () => {
      fakeIntervals()
      saveSession()
      const fetchMock = mockApi({ overviews: [overviewOf(base)] })
      await openPage()

      await nextPoll(fetchMock)
      await nextPoll(fetchMock)

      for (const [input, init] of fetchMock.mock.calls) {
        expect(input).not.toContain(TOKEN)
        expect(new Headers(init?.headers).has(PARTICIPANT_TOKEN_HEADER)).toBe(false)
      }
      expect(document.body.innerHTML).not.toContain(TOKEN)
    })
  })
})
