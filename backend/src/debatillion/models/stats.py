from sqlalchemy import ForeignKey, Index, Integer
from sqlalchemy.orm import Mapped, mapped_column

from debatillion.models.base import Base


class AnswerStat(Base):
    __tablename__ = "answer_stats"
    __table_args__ = (Index("ix_answer_stats_prompt_count", "prompt_id", "count"),)

    prompt_id: Mapped[int] = mapped_column(ForeignKey("prompts.id", ondelete="CASCADE"), primary_key=True)
    answer_id: Mapped[int] = mapped_column(ForeignKey("answers.id", ondelete="CASCADE"), primary_key=True)
    count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")


class PromptStat(Base):
    __tablename__ = "prompt_stats"

    prompt_id: Mapped[int] = mapped_column(ForeignKey("prompts.id", ondelete="CASCADE"), primary_key=True)
    # Accepted answers only; passes and timeouts are not counted.
    total: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
