-- Debatillion schema for Cloudflare D1 (SQLite).
--
-- Conventions: timestamps are UTC ISO-8601 strings with milliseconds
-- ("2026-03-10T12:00:00.000Z"), so they sort as text; dates are "YYYY-MM-DD";
-- booleans are 0/1; player and play ids are UUID strings.
-- Ported from the Postgres/Alembic schema (0001_initial + 0002_answer_trivia).

CREATE TABLE players (
    id           TEXT PRIMARY KEY,
    token_hash   TEXT NOT NULL UNIQUE,
    display_name TEXT,
    created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE player_stats (
    player_id       TEXT PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
    current_streak  INTEGER NOT NULL DEFAULT 0,
    best_streak     INTEGER NOT NULL DEFAULT 0,
    last_daily_date TEXT,
    rounds_played   INTEGER NOT NULL DEFAULT 0,
    total_points    INTEGER NOT NULL DEFAULT 0,
    best_points     INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE packs (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    slug        TEXT NOT NULL UNIQUE,
    title       TEXT NOT NULL,
    description TEXT
);

CREATE TABLE prompts (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    pack_id    INTEGER REFERENCES packs (id) ON DELETE SET NULL,
    text       TEXT NOT NULL UNIQUE,
    rules_note TEXT,
    status     TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'retired')),
    min_sample INTEGER NOT NULL DEFAULT 30,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX ix_prompts_pack_id ON prompts (pack_id);

CREATE TABLE answers (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    prompt_id    INTEGER NOT NULL REFERENCES prompts (id) ON DELETE CASCADE,
    display_text TEXT NOT NULL,
    prior_count  INTEGER NOT NULL DEFAULT 0,
    is_gem       INTEGER NOT NULL DEFAULT 0,
    trivia       TEXT,
    CONSTRAINT uq_answers_prompt_display UNIQUE (prompt_id, display_text)
);

-- Fuzzy matching compares against a prompt's aliases in the Worker (pg_trgm-compatible
-- similarity), so lookups here are always by prompt.
CREATE TABLE answer_aliases (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    answer_id  INTEGER NOT NULL REFERENCES answers (id) ON DELETE CASCADE,
    prompt_id  INTEGER NOT NULL REFERENCES prompts (id) ON DELETE CASCADE,
    alias_norm TEXT NOT NULL,
    CONSTRAINT uq_answer_aliases_prompt_alias UNIQUE (prompt_id, alias_norm)
);
CREATE INDEX ix_answer_aliases_answer_id ON answer_aliases (answer_id);

CREATE TABLE rounds (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    kind       TEXT NOT NULL CHECK (kind IN ('daily', 'pack', 'unlimited', 'archive')),
    number     INTEGER,
    round_date TEXT,
    pack_id    INTEGER REFERENCES packs (id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE UNIQUE INDEX uq_rounds_daily_date ON rounds (round_date) WHERE kind = 'daily';
CREATE UNIQUE INDEX uq_rounds_daily_number ON rounds (number) WHERE kind = 'daily';

CREATE TABLE round_prompts (
    round_id      INTEGER NOT NULL REFERENCES rounds (id) ON DELETE CASCADE,
    position      INTEGER NOT NULL CHECK (position BETWEEN 1 AND 7),
    prompt_id     INTEGER NOT NULL REFERENCES prompts (id),
    gem_answer_id INTEGER REFERENCES answers (id) ON DELETE SET NULL,
    PRIMARY KEY (round_id, position),
    CONSTRAINT uq_round_prompts_round_prompt UNIQUE (round_id, prompt_id)
);
CREATE INDEX ix_round_prompts_prompt_id ON round_prompts (prompt_id);

CREATE TABLE plays (
    id                 TEXT PRIMARY KEY,
    player_id          TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    round_id           INTEGER NOT NULL REFERENCES rounds (id) ON DELETE CASCADE,
    counts_for_streak  INTEGER NOT NULL DEFAULT 0,
    started_at         TEXT NOT NULL,
    finished_at        TEXT,
    total_points       INTEGER NOT NULL DEFAULT 0,
    final_total_points INTEGER,
    CONSTRAINT uq_plays_player_round UNIQUE (player_id, round_id)
);
CREATE INDEX ix_plays_round_id ON plays (round_id);

CREATE TABLE play_answers (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    play_id      TEXT NOT NULL REFERENCES plays (id) ON DELETE CASCADE,
    position     INTEGER NOT NULL,
    prompt_id    INTEGER NOT NULL REFERENCES prompts (id),
    served_at    TEXT NOT NULL,
    outcome      TEXT NOT NULL DEFAULT 'pending'
                 CHECK (outcome IN ('pending', 'answered', 'passed', 'timed_out')),
    answer_id    INTEGER REFERENCES answers (id),
    raw_text     TEXT,
    submitted_at TEXT,
    tier         TEXT,
    points       INTEGER,
    provisional  INTEGER NOT NULL DEFAULT 0,
    final_tier   TEXT,
    final_points INTEGER,
    CONSTRAINT uq_play_answers_play_position UNIQUE (play_id, position)
);
CREATE INDEX ix_play_answers_answer_id ON play_answers (answer_id);
CREATE INDEX ix_play_answers_prompt_id ON play_answers (prompt_id);

CREATE TABLE answer_stats (
    prompt_id INTEGER NOT NULL REFERENCES prompts (id) ON DELETE CASCADE,
    answer_id INTEGER NOT NULL REFERENCES answers (id) ON DELETE CASCADE,
    count     INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (prompt_id, answer_id)
);
CREATE INDEX ix_answer_stats_prompt_count ON answer_stats (prompt_id, count);

CREATE TABLE prompt_stats (
    prompt_id INTEGER PRIMARY KEY REFERENCES prompts (id) ON DELETE CASCADE,
    -- Accepted answers only; passes and timeouts are not counted.
    total     INTEGER NOT NULL DEFAULT 0
);

-- Rarity counters move in the same statement that accepts an answer. The accepting
-- UPDATE only matches a still-pending row, so a double submit can never count twice.
-- answer_stats is always written before prompt_stats.
CREATE TRIGGER trg_play_answers_count_accepted
AFTER UPDATE OF outcome ON play_answers
WHEN OLD.outcome = 'pending' AND NEW.outcome = 'answered' AND NEW.answer_id IS NOT NULL
BEGIN
    INSERT INTO answer_stats (prompt_id, answer_id, count) VALUES (NEW.prompt_id, NEW.answer_id, 1)
        ON CONFLICT (prompt_id, answer_id) DO UPDATE SET count = count + 1;
    INSERT INTO prompt_stats (prompt_id, total) VALUES (NEW.prompt_id, 1)
        ON CONFLICT (prompt_id) DO UPDATE SET total = total + 1;
END;
