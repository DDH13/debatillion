from dataclasses import dataclass
from typing import Literal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from debatillion.config import get_settings
from debatillion.models import Answer, AnswerAlias
from debatillion.services.normalize import normalize


@dataclass(frozen=True)
class MatchResult:
    kind: Literal["exact", "suggestion", "rejected"]
    answer_id: int | None = None
    display_text: str | None = None


REJECTED = MatchResult("rejected")


async def match_answer(session: AsyncSession, prompt_id: int, text: str) -> MatchResult:
    norm = normalize(text)
    if not norm:
        return REJECTED

    exact = (
        await session.execute(
            select(Answer.id, Answer.display_text)
            .join(AnswerAlias, AnswerAlias.answer_id == Answer.id)
            .where(AnswerAlias.prompt_id == prompt_id, AnswerAlias.alias_norm == norm)
        )
    ).first()
    if exact:
        return MatchResult("exact", exact.id, exact.display_text)

    # `%` uses the trigram index; the threshold is set for this transaction only.
    await session.execute(
        select(func.set_config("pg_trgm.similarity_threshold", str(get_settings().fuzzy_threshold), True))
    )
    similarity = func.similarity(AnswerAlias.alias_norm, norm)
    best = (
        await session.execute(
            select(Answer.id, Answer.display_text)
            .join(AnswerAlias, AnswerAlias.answer_id == Answer.id)
            .where(AnswerAlias.prompt_id == prompt_id, AnswerAlias.alias_norm.op("%")(norm))
            .order_by(similarity.desc(), Answer.id)
            .limit(1)
        )
    ).first()
    if best:
        return MatchResult("suggestion", best.id, best.display_text)
    return REJECTED
