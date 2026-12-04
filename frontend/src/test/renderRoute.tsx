import { QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { createMemoryRouter, RouterProvider, type InitialEntry } from 'react-router'

import { createQueryClient } from '../app/queryClient'
import { routes } from '../app/routes'

/**
 * Renders the real app routes at `entry` (a path, or a location with state), with the same
 * providers as the app and a fresh cache. Returns the memory router too, so tests can check where
 * navigation went.
 */
export function renderRoute(entry: InitialEntry) {
  const router = createMemoryRouter(routes, { initialEntries: [entry] })
  const result = render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { ...result, router }
}
