import { queryOptions } from '@tanstack/react-query'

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

/**
 * Query options for a game night's public overview. The query function sends no token, and its
 * cancellation signal is passed through to fetch.
 */
export function gameNightQueryOptions(shareCode: string) {
  return queryOptions({
    queryKey: gameNightKeys.detail(shareCode),
    queryFn: ({ signal }) => getGameNight(shareCode, { signal }),
  })
}
