"""The play flow: start, serve, answer, pass, finish, results."""

import uuid
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from debatillion.models import (
    Answer,
    AnswerOutcome,
    AnswerStat,
    Pack,
    Play,
    PlayAnswer,
    Player,
    PlayerStats,
    Prompt,
    PromptStat,
    Round,
    RoundKind,
    RoundPrompt,
)
from debatillion.schemas.api import (
    AnswerOut,
    PlayResults,
    PromptResult,
    RoundOut,
    ServedPrompt,
    TopAnswer,
)
from debatillion.services import clock as clk
from debatillion.services.errors import GameError, not_found
from debatillion.services.matching import match_answer
from debatillion.services.players import refresh_player_totals
from debatillion.services.scoring import TIERS_BY_KEY, load_distribution, record_answer, score_answer
from debatillion.services.share import share_text
from debatillion.services.streaks import apply_daily_finish, displayed_streak

TOP_N = 5


# --- rounds -----------------------------------------------------------------


async def round_out(session: AsyncSession, round_: Round, player_id: uuid.UUID) -> RoundOut:
    prompt_count = await session.scalar(select(func.count()).where(RoundPrompt.round_id == round_.id))
    play = await session.scalar(select(Play).where(Play.round_id == round_.id, Play.player_id == player_id))
    pack_slug = None
    if round_.pack_id:
        pack_slug = await session.scalar(select(Pack.slug).where(Pack.id == round_.pack_id))
    return RoundOut(
        id=round_.id,
        kind=round_.kind.value,
        number=round_.number,
        round_date=round_.round_date,
        pack_slug=pack_slug,
        prompt_count=prompt_count or 0,
        played=play is not None,
        play_id=play.id if play else None,
        finished=bool(play and play.finished_at),
    )


async def get_visible_round(session: AsyncSession, round_id: int, today: date) -> Round:
    """A daily round that is today's or in the archive (future rounds are hidden)."""
    round_ = await session.get(Round, round_id)
    if round_ is None or round_.kind != RoundKind.daily or round_.round_date is None or round_.round_date > today:
        raise not_found("Round")
    return round_


async def start_play(session: AsyncSession, player: Player, round_: Round, today: date) -> Play:
    """Start a play. Today's daily counts for the streak; archive and ad-hoc rounds don't."""
    existing = await session.scalar(select(Play).where(Play.round_id == round_.id, Play.player_id == player.id))
    if existing:
        raise GameError(409, "already_played", "You have already played this round", play_id=str(existing.id))
    counts = round_.kind == RoundKind.daily and round_.round_date == today
    play = Play(player_id=player.id, round_id=round_.id, counts_for_streak=counts)
    try:
        async with session.begin_nested():
            session.add(play)
    except IntegrityError as exc:
        raise GameError(409, "already_played", "You have already played this round") from exc
    return play


# --- the clock-driven prompt flow ---------------------------------------------


async def _locked_play(session: AsyncSession, player: Player, play_id: uuid.UUID) -> Play:
    """Load the player's play with a row lock, serialising all mutations of one play."""
    play = await session.scalar(
        select(Play).where(Play.id == play_id, Play.player_id == player.id).with_for_update()
    )
    if play is None:
        raise not_found("Play")
    return play


async def _round_prompts(session: AsyncSession, round_id: int) -> list[RoundPrompt]:
    return list(
        await session.scalars(
            select(RoundPrompt).where(RoundPrompt.round_id == round_id).order_by(RoundPrompt.position)
        )
    )


async def _play_answers(session: AsyncSession, play_id: uuid.UUID) -> dict[int, PlayAnswer]:
    rows = await session.scalars(select(PlayAnswer).where(PlayAnswer.play_id == play_id))
    return {pa.position: pa for pa in rows}


def _expire_if_due(pa: PlayAnswer, now) -> bool:
    if pa.outcome == AnswerOutcome.pending and clk.is_expired(pa.served_at, now):
        pa.outcome = AnswerOutcome.timed_out
        pa.points = 0
        return True
    return False


def _require_open(play: Play) -> None:
    if play.finished_at is not None:
        raise GameError(409, "play_finished", "This play is already finished")


async def serve_prompt(
    session: AsyncSession, player: Player, play_id: uuid.UUID, position: int, clock: clk.Clock
) -> ServedPrompt:
    """Reveal a prompt and start its clock. Re-serving returns the original clock, never a fresh one."""
    play = await _locked_play(session, player, play_id)
    _require_open(play)
    round_prompts = await _round_prompts(session, play.round_id)
    if not 1 <= position <= len(round_prompts):
        raise not_found("Prompt position")
    answers = await _play_answers(session, play.id)
    now = clock.now()

    for earlier in range(1, position):
        pa = answers.get(earlier)
        if pa is None:
            raise GameError(409, "out_of_order", f"Prompt {earlier} must be served first")
        _expire_if_due(pa, now)
        if pa.outcome == AnswerOutcome.pending:
            raise GameError(409, "prompt_open", f"Prompt {earlier} is still open")

    pa = answers.get(position)
    if pa is None:
        rp = round_prompts[position - 1]
        pa = PlayAnswer(play_id=play.id, position=position, prompt_id=rp.prompt_id, served_at=now)
        session.add(pa)
    else:
        _expire_if_due(pa, now)
    await session.flush()

    prompt = await session.get(Prompt, pa.prompt_id)
    return ServedPrompt(
        position=position,
        prompt_count=len(round_prompts),
        text=prompt.text,
        rules_note=prompt.rules_note,
        served_at=pa.served_at,
        deadline=clk.deadline(pa.served_at),
        seconds_remaining=clk.seconds_remaining(pa.served_at, now)
        if pa.outcome == AnswerOutcome.pending
        else 0.0,
        outcome=pa.outcome.value,
    )


async def _open_play_answer(
    session: AsyncSession, player: Player, play_id: uuid.UUID, position: int
) -> tuple[Play, PlayAnswer]:
    play = await _locked_play(session, player, play_id)
    _require_open(play)
    pa = (await _play_answers(session, play.id)).get(position)
    if pa is None:
        raise GameError(409, "not_served", "This prompt has not been served yet")
    if pa.outcome != AnswerOutcome.pending:
        raise GameError(409, "already_resolved", "This prompt is already resolved", outcome=pa.outcome.value)
    return play, pa


async def submit_answer(
    session: AsyncSession,
    player: Player,
    play_id: uuid.UUID,
    position: int,
    text: str,
    confirm_answer_id: int | None,
    clock: clk.Clock,
) -> AnswerOut:
    _, pa = await _open_play_answer(session, player, play_id, position)
    now = clock.now()
    if _expire_if_due(pa, now):
        pa.raw_text = text
        pa.submitted_at = now
        return AnswerOut(status="timed_out")

    remaining = clk.seconds_remaining(pa.served_at, now)
    match = await match_answer(session, pa.prompt_id, text)

    if confirm_answer_id is not None:
        # A confirm is only honoured if the typed text really maps to that answer.
        accept = match.kind in ("exact", "suggestion") and match.answer_id == confirm_answer_id
        if not accept:
            return AnswerOut(status="rejected", seconds_remaining=remaining)
    elif match.kind == "suggestion":
        return AnswerOut(
            status="suggestion",
            seconds_remaining=remaining,
            suggestion_answer_id=match.answer_id,
            suggestion=match.display_text,
        )
    elif match.kind == "rejected":
        return AnswerOut(status="rejected", seconds_remaining=remaining)

    # Accept: bump counters and score against the distribution, in this transaction.
    await record_answer(session, pa.prompt_id, match.answer_id)
    distribution, total = await load_distribution(session, pa.prompt_id)
    min_sample = await session.scalar(select(Prompt.min_sample).where(Prompt.id == pa.prompt_id))
    score = score_answer(distribution, match.answer_id, total, min_sample)

    pa.outcome = AnswerOutcome.answered
    pa.answer_id = match.answer_id
    pa.raw_text = text
    pa.submitted_at = now
    pa.tier = score.tier.key
    pa.points = score.points
    pa.provisional = score.provisional
    return AnswerOut(
        status="accepted",
        seconds_remaining=remaining,
        answer=match.display_text,
        tier=score.tier.key,
        tier_label=score.tier.label,
        points=score.points,
        provisional=score.provisional,
    )


async def pass_prompt(
    session: AsyncSession, player: Player, play_id: uuid.UUID, position: int, clock: clk.Clock
) -> AnswerOutcome:
    _, pa = await _open_play_answer(session, player, play_id, position)
    now = clock.now()
    if not _expire_if_due(pa, now):
        pa.outcome = AnswerOutcome.passed
        pa.points = 0
    pa.submitted_at = now
    return pa.outcome


async def finish_play(session: AsyncSession, player: Player, play_id: uuid.UUID, clock: clk.Clock) -> Play:
    play = await _locked_play(session, player, play_id)
    if play.finished_at is not None:
        return play
    round_prompts = await _round_prompts(session, play.round_id)
    answers = await _play_answers(session, play.id)
    now = clock.now()
    for rp in round_prompts:
        pa = answers.get(rp.position)
        if pa is None:
            raise GameError(409, "unfinished", f"Prompt {rp.position} has not been played")
        _expire_if_due(pa, now)
        if pa.outcome == AnswerOutcome.pending:
            raise GameError(409, "prompt_open", f"Prompt {rp.position} is still open")

    play.total_points = sum(pa.points or 0 for pa in answers.values())
    play.finished_at = now
    if play.counts_for_streak:
        round_ = await session.get(Round, play.round_id)
        stats = await session.scalar(
            select(PlayerStats).where(PlayerStats.player_id == player.id).with_for_update()
        )
        apply_daily_finish(stats, round_.round_date)
    await session.flush()
    await refresh_player_totals(session, [player.id])
    return play


# --- results ------------------------------------------------------------------


def _round_title(round_: Round, play: Play, pack_title: str | None) -> str:
    if round_.kind == RoundKind.daily:
        suffix = "" if play.counts_for_streak else " (archive)"
        return f"Debatillion #{round_.number}{suffix}"
    if round_.kind == RoundKind.pack:
        return f"Debatillion · {pack_title or 'Pack'}"
    return "Debatillion Unlimited"


async def play_results(session: AsyncSession, player: Player, play_id: uuid.UUID, today: date) -> PlayResults:
    play = await session.scalar(select(Play).where(Play.id == play_id, Play.player_id == player.id))
    if play is None:
        raise not_found("Play")
    if play.finished_at is None:
        raise GameError(409, "not_finished", "Finish the play to see results")
    round_ = await session.get(Round, play.round_id)
    answers = await _play_answers(session, play.id)

    prompts: list[PromptResult] = []
    tier_keys: list[str | None] = []
    for rp in await _round_prompts(session, play.round_id):
        prompt = await session.get(Prompt, rp.prompt_id)
        pa = answers[rp.position]
        total = await session.scalar(select(PromptStat.total).where(PromptStat.prompt_id == prompt.id)) or 0
        top_rows = (
            await session.execute(
                select(Answer.display_text, AnswerStat.count)
                .join(Answer, Answer.id == AnswerStat.answer_id)
                .where(AnswerStat.prompt_id == prompt.id, AnswerStat.count > 0)
                .order_by(AnswerStat.count.desc(), Answer.display_text)
                .limit(TOP_N)
            )
        ).all()
        your_answer, your_count = None, 0
        if pa.answer_id is not None:
            your_answer = await session.scalar(select(Answer.display_text).where(Answer.id == pa.answer_id))
            your_count = (
                await session.scalar(
                    select(AnswerStat.count).where(
                        AnswerStat.prompt_id == prompt.id, AnswerStat.answer_id == pa.answer_id
                    )
                )
                or 0
            )
        gem = None
        if rp.gem_answer_id is not None:
            gem = await session.scalar(select(Answer.display_text).where(Answer.id == rp.gem_answer_id))

        tier_key = pa.final_tier if pa.final_points is not None else pa.tier
        points = pa.final_points if pa.final_points is not None else (pa.points or 0)
        tier_keys.append(tier_key if pa.outcome == AnswerOutcome.answered else None)
        prompts.append(
            PromptResult(
                position=rp.position,
                text=prompt.text,
                rules_note=prompt.rules_note,
                outcome=pa.outcome.value,
                your_answer=your_answer,
                tier=tier_key,
                tier_label=TIERS_BY_KEY[tier_key].label if tier_key else None,
                points=points,
                provisional=pa.provisional,
                your_count=your_count,
                your_share=round(your_count / total, 4) if total else 0.0,
                total_answers=total,
                top_answers=[
                    TopAnswer(answer=text, count=count, share=round(count / total, 4) if total else 0.0)
                    for text, count in top_rows
                ],
                gem=gem,
            )
        )

    pack_title = None
    if round_.pack_id:
        pack_title = await session.scalar(select(Pack.title).where(Pack.id == round_.pack_id))
    total_points = play.final_total_points if play.final_total_points is not None else play.total_points
    streak = None
    if play.counts_for_streak:
        stats = await session.get(PlayerStats, player.id)
        streak = displayed_streak(stats, today)
    return PlayResults(
        play_id=play.id,
        round=await round_out(session, round_, player.id),
        total_points=total_points,
        rescored=play.final_total_points is not None,
        prompts=prompts,
        share_text=share_text(_round_title(round_, play, pack_title), tier_keys, total_points, streak),
        streak=streak,
    )
