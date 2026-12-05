"""Rarity scoring.

effective(a) = prior_count + count
percentile(a) = sum(effective of answers more popular than a) / sum(effective of all answers)
"""

from collections.abc import Mapping
from dataclasses import dataclass

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from debatillion.models import Answer, AnswerStat, PromptStat


@dataclass(frozen=True)
class Tier:
    key: str
    label: str
    points: int
    upper: float  # percentile must be < upper (1.01 for the top tier)
    square: str


COMMON_GROUND = Tier("common_ground", "Common Ground", 10, 0.40, "⬜")
FAIR_POINT = Tier("fair_point", "Fair Point", 15, 0.60, "🟩")
STRONG_CASE = Tier("strong_case", "Strong Case", 30, 0.80, "🟦")
RARE_REBUTTAL = Tier("rare_rebuttal", "Rare Rebuttal", 60, 0.92, "🟨")
DEEP_CUT = Tier("deep_cut", "Deep Cut", 85, 0.98, "🟥")
BEST_SPEAKER = Tier("best_speaker", "Best Speaker", 100, 1.01, "🟪")

TIERS: tuple[Tier, ...] = (COMMON_GROUND, FAIR_POINT, STRONG_CASE, RARE_REBUTTAL, DEEP_CUT, BEST_SPEAKER)
TIERS_BY_KEY = {t.key: t for t in TIERS}
MISS_SQUARE = "⬛"


@dataclass(frozen=True)
class Score:
    percentile: float
    tier: Tier
    provisional: bool

    @property
    def points(self) -> int:
        return self.tier.points


def tier_for(percentile: float) -> Tier:
    for tier in TIERS:
        if percentile < tier.upper:
            return tier
    return BEST_SPEAKER


def score_answer(distribution: Mapping[int, int], answer_id: int, total: int, min_sample: int) -> Score:
    """Score one answer against a distribution of effective counts.

    `total` is the number of real accepted answers to the prompt; below
    `min_sample` the score is provisional and cannot reach Best Speaker.
    """
    mine = distribution.get(answer_id, 0)
    denom = sum(distribution.values())
    more_popular = sum(v for v in distribution.values() if v > mine)
    percentile = more_popular / denom if denom > 0 else 0.0
    tier = tier_for(percentile)
    provisional = total < min_sample
    if provisional and tier is BEST_SPEAKER:
        tier = DEEP_CUT
    return Score(percentile=percentile, tier=tier, provisional=provisional)


async def record_answer(session: AsyncSession, prompt_id: int, answer_id: int) -> None:
    """Increment the counters. Locks answer_stats then prompt_stats, always in that order."""
    stat = insert(AnswerStat).values(prompt_id=prompt_id, answer_id=answer_id, count=1)
    await session.execute(
        stat.on_conflict_do_update(
            index_elements=[AnswerStat.prompt_id, AnswerStat.answer_id],
            set_={"count": AnswerStat.__table__.c.count + 1},
        )
    )
    total = insert(PromptStat).values(prompt_id=prompt_id, total=1)
    await session.execute(
        total.on_conflict_do_update(
            index_elements=[PromptStat.prompt_id],
            set_={"total": PromptStat.__table__.c.total + 1},
        )
    )


async def load_distribution(session: AsyncSession, prompt_id: int) -> tuple[dict[int, int], int]:
    """Return ({answer_id: effective count}, real accepted total) for a prompt."""
    rows = await session.execute(
        select(Answer.id, Answer.prior_count + func.coalesce(AnswerStat.count, 0))
        .select_from(Answer)
        .outerjoin(AnswerStat, (AnswerStat.answer_id == Answer.id) & (AnswerStat.prompt_id == Answer.prompt_id))
        .where(Answer.prompt_id == prompt_id)
    )
    distribution = {answer_id: int(effective) for answer_id, effective in rows}
    total = await session.scalar(select(PromptStat.total).where(PromptStat.prompt_id == prompt_id))
    return distribution, int(total or 0)
