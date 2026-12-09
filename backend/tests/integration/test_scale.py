import asyncio
import json
import random
from collections import Counter

from sqlalchemy import func, select

from debatillion.db import get_sessionmaker
from debatillion.models import (
    Answer,
    AnswerOutcome,
    AnswerStat,
    PlayAnswer,
    PromptStat,
    Round,
    RoundKind,
    RoundPrompt,
)
from debatillion.services.importer import import_content, parse
from tests.conftest import START
from tests.integration.conftest import ADMIN, new_player


async def _single_prompt_daily(answers: list[str]) -> None:
    """Today's daily with a single prompt, so each simulated player is 4 requests."""
    async with get_sessionmaker()() as session:
        data = {"prompts": [{"text": "Simulation prompt", "min_sample": 30, "answers": answers}]}
        await import_content(session, parse(json.dumps(data)))
        prompt_id = await session.scalar(select(Answer.prompt_id).limit(1))
        round_ = Round(kind=RoundKind.daily, number=1, round_date=START.date())
        session.add(round_)
        await session.flush()
        session.add(RoundPrompt(round_id=round_.id, position=1, prompt_id=prompt_id))
        await session.commit()


async def _play_one(client, text: str) -> tuple[dict, dict]:
    me = await new_player(client)
    today = (await client.get("/rounds/today", headers=me)).json()
    play_id = (await client.post(f"/rounds/{today['id']}/plays", headers=me)).json()["play_id"]
    await client.post(f"/plays/{play_id}/prompts/1/serve", headers=me)
    answer = (await client.post(f"/plays/{play_id}/prompts/1/answer", json={"text": text}, headers=me)).json()
    await client.post(f"/plays/{play_id}/finish", headers=me)
    return me, {"play_id": play_id, **answer}


async def test_concurrent_answers_keep_counters_consistent(client, db):
    await _single_prompt_daily(["Straw man", "Ad hominem", "Red herring"])
    players = []
    for _ in range(40):
        me = await new_player(client)
        today = (await client.get("/rounds/today", headers=me)).json()
        play_id = (await client.post(f"/rounds/{today['id']}/plays", headers=me)).json()["play_id"]
        await client.post(f"/plays/{play_id}/prompts/1/serve", headers=me)
        players.append((me, play_id))

    texts = ["Straw man", "Ad hominem"] * 20

    async def answer(i):
        me, play_id = players[i]
        r = await client.post(f"/plays/{play_id}/prompts/1/answer", json={"text": texts[i]}, headers=me)
        body = r.json()
        return body.get("status") or body["error"]

    # Each player also double-submits concurrently; exactly one of the pair may be accepted.
    statuses = await asyncio.gather(*(answer(i) for i in range(40)), *(answer(i) for i in range(40)))
    assert statuses.count("accepted") == 40
    assert statuses.count("already_resolved") == 40

    async with get_sessionmaker()() as session:
        counts = dict(
            (
                await session.execute(
                    select(Answer.display_text, AnswerStat.count).join(Answer, Answer.id == AnswerStat.answer_id)
                )
            ).all()
        )
        total = await session.scalar(select(PromptStat.total))
        answered = await session.scalar(
            select(func.count()).where(PlayAnswer.outcome == AnswerOutcome.answered)
        )
    assert counts == {"Straw man": 20, "Ad hominem": 20}
    assert total == 40 == answered == sum(counts.values())


async def test_simulation_of_200_players_then_rescore(client, db):
    mix = {"Alpha": 100, "Bravo": 50, "Charlie": 30, "Delta": 15, "Echo": 4, "Foxtrot": 1}
    await _single_prompt_daily(list(mix))
    texts = [t for t, n in mix.items() for _ in range(n)]
    random.Random(42).shuffle(texts)

    played = []
    for text in texts:
        played.append((text, *(await _play_one(client, text))))
    assert all(a["status"] == "accepted" for _, _, a in played)
    # The first players scored against a near-empty pool, so their scores were provisional.
    assert played[0][2]["provisional"] is True and played[-1][2]["provisional"] is False

    async with get_sessionmaker()() as session:
        round_id = await session.scalar(select(Round.id))
    r = await client.post(f"/admin/rounds/{round_id}/rescore", headers=ADMIN)
    assert r.json() == {"round_id": round_id, "plays_rescored": 200}

    expected = {
        "Alpha": ("common_ground", 10),
        "Bravo": ("fair_point", 15),
        "Charlie": ("strong_case", 30),
        "Delta": ("rare_rebuttal", 60),
        "Echo": ("deep_cut", 85),
        "Foxtrot": ("best_speaker", 100),
    }
    async with get_sessionmaker()() as session:
        rows = (
            await session.execute(
                select(Answer.display_text, PlayAnswer.final_tier, PlayAnswer.final_points, PlayAnswer.provisional)
                .join(Answer, Answer.id == PlayAnswer.answer_id)
            )
        ).all()
    assert Counter(r.display_text for r in rows) == Counter(mix)
    for text, tier, points, provisional in rows:
        assert (tier, points) == expected[text], text
        assert provisional is False

    # Results and the logbook use the final points.
    headers, first = played[0][1], played[0][2]
    results = (await client.get(f"/plays/{first['play_id']}/results", headers=headers)).json()
    tier, points = expected[played[0][0]]
    assert results["rescored"] is True
    assert results["prompts"][0]["tier"] == tier and results["total_points"] == points
    assert results["prompts"][0]["total_answers"] == 200
    assert [a["answer"] for a in results["prompts"][0]["top_answers"]] == list(mix)[:5]
    log = (await client.get("/me/logbook", headers=headers)).json()
    assert log["best_points"] == points and log["rounds_played"] == 1
