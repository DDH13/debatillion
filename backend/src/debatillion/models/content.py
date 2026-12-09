import enum
from datetime import datetime

from sqlalchemy import Boolean, ForeignKey, Index, Integer, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from debatillion.models.base import Base, created_at_column, pg_enum


class PromptStatus(enum.Enum):
    draft = "draft"
    approved = "approved"
    retired = "retired"


class Pack(Base):
    __tablename__ = "packs"

    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(Text, unique=True)
    title: Mapped[str] = mapped_column(Text)
    description: Mapped[str | None] = mapped_column(Text)


class Prompt(Base):
    __tablename__ = "prompts"

    id: Mapped[int] = mapped_column(primary_key=True)
    pack_id: Mapped[int | None] = mapped_column(ForeignKey("packs.id", ondelete="SET NULL"), index=True)
    text: Mapped[str] = mapped_column(Text, unique=True)
    rules_note: Mapped[str | None] = mapped_column(Text)
    status: Mapped[PromptStatus] = mapped_column(
        pg_enum(PromptStatus, "prompt_status"), default=PromptStatus.draft, server_default="draft"
    )
    min_sample: Mapped[int] = mapped_column(Integer, default=30, server_default="30")
    created_at: Mapped[datetime] = created_at_column()


class Answer(Base):
    __tablename__ = "answers"
    __table_args__ = (UniqueConstraint("prompt_id", "display_text", name="uq_answers_prompt_display"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    prompt_id: Mapped[int] = mapped_column(ForeignKey("prompts.id", ondelete="CASCADE"))
    display_text: Mapped[str] = mapped_column(Text)
    prior_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # The curator's "gem": shown on the results screen for this prompt.
    is_gem: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    # Curator's note about the answer (a fun fact), managed from the admin console.
    trivia: Mapped[str | None] = mapped_column(Text)


class AnswerAlias(Base):
    __tablename__ = "answer_aliases"
    __table_args__ = (
        UniqueConstraint("prompt_id", "alias_norm", name="uq_answer_aliases_prompt_alias"),
        Index(
            "ix_answer_aliases_alias_norm_trgm",
            "alias_norm",
            postgresql_using="gin",
            postgresql_ops={"alias_norm": "gin_trgm_ops"},
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    answer_id: Mapped[int] = mapped_column(ForeignKey("answers.id", ondelete="CASCADE"), index=True)
    prompt_id: Mapped[int] = mapped_column(ForeignKey("prompts.id", ondelete="CASCADE"))
    alias_norm: Mapped[str] = mapped_column(Text)
