import uuid

from fastapi import APIRouter

from debatillion.api.deps import ClockDep, CurrentPlayer, Session
from debatillion.schemas.api import AnswerIn, AnswerOut, PassOut, PlayResults, ServedPrompt
from debatillion.services import gameplay

router = APIRouter(prefix="/plays/{play_id}", tags=["plays"])


@router.post("/prompts/{position}/serve")
async def serve(
    play_id: uuid.UUID, position: int, session: Session, player: CurrentPlayer, clock: ClockDep
) -> ServedPrompt:
    out = await gameplay.serve_prompt(session, player, play_id, position, clock)
    await session.commit()
    return out


@router.post("/prompts/{position}/answer")
async def answer(
    play_id: uuid.UUID, position: int, body: AnswerIn, session: Session, player: CurrentPlayer, clock: ClockDep
) -> AnswerOut:
    out = await gameplay.submit_answer(session, player, play_id, position, body.text, body.confirm_answer_id, clock)
    await session.commit()
    return out


@router.post("/prompts/{position}/pass")
async def pass_(
    play_id: uuid.UUID, position: int, session: Session, player: CurrentPlayer, clock: ClockDep
) -> PassOut:
    outcome = await gameplay.pass_prompt(session, player, play_id, position, clock)
    await session.commit()
    return PassOut(outcome=outcome.value)


@router.post("/finish")
async def finish(play_id: uuid.UUID, session: Session, player: CurrentPlayer, clock: ClockDep) -> PlayResults:
    await gameplay.finish_play(session, player, play_id, clock)
    await session.commit()
    return await gameplay.play_results(session, player, play_id, clock.today())


@router.get("/results")
async def results(play_id: uuid.UUID, session: Session, player: CurrentPlayer, clock: ClockDep) -> PlayResults:
    out = await gameplay.play_results(session, player, play_id, clock.today())
    await session.commit()
    return out
