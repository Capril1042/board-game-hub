import { useId, type ReactNode } from 'react'

import type { GameOption, Uuid } from '../api/types'
import { voteShare, votesLabel, type GameNightResults } from '../gameNight/results'

interface GameOptionListProps {
  /** The game options, in the API's order (oldest first). Shown in that order, never sorted. */
  readonly gameOptions: readonly GameOption[]
  /** The current standings, from describeResults: which options are leading or tied. */
  readonly results: GameNightResults
  /**
   * Shown at the bottom of the card, after the list or the empty state, below a separator (for
   * example the add-game form). Nothing extra is rendered without it.
   */
  readonly footer?: ReactNode
  /** Vote controls for a participant with a seat. Without it, the list shows no buttons. */
  readonly voting?: GameOptionVoting
}

/** What the vote controls show, and where a vote goes. The parent owns the request. */
export interface GameOptionVoting {
  /** This seat's confirmed vote (marked "Your vote"), or null. */
  readonly selectedId: Uuid | null
  /** The game a vote is being saved for, or null. While set, every vote button is locked. */
  readonly pendingId: Uuid | null
  /** Called for a click on a game that is not already the vote, and only while nothing is pending. */
  readonly onVote: (gameOptionId: Uuid) => void
  /** Announced in a polite status region, e.g. "Saving your vote…"; empty for nothing. */
  readonly status: string
  /** A failed vote's message, shown as an alert in the card; null for none. */
  readonly error: string | null
}

/**
 * The game night's game options with their votes. Leaders are marked with a text label
 * ("Leading", or "Tied" in a tie) as well as amber, so colour is never the only cue.
 *
 * With `voting`, each game gets a "Vote for {name}" button. The current vote has aria-pressed and a
 * visible "Your vote" label. While a vote is saving, the buttons stay focusable but are marked
 * aria-disabled and ignore clicks (the disabled attribute would drop focus from the pressed one).
 */
export function GameOptionList({ gameOptions, results, footer, voting }: GameOptionListProps) {
  const headingId = useId()
  const leadLabel = results.kind === 'leader' ? 'Leading' : results.kind === 'tie' ? 'Tied' : null
  const leaderIds = new Set(results.winners.map((winner) => winner.id))

  return (
    <section
      aria-labelledby={headingId}
      className="rounded-card border border-white/5 bg-charcoal-800/80 p-6 shadow-card backdrop-blur-sm sm:p-8"
    >
      <div className="flex items-baseline justify-between gap-4">
        <h2 id={headingId} className="font-display text-2xl font-semibold text-cream-50">
          Games
        </h2>
        <p className="shrink-0 text-sm text-cream-400">{countLabel(gameOptions.length)}</p>
      </div>

      {gameOptions.length === 0 ? (
        <p className="mt-4 text-cream-300">Games added to this game night will show up here.</p>
      ) : (
        // role="list" keeps list semantics in Safari, which drops them for unstyled lists.
        <ul role="list" className="mt-5 flex flex-col gap-3">
          {gameOptions.map((option) => {
            const label = leadLabel !== null && leaderIds.has(option.id) ? leadLabel : null
            const isMyVote = voting?.selectedId === option.id
            return (
              <li
                key={option.id}
                className={`rounded-xl border px-4 py-3 ${
                  label === null ? 'border-white/5 bg-night-900/40' : 'border-accent-400/40 bg-accent-400/5'
                }`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="font-semibold break-words text-cream-50">{option.name}</p>
                    <p className="text-sm break-words text-cream-400">Added by {option.addedByDisplayName}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1 text-right">
                    {label !== null && (
                      <span className="rounded-pill border border-accent-400/30 bg-accent-400/10 px-2.5 py-0.5 text-xs font-medium tracking-wide text-accent-300 uppercase">
                        {label}
                      </span>
                    )}
                    {isMyVote && (
                      <span className="rounded-pill border border-success-400/30 bg-success-400/10 px-2.5 py-0.5 text-xs font-medium tracking-wide text-success-400 uppercase">
                        Your vote
                      </span>
                    )}
                    <span className={`text-sm ${label === null ? 'text-cream-300' : 'font-semibold text-accent-300'}`}>
                      {votesLabel(option.voteCount)}
                    </span>
                    {voting !== undefined && <VoteButton option={option} voting={voting} />}
                  </div>
                </div>
                <div aria-hidden="true" className="mt-3 h-1.5 overflow-hidden rounded-pill bg-white/5">
                  <div
                    data-testid="vote-share-bar"
                    className={`h-full rounded-pill ${label === null ? 'bg-cream-300/40' : 'bg-accent-400'}`}
                    style={{ width: `${String(voteShare(option, results.totalVotes) * 100)}%` }}
                  />
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {voting !== undefined && (
        <div className="mt-4 flex flex-col gap-3">
          {voting.error !== null && (
            <p role="alert" className="rounded-xl border border-danger-400/30 bg-danger-400/10 px-4 py-3 text-sm text-danger-300">
              {voting.error}
            </p>
          )}
          {/* Always mounted, so each new message is announced. */}
          <p role="status" className="min-h-5 text-sm break-words text-cream-300">
            {voting.status}
          </p>
        </div>
      )}

      {footer !== undefined && <div className="mt-6 border-t border-white/5 pt-6">{footer}</div>}
    </section>
  )
}

/**
 * One game's vote button. Its accessible name is always "Vote for {name}", which contains the visible
 * "Vote"; the selected state is aria-pressed, not a change of name.
 */
function VoteButton({ option, voting }: { readonly option: GameOption; readonly voting: GameOptionVoting }) {
  const pressed = voting.selectedId === option.id
  const locked = voting.pendingId !== null
  const saving = voting.pendingId === option.id

  return (
    <div className="mt-1 flex items-center gap-2">
      {saving && (
        <span aria-hidden="true" className="text-xs text-cream-400">
          Saving…
        </span>
      )}
      <button
        type="button"
        aria-pressed={pressed}
        aria-disabled={locked ? true : undefined}
        onClick={() => {
          // Locked while a vote is saving; voting again for the current vote would change nothing.
          if (locked || pressed) {
            return
          }
          voting.onVote(option.id)
        }}
        className="min-h-11 rounded-pill border border-accent-400/40 px-4 py-2 text-sm font-semibold text-accent-200 transition hover:bg-accent-400/10 active:scale-[0.98] aria-disabled:cursor-wait aria-disabled:opacity-70 aria-disabled:active:scale-100 aria-pressed:border-accent-400 aria-pressed:bg-accent-400 aria-pressed:text-night-950 aria-pressed:hover:bg-accent-400"
      >
        {/* The whole name in one node, so no browser can drop the space between its parts. */}
        <span className="sr-only">Vote for {option.name}</span>
        <span aria-hidden="true">Vote</span>
      </button>
    </div>
  )
}

function countLabel(count: number): string {
  return `${String(count)} ${count === 1 ? 'game' : 'games'}`
}
