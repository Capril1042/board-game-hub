import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

/**
 * The Spring Boot backend in development. Requests to /api on the Vite server are forwarded
 * there, so the browser only ever talks to one origin and the backend needs no CORS setup.
 */
const API_TARGET = 'http://localhost:8080'

const apiProxy = {
  '/api': {
    target: API_TARGET,
    // Keep the browser's Host header, so URLs the backend builds (such as the Location header
    // of a created game night) point back at the Vite server rather than at port 8080.
    changeOrigin: false,
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: apiProxy,
  },
  // `npm run preview` serves the production build; proxy it the same way.
  preview: {
    proxy: apiProxy,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
