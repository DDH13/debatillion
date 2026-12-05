"""initial schema

Revision ID: 0001_initial
Revises:
Create Date: 2026-12-05
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0001_initial"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

prompt_status = postgresql.ENUM("draft", "approved", "retired", name="prompt_status", create_type=False)
round_kind = postgresql.ENUM("daily", "pack", "unlimited", "archive", name="round_kind", create_type=False)
answer_outcome = postgresql.ENUM(
    "pending", "answered", "passed", "timed_out", name="answer_outcome", create_type=False
)


def _ts(name: str, nullable: bool = False, default: bool = True) -> sa.Column:
    return sa.Column(
        name,
        sa.DateTime(timezone=True),
        nullable=nullable,
        server_default=sa.func.now() if default else None,
    )


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    for enum in (prompt_status, round_kind, answer_outcome):
        enum.create(op.get_bind(), checkfirst=True)

    op.create_table(
        "players",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("token_hash", sa.Text(), nullable=False, unique=True),
        sa.Column("display_name", sa.Text()),
        _ts("created_at"),
        _ts("last_seen_at"),
    )
    op.create_table(
        "player_stats",
        sa.Column("player_id", sa.Uuid(), sa.ForeignKey("players.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("current_streak", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("best_streak", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("last_daily_date", sa.Date()),
        sa.Column("rounds_played", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("total_points", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("best_points", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_table(
        "packs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("slug", sa.Text(), nullable=False, unique=True),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("description", sa.Text()),
    )
    op.create_table(
        "prompts",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("pack_id", sa.Integer(), sa.ForeignKey("packs.id", ondelete="SET NULL")),
        sa.Column("text", sa.Text(), nullable=False, unique=True),
        sa.Column("rules_note", sa.Text()),
        sa.Column("status", prompt_status, nullable=False, server_default="draft"),
        sa.Column("min_sample", sa.Integer(), nullable=False, server_default="30"),
        _ts("created_at"),
    )
    op.create_index("ix_prompts_pack_id", "prompts", ["pack_id"])
    op.create_table(
        "answers",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("prompt_id", sa.Integer(), sa.ForeignKey("prompts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("display_text", sa.Text(), nullable=False),
        sa.Column("prior_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_gem", sa.Boolean(), nullable=False, server_default="false"),
        sa.UniqueConstraint("prompt_id", "display_text", name="uq_answers_prompt_display"),
    )
    op.create_table(
        "answer_aliases",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("answer_id", sa.Integer(), sa.ForeignKey("answers.id", ondelete="CASCADE"), nullable=False),
        sa.Column("prompt_id", sa.Integer(), sa.ForeignKey("prompts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("alias_norm", sa.Text(), nullable=False),
        sa.UniqueConstraint("prompt_id", "alias_norm", name="uq_answer_aliases_prompt_alias"),
    )
    op.create_index("ix_answer_aliases_answer_id", "answer_aliases", ["answer_id"])
    op.create_index(
        "ix_answer_aliases_alias_norm_trgm",
        "answer_aliases",
        ["alias_norm"],
        postgresql_using="gin",
        postgresql_ops={"alias_norm": "gin_trgm_ops"},
    )
    op.create_table(
        "rounds",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("kind", round_kind, nullable=False),
        sa.Column("number", sa.Integer()),
        sa.Column("round_date", sa.Date()),
        sa.Column("pack_id", sa.Integer(), sa.ForeignKey("packs.id", ondelete="SET NULL")),
        _ts("created_at"),
    )
    op.create_index(
        "uq_rounds_daily_date", "rounds", ["round_date"], unique=True, postgresql_where=sa.text("kind = 'daily'")
    )
    op.create_index(
        "uq_rounds_daily_number", "rounds", ["number"], unique=True, postgresql_where=sa.text("kind = 'daily'")
    )
    op.create_table(
        "round_prompts",
        sa.Column("round_id", sa.Integer(), sa.ForeignKey("rounds.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("position", sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column("prompt_id", sa.Integer(), sa.ForeignKey("prompts.id"), nullable=False),
        sa.Column("gem_answer_id", sa.Integer(), sa.ForeignKey("answers.id", ondelete="SET NULL")),
        sa.UniqueConstraint("round_id", "prompt_id", name="uq_round_prompts_round_prompt"),
        sa.CheckConstraint("position BETWEEN 1 AND 7", name="ck_round_prompts_position"),
    )
    op.create_index("ix_round_prompts_prompt_id", "round_prompts", ["prompt_id"])
    op.create_table(
        "plays",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("player_id", sa.Uuid(), sa.ForeignKey("players.id", ondelete="CASCADE"), nullable=False),
        sa.Column("round_id", sa.Integer(), sa.ForeignKey("rounds.id", ondelete="CASCADE"), nullable=False),
        sa.Column("counts_for_streak", sa.Boolean(), nullable=False, server_default="false"),
        _ts("started_at"),
        _ts("finished_at", nullable=True, default=False),
        sa.Column("total_points", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("final_total_points", sa.Integer()),
        sa.UniqueConstraint("player_id", "round_id", name="uq_plays_player_round"),
    )
    op.create_index("ix_plays_round_id", "plays", ["round_id"])
    op.create_table(
        "play_answers",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("play_id", sa.Uuid(), sa.ForeignKey("plays.id", ondelete="CASCADE"), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("prompt_id", sa.Integer(), sa.ForeignKey("prompts.id"), nullable=False),
        _ts("served_at", default=False),
        sa.Column("outcome", answer_outcome, nullable=False, server_default="pending"),
        sa.Column("answer_id", sa.Integer(), sa.ForeignKey("answers.id")),
        sa.Column("raw_text", sa.Text()),
        _ts("submitted_at", nullable=True, default=False),
        sa.Column("tier", sa.Text()),
        sa.Column("points", sa.Integer()),
        sa.Column("provisional", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("final_tier", sa.Text()),
        sa.Column("final_points", sa.Integer()),
        sa.UniqueConstraint("play_id", "position", name="uq_play_answers_play_position"),
    )
    op.create_index("ix_play_answers_answer_id", "play_answers", ["answer_id"])
    op.create_table(
        "answer_stats",
        sa.Column("prompt_id", sa.Integer(), sa.ForeignKey("prompts.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("answer_id", sa.Integer(), sa.ForeignKey("answers.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("count", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_index("ix_answer_stats_prompt_count", "answer_stats", ["prompt_id", "count"])
    op.create_table(
        "prompt_stats",
        sa.Column("prompt_id", sa.Integer(), sa.ForeignKey("prompts.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("total", sa.Integer(), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    for table in (
        "prompt_stats",
        "answer_stats",
        "play_answers",
        "plays",
        "round_prompts",
        "rounds",
        "answer_aliases",
        "answers",
        "prompts",
        "packs",
        "player_stats",
        "players",
    ):
        op.drop_table(table)
    for enum in (answer_outcome, round_kind, prompt_status):
        enum.drop(op.get_bind(), checkfirst=True)
