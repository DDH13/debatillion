import enum
import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from debatillion.models.base import Base, pg_enum


class AnswerOutcome(enum.Enum):
    pending = "pending"
    answered = "answered"
    passed = "passed"
    timed_out = "timed_out"


class Play(Base):
    __tablename__ = "plays"
    # One play per player per round. Pack/unlimited rounds are per-player anyway,
    # so a full constraint covers the "daily once" rule (including archive replays).
    __table_args__ = (UniqueConstraint("player_id", "round_id", name="uq_plays_player_round"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    player_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("players.id", ondelete="CASCADE"))
    round_id: Mapped[int] = mapped_column(ForeignKey("rounds.id", ondelete="CASCADE"), index=True)
    counts_for_streak: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    total_points: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # Set by rescore once the day's distribution has settled.
    final_total_points: Mapped[int | None] = mapped_column(Integer)


class PlayAnswer(Base):
    __tablename__ = "play_answers"
    __table_args__ = (UniqueConstraint("play_id", "position", name="uq_play_answers_play_position"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    play_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("plays.id", ondelete="CASCADE"))
    position: Mapped[int] = mapped_column(Integer)
    prompt_id: Mapped[int] = mapped_column(ForeignKey("prompts.id"))
    served_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    outcome: Mapped[AnswerOutcome] = mapped_column(
        pg_enum(AnswerOutcome, "answer_outcome"), default=AnswerOutcome.pending, server_default="pending"
    )
    answer_id: Mapped[int | None] = mapped_column(ForeignKey("answers.id"), index=True)
    raw_text: Mapped[str | None] = mapped_column(Text)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    tier: Mapped[str | None] = mapped_column(Text)
    points: Mapped[int | None] = mapped_column(Integer)
    provisional: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    final_tier: Mapped[str | None] = mapped_column(Text)
    final_points: Mapped[int | None] = mapped_column(Integer)
