# Evidentia Frontend (React + TypeScript + Vite)

The single-page web console. Dark-mode first, accessible, built on a shadcn/ui +
Tailwind design system. Talks only to the backend REST API via a typed client.

## Stack

- **React 18 + TypeScript (strict)**, **Vite** build/dev server
- **Tailwind CSS** with CSS-variable design tokens (`src/index.css`)
- **shadcn/ui**-style primitives in `src/components/ui`
- **TanStack Query** for server state; **zustand** for auth/session
- **axios** client with automatic token refresh (`src/api/client.ts`)

## Layout

```
src/
├── api/          # axios client + TanStack Query hooks
├── components/
│   ├── ui/       # design-system primitives (button, card, badge)
│   └── layout/   # AppShell (sidebar + header)
├── pages/        # route views (Login, Dashboard, Cases, modules)
├── lib/          # utils (cn), auth store
├── types/        # shared API types (or generate from OpenAPI)
├── App.tsx       # router + providers + RequireAuth
└── main.tsx
```

## Develop

```bash
npm install
npm run dev        # http://localhost:5173 (proxies /api -> :8000)
```

## Quality

```bash
npm run lint
npm run typecheck
npm run test       # Vitest
npm run format
```

## Generate the API client from OpenAPI

```bash
npm run gen:api    # backend must be running on :8000
```
