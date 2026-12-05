import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router'

import { isApiError } from '../api/ApiError'
import { apiErrorMessage } from '../api/errorMessages'
import { gameNightKeys, gameNightQueryOptions } from '../api/queries'
import { parseShareCode } from '../api/shareCode'
import type { GameOption, Uuid } from '../api/types'
import { SESSION_NOT_SAVED_STATE, gameNightPath, isSessionNotSavedState } from '../app/gameNightNavigation'
import { AddGameForm } from '../components/AddGameForm'
import { GameOptionList } from '../components/GameOptionList'
import { JoinThisGameNightForm, type JoinedSeat } from '../components/JoinThisGameNightForm'
import { ParticipantList } from '../components/ParticipantList'
import { ResultsSummary } from '../components/ResultsSummary'
import { describeResults } from '../gameNight/results'
import { participantSessions } from '../session/participantSession'

/**
 * A game night's page, at /g/:shareCode: its title, your seat (or a form to join), the current
 * results, its games and its players. A share code in another case is redirected to the canonical
 * one; an invalid one is never sent to the server.
 */
export function GameNightPage() {
  const { shareCode: rawCode = '' } = useParams()
  const shareCode = parseShareCode(rawCode)

  if (shareCode === null) {
    return (
      <Message
        heading="That link doesn’t look right"
        text="Game night links end in a 10-character share code. Check the link and try again."
      />
    )
  }
  if (shareCode !== rawCode) {
    return <Navigate to={gameNightPath(shareCode)} replace />
  }
  // Keyed, so moving to another game night starts with that night's session.
  return <GameNight key={shareCode} shareCode={shareCode} />
}

/** This browser's seat in the game night. Never the token: only what the page shows. */
interface Seat {
  readonly participantId: Uuid
  readonly displayName: string
}

function GameNight({ shareCode }: { readonly shareCode: string }) {
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [seat, setSeat] = useState<Seat | null>(() => {
    const saved = participantSessions.loadSession(shareCode)
    // Copy the two shown fields only; the token never reaches component state.
    return saved === null ? null : { participantId: saved.participantId, displayName: saved.displayName }
  })
  /** The seat was dropped because adding a game found it no longer valid; cleared by joining again. */
  const [seatLost, setSeatLost] = useState(false)
  const queryOptions = gameNightQueryOptions(shareCode)
  const query = useQuery(queryOptions)

  /** Joined on this page (or adopted a seat saved meanwhile): show it, as if navigated here after joining. */
  function handleJoined(joined: JoinedSeat) {
    setSeat({ participantId: joined.participantId, displayName: joined.displayName })
    setSeatLost(false)
    if (joined.isNewJoin) {
      // Show the new player (and "(you)") at once. Only the participant list changes; the refetch
      // below replaces this with the server's data, including the real joinedAt.
      queryClient.setQueryData(queryOptions.queryKey, (current) => {
        if (current === undefined || current.participants.some((participant) => participant.id === joined.participantId)) {
          return current
        }
        const newcomer = { id: joined.participantId, displayName: joined.displayName, joinedAt: new Date().toISOString() }
        return { ...current, participants: [...current.participants, newcomer] }
      })
    }
    // Same URL, so this page stays mounted; replacing the entry sets (or clears) the not-saved flag.
    void navigate(gameNightPath(shareCode), {
      replace: true,
      state: joined.sessionNotSaved ? SESSION_NOT_SAVED_STATE : undefined,
    })
    void queryClient.invalidateQueries({ queryKey: gameNightKeys.detail(shareCode) })
  }

  /** The server added a game: show it at once, then let the refetch replace it with the server's data. */
  function handleGameAdded(option: GameOption) {
    queryClient.setQueryData(queryOptions.queryKey, (current) => {
      if (current === undefined || current.gameOptions.some((existing) => existing.id === option.id)) {
        return current
      }
      // A new game has no votes, so totals and leaders are unchanged; only the list grows.
      return { ...current, gameOptions: [...current.gameOptions, option] }
    })
    void queryClient.invalidateQueries({ queryKey: gameNightKeys.detail(shareCode) })
  }

  /** The list is out of date (the name was already taken): refetch it so the existing game shows. */
  function handleListStale() {
    void queryClient.invalidateQueries({ queryKey: gameNightKeys.detail(shareCode) })
  }

  /**
   * The saved seat is no longer valid. The API layer has already cleared a rejected session (or
   * none was saved), so the page drops its copy and offers to join again.
   */
  function handleSeatLost() {
    setSeat(null)
    setSeatLost(true)
  }

  if (query.isPending) {
    return (
      <section className="flex flex-col gap-4 pt-10 sm:pt-16" aria-busy="true">
        <p className="sr-only" role="status">
          Loading game night…
        </p>
        <div className="h-6 w-28 animate-pulse rounded-pill bg-charcoal-700/70" />
        <div className="h-12 w-full max-w-md animate-pulse rounded-xl bg-charcoal-700/70" />
        <div className="h-5 w-48 animate-pulse rounded-pill bg-charcoal-700/50" />
      </section>
    )
  }

  if (query.isError) {
    if (isApiError(query.error) && query.error.code === 'GAME_NIGHT_NOT_FOUND') {
      return (
        <Message
          heading="No game night with that code"
          text="It may have been mistyped. Check the link you were sent."
        />
      )
    }
    return (
      <section className="flex flex-1 flex-col items-center justify-center gap-4 py-16 text-center">
        <h1 className="font-display text-3xl font-semibold text-cream-50">We couldn’t load this game night</h1>
        <p role="alert" className="text-cream-400">
          {apiErrorMessage(query.error)}
        </p>
        <button
          type="button"
          onClick={() => {
            void query.refetch()
          }}
          disabled={query.isFetching}
          className="mt-4 rounded-pill bg-accent-400 px-6 py-3 font-semibold text-night-950 shadow-glow transition hover:bg-accent-300 active:scale-[0.98] disabled:cursor-wait disabled:opacity-70"
        >
          {query.isFetching ? 'Trying again…' : 'Try again'}
        </button>
      </section>
    )
  }

  const gameNight = query.data
  const results = describeResults(gameNight)
  // The flag only means something while the session really is held in memory: after a reload the
  // history state may survive but the session does not, and a later persisted join replaces the flag
  // only once navigation completes.
  const showNotSavedNotice =
    seat !== null && isSessionNotSavedState(location.state) && participantSessions.isMemoryOnly(shareCode)

  return (
    <section className="flex flex-col gap-8 pt-10 sm:pt-16">
      <div className="max-w-2xl">
        <p className="mb-4 inline-flex items-center gap-2 rounded-pill border border-accent-400/30 bg-accent-400/10 px-3 py-1 text-xs font-medium tracking-wide text-accent-300 uppercase">
          Game night
        </p>
        <h1 className="font-display text-4xl leading-[1.1] font-semibold tracking-tight text-balance break-words text-cream-50 sm:text-5xl">
          {gameNight.title}
        </h1>
      </div>

      {/* DOM order is the mobile order: seat, results, games, players. On large screens the grid
          places results and games in the main column, and the seat and players in the sidebar. */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
        <div className="flex flex-col gap-6 lg:col-start-2 lg:row-start-1">
          <div className="flex flex-col gap-4 rounded-card border border-white/5 bg-charcoal-800/80 p-6 shadow-card backdrop-blur-sm">
            <div>
              <p className="text-xs font-medium tracking-wide text-cream-400 uppercase">Share code</p>
              <p className="mt-1 font-display text-2xl font-semibold tracking-[0.2em] text-accent-300">{shareCode}</p>
            </div>
            {/* A live region that stays mounted, so joining on this page is announced. */}
            <div role="status">
              {seat === null ? (
                <p className="text-cream-300">You haven’t joined this game night yet.</p>
              ) : (
                <p className="text-cream-200">
                  You’re in as <strong className="font-semibold break-words text-cream-50">{seat.displayName}</strong>
                </p>
              )}
            </div>
          </div>

          {seat === null && (
            <section
              aria-labelledby="join-this-game-night-heading"
              className="rounded-card border border-white/5 bg-charcoal-800/80 p-6 shadow-card backdrop-blur-sm"
            >
              <h2 id="join-this-game-night-heading" className="mb-6 font-display text-2xl font-semibold text-cream-50">
                Join this game night
              </h2>
              {seatLost && (
                <p
                  role="alert"
                  className="mb-6 rounded-xl border border-accent-400/30 bg-accent-400/10 px-4 py-3 text-sm text-accent-200"
                >
                  Your seat on this device is no longer valid. Join again to add games.
                </p>
              )}
              <JoinThisGameNightForm shareCode={shareCode} onJoined={handleJoined} />
            </section>
          )}

          {showNotSavedNotice && (
            <p role="status" className="text-sm text-cream-400">
              We couldn’t save your seat on this device, so it won’t survive a page reload.
            </p>
          )}
        </div>

        <div className="lg:col-start-1 lg:row-start-1">
          <ResultsSummary results={results} />
        </div>
        <div className="lg:col-start-1 lg:row-start-2">
          <GameOptionList
            gameOptions={gameNight.gameOptions}
            results={results}
            footer={
              seat === null ? (
                <p className="text-sm text-cream-400">Join this game night to add games.</p>
              ) : (
                <AddGameForm
                  shareCode={shareCode}
                  onAdded={handleGameAdded}
                  onSeatLost={handleSeatLost}
                  onListStale={handleListStale}
                />
              )
            }
          />
        </div>
        <div className="lg:col-start-2 lg:row-start-2">
          <ParticipantList participants={gameNight.participants} currentParticipantId={seat?.participantId ?? null} />
        </div>
      </div>
    </section>
  )
}

function Message({ heading, text }: { readonly heading: string; readonly text: string }) {
  return (
    <section className="flex flex-1 flex-col items-center justify-center gap-4 py-16 text-center">
      <h1 className="font-display text-3xl font-semibold text-cream-50">{heading}</h1>
      <p className="text-cream-400">{text}</p>
      <Link
        to="/"
        className="mt-4 rounded-pill bg-accent-400 px-6 py-3 font-semibold text-night-950 shadow-glow transition hover:bg-accent-300 active:scale-[0.98]"
      >
        Back to the lobby
      </Link>
    </section>
  )
}
