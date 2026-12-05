import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'

import { PARTICIPANT_TOKEN_HEADER } from '../api/client'
import type { GameNightOverview } from '../api/types'
import { participantSessions, sessionKey } from '../session/participantSession'
import { jsonResponse, mockFetch, problemResponse } from '../test/fetchMock'
import { buildOverview, makeGameOption, makeParticipant } from '../test/overviewFixtures'
import { renderRoute } from '../test/renderRoute'

const SHARE_CODE = 'ABCDEFGHJK'
const PAGE = `/g/${SHARE_CODE}`
const OVERVIEW_URL = `/api/game-nights/${SHARE_CODE}`
const JOIN_URL = `${OVERVIEW_URL}/participants`
const TOKEN = 'link-join-secret-token-7d2e91c4-do-not-render'
const SAVED_TOKEN = 'saved-secret-token-0a6f3b58-do-not-render'

const joinedSession = {
  shareCode: SHARE_CODE,
  participantId: '33333333-3333-4333-8333-333333333333',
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

const NOT_JOINED = 'You haven’t joined this game night yet.'
const NOT_SAVED_NOTICE = /won’t survive a page reload/i
const NAME_REQUIRED = 'Enter the name your friends will see.'
const NAME_NOT_ACCEPTED = 'That name wasn’t accepted. Check it and try again.'
const NAME_TAKEN = 'Someone in this game night already uses that name. Pick another one.'
const CODE_NOT_FOUND = 'We couldn’t find a game night with that code.'
const NO_CONNECTION = 'We couldn’t reach the server. Check your connection and try again.'
const SERVER_TROUBLE = 'Something went wrong on our side. Please try again in a moment.'

afterEach(() => {
  // setup.ts empties localStorage; a session kept in memory must not leak into the next test.
  participantSessions.clearSession(SHARE_CODE)
})

/** Answers GET of the overview with `overview`, and the join POST with `joinResponse`. */
function mockApi(joinResponse: () => Promise<Response> = () => Promise.reject(new Error('No join expected'))) {
  const fetchMock = mockFetch()
  fetchMock.mockImplementation((input, init) => {
    if (init?.method === 'POST' && input === JOIN_URL) {
      return joinResponse()
    }
    if (init?.method === 'GET' && input === OVERVIEW_URL) {
      return Promise.resolve(jsonResponse(overview))
    }
    return Promise.reject(
      new Error(`Unexpected request: ${String(init?.method)} ${typeof input === 'string' ? input : 'non-string URL'}`),
    )
  })
  return fetchMock
}

function joinsWith(response: Response) {
  return () => Promise.resolve(response)
}

function callsOf(fetchMock: Mock<typeof fetch>, method: string) {
  return fetchMock.mock.calls.filter(([, init]) => init?.method === method)
}

function saveSession(displayName: string) {
  localStorage.setItem(
    sessionKey(SHARE_CODE),
    JSON.stringify({ participantId: '11111111-1111-4111-8111-111111111111', displayName, token: SAVED_TOKEN }),
  )
}

/** Makes every localStorage write fail, as when storage is full or blocked. */
function blockStorageWrites() {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Quota exceeded', 'QuotaExceededError')
  })
}

async function openPage(entry: Parameters<typeof renderRoute>[0] = PAGE) {
  const result = renderRoute(entry)
  await screen.findByRole('heading', { level: 1, name: 'Friday Night' })
  return result
}

function joinCard() {
  return within(screen.getByRole('region', { name: 'Join this game night' }))
}

function nameInput(): HTMLInputElement {
  return joinCard().getByLabelText('Your name')
}

function submitButton(): HTMLButtonElement {
  return joinCard().getByRole('button', { name: /join game night|pulling up a chair/i })
}

function submitName(displayName: string) {
  fireEvent.change(nameInput(), { target: { value: displayName } })
  fireEvent.click(submitButton())
}

/** The live region that says whether you are in this game night. */
function seatStatus() {
  return screen.getByText((_content, element) => element?.getAttribute('role') === 'status' && element.textContent.startsWith('You'))
}

async function expectJoinedAs(displayName: string) {
  await waitFor(() => {
    expect(seatStatus()).toHaveTextContent(`You’re in as ${displayName}`)
  })
  expect(screen.queryByRole('region', { name: 'Join this game night' })).not.toBeInTheDocument()
}

function expectTokenHidden(router: ReturnType<typeof renderRoute>['router'], token: string) {
  expect(document.body.innerHTML).not.toContain(token)
  expect(router.state.location.pathname).toBe(PAGE)
  expect(router.state.location.search).toBe('')
  expect(router.state.location.hash).toBe('')
  expect(JSON.stringify(router.state.location.state ?? null)).not.toContain(token)
}

describe('join this game night form', () => {
  describe('when it is shown', () => {
    it('shows a labelled join card when this browser has no seat', async () => {
      mockApi()
      await openPage()

      expect(seatStatus()).toHaveTextContent(NOT_JOINED)
      expect(joinCard().getByRole('heading', { level: 2, name: 'Join this game night' })).toBeInTheDocument()
      expect(nameInput()).toHaveAttribute('autocomplete', 'nickname')
      expect(submitButton()).toHaveTextContent('Join game night')
      expect(submitButton()).toBeEnabled()
      expect(joinCard().queryByLabelText('Share code')).not.toBeInTheDocument()
    })

    it('is not shown when a session is already saved', async () => {
      saveSession('Sam')
      mockApi()
      await openPage()

      expect(seatStatus()).toHaveTextContent('You’re in as Sam')
      expect(screen.queryByRole('region', { name: 'Join this game night' })).not.toBeInTheDocument()
    })

    it('is not shown while the game night is loading', () => {
      mockFetch().mockReturnValue(new Promise<Response>(() => undefined))
      renderRoute(PAGE)

      expect(screen.getByRole('status')).toHaveTextContent('Loading game night…')
      expect(screen.queryByRole('region', { name: 'Join this game night' })).not.toBeInTheDocument()
    })

    it.each([
      ['no game night has the code', problemResponse(404, { code: 'GAME_NIGHT_NOT_FOUND' }), 'No game night with that code'],
      ['the overview fails to load', problemResponse(500, { code: 'INTERNAL_ERROR' }), 'We couldn’t load this game night'],
    ])('is not shown when %s', async (_case, response, heading) => {
      mockFetch().mockResolvedValue(response)
      renderRoute(PAGE)

      expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Join this game night' })).not.toBeInTheDocument()
    })

    it('is not shown for an invalid share code', async () => {
      const fetchMock = mockFetch()
      renderRoute('/g/not-a-code')

      expect(await screen.findByRole('heading', { name: 'That link doesn’t look right' })).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Join this game night' })).not.toBeInTheDocument()
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })

  describe('validation', () => {
    it.each([
      ['empty', ''],
      ['blank', '   \t'],
    ])('requires a name (%s), sends nothing, and focuses the field', async (_case, name) => {
      const fetchMock = mockApi()
      await openPage()

      submitName(name)

      expect(nameInput()).toHaveAttribute('aria-invalid', 'true')
      expect(nameInput()).toHaveAccessibleDescription(NAME_REQUIRED)
      expect(nameInput()).toHaveFocus()
      expect(callsOf(fetchMock, 'POST')).toHaveLength(0)
    })

    it('rejects a name over 40 characters, counting code points', async () => {
      const fetchMock = mockApi(joinsWith(jsonResponse({ ...joinedSession, displayName: '🎲'.repeat(40) }, { status: 201 })))
      await openPage()

      submitName('🎲'.repeat(41))
      expect(nameInput()).toHaveAccessibleDescription('Keep it to 40 characters or fewer.')
      expect(callsOf(fetchMock, 'POST')).toHaveLength(0)

      // 40 emoji are 80 UTF-16 units but only 40 code points: accepted.
      submitName('🎲'.repeat(40))
      await expectJoinedAs('🎲'.repeat(40))
      expect(callsOf(fetchMock, 'POST')).toHaveLength(1)
    })

    it('clears the name error once the name is edited', async () => {
      mockApi()
      await openPage()

      submitName('')
      fireEvent.change(nameInput(), { target: { value: 'A' } })

      expect(nameInput()).not.toHaveAttribute('aria-invalid')
      expect(joinCard().queryByText(NAME_REQUIRED)).not.toBeInTheDocument()
    })
  })

  describe('joining', () => {
    it('joins the game night in the URL and shows who you are, in place', async () => {
      const fetchMock = mockApi(joinsWith(jsonResponse(joinedSession, { status: 201 })))
      const { router } = await openPage()

      submitName('  Alex  ')

      await expectJoinedAs('Alex')
      const [post] = callsOf(fetchMock, 'POST')
      expect(post?.[0]).toBe(JOIN_URL)
      expect(post?.[1]?.body).toBe(JSON.stringify({ displayName: 'Alex' }))
      expect(new Headers(post?.[1]?.headers).has(PARTICIPANT_TOKEN_HEADER)).toBe(false)

      // Same page, entry replaced rather than pushed; no notice for a persisted session.
      expect(router.state.historyAction).toBe('REPLACE')
      expect(router.state.location.state).toBeNull()
      expect(screen.queryByText(NOT_SAVED_NOTICE)).not.toBeInTheDocument()
      expect(screen.getByRole('heading', { level: 1, name: 'Friday Night' })).toBeInTheDocument()

      // The session is saved by the API layer, and the token is nowhere visible.
      expect(participantSessions.loadSession(SHARE_CODE)?.token).toBe(TOKEN)
      expect(participantSessions.isMemoryOnly(SHARE_CODE)).toBe(false)
      expectTokenHidden(router, TOKEN)
    })

    it('announces the new seat through the status region that was already on the page', async () => {
      mockApi(joinsWith(jsonResponse(joinedSession, { status: 201 })))
      await openPage()
      const region = seatStatus()

      submitName('Alex')

      await expectJoinedAs('Alex')
      expect(seatStatus()).toBe(region)
      expect(region).toHaveAttribute('role', 'status')
    })

    it('refreshes the game night after joining', async () => {
      const fetchMock = mockApi(joinsWith(jsonResponse(joinedSession, { status: 201 })))
      await openPage()
      expect(callsOf(fetchMock, 'GET')).toHaveLength(1)

      submitName('Alex')

      await expectJoinedAs('Alex')
      await waitFor(() => {
        expect(callsOf(fetchMock, 'GET')).toHaveLength(2)
      })
      for (const [, init] of callsOf(fetchMock, 'GET')) {
        expect(new Headers(init?.headers).has(PARTICIPANT_TOKEN_HEADER)).toBe(false)
      }
    })

    it('shows the not-saved notice when the session could only be kept in memory', async () => {
      mockApi(joinsWith(jsonResponse(joinedSession, { status: 201 })))
      const { router } = await openPage()
      blockStorageWrites()

      submitName('Alex')

      await expectJoinedAs('Alex')
      expect(await screen.findByText(NOT_SAVED_NOTICE)).toBeInTheDocument()
      expect(router.state.historyAction).toBe('REPLACE')
      expect(router.state.location.state).toEqual({ sessionNotSaved: true })
      expect(participantSessions.isMemoryOnly(SHARE_CODE)).toBe(true)
      expectTokenHidden(router, TOKEN)
    })

    it('drops a stale not-saved flag when the new session is persisted', async () => {
      mockApi(joinsWith(jsonResponse(joinedSession, { status: 201 })))
      // As after reloading a page whose memory-only seat was lost: the flag survives in history.
      const { router } = await openPage({ pathname: PAGE, state: { sessionNotSaved: true } })

      submitName('Alex')

      await expectJoinedAs('Alex')
      expect(router.state.location.state).toBeNull()
      expect(screen.queryByText(NOT_SAVED_NOTICE)).not.toBeInTheDocument()
    })
  })

  describe('a seat saved since the page loaded', () => {
    it('is adopted without sending a join, and the game night is refreshed', async () => {
      const fetchMock = mockApi()
      const { router } = await openPage()
      expect(callsOf(fetchMock, 'GET')).toHaveLength(1)
      // Joined in another tab after this page loaded.
      saveSession('Sam')

      submitName('Alex')

      await expectJoinedAs('Sam')
      expect(callsOf(fetchMock, 'POST')).toHaveLength(0)
      await waitFor(() => {
        expect(callsOf(fetchMock, 'GET')).toHaveLength(2)
      })
      expect(router.state.location.state).toBeNull()
      expect(screen.queryByText(NOT_SAVED_NOTICE)).not.toBeInTheDocument()
      expectTokenHidden(router, SAVED_TOKEN)
    })

    it('is adopted even before a name is typed', async () => {
      const fetchMock = mockApi()
      await openPage()
      saveSession('Sam')

      fireEvent.click(submitButton())

      await expectJoinedAs('Sam')
      expect(callsOf(fetchMock, 'POST')).toHaveLength(0)
    })

    it('keeps the not-saved notice when the adopted seat is kept only in memory', async () => {
      const fetchMock = mockApi()
      const { router } = await openPage()
      // Joined from the home page in this tab while storage was failing.
      blockStorageWrites()
      participantSessions.saveSession({ ...joinedSession, displayName: 'Sam', token: SAVED_TOKEN })

      submitName('Alex')

      await expectJoinedAs('Sam')
      expect(await screen.findByText(NOT_SAVED_NOTICE)).toBeInTheDocument()
      expect(router.state.location.state).toEqual({ sessionNotSaved: true })
      expect(callsOf(fetchMock, 'POST')).toHaveLength(0)
      expectTokenHidden(router, SAVED_TOKEN)
    })
  })

  describe('duplicate submissions', () => {
    it('disables the button while joining, so it cannot be sent twice', async () => {
      let respond: (response: Response) => void = () => undefined
      const fetchMock = mockApi(
        () =>
          new Promise<Response>((resolve) => {
            respond = resolve
          }),
      )
      await openPage()

      submitName('Alex')

      expect(await joinCard().findByRole('button', { name: 'Pulling up a chair…' })).toBeDisabled()
      fireEvent.submit(submitButton())
      fireEvent.click(submitButton())
      expect(callsOf(fetchMock, 'POST')).toHaveLength(1)

      respond(jsonResponse(joinedSession, { status: 201 }))
      await expectJoinedAs('Alex')
      expect(callsOf(fetchMock, 'POST')).toHaveLength(1)
    })

    it('sends one join for two submits in a row', async () => {
      const fetchMock = mockApi(joinsWith(jsonResponse(joinedSession, { status: 201 })))
      await openPage()

      fireEvent.change(nameInput(), { target: { value: 'Alex' } })
      fireEvent.submit(submitButton())
      fireEvent.submit(submitButton())

      await expectJoinedAs('Alex')
      expect(callsOf(fetchMock, 'POST')).toHaveLength(1)
    })

    it('does not retry a failed join', async () => {
      const fetchMock = mockApi(() =>
        Promise.resolve(problemResponse(503, { code: 'INTERNAL_ERROR', detail: 'unavailable' })),
      )
      await openPage()

      submitName('Alex')

      expect(await joinCard().findByRole('alert')).toHaveTextContent(SERVER_TROUBLE)
      expect(callsOf(fetchMock, 'POST')).toHaveLength(1)
    })
  })

  describe('server errors', () => {
    it('shows DISPLAY_NAME_TAKEN under the name', async () => {
      mockApi(() => Promise.resolve(problemResponse(409, { code: 'DISPLAY_NAME_TAKEN', detail: 'taken detail' })))
      await openPage()

      submitName('Alex')

      await waitFor(() => {
        expect(nameInput()).toHaveAccessibleDescription(NAME_TAKEN)
      })
      expect(nameInput()).toHaveAttribute('aria-invalid', 'true')
      expect(joinCard().queryByRole('alert')).not.toBeInTheDocument()
      expect(screen.queryByText('taken detail')).not.toBeInTheDocument()
      expect(seatStatus()).toHaveTextContent(NOT_JOINED)
    })

    it('shows an INVALID_INPUT display name error under the name', async () => {
      mockApi(() =>
        Promise.resolve(problemResponse(400, { code: 'INVALID_INPUT', field: 'displayName', detail: 'bad name detail' })),
      )
      await openPage()

      submitName('Alex')

      await waitFor(() => {
        expect(nameInput()).toHaveAccessibleDescription(NAME_NOT_ACCEPTED)
      })
      expect(screen.queryByText('bad name detail')).not.toBeInTheDocument()
    })

    it.each([
      ['GAME_NIGHT_NOT_FOUND', () => Promise.resolve(problemResponse(404, { code: 'GAME_NIGHT_NOT_FOUND', detail: 'gone' })), CODE_NOT_FOUND],
      ['INVALID_SHARE_CODE', () => Promise.resolve(problemResponse(400, { code: 'INVALID_SHARE_CODE', detail: 'bad code' })), 'That share code doesn’t look right.'],
      ['INVALID_INPUT without a field', () => Promise.resolve(problemResponse(400, { code: 'INVALID_INPUT', detail: 'bad' })), 'Something in the form isn’t quite right. Check it and try again.'],
      ['a network error', () => Promise.reject(new TypeError('Failed to fetch')), NO_CONNECTION],
      ['a server error', () => Promise.resolve(problemResponse(500, { code: 'INTERNAL_ERROR', detail: 'boom' })), SERVER_TROUBLE],
      ['a response for another game night', joinsWith(jsonResponse({ ...joinedSession, shareCode: '23456789MN' }, { status: 201 })), SERVER_TROUBLE],
    ])('shows %s as a form-level alert and keeps the page', async (_case, joinResponse, message) => {
      const fetchMock = mockApi(joinResponse)
      const { router } = await openPage()

      submitName('Alex')

      expect(await joinCard().findByRole('alert')).toHaveTextContent(message)
      expect(nameInput()).not.toHaveAttribute('aria-invalid')
      expect(screen.getByRole('heading', { level: 1, name: 'Friday Night' })).toBeInTheDocument()
      expect(seatStatus()).toHaveTextContent(NOT_JOINED)
      expect(router.state.location.pathname).toBe(PAGE)
      expect(participantSessions.loadSession(SHARE_CODE)).toBeNull()
      expect(document.body.innerHTML).not.toContain(TOKEN)
      expect(callsOf(fetchMock, 'GET')).toHaveLength(1)
    })

    it('clears a server name error once the name is edited', async () => {
      mockApi(() => Promise.resolve(problemResponse(409, { code: 'DISPLAY_NAME_TAKEN' })))
      await openPage()

      submitName('Alex')
      await waitFor(() => {
        expect(nameInput()).toHaveAccessibleDescription(NAME_TAKEN)
      })
      fireEvent.change(nameInput(), { target: { value: 'Alexa' } })

      expect(nameInput()).not.toHaveAttribute('aria-invalid')
      expect(joinCard().queryByText(NAME_TAKEN)).not.toBeInTheDocument()
    })

    it('keeps a form-level alert while the name is edited, and joins on the next try', async () => {
      const fetchMock = mockApi()
      fetchMock.mockImplementation((input, init) => {
        if (init?.method === 'POST') {
          return callsOf(fetchMock, 'POST').length === 1
            ? Promise.reject(new TypeError('Failed to fetch'))
            : Promise.resolve(jsonResponse(joinedSession, { status: 201 }))
        }
        return input === OVERVIEW_URL ? Promise.resolve(jsonResponse(overview)) : Promise.reject(new Error('Unexpected'))
      })
      await openPage()

      submitName('Alex')
      expect(await joinCard().findByRole('alert')).toHaveTextContent(NO_CONNECTION)
      fireEvent.change(nameInput(), { target: { value: 'Alex ' } })
      expect(joinCard().getByRole('alert')).toHaveTextContent(NO_CONNECTION)

      fireEvent.click(submitButton())

      await expectJoinedAs('Alex')
      expect(callsOf(fetchMock, 'POST')).toHaveLength(2)
    })
  })
})

// ----- The dashboard after joining -----

const sam = makeParticipant('Sam', { minute: 0 })
const robin = makeParticipant('Robin', { minute: 5 })
const alexOnServer = makeParticipant('Alex', { id: joinedSession.participantId, minute: 9 })
const catan = makeGameOption('Catan', 1, sam)
const azul = makeGameOption('Azul', 0, sam)

/** The overview before joining: Sam has voted for Catan. */
const before = buildOverview({ participants: [sam], gameOptions: [catan, azul] })

function playerNames(): string[] {
  return within(within(screen.getByRole('region', { name: 'Players' })).getByRole('list'))
    .getAllByRole('listitem')
    .map((item) => item.textContent)
}

function players() {
  return within(screen.getByRole('region', { name: 'Players' }))
}

function results() {
  return within(screen.getByRole('region', { name: 'Results' }))
}

/**
 * The first GET answers `first`; later GETs wait until `refetch` is called with their data. The
 * join POST answers `joinResponse`.
 */
function mockDashboardApi(first: GameNightOverview, joinResponse: () => Promise<Response>) {
  let respondToRefetch: (data: GameNightOverview) => void = () => undefined
  let gets = 0
  const fetchMock = mockFetch()
  fetchMock.mockImplementation((input, init) => {
    if (init?.method === 'POST' && input === JOIN_URL) {
      return joinResponse()
    }
    if (init?.method === 'GET' && input === OVERVIEW_URL) {
      gets += 1
      if (gets === 1) {
        return Promise.resolve(jsonResponse(first))
      }
      return new Promise<Response>((resolve) => {
        respondToRefetch = (data) => {
          resolve(jsonResponse(data))
        }
      })
    }
    return Promise.reject(new Error('Unexpected request'))
  })
  return {
    fetchMock,
    refetch: (data: GameNightOverview) => {
      respondToRefetch(data)
    },
  }
}

describe('the dashboard after joining here', () => {
  it('shows the new player with "(you)" at once, before the refresh arrives', async () => {
    const { fetchMock } = mockDashboardApi(before, joinsWith(jsonResponse(joinedSession, { status: 201 })))
    await openPage()
    expect(playerNames()).toEqual(['Sam'])

    submitName('Alex')

    await expectJoinedAs('Alex')
    // The refetch has been sent but not answered: this is the page's own update.
    await waitFor(() => {
      expect(callsOf(fetchMock, 'GET')).toHaveLength(2)
    })
    expect(playerNames()).toEqual(['Sam', 'Alex (you)'])
    expect(players().getByText('2 players')).toBeInTheDocument()
    expect(results().getByText('1 of 2 have voted')).toBeInTheDocument()
  })

  it('changes no votes, games or leaders in its own update', async () => {
    mockDashboardApi(before, joinsWith(jsonResponse(joinedSession, { status: 201 })))
    await openPage()

    submitName('Alex')

    await expectJoinedAs('Alex')
    expect(results().getByText('Leading')).toBeInTheDocument()
    expect(results().getByText('Catan')).toBeInTheDocument()
    expect(results().getByText('1 vote')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Games' })).getByText('2 games')).toBeInTheDocument()
  })

  it('lets the refresh replace its own update with the server’s data', async () => {
    const { refetch } = mockDashboardApi(before, joinsWith(jsonResponse(joinedSession, { status: 201 })))
    await openPage()

    submitName('Alex')
    await expectJoinedAs('Alex')
    expect(playerNames()).toEqual(['Sam', 'Alex (you)'])

    // Meanwhile Robin joined and Alex voted; the server lists Robin before Alex.
    refetch(
      buildOverview({
        participants: [sam, robin, alexOnServer],
        gameOptions: [makeGameOption('Catan', 1, sam), makeGameOption('Azul', 1, sam)],
      }),
    )

    await waitFor(() => {
      expect(playerNames()).toEqual(['Sam', 'Robin', 'Alex (you)'])
    })
    expect(players().getByText('3 players')).toBeInTheDocument()
    expect(results().getByText('Tied for the lead')).toBeInTheDocument()
    expect(results().getByText('2 of 3 have voted')).toBeInTheDocument()
  })

  it('does not add the new player twice if the loaded list already has them', async () => {
    mockDashboardApi(
      buildOverview({ participants: [sam, alexOnServer], gameOptions: [catan] }),
      joinsWith(jsonResponse(joinedSession, { status: 201 })),
    )
    await openPage()

    submitName('Alex')

    await expectJoinedAs('Alex')
    expect(playerNames()).toEqual(['Sam', 'Alex (you)'])
    expect(players().getByText('2 players')).toBeInTheDocument()
  })

  it('shows the new player and the not-saved notice for a memory-only join', async () => {
    const { fetchMock } = mockDashboardApi(before, joinsWith(jsonResponse(joinedSession, { status: 201 })))
    const { router } = await openPage()
    blockStorageWrites()

    submitName('Alex')

    await expectJoinedAs('Alex')
    expect(await screen.findByText(NOT_SAVED_NOTICE)).toBeInTheDocument()
    expect(playerNames()).toEqual(['Sam', 'Alex (you)'])
    expectTokenHidden(router, TOKEN)
    for (const [, init] of fetchMock.mock.calls) {
      expect(JSON.stringify(init ?? {})).not.toContain(TOKEN)
    }
  })

  it('marks an adopted seat that is already listed, without adding anyone', async () => {
    const savedSam = makeParticipant('Sam', { id: '11111111-1111-4111-8111-111111111111' })
    const { fetchMock } = mockDashboardApi(
      buildOverview({ participants: [savedSam], gameOptions: [catan] }),
      () => Promise.reject(new Error('No join expected')),
    )
    await openPage()
    // Joined in another tab after this page loaded (saveSession uses the id above).
    saveSession('Sam')

    submitName('Alex')

    await expectJoinedAs('Sam')
    expect(playerNames()).toEqual(['Sam (you)'])
    expect(players().getByText('1 player')).toBeInTheDocument()
    expect(callsOf(fetchMock, 'POST')).toHaveLength(0)
  })

  it('adds nobody for an adopted seat that is not listed yet, and lets the refresh show it', async () => {
    const savedSam = makeParticipant('Sam', { id: '11111111-1111-4111-8111-111111111111' })
    const { refetch } = mockDashboardApi(
      buildOverview({ participants: [robin] }),
      () => Promise.reject(new Error('No join expected')),
    )
    await openPage()
    saveSession('Sam')

    submitName('Alex')

    await expectJoinedAs('Sam')
    expect(playerNames()).toEqual(['Robin'])

    refetch(buildOverview({ participants: [robin, savedSam] }))

    await waitFor(() => {
      expect(playerNames()).toEqual(['Robin', 'Sam (you)'])
    })
  })
})
