# Debatillion

A daily debate-trivia game. Every day all players get the same seven open prompts, with 25 seconds
each to name a valid answer. The rarer the answer, the more it scores.

| Folder | What it is |
|---|---|
| [`backend/`](backend) | The JSON API under `/v1`: a Cloudflare Worker (Hono + D1). See [`backend/README.md`](backend/README.md) |
| [`frontend/`](frontend) | The React + Vite web client. See [`frontend/README.md`](frontend/README.md) |
| [`wrangler.jsonc`](wrangler.jsonc) | The one Worker that serves the built frontend, the API and a nightly cron |
| [`scripts/seed.mjs`](scripts/seed.mjs) | Imports `backend/seed/prompts.yaml` through the admin API and schedules dailies |

Both halves used to be separate repos (`debatillion` and `debatillion-ui`). They were merged with
their full history: `git log -- frontend/` and `git log --follow backend/<file>` still show the
original commits. The backend was FastAPI + Postgres until it was ported to Workers + D1; that
version is in the history before the `cloudflare-d1` work.

## How it runs on Cloudflare

```
browser ──► Worker "debatillion"
             ├─ static assets (frontend/dist): /, /play/…, /admin … served without running the Worker
             ├─ /v1/*, /health ──► Hono API ──► D1 (SQLite) database "debatillion"
             └─ cron 00:05 UTC ──► schedule 7 days of dailies
```

Everything is same-origin, so there's no CORS. The free plan covers a few hundred daily players:
100k Worker requests/day, and D1's 5M rows read and 100k rows written per day. If you ever see
"exceeded CPU" errors, the Workers Paid plan ($5/month) raises the CPU limit with no code change.

## Develop

Node 20+ (`frontend/.nvmrc` pins 22).

```sh
npm install                 # installs root, backend/ and frontend/ (each has its own lockfile)
npm run db:migrate          # create the local D1 database (.wrangler/state)
echo 'ADMIN_KEY=dev-admin-key' > .dev.vars   # local admin key
npm run dev                 # Worker on :8787 + Vite on :5183 (proxies /v1 to the Worker)
npm run seed                # in another terminal: import seed content, schedule 7 dailies
```

Open http://localhost:5183. The admin console is at `/admin` (it asks for the admin key).

| Script | |
|---|---|
| `npm test` | backend (Vitest inside workerd, real local D1) and frontend suites |
| `npm run typecheck` | both halves |
| `npm run build` | build the frontend into `frontend/dist` |
| `npm run dev:api` | just the Worker; it also serves `frontend/dist` if it has been built |
| `npm run db:migrate[:remote]` | apply `backend/migrations` to the local or the deployed D1 |
| `npm run deploy` | build the frontend and deploy the Worker |
| `npm run db:reset[:remote]` | drop every table, re-migrate, reseed `backend/seed/wrapped.yaml` (the sheet's prompts) and schedule 7 dailies |

To run the nightly job locally while `npm run dev:api` is up:

```sh
curl -X POST 'http://localhost:8787/cdn-cgi/local/explorer/api/local/scheduled?worker=debatillion' \
  -H 'content-type: application/json' -d '{"cron":"5 0 * * *"}'
```

## First deploy

```sh
npx wrangler login
npx wrangler d1 create debatillion        # copy the database_id into wrangler.jsonc
npm run db:migrate:remote
npx wrangler secret put ADMIN_KEY         # pick a long random value
npm run deploy                            # prints https://debatillion.<your-subdomain>.workers.dev
ADMIN_KEY=<the key> npm run seed -- --url https://debatillion.<your-subdomain>.workers.dev
```

After that, `npm run deploy` ships both halves.

To wipe production and reseed it (every player, play and streak is lost), put `PROD_URL=` and
`PROD_ADMIN_KEY=` in `.dev.vars` and run `npm run db:reset:remote`; it asks you to type the
database name first. Add `-- --sheet "Wrapped krillion answers.xlsx"` to regenerate
`backend/seed/wrapped.yaml` from the sheet (File → Download → .xlsx) before seeding. Schema changes go in a new file in
`backend/migrations/`; run `npm run db:migrate:remote` before deploying code that needs it.
To use your own domain, add it under the Worker's *Settings → Domains & Routes* in the dashboard.
