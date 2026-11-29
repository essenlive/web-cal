# overcal

A personal calendar app built with Next.js + TypeScript. Merges events from multiple ICS/WebCal feeds (or local demo data) into one calendar, with per-event-type visual customisation, rule-based styling, quick-hide, and per-user themes.

It works in two ways with the same interface:

- **Client only** (default): no backend, all state lives in `localStorage`, optionally encrypted with a local password. Settings can be synced between devices peer-to-peer through a link (encrypted, via a relay that sees only ciphertext).
- **With a server** (self-hosted, set `ADMIN_TOKEN`): the server aggregates sources, serves one `.ics` feed per preset, keeps settings as the source of truth, writes events to CalDAV (e.g. Radicale) and hosts accounts created by invitation, each with its own data. Any client can point at it through a server address.

The UI reads what the server can do rather than asking for a mode. Deployment: [docs/deploy/cal.essenlive.me.md](docs/deploy/cal.essenlive.me.md) (image `ghcr.io/essenlive/web-cal`, `docker-compose.yml`, `.env.example`).

## Tech stack

- Next.js 16 (App Router) + React 19 + TypeScript 6
- Tailwind CSS 4 + Radix UI + lucide-react
- Zustand (persist middleware)
- date-fns

## Development

```bash
npm install
npm run dev     # next dev --turbopack
npm run build   # next build (ESLint gate disabled — see next.config.ts; run `npm run lint` separately)
npm run start   # serve the production build
npm run lint
```

## Learn more

- [docs/SERVER.md](docs/SERVER.md) — server reference: overview diagram, routes, SQLite tables, security model, tests.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — global architecture, persistence, and how each building block (event sync, display types, rules engine, quick hide, theming) works, linked to the spec that introduced it.
- [specs/](specs) — one folder per feature (spec, plan, data model, tasks), managed via [Spec Kit](.specify).
- [TODO.md](TODO.md) — backlog of ideas not yet turned into a spec.
