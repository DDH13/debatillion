"""Creating rounds: scheduled dailies and on-demand pack/unlimited rounds."""

import uuid
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from debatillion.models import Answer, Pack, Play, Prompt, PromptStatus, Round, RoundKind, RoundPrompt
from debatillion.services.errors import GameError

ROUND_SIZE = 7


class NotEnoughPrompts(Exception):
    pass


async def _gem_ids(session: AsyncSession, prompt_ids: list[int]) -> dict[int, int]:
    rows = await session.execute(
        select(Answer.prompt_id, func.min(Answer.id))
        .where(Answer.prompt_id.in_(prompt_ids), Answer.is_gem.is_(True))
        .group_by(Answer.prompt_id)
    )
    return dict(rows.all())


async def _add_prompts(session: AsyncSession, round_: Round, prompt_ids: list[int]) -> None:
    gems = await _gem_ids(session, prompt_ids)
    for position, prompt_id in enumerate(prompt_ids, start=1):
        session.add(
            RoundPrompt(round_id=round_.id, position=position, prompt_id=prompt_id, gem_answer_id=gems.get(prompt_id))
        )
    await session.flush()


async def get_daily_round(session: AsyncSession, day: date) -> Round | None:
    return await session.scalar(select(Round).where(Round.kind == RoundKind.daily, Round.round_date == day))


async def create_daily_round(session: AsyncSession, day: date) -> Round:
    """Pick 7 approved prompts that have never been in a daily, preferring ones never used anywhere."""
    used_daily = (
        select(RoundPrompt.prompt_id).join(Round, Round.id == RoundPrompt.round_id).where(Round.kind == RoundKind.daily)
    )
    used_anywhere = select(RoundPrompt.prompt_id)
    prompt_ids = list(
        await session.scalars(
            select(Prompt.id)
            .where(Prompt.status == PromptStatus.approved, Prompt.id.not_in(used_daily))
            .order_by(Prompt.id.in_(used_anywhere), func.random())
            .limit(ROUND_SIZE)
        )
    )
    if len(prompt_ids) < ROUND_SIZE:
        raise NotEnoughPrompts(f"only {len(prompt_ids)} unused approved prompts left for {day}")

    number = (
        await session.scalar(select(func.coalesce(func.max(Round.number), 0)).where(Round.kind == RoundKind.daily))
    ) + 1
    round_ = Round(kind=RoundKind.daily, number=number, round_date=day)
    session.add(round_)
    await session.flush()
    await _add_prompts(session, round_, prompt_ids)
    return round_


async def ensure_daily_round(session: AsyncSession, day: date) -> Round:
    """Return the daily for `day`, creating it on demand if the scheduler hasn't."""
    existing = await get_daily_round(session, day)
    if existing:
        return existing
    try:
        async with session.begin_nested():
            round_ = await create_daily_round(session, day)
        await session.commit()
        return round_
    except IntegrityError:
        # Another request created it concurrently.
        existing = await get_daily_round(session, day)
        if existing:
            return existing
        raise
    except NotEnoughPrompts as exc:
        raise GameError(503, "no_round", "No round is scheduled for today") from exc


async def schedule_daily_rounds(session: AsyncSession, start: date, days: int) -> tuple[list[Round], str | None]:
    """Create dailies for `days` consecutive dates. Returns (created, warning)."""
    created: list[Round] = []
    for offset in range(days):
        day = start + timedelta(days=offset)
        if await get_daily_round(session, day):
            continue
        try:
            created.append(await create_daily_round(session, day))
        except NotEnoughPrompts as exc:
            await session.commit()
            return created, str(exc)
    await session.commit()
    return created, None


async def create_adhoc_round(
    session: AsyncSession, player_id: uuid.UUID, today: date, kind: RoundKind, pack: Pack | None = None
) -> Round:
    """A personal round of up to 7 approved prompts, unseen by the player where possible.

    Prompts in today's or a future daily are never used, so dailies stay fresh.
    """
    reserved = (
        select(RoundPrompt.prompt_id)
        .join(Round, Round.id == RoundPrompt.round_id)
        .where(Round.kind == RoundKind.daily, Round.round_date >= today)
    )
    seen = (
        select(RoundPrompt.prompt_id)
        .join(Play, Play.round_id == RoundPrompt.round_id)
        .where(Play.player_id == player_id)
    )
    base = select(Prompt.id).where(Prompt.status == PromptStatus.approved, Prompt.id.not_in(reserved))
    if pack is not None:
        base = base.where(Prompt.pack_id == pack.id)

    chosen = list(await session.scalars(base.where(Prompt.id.not_in(seen)).order_by(func.random()).limit(ROUND_SIZE)))
    if len(chosen) < ROUND_SIZE:
        refill = base.order_by(func.random()).limit(ROUND_SIZE - len(chosen))
        if chosen:
            refill = refill.where(Prompt.id.not_in(chosen))
        chosen += list(await session.scalars(refill))
    if not chosen:
        raise GameError(404, "no_prompts", "No prompts are available for this mode yet")

    round_ = Round(kind=kind, pack_id=pack.id if pack else None)
    session.add(round_)
    await session.flush()
    await _add_prompts(session, round_, chosen)
    return round_
