import { queryOptions, type Query } from '@tanstack/react-query'

import { isApiError } from './ApiError'
import { getGameNight } from './gameNights'
import { normalizeShareCode } from './shareCode'

/**
 * Query keys for game nights. A key holds only the normalized share code, which is public (it is
 * in the link people share); participant tokens are never part of a key. TanStack Query uses keys
 * as cache identifiers and includes them in some development warnings.
 */
export const gameNightKeys = {
  /** Every game-night query; for invalidating all of them. */
  all: ['gameNight'] as const,
  /** One game night's overview. Any spelling of the share code gives the same key. */
  detail: (shareCode: string) => ['gameNight', normalizeShareCode(shareCode)] as const,
}

/** How often an open game night page asks the server for its overview, in milliseconds. */
export const GAME_NIGHT_POLL_INTERVAL_MS = 5_000

/**
 * The overview's polling interval: every {@link GAME_NIGHT_POLL_INTERVAL_MS}, so other people's
 * games, votes and arrivals show up without a reload, except after GAME_NIGHT_NOT_FOUND. Game
 * nights cannot be deleted, so that answer is final and polling stops. Any other error keeps
 * polling, so the page can recover on its own.
 */
export function gameNightRefetchInterval(query: Pick<Query, 'state'>): number | false {
  const { error } = query.state
  return isApiError(error) && error.code === 'GAME_NIGHT_NOT_FOUND' ? false : GAME_NIGHT_POLL_INTERVAL_MS
}

/**
 * Query options for a game night's public overview. The query function sends no token, and its
 * cancellation signal is passed through to fetch.
 *
 * It polls (see {@link gameNightRefetchInterval}). refetchIntervalInBackground is left at its
 * default (false): while the document is hidden the interval keeps ticking but fetches nothing,
 * and the client's refetchOnWindowFocus refreshes the page as soon as it is visible again. TanStack
 * restarts the interval whenever the overview changes, so a poll comes 5 seconds after the latest
 * refresh (an invalidation after adding a game or voting pushes it back). Each observer runs its
 * own interval, so the overview should keep a single useQuery observer per page.
 */
export function gameNightQueryOptions(shareCode: string) {
  return queryOptions({
    queryKey: gameNightKeys.detail(shareCode),
    queryFn: ({ signal }) => getGameNight(shareCode, { signal }),
    refetchInterval: gameNightRefetchInterval,
  })
}
