import enum
from datetime import date, datetime

from sqlalchemy import CheckConstraint, Date, ForeignKey, Index, Integer, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from debatillion.models.base import Base, created_at_column, pg_enum


class RoundKind(enum.Enum):
    daily = "daily"
    pack = "pack"
    unlimited = "unlimited"
    archive = "archive"  # reserved; archive plays reuse the original daily round


class Round(Base):
    __tablename__ = "rounds"
    __table_args__ = (
        Index("uq_rounds_daily_date", "round_date", unique=True, postgresql_where=text("kind = 'daily'")),
        Index("uq_rounds_daily_number", "number", unique=True, postgresql_where=text("kind = 'daily'")),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[RoundKind] = mapped_column(pg_enum(RoundKind, "round_kind"))
    number: Mapped[int | None] = mapped_column(Integer)
    round_date: Mapped[date | None] = mapped_column(Date)
    pack_id: Mapped[int | None] = mapped_column(ForeignKey("packs.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = created_at_column()


class RoundPrompt(Base):
    __tablename__ = "round_prompts"
    __table_args__ = (
        UniqueConstraint("round_id", "prompt_id", name="uq_round_prompts_round_prompt"),
        CheckConstraint("position BETWEEN 1 AND 7", name="ck_round_prompts_position"),
    )

    round_id: Mapped[int] = mapped_column(ForeignKey("rounds.id", ondelete="CASCADE"), primary_key=True)
    position: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    prompt_id: Mapped[int] = mapped_column(ForeignKey("prompts.id"), index=True)
    gem_answer_id: Mapped[int | None] = mapped_column(ForeignKey("answers.id", ondelete="SET NULL"))
