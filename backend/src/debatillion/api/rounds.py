from fastapi import APIRouter, Query, status
from sqlalchemy import func, select

from debatillion.api.deps import ClockDep, CurrentPlayer, Session
from debatillion.models import Round, RoundKind
from debatillion.schemas.api import ArchivePage, PlayStarted, RoundOut
from debatillion.services.errors import not_found
from debatillion.services.gameplay import get_visible_round, round_out, start_play
from debatillion.services.scheduling import ensure_daily_round

router = APIRouter(tags=["rounds"])

ARCHIVE_PAGE_SIZE = 20


@router.get("/rounds/today")
async def today(session: Session, player: CurrentPlayer, clock: ClockDep) -> RoundOut:
    round_ = await ensure_daily_round(session, clock.today())
    out = await round_out(session, round_, player.id)
    await session.commit()
    return out


@router.get("/rounds/{number}")
async def by_number(number: int, session: Session, player: CurrentPlayer, clock: ClockDep) -> RoundOut:
    round_ = await session.scalar(
        select(Round).where(Round.kind == RoundKind.daily, Round.number == number, Round.round_date <= clock.today())
    )
    if round_ is None:
        raise not_found("Round")
    out = await round_out(session, round_, player.id)
    await session.commit()
    return out


@router.get("/archive")
async def archive(
    session: Session, player: CurrentPlayer, clock: ClockDep, page: int = Query(1, ge=1)
) -> ArchivePage:
    where = (Round.kind == RoundKind.daily, Round.round_date < clock.today())
    total = await session.scalar(select(func.count()).select_from(Round).where(*where))
    rounds = await session.scalars(
        select(Round)
        .where(*where)
        .order_by(Round.round_date.desc())
        .offset((page - 1) * ARCHIVE_PAGE_SIZE)
        .limit(ARCHIVE_PAGE_SIZE)
    )
    items = [await round_out(session, r, player.id) for r in rounds]
    await session.commit()
    return ArchivePage(page=page, page_size=ARCHIVE_PAGE_SIZE, total=total or 0, items=items)


@router.post("/rounds/{round_id}/plays", status_code=status.HTTP_201_CREATED)
async def start(round_id: int, session: Session, player: CurrentPlayer, clock: ClockDep) -> PlayStarted:
    round_ = await get_visible_round(session, round_id, clock.today())
    play = await start_play(session, player, round_, clock.today())
    out = await round_out(session, round_, player.id)
    await session.commit()
    return PlayStarted(play_id=play.id, round=out, counts_for_streak=play.counts_for_streak)
