import { Link } from 'react-router'

/** Shown for any URL the app has no route for. */
export function NotFoundPage() {
  return (
    <section className="flex flex-1 flex-col items-center justify-center gap-4 py-16 text-center">
      <p className="font-display text-7xl font-semibold text-accent-400">404</p>
      <h1 className="font-display text-3xl font-semibold text-cream-50">This page rolled off the table</h1>
      <p className="text-cream-400">We couldn&apos;t find what you were looking for.</p>
      <Link
        to="/"
        className="mt-4 rounded-pill bg-accent-400 px-6 py-3 font-semibold text-night-950 shadow-glow transition hover:bg-accent-300 active:scale-[0.98]"
      >
        Back to the lobby
      </Link>
    </section>
  )
}
