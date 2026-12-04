import { QueryClient } from '@tanstack/react-query'

import { isApiError } from '../api/ApiError'

/** At most this many retries after the first failed attempt (so up to 3 attempts in total). */
export const MAX_QUERY_RETRIES = 2

/**
 * Whether a failed query should be tried again. Only transient failures are: an ApiError the
 * client marked retryable (NETWORK_ERROR, and 502/503/504 gateway responses) that is not a 4xx.
 * Never retried: 500 INTERNAL_ERROR (the backend marks it not retryable), any 4xx (even one marked
 * retryable, such as 409 VOTE_CONFLICT), client-side errors such as INVALID_SHARE_CODE, errors that
 * are not ApiErrors (bugs), and cancellations (which the API client re-throws as AbortErrors).
 *
 * Retries use TanStack Query's default delay (1 s, then 2 s).
 */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= MAX_QUERY_RETRIES || !isApiError(error)) {
    return false
  }
  const isClientError = error.status >= 400 && error.status < 500
  return error.retryable && !isClientError
}

/**
 * Creates the TanStack Query client with the app's defaults. A factory rather than a shared
 * instance, so each test can start with an empty cache.
 *
 * Mutations never retry: a repeated POST or PUT could act twice, and the conflicts the server
 * marks retryable are shown to the user instead.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 5_000,
        retry: shouldRetryQuery,
        refetchOnWindowFocus: true,
      },
      mutations: {
        retry: false,
      },
    },
  })
}
