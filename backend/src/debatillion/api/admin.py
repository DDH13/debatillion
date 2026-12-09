import uuid
from dataclasses import asdict

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import JSONResponse

from debatillion.api.deps import ClockDep, Session, require_admin
from debatillion.models import PromptStatus, Round
from debatillion.schemas.api import (
    AdminAnswerIn,
    AdminAnswerOut,
    AdminAnswerPatch,
    AdminPromptIn,
    AdminPromptOut,
    AdminPromptPatch,
    AdminPromptSummary,
    AnswerCsvResult,
    ImportResult,
    PromptStatusLiteral,
    RescoreResult,
    ScheduleResult,
)
from debatillion.services import admin_content as content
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


# --------------------------------------------------------------------------- content console


@router.get("/prompts")
async def list_prompts(
    session: Session,
    status: PromptStatusLiteral | None = None,
    pack: str | None = None,
    q: str | None = Query(None, max_length=200),
) -> list[AdminPromptSummary]:
    rows = await content.list_prompts(session, PromptStatus(status) if status else None, pack, q)
    return [AdminPromptSummary(**r) for r in rows]


@router.post("/prompts", status_code=201)
async def create_prompt(body: AdminPromptIn, session: Session) -> AdminPromptOut:
    prompt_id = await content.create_prompt(session, body.model_dump())
    await session.commit()
    return AdminPromptOut(**await content.prompt_out(session, prompt_id))


@router.get("/prompts/{prompt_id}")
async def get_prompt(prompt_id: int, session: Session) -> AdminPromptOut:
    return AdminPromptOut(**await content.prompt_out(session, prompt_id))


@router.patch("/prompts/{prompt_id}")
async def update_prompt(prompt_id: int, body: AdminPromptPatch, session: Session) -> AdminPromptOut:
    await content.update_prompt(session, prompt_id, body.model_dump(exclude_unset=True))
    await session.commit()
    return AdminPromptOut(**await content.prompt_out(session, prompt_id))


@router.delete("/prompts/{prompt_id}", status_code=204)
async def delete_prompt(prompt_id: int, session: Session) -> Response:
    await content.delete_prompt(session, prompt_id)
    await session.commit()
    return Response(status_code=204)


@router.post("/prompts/{prompt_id}/answers", status_code=201)
async def create_answer(prompt_id: int, body: AdminAnswerIn, session: Session) -> AdminAnswerOut:
    answer = await content.create_answer(session, prompt_id, body.model_dump())
    await session.commit()
    return AdminAnswerOut(**await content.answer_out(session, answer))


@router.patch("/answers/{answer_id}")
async def update_answer(answer_id: int, body: AdminAnswerPatch, session: Session) -> AdminAnswerOut:
    answer = await content.update_answer(session, answer_id, body.model_dump(exclude_unset=True))
    await session.commit()
    return AdminAnswerOut(**await content.answer_out(session, answer))


@router.delete("/answers/{answer_id}", status_code=204)
async def delete_answer(answer_id: int, session: Session) -> Response:
    await content.delete_answer(session, answer_id)
    await session.commit()
    return Response(status_code=204)


@router.post("/prompts/{prompt_id}/answers/import", response_model=AnswerCsvResult)
async def import_answers(prompt_id: int, request: Request, session: Session, dry_run: bool = False) -> Response:
    """Body: raw CSV text, one `answer,score[,trivia]` per line (see services/admin_content.py).

    With `dry_run=true` nothing is saved; the result shows what an import would do.
    """
    try:
        report = await content.import_answers_csv(session, prompt_id, content.parse_answer_csv(await request.body()))
    except content.CsvImportError as exc:
        await session.rollback()
        return JSONResponse(
            status_code=422,
            content={"error": "invalid_csv", "detail": str(exc), "errors": [asdict(e) for e in exc.errors]},
        )
    if dry_run:
        await session.rollback()
    else:
        await session.commit()
    result = AnswerCsvResult(dry_run=dry_run, **asdict(report))
    return JSONResponse(content=result.model_dump())
