import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from debatillion.api.deps import ClockDep, Session, require_admin
from debatillion.models import Round
from debatillion.schemas.api import ImportResult, RescoreResult, ScheduleResult
from debatillion.services.gameplay import round_out
from debatillion.services.importer import ContentImportError, import_content, parse
from debatillion.services.rescore import rescore_round
from debatillion.services.scheduling import schedule_daily_rounds

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(require_admin)])

# round_out needs a player for the "played" flag; admins see it as nobody's.
_NOBODY = uuid.UUID(int=0)


@router.post("/prompts/import")
async def import_prompts(request: Request, session: Session) -> ImportResult:
    """Body: YAML or JSON (see services/importer.py for the format)."""
    try:
        report = await import_content(session, parse(await request.body()))
    except ContentImportError as exc:
        raise HTTPException(422, str(exc)) from exc
    await session.commit()
    return ImportResult(**report.__dict__)


@router.post("/rounds/schedule")
async def schedule(session: Session, clock: ClockDep, days: int = Query(7, ge=1, le=366)) -> ScheduleResult:
    created, warning = await schedule_daily_rounds(session, clock.today(), days)
    return ScheduleResult(created=[await round_out(session, r, _NOBODY) for r in created], warning=warning)


@router.post("/rounds/{round_id}/rescore")
async def rescore(round_id: int, session: Session) -> RescoreResult:
    if await session.get(Round, round_id) is None:
        raise HTTPException(404, "Round not found")
    count = await rescore_round(session, round_id)
    await session.commit()
    return RescoreResult(round_id=round_id, plays_rescored=count)
