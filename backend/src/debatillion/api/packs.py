from fastapi import APIRouter, status
from sqlalchemy import func, select

from debatillion.api.deps import ClockDep, CurrentPlayer, Session
from debatillion.models import Pack, Prompt, PromptStatus, RoundKind
from debatillion.schemas.api import PackOut, PlayStarted
from debatillion.services.errors import not_found
from debatillion.services.gameplay import round_out, start_play
from debatillion.services.scheduling import create_adhoc_round

router = APIRouter(tags=["packs"])


@router.get("/packs")
async def list_packs(session: Session) -> list[PackOut]:
    rows = await session.execute(
        select(Pack, func.count(Prompt.id))
        .outerjoin(Prompt, (Prompt.pack_id == Pack.id) & (Prompt.status == PromptStatus.approved))
        .group_by(Pack.id)
        .order_by(Pack.title)
    )
    return [
        PackOut(slug=p.slug, title=p.title, description=p.description, prompt_count=n) for p, n in rows.all()
    ]


async def _start_adhoc(session, player, clock, kind: RoundKind, pack: Pack | None) -> PlayStarted:
    round_ = await create_adhoc_round(session, player.id, clock.today(), kind, pack)
    play = await start_play(session, player, round_, clock.today())
    out = await round_out(session, round_, player.id)
    await session.commit()
    return PlayStarted(play_id=play.id, round=out, counts_for_streak=False)


@router.post("/packs/{slug}/plays", status_code=status.HTTP_201_CREATED)
async def start_pack(slug: str, session: Session, player: CurrentPlayer, clock: ClockDep) -> PlayStarted:
    pack = await session.scalar(select(Pack).where(Pack.slug == slug))
    if pack is None:
        raise not_found("Pack")
    return await _start_adhoc(session, player, clock, RoundKind.pack, pack)


@router.post("/unlimited/plays", status_code=status.HTTP_201_CREATED)
async def start_unlimited(session: Session, player: CurrentPlayer, clock: ClockDep) -> PlayStarted:
    return await _start_adhoc(session, player, clock, RoundKind.unlimited, None)
