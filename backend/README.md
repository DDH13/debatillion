# Debatillion backend

A daily debate-trivia game. Every day, all players get the same 7 open prompts and have 25 seconds each to type a valid answer. Rarer answers score more points. This is the FastAPI + Postgres backend. The full design is in [`docs/design.md`](docs/design.md).

## Quick start

```bash
cp .env.example .env                 # adjust DB URLs / admin key
docker compose up -d db              # Postgres 17 (any Postgres ≥13 with pg_trgm works)
uv sync
uv run alembic upgrade head
uv run debatillion import-prompts seed/prompts.yaml
uv run debatillion schedule-rounds --days 7
uv run debatillion serve    # http://localhost:8010/docs (port: DEBATILLION_PORT)
```

## Tests

```bash
uv run pytest
```

The test suite drops and recreates the database named in `DEBATILLION_TEST_DATABASE_URL`, runs the real Alembic migration, and then runs the unit tests and the HTTP integration tests against it.

## Operations

- **Daily rounds**: `schedule-rounds` creates future dailies from approved prompts that haven't been in a daily yet. If no daily was scheduled for today, `GET /v1/rounds/today` creates one on demand. When the content runs out, it returns 503 `no_round`.
- **Rescore**: after a day closes, run `uv run debatillion rescore` (it rescores yesterday's daily by default). This recomputes `final_points` against the settled answer distribution. Results and the logbook show final points once they exist.
- **Content**: content is authored in YAML (the format is documented in `src/debatillion/services/importer.py`). Importing is idempotent. Prompts are matched by text and answers by display text. Admins can also import over HTTP with `POST /v1/admin/prompts/import` and the `X-Admin-Key` header. The UI's `/admin` console edits prompts and answers directly and imports one prompt's answers from CSV (`answer,score,trivia`; the format is documented in `src/debatillion/services/admin_content.py`). Played prompts and answers can't be deleted: retire the prompt instead.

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
