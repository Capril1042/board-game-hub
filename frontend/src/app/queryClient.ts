import { QueryClient } from '@tanstack/react-query'

/**
 * Creates the TanStack Query client with the app's defaults. A factory rather than a shared
 * instance, so each test can start with an empty cache.
 *
 * Retries are deliberately conservative: once the API client exists, its errors will decide
 * what is worth retrying (most 4xx responses are not).
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 5_000,
        retry: 1,
        refetchOnWindowFocus: true,
      },
      mutations: {
        retry: false,
      },
    },
  })
}
