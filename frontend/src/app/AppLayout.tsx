import { Link, Outlet } from 'react-router'

/** The frame around every page: brand header, page content, quiet footer. */
export function AppLayout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-5xl items-center px-5 py-5 sm:px-8">
        <Link
          to="/"
          className="group flex items-center gap-3 rounded-pill"
          aria-label="Board Game Hub home"
        >
          <DieMark />
          <span className="font-display text-xl font-semibold tracking-tight text-cream-50">
            Board Game <span className="text-accent-400">Hub</span>
          </span>
        </Link>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-5 pb-16 sm:px-8">
        <Outlet />
      </main>

      <footer className="mx-auto w-full max-w-5xl px-5 py-8 text-sm text-cream-400 sm:px-8">
        Pick a game. Gather your people. Roll.
      </footer>
    </div>
  )
}

function DieMark() {
  return (
    <svg
      viewBox="0 0 32 32"
      className="size-9 rotate-[-8deg] drop-shadow-[0_6px_14px_rgb(245_181_68/0.35)] transition-transform duration-300 ease-out group-hover:rotate-[8deg]"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="26" height="26" rx="7" className="fill-accent-400" />
      <g className="fill-night-950">
        <circle cx="10.5" cy="10.5" r="2.6" />
        <circle cx="16" cy="16" r="2.6" />
        <circle cx="21.5" cy="21.5" r="2.6" />
      </g>
    </svg>
  )
}
