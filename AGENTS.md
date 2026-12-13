# AGENTS.md

Notes for coding agents working on this repo. It holds both halves of Debatillion:

- `backend/`: the JSON API under `/v1`, a Cloudflare Worker (TypeScript, Hono) on D1 (SQLite).
- `frontend/`: the React + Vite client. It calls `/v1` on the same origin.

One Worker (`wrangler.jsonc` at the root) serves `frontend/dist`, the API and a nightly cron.
The game design and its rationale are in `backend/docs/design.md`. Setup and deploy are in `README.md`.

## Commands (run from the repo root)

```bash
npm install                 # root + backend/ + frontend/ (separate lockfiles, no workspaces)
npm test                    # backend (Vitest in workerd + local D1) then frontend
npm run typecheck
npm run db:migrate          # apply backend/migrations to the local D1 (.wrangler/state)
npm run dev                 # wrangler dev on :8787 + Vite on :5183
npm run seed                # import backend/seed/prompts.yaml via the admin API, schedule 7 dailies
npx wrangler deploy --dry-run
```

`npm run deploy`, `db:migrate:remote`, `db:reset:remote` (wipes all production data) and
`seed -- --url <deployed>` touch production; only run them when asked. The admin key comes from `.dev.vars` locally and the `ADMIN_KEY` secret in production.

Use npm 10's `npm ci`/`npm install` with the committed lockfiles. Resolving the backend's
dependency tree from scratch crashes npm 10's peer resolver (`edgesOut` error); `npx npm@11 install`
works for adding packages.

## Testing

- Backend tests run inside workerd via `@cloudflare/vitest-plugin` against a real local D1. The
  migrations are applied in `test/setup.ts`. `useClient()` in `test/helpers.ts` empties every
  table before each test. `{ content: true }` loads 22 interchangeable test prompts that share
  the same answers.
- Time is controlled with `FakeClock` (start `2026-03-10 12:00 UTC`), passed through
  `createApp({ clock })`. Never call `Date.now()`/`new Date()` in game logic. Take a `Clock`.
- `test/golden.json` was recorded from the original Python + Postgres implementation. If a
  parity test fails, the port drifted. Don't regenerate the file to make it pass.

## Layout

- `backend/migrations/`: plain SQL migrations for D1. `backend/src/services/`: all game logic.
- Route handlers in `backend/src/routes/` stay thin: validate input, call a service, return JSON.
- `services/errors.ts`: `GameError(status, code, message, extra)` renders as `{"error", "detail", ...}`.
  `HttpError` renders as `{"detail": ...}` (auth 401/403, validation 422).
- `backend/src/schemas.ts`: request bodies (zod/mini). Response shapes live with the services.

## Rules worth knowing

- **API contract:** the frontend depends on the exact paths, JSON shapes and status codes. In
  particular the 401 `detail` strings `"Missing bearer token"` and `"Unknown token"` are matched
  in `frontend/src/api/client.ts`.
- **Schema changes:** add a new numbered file in `backend/migrations/`. Never edit
  `0001_initial.sql` once it has been applied remotely.
- **D1 has no interactive transactions.** Read, decide in code, then send every write in one
  `db.batch([...])` (atomic). Make racing state changes conditional
  (`... WHERE outcome = 'pending'`, `... WHERE finished_at IS NULL`, unique keys) and check
  `meta.changes`. Keep the statement count per request low: use set-based SQL with `json_each(?)`
  rather than one statement per row.
- **Clock:** only the server's clock counts. `served_at` is stamped by the server, and re-serving
  a prompt returns the original `served_at`. An answer after 25 s + 2 s grace is `timed_out`.
  Never accept a client timestamp.
- **Scoring:** an answer with fixed `points` (10/30/60/85/100, set by the importer from the
  sheet) always scores exactly that tier, never provisional, whatever players pick. The Wrapped
  seed sets points on every answer. Answers without `points` are scored by rarity: counters move in the trigger `trg_play_answers_count_accepted` (answer_stats
  before prompt_stats) when an answer is accepted. `effective = prior_count + count`. Tier
  thresholds and points are constants in `services/scoring.ts`. Below `min_sample` a score is
  provisional and can't reach Silver Bullet. The points shown when a player answers are final:
  the nightly cron does not rescore. Only a manual `POST /admin/rounds/{id}/rescore` sets
  `final_points`, which results and the logbook then prefer.
- **Matching:** `normalize()` must be used for both imported aliases and player input. Any change
  to it means existing aliases must be re-imported. Fuzzy matches are only ever *suggestions*;
  a confirm is accepted only if the typed text still maps to that answer id.
- **Streaks:** only a play of today's daily (`counts_for_streak`) changes the streak. Archive
  plays never do.
- **Modes:** dailies and archive plays of past dailies only. Packs and Unlimited were removed
  (and `0001_initial.sql` was rewritten once, with the databases reset, to drop them).
- **Share text:** it never contains answers.
- **Theming:** the mechanics follow Krillion, but names and copy are Debatillion's own (Rounds,
  tiers from Stock Argument to Silver Bullet). Don't bring in Krillion's ocean terminology.

## Content

Prompts are curated YAML (`backend/seed/prompts.yaml`). The format is documented at the top of
`backend/src/services/importer.ts`. It is parsed as YAML 1.1, like PyYAML, so quote values like
`yes`/`no`/`on`. Importing is idempotent: prompts are keyed by text and answers by display text,
and nothing gets deleted. In flow-style YAML, quote any display text that contains
`, ? ' : & ! #`. Lists you aren't sure are accurate go in as `status: draft`.

The admin console can also fill one prompt's answers from a Google Sheet tab shared as "anyone
with the link" (`services/sheetImport.ts`: same layout as the curated sheet, written through
`importContent`). The Worker fetches the tab's CSV export through `ctx.fetch`, which tests replace
with the fake in `makeClient().sheets`.

Admins can hand-pick each day's prompts (`services/schedule.ts`, `/admin/schedule`). A day
can change only while it isn't past and no play has started; writes are conditional on that.
After any change the open rounds are renumbered by date, so `#N` stays in date order without
moving a number anyone has seen. Days left empty are filled by the nightly job with prompts no
daily has used yet; once those run out, an empty day has no round.
