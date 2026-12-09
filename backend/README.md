# Debatillion backend

The JSON API under `/v1`, running as a Cloudflare Worker (TypeScript, [Hono](https://hono.dev))
on a D1 (SQLite) database. The game design is in [`docs/design.md`](docs/design.md). Setup, local
development and deployment are in the [root README](../README.md).

## Layout

```
migrations/      D1 schema (plain SQL, applied with `wrangler d1 migrations apply`)
seed/            curated prompts (YAML)
src/index.ts     Worker entry: fetch (API) and scheduled (nightly cron)
src/app.ts       createApp({ clock }): routes, error rendering
src/routes/      game.ts (player-facing), admin.ts (X-Admin-Key), util.ts (auth, validation)
src/services/    all game logic: gameplay, rounds, scoring, matching, normalize, trigram,
                 streaks, share, rescore, importer, adminContent, csv, players, clock, errors
src/db.ts        D1 helpers and row types
test/            Vitest inside workerd against a real local D1 (unit/, integration/)
```

## Tests

```sh
npm test            # from backend/, or `npm test` at the root for both halves
```

Each integration test starts from an empty database and drives time with `FakeClock`
(starting 2026-03-10 12:00 UTC). `test/golden.json` pins `normalize()`, the trigram
similarity and answer matching to the outputs of the original Python + Postgres (pg_trgm)
implementation.

## Operations

- **Daily rounds**: the cron schedules dailies 7 days ahead from approved prompts that haven't
  been in a daily yet. If none exists for today, `GET /v1/rounds/today` creates one on demand.
  When content runs out it returns 503 `no_round`. `POST /v1/admin/rounds/schedule?days=N`
  schedules by hand.
- **Rescore**: the cron rescores yesterday's daily against the settled answer distribution
  (`final_points`). Results and the logbook show final points once they exist.
  `POST /v1/admin/rounds/{id}/rescore` does it by hand.
- **Content**: authored in YAML (format at the top of `src/services/importer.ts`) and imported
  with `npm run seed` or `POST /v1/admin/prompts/import`. Importing is idempotent: prompts are
  matched by text and answers by display text. The frontend's `/admin` console edits prompts and
  answers and imports one prompt's answers from CSV (`answer,score,trivia`, format at the top of
  `src/services/adminContent.ts`). Played prompts and answers can't be deleted: retire the prompt.
- **Data**: `npx wrangler d1 execute debatillion --remote --command "SELECT ..."` for ad-hoc
  queries; D1 Time Travel restores the database to any minute in the last 30 days.

## API sketch (`/v1`, `Authorization: Bearer <device token>`)

| | |
|---|---|
| `POST /players` | create an anonymous player; returns the token once |
| `GET /rounds/today`, `GET /rounds/{number}`, `GET /archive?page=` | round metadata + whether you've played it |
| `POST /rounds/{id}/plays` | start a daily (today: counts for streak) or archive play |
| `POST /packs/{slug}/plays`, `POST /unlimited/plays`, `GET /packs` | personal rounds |
| `POST /plays/{id}/prompts/{pos}/serve` | reveal prompt, start its 25 s server clock |
| `POST /plays/{id}/prompts/{pos}/answer` `{text, confirm_answer_id?}` | `accepted` / `suggestion` / `rejected` / `timed_out` |
| `POST /plays/{id}/prompts/{pos}/pass` | |
| `POST /plays/{id}/finish`, `GET /plays/{id}/results` | per-prompt results, top answers, gem, share text |
| `GET /me/logbook` | streak, rounds played, average, best |
| `POST /admin/prompts/import`, `POST /admin/rounds/schedule?days=N`, `POST /admin/rounds/{id}/rescore` | admin (`X-Admin-Key`) |
| `GET/POST /admin/prompts`, `GET/PATCH/DELETE /admin/prompts/{id}`, `POST /admin/prompts/{id}/answers`, `PATCH/DELETE /admin/answers/{id}`, `POST /admin/prompts/{id}/answers/import?dry_run=` (CSV) | admin (`X-Admin-Key`) |

Errors are `{"error": code, "detail": message, ...}` for game rules, and `{"detail": ...}` for
auth (401/403) and request validation (422).
