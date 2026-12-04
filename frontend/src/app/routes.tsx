import type { RouteObject } from 'react-router'

import { GameNightPage } from '../pages/GameNightPage'
import { HomePage } from '../pages/HomePage'
import { NotFoundPage } from '../pages/NotFoundPage'
import { AppLayout } from './AppLayout'

/** The app's routes, shared by the browser router and by tests (which use a memory router). */
export const routes: RouteObject[] = [
  {
    path: '/',
    element: <AppLayout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'g/:shareCode', element: <GameNightPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]
