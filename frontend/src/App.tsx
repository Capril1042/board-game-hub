import { QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import { createBrowserRouter, RouterProvider } from 'react-router'

import { createQueryClient } from './app/queryClient'
import { routes } from './app/routes'

const router = createBrowserRouter(routes)

/** The app's providers: data fetching (TanStack Query) around routing (React Router). */
export function App() {
  const [queryClient] = useState(createQueryClient)

  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
}
