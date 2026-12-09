"""Recompute final points for a round once its distribution has settled."""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from debatillion.models import AnswerOutcome, Play, PlayAnswer, Prompt
from debatillion.services.players import refresh_player_totals
from debatillion.services.scoring import load_distribution, score_answer


async def rescore_round(session: AsyncSession, round_id: int) -> int:
    """Set final_points/final_tier on every answered prompt of the round's finished plays.

    Returns the number of plays rescored. The caller commits.
    """
    plays = list(
        await session.scalars(select(Play).where(Play.round_id == round_id, Play.finished_at.is_not(None)))
    )
    if not plays:
        return 0
    answers = list(
        await session.scalars(select(PlayAnswer).where(PlayAnswer.play_id.in_([p.id for p in plays])))
    )

    cache: dict[int, tuple[dict[int, int], int, int]] = {}
    totals: dict = {p.id: 0 for p in plays}
    for pa in answers:
        if pa.outcome != AnswerOutcome.answered or pa.answer_id is None:
            pa.final_points = 0
            pa.final_tier = None
            continue
        if pa.prompt_id not in cache:
            distribution, total = await load_distribution(session, pa.prompt_id)
            min_sample = await session.scalar(select(Prompt.min_sample).where(Prompt.id == pa.prompt_id))
            cache[pa.prompt_id] = (distribution, total, min_sample)
        distribution, total, min_sample = cache[pa.prompt_id]
        score = score_answer(distribution, pa.answer_id, total, min_sample)
        pa.final_tier = score.tier.key
        pa.final_points = score.points
        pa.provisional = score.provisional
        totals[pa.play_id] += score.points

    for play in plays:
        play.final_total_points = totals[play.id]
    await session.flush()
    await refresh_player_totals(session, [p.player_id for p in plays])
    return len(plays)
