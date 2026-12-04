# Board Game Hub — frontend

React + TypeScript + Vite, styled with Tailwind CSS v4.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server on http://localhost:5173; `/api` is proxied to the backend on http://localhost:8080 |
| `npm run build` | Type-check (`tsc -b`) and build to `dist/` |
| `npm run preview` | Serve the production build (same `/api` proxy) |
| `npm run lint` | ESLint (type-aware `typescript-eslint` strict rules) |
| `npm test` | Run the Vitest suite once (`npm run test:watch` to watch) |

## Layout

```
src/
  app/        providers, routes, layout, TanStack Query client
  components/ shared UI components (form fields, forms)
  pages/      route pages
  test/       test setup and helpers
  index.css   Tailwind import and design tokens (@theme)
```
