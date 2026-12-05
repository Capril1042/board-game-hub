import { useId } from 'react'

import { votesLabel, type GameNightResults } from '../gameNight/results'

interface ResultsSummaryProps {
  /** The current standings, from describeResults. */
  readonly results: GameNightResults
}

/**
 * The current standings of a game night: who is leading or tied, and how many have voted. Votes
 * stay open, so it says "Leading", never "Winner".
 */
export function ResultsSummary({ results }: ResultsSummaryProps) {
  const headingId = useId()

  return (
    <section
      aria-labelledby={headingId}
      className="rounded-card border border-white/5 bg-charcoal-800/80 p-6 shadow-card backdrop-blur-sm sm:p-8"
    >
      <h2 id={headingId} className="font-display text-2xl font-semibold text-cream-50">
        Results
      </h2>

      <div className="mt-4">
        <Standings results={results} />
      </div>

      <p className="mt-4 text-sm text-cream-400">
        {results.votedCount} of {results.participantCount} have voted
      </p>
    </section>
  )
}

function Standings({ results }: ResultsSummaryProps) {
  switch (results.kind) {
    case 'noGames':
      return <p className="text-cream-300">No games on the table yet.</p>
    case 'noVotes':
      return <p className="text-cream-300">No votes yet.</p>
    case 'leader': {
      const [leader] = results.winners
      if (leader === undefined) {
        return null
      }
      return (
        <div className="flex flex-col gap-2">
          <LeadBadge>Leading</LeadBadge>
          <p className="min-w-0 font-display text-3xl font-semibold break-words text-accent-300">{leader.name}</p>
          <p className="text-cream-200">{votesLabel(leader.voteCount)}</p>
        </div>
      )
    }
    case 'tie': {
      const sharedCount = results.winners[0]?.voteCount ?? 0
      return (
        <div className="flex flex-col gap-2">
          <LeadBadge>Tied for the lead</LeadBadge>
          <ul role="list" className="flex flex-col gap-1">
            {results.winners.map((winner) => (
              <li key={winner.id} className="min-w-0 font-display text-2xl font-semibold break-words text-accent-300">
                {winner.name}
              </li>
            ))}
          </ul>
          <p className="text-cream-200">{votesLabel(sharedCount)} each</p>
        </div>
      )
    }
  }
}

function LeadBadge({ children }: { readonly children: string }) {
  return (
    <p className="self-start rounded-pill border border-accent-400/30 bg-accent-400/10 px-3 py-1 text-xs font-medium tracking-wide text-accent-300 uppercase">
      {children}
    </p>
  )
}
