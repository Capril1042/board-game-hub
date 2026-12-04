import '@testing-library/jest-dom/vitest'

import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

afterEach(() => {
  // Vitest globals are off, so React Testing Library cannot register its own cleanup.
  cleanup()
  // Undo vi.stubGlobal (e.g. a mocked fetch) and vi.spyOn, so no test leaks into the next.
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  // Participant sessions will live in localStorage; every test starts with it empty.
  localStorage.clear()
})
