# Debatillion UI

The web client for [Debatillion](../backend), a daily debate-trivia round. Every day all
players get the same seven open prompts. Each prompt gives you 25 seconds to name a valid answer,
and the rarer your answer, the more votes it wins.

React 18 + Vite + TypeScript, hand-written CSS, no UI kit. The look is a pixel debating chamber
on a CRT. Design notes: `docs/superpowers/specs/2026-12-05-debatillion-ui-design.md`.

## Run it

You need Node 18+ (`.nvmrc` pins 22) and the backend running on `http://localhost:8010`.

```sh
# backend (in ../backend)
docker compose up -d db
uv run alembic upgrade head
uv run debatillion import-prompts seed/prompts.yaml
uv run debatillion schedule-rounds --days 7
uv run uvicorn debatillion.main:app

# this app (in frontend/)
npm install
npm run dev          # http://localhost:5183
```

The backend has no CORS middleware, so the Vite dev server proxies `/v1` to it. Point it at
another backend with `VITE_API_TARGET=http://host:port npm run dev`. In production, serve
`dist/` from the same origin as the API (or add CORS to the backend).

## Scripts

| | |
|---|---|
| `npm run dev` | dev server with the `/v1` proxy |
| `npm test` | Vitest suites (API client, tiers, resume, play reducer, countdown, Play page) |
| `npm run build` | typecheck and production build |
| `npm run typecheck` | `tsc --noEmit` |

## How it fits the backend

- **Identity.** The first request creates an anonymous player (`POST /v1/players`). Its token
  lives in `localStorage` under `debatillion.token`. If the server stops recognising it, the
  client creates a new player and retries once.
- **The server owns the clock.** Serving a prompt starts its 25 s on the server. The fuse is
  display only. At local zero the client calls `pass`. The server's grace period decides whether
  that's recorded as passed or timed out; both are a miss.
- **No hidden clocks.** A prompt is only served when the player presses NEXT. Because serving an
  unserved position starts its clock and there's no read-only play view, the device records how
  far it got in `debatillion.play.<playId>` (`served` before each serve call, `resolved` after
  each outcome). On reload it re-serves only a prompt it had already opened.
- **Round length** comes from the round (`prompt_count`), not a fixed seven: packs can be shorter.
- **Share text** is the backend's `share_text` (squares and points, never answers) plus the site URL.

## Layout

```
src/api/        typed fetch client, endpoint functions, response types
src/game/       tiers, play reducer, resume progress, countdown, start-play hook
src/components/ chamber scene, CRT overlay, fuse, podium meter, stamp, grid, menu…
src/pages/      Home, Play, Results, Archive, Packs, Logbook, How to play, Unlimited
src/styles/     tokens, CRT layer, global styles
```
