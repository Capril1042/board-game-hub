import { CreateGameNightForm } from '../components/CreateGameNightForm'
import { JoinGameNightForm } from '../components/JoinGameNightForm'

const steps = [
  { number: '01', title: 'Create', text: 'Name your game night and pick a display name.' },
  { number: '02', title: 'Share', text: 'Send the link. Friends join with just a name.' },
  { number: '03', title: 'Vote', text: 'Add games, cast one vote each, see the winner.' },
] as const

/** Landing page: the pitch, the create and join forms, and how it works. */
export function HomePage() {
  return (
    <section className="flex flex-col gap-12 pt-10 sm:pt-16">
      <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:gap-12">
        <div className="max-w-2xl">
          <p className="mb-4 inline-flex items-center gap-2 rounded-pill border border-accent-400/30 bg-accent-400/10 px-3 py-1 text-xs font-medium tracking-wide text-accent-300 uppercase">
            Game night, sorted
          </p>
          <h1 className="font-display text-4xl leading-[1.1] font-semibold tracking-tight text-balance text-cream-50 sm:text-6xl">
            What are we playing <span className="text-accent-400 italic">tonight?</span>
          </h1>
          <p className="mt-5 max-w-xl text-lg text-pretty text-cream-300">
            Gather your group, put the contenders on the table, and let everyone vote. No accounts,
            no fuss.
          </p>
        </div>

        <div className="flex flex-col gap-6">
          <section
            aria-labelledby="create-game-night-heading"
            className="rounded-card border border-white/5 bg-charcoal-800/80 p-6 shadow-card backdrop-blur-sm sm:p-8"
          >
            <h2 id="create-game-night-heading" className="font-display text-2xl font-semibold text-cream-50">
              Start a game night
            </h2>
            <p className="mt-1 mb-6 text-sm text-cream-400">You&apos;ll get a share code to send your friends.</p>
            <CreateGameNightForm />
          </section>

          <section
            aria-labelledby="join-game-night-heading"
            className="rounded-card border border-white/5 bg-charcoal-800/80 p-6 shadow-card backdrop-blur-sm sm:p-8"
          >
            <h2 id="join-game-night-heading" className="font-display text-2xl font-semibold text-cream-50">
              Join a game night
            </h2>
            <p className="mt-1 mb-6 text-sm text-cream-400">Got a share code from a friend?</p>
            <JoinGameNightForm />
          </section>
        </div>
      </div>

      <ol className="grid gap-4 sm:grid-cols-3">
        {steps.map((step) => (
          <li
            key={step.number}
            className="rounded-card border border-white/5 bg-charcoal-800/80 p-6 shadow-card backdrop-blur-sm transition duration-200 ease-out hover:-translate-y-0.5 hover:border-accent-400/25"
          >
            <span className="font-display text-sm font-semibold text-accent-400">
              {step.number}
            </span>
            <h2 className="mt-2 font-display text-2xl font-semibold text-cream-50">{step.title}</h2>
            <p className="mt-2 text-cream-400">{step.text}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}
