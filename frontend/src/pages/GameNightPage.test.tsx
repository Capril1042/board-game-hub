import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { PARTICIPANT_TOKEN_HEADER } from '../api/client'
import type { GameNightOverview } from '../api/types'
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

describe('adding games', () => {
  const GAMES_URL = `/api/game-nights/${SHARE_CODE}/games`
  const OVERVIEW_URL = `/api/game-nights/${SHARE_CODE}`
  const JOIN_URL = `${OVERVIEW_URL}/participants`
  const NEW_TOKEN = 'rejoined-secret-token-91c0d4e2-do-not-render'
  const JOIN_HELPER = 'Join this game night to add games.'
  const SEAT_LOST = 'Your seat on this device is no longer valid. Join again to add games.'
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
   * last one repeats); the add-game and join POSTs by their own responders; anything else fails.
   */
  function mockApi(script: { overviews: readonly Respond[]; addGame?: Respond; join?: Respond }) {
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
})
