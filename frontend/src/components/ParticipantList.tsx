import { useId } from 'react'

import type { Participant, Uuid } from '../api/types'

interface ParticipantListProps {
  /** The participants, in the API's order (oldest first). Shown in that order. */
  readonly participants: readonly Participant[]
  /** This browser's participant in the game night, or null if it has not joined. */
  readonly currentParticipantId: Uuid | null
}

/** Who has joined the game night, with "(you)" after this browser's participant. */
export function ParticipantList({ participants, currentParticipantId }: ParticipantListProps) {
  const headingId = useId()

  return (
    <section
      aria-labelledby={headingId}
      className="rounded-card border border-white/5 bg-charcoal-800/80 p-6 shadow-card backdrop-blur-sm sm:p-8"
    >
      <div className="flex items-baseline justify-between gap-4">
        <h2 id={headingId} className="font-display text-2xl font-semibold text-cream-50">
          Players
        </h2>
        <p className="shrink-0 text-sm text-cream-400">{countLabel(participants.length)}</p>
      </div>

      {participants.length === 0 ? (
        <p className="mt-4 text-cream-300">No one has joined yet.</p>
      ) : (
        // role="list" keeps list semantics in Safari, which drops them for unstyled lists.
        <ul role="list" className="mt-4 flex flex-col divide-y divide-white/5">
          {participants.map((participant) => (
            <li key={participant.id} className="min-w-0 py-2 break-words text-cream-100">
              {participant.displayName}
              {participant.id === currentParticipantId && <span className="text-cream-400"> (you)</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function countLabel(count: number): string {
  return `${String(count)} ${count === 1 ? 'player' : 'players'}`
}
