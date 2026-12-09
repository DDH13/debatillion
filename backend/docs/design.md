# Debatillion: backend design

> **December 2026: moved to Cloudflare Workers + D1.** The game design below is unchanged. The
> stack in "Approach", "Project layout" and "Verification" describes the original FastAPI +
> Postgres build, which is in git history. What changed in the port:
>
> - **Runtime:** TypeScript on a Worker (Hono). One Worker serves the frontend's static assets,
>   the `/v1` API and a nightly cron (schedule dailies, rescore yesterday).
> - **Database:** D1 (SQLite), `backend/migrations/0001_initial.sql`. Same tables and constraints.
>   Enums became `TEXT` + `CHECK`, timestamps became ISO-8601 UTC text, and ids for players and
>   plays became UUID strings.
> - **Transactions:** D1 has no interactive transactions, so `SELECT ... FOR UPDATE` is gone. A
>   request reads, decides, then commits its writes as one atomic `batch()`. State changes are
>   conditional (`WHERE outcome = 'pending'`, `WHERE finished_at IS NULL`, unique keys), and the
>   loser of a race gets the same 409 the row lock used to produce.
> - **Counters:** a trigger on `play_answers` increments `answer_stats` and then `prompt_stats` in
>   the same statement that accepts an answer, so a double submit can't count twice. The score is
>   computed from the distribution read just before (plus this answer). Two simultaneous accepts
>   of the same prompt may each miss the other's +1; the nightly rescore settles it.
> - **Fuzzy matching:** pg_trgm is replaced by a pg_trgm-compatible trigram `similarity()` in
>   TypeScript, run over the prompt's aliases (a few dozen rows). `test/golden.json` pins it,
>   `normalize()` and matching to the Postgres outputs.
> - **CLI:** `import-prompts` became `npm run seed` (through the admin API). `schedule-rounds` and
>   `rescore` became the cron plus the existing admin endpoints.

## Context
Debatillion is a debate-trivia web game that works like Krillion ([krillion.io](https://krillion.io)). Every day, all players get the same 7 open prompts, for example "Name a debater who has won a best speaker award". A player has 25 s per prompt to type a valid answer. The fewer other players who gave the same answer, the more points it scores. This plan covers the backend API and database only. The frontend comes later and uses the JSON API.

`/Users/dineth/Code/personal/debatillion` is empty, so there is no existing code to reuse.

**Mechanics copied from Krillion** (user asked for the same mechanics):
- One shared daily round of 7 prompts, resetting at midnight UTC. Each player plays it once.
- 25 s server-side clock per prompt. Answers are free text.
- An answer that isn't on the prompt's list is refused with no penalty, and the clock keeps running.
- When an answer is close to a valid one but misspelled, the server suggests the correct answer and the player confirms it.
- Pass or timeout scores 0. Speed earns no points.
- Score depends on rarity: the share of all answers to that prompt that were more popular than yours. There are 5 tiers worth 10/30/60/85/100 points.
- A daily streak. A logbook with dives played, average and best score.
- A share grid of coloured squares that doesn't reveal answers.
- An archive of past rounds. Playing one doesn't extend the streak, and it is scored against everyone who played that prompt.
- Themed packs and an unlimited mode (7 random prompts each time).
- A daily "gem" answer chosen by the curator and shown on the results screen.

**Original theming (my call):** the mechanics are the same, but the names and look are Debatillion's own. Krillion's ocean theme (Plankton, depth in metres, "One in a krillion") is not used. The tiers are Stock Argument 10 → Fine Point 30 → Rare Rebuttal 60 → Esoteric Theory 85 → Silver Bullet 100. A round is called a "Round", not a "Dive".

**Non-goals for v1:** multiplayer rooms or a party mode, OAuth or Google account linking, purchases and ads, the frontend, and a reverse mode where common answers win. The schema leaves room for these (an `auth_identities` table and more `round_kind` values can be added later).
**Anti-goals:** trusting the client's clock, putting answers in the share text, scoring answers that aren't on the curated list.

## Approach
- **Chosen:** FastAPI + SQLAlchemy 2.0 (async, asyncpg) + Alembic + Pydantic v2, with `uv` for dependencies. Postgres 17 with the `pg_trgm` extension for typo matching. Rarity counts live in a counter table that is updated in the same transaction as the answer.
- *Rejected:* Django + DRF. It is heavier, and its admin and ORM features aren't needed here, because content is authored as YAML and imported.
- *Rejected:* counting answers with `COUNT(*)` over all answer rows on every request. It is simpler, but slows down as answer volume grows.
- *Rejected:* fuzzy matching in Python with rapidfuzz. pg_trgm keeps matching inside a single indexed query.

## Database schema (Alembic `0001_initial`)
| Table | Key columns / constraints |
|---|---|
| `players` | `id uuid pk`, `token_hash text unique` (anonymous device token, SHA-256), `display_name null`, `created_at`, `last_seen_at` |
| `player_stats` | `player_id pk/fk`, `current_streak`, `best_streak`, `last_daily_date date`, `rounds_played`, `total_points`, `best_points` |
| `packs` | `id`, `slug unique`, `title`, `description` |
| `prompts` | `id`, `pack_id null fk`, `text`, `rules_note` (bracketed rules, e.g. "WUDC only"), `status enum(draft,approved,retired)`, `min_sample int default 30`, `created_at` |
| `answers` | `id`, `prompt_id fk`, `display_text`, `prior_count int default 0` (pseudo-count for a fair start), `unique(prompt_id, display_text)` |
| `answer_aliases` | `id`, `answer_id fk`, `prompt_id fk` (denormalized), `alias_norm text`; `unique(prompt_id, alias_norm)`; GIN `gin_trgm_ops` index on `alias_norm` |
| `rounds` | `id`, `kind enum(daily,pack,unlimited,archive)`, `number int null`, `round_date date null`; partial unique index on `round_date` and on `number` WHERE `kind='daily'` |
| `round_prompts` | `pk(round_id, position 1..7)`, `prompt_id fk`, `gem_answer_id null fk`, `unique(round_id, prompt_id)` |
| `plays` | `id`, `player_id fk`, `round_id fk`, `counts_for_streak bool`, `started_at`, `finished_at null`, `total_points`; partial unique `(player_id, round_id)` for daily rounds |
| `play_answers` | `id`, `play_id fk`, `position`, `prompt_id`, `served_at`, `outcome enum(pending,answered,passed,timed_out)`, `answer_id null fk`, `raw_text`, `submitted_at`, `tier`, `points`, `final_points null`; `unique(play_id, position)` |
| `answer_stats` | `pk(prompt_id, answer_id)`, `count int`; index `(prompt_id, count)` |
| `prompt_stats` | `prompt_id pk`, `total int` (accepted answers only; passes and timeouts don't count) |

## Core logic (`src/debatillion/services/`)
- **`normalize.py`**: NFKD unaccent, casefold, strip punctuation and articles, collapse whitespace. The same function is used when importing aliases and when matching input.
- **`matching.py`**: (1) exact match on `(prompt_id, alias_norm)`; (2) otherwise the best pg_trgm `similarity()` match above 0.55 → return `suggestion{answer_id, display_text}`; (3) otherwise `rejected`.
- **`scoring.py`**: `effective(a) = prior_count + count`. `percentile = Σ effective of answers with a higher count / Σ effective of all answers`. Tier thresholds are configurable constants: <0.40 Stock Argument, <0.70 Fine Point, <0.90 Rare Rebuttal, <0.98 Esoteric Theory, ≥0.98 Silver Bullet. Silver Bullet also needs `total ≥ min_sample`; below that a score is marked `provisional`. The `answer_stats` upsert (`count = count + 1`) and the read of the distribution happen in one transaction.
- **`clock.py`**: the server stamps `served_at`. An answer submitted after `served_at + 25 s + 2 s grace` is recorded as `timed_out`. The clock can be overridden in tests.
- **`streaks.py`**: when a daily play finishes (`counts_for_streak`), the streak continues if `last_daily_date == round_date - 1`, otherwise it resets to 1. Plays of archive, pack or unlimited rounds never change the streak.
- **`rescore.py`**: run after a day closes. It recomputes `final_points` for that day's daily plays from the settled distribution, so early players aren't scored against a near-empty pool. The logbook uses `final_points` when it is set and `points` otherwise.
- **`share.py`**: builds text like `Debatillion #42 🟦🟪⬛🟨🟩⬜🟦 345 pts 🔥5`, one square per tier and one for a miss.

## API (`/v1`, a bearer device token identifies the player)
- `POST /players`: create an anonymous player and return a token once.
- `GET /rounds/today`, `GET /rounds/{number}`, `GET /archive?page=`: round metadata and whether this player has played it.
- `POST /rounds/{id}/plays`: start a play. Returns 409 if the daily is already played.
- `POST /packs/{slug}/plays`, `POST /unlimited/plays`: create a round of 7 approved prompts the player hasn't seen, then start a play.
- `POST /plays/{id}/prompts/{pos}/serve`: return the prompt text and rules, and start the clock.
- `POST /plays/{id}/prompts/{pos}/answer {text, confirm_answer_id?}` → `accepted{tier,points,provisional}` | `suggestion` | `rejected` | `timed_out`. Can be retried until accepted or until time runs out.
- `POST /plays/{id}/prompts/{pos}/pass`
- `POST /plays/{id}/finish` and `GET /plays/{id}/results`: per prompt, your answer, its tier and count, the top 5 answers with their shares, and the gem; also the share text and `house`: how many finished the round, the share of the others you beat (`better_than`), and 14 buckets of their totals for a histogram.
- `GET /me/logbook`: streak, rounds played, average, best.
- Admin (an `X-Admin-Key` env secret): `POST /admin/prompts/import` (YAML/JSON), `POST /admin/rounds/schedule?days=N`, `POST /admin/rounds/{id}/rescore`, plus content CRUD (`/admin/prompts`, `/admin/answers`) and per-prompt CSV answer import for the UI's admin console.

## Project layout
```
pyproject.toml  docker-compose.yml (postgres:17)  alembic.ini  alembic/versions/0001_initial.py
src/debatillion/{main.py, config.py (pydantic-settings), db.py}
src/debatillion/models/{player,content,round,play,stats}.py
src/debatillion/schemas/*.py
src/debatillion/api/{deps,players,rounds,plays,packs,me,admin}.py
src/debatillion/services/{normalize,matching,scoring,clock,streaks,rescore,share,scheduling}.py
src/debatillion/cli.py   (typer: import-prompts, schedule-rounds, rescore)
seed/prompts.yaml        (~30 debate prompts with answers, aliases, priors; e.g. WUDC best speakers, debate formats, famous motions)
tests/unit/*  tests/integration/*  (real Postgres via docker compose)
docs/design.md           (copy of this design)
```
I'll also run `git init`, because the folder isn't a repo yet.

## Builder's calls (adjust if wrong)
- Anonymous device-token players, like Krillion. Clearing the token lets someone replay the daily, which is accepted for v1.
- Rarity is counted per prompt across all modes. Daily prompts are new on their day, so a daily is effectively scored against that day's players.
- Tier thresholds and point values are config constants.
- One prompt's answers can't be split up for counting; every alias counts toward its canonical answer.

## Verification
1. `docker compose up -d db && uv run alembic upgrade head`
2. `uv run debatillion import-prompts seed/prompts.yaml && uv run debatillion schedule-rounds --days 7`
3. `uv run pytest`. Unit tests cover normalize, scoring tiers and boundaries, streak transitions and share text. Integration tests (httpx `AsyncClient` against real Postgres) cover:
   - a full daily play: a wrong answer is refused and the clock keeps running, a typo gets a suggestion and confirm accepts it, a pass, and a timeout using the fake clock;
   - a second daily play returns 409;
   - an archive play doesn't change the streak;
   - concurrent answers keep the counters consistent;
   - a simulation of 200 players with a skewed answer mix gives the expected tiers, and rescore updates `final_points`.
4. `uv run uvicorn debatillion.main:app`, then use curl to create a player, play today's round end to end, and check `/results` and the share string.
