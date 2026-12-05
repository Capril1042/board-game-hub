import { useId, type ReactNode } from 'react'

import type { GameOption } from '../api/types'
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
}

/**
 * The game night's game options with their votes. Leaders are marked with a text label
 * ("Leading", or "Tied" in a tie) as well as amber, so colour is never the only cue.
 */
export function GameOptionList({ gameOptions, results, footer }: GameOptionListProps) {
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
                    <span className={`text-sm ${label === null ? 'text-cream-300' : 'font-semibold text-accent-300'}`}>
                      {votesLabel(option.voteCount)}
                    </span>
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

      {footer !== undefined && <div className="mt-6 border-t border-white/5 pt-6">{footer}</div>}
    </section>
  )
}

function countLabel(count: number): string {
  return `${String(count)} ${count === 1 ? 'game' : 'games'}`
}
