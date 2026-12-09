from tests.integration.conftest import ADMIN, new_player


async def start_today(client, headers):
    today = (await client.get("/rounds/today", headers=headers)).json()
    r = await client.post(f"/rounds/{today['id']}/plays", headers=headers)
    assert r.status_code == 201, r.text
    return today, r.json()


async def test_full_daily_play(client, content, clock):
    me = await new_player(client)
    today, started = await start_today(client, me)
    assert today["number"] == 1 and today["prompt_count"] == 7 and not today["played"]
    assert started["counts_for_streak"] is True
    play = f"/plays/{started['play_id']}"

    # Prompt 1: wrong answer is refused, the clock keeps running, a typo gets a suggestion.
    served = (await client.post(f"{play}/prompts/1/serve", headers=me)).json()
    assert served["seconds_remaining"] == 25 and served["outcome"] == "pending"
    assert served["text"].startswith("Test prompt") and served["rules_note"] == "test"

    r = (await client.post(f"{play}/prompts/1/answer", json={"text": "Appeal to the moon"}, headers=me)).json()
    assert r["status"] == "rejected" and r["seconds_remaining"] == 25

    clock.advance(seconds=5)
    reserved = (await client.post(f"{play}/prompts/1/serve", headers=me)).json()
    assert reserved["served_at"] == served["served_at"], "re-serving must not reset the clock"
    assert reserved["seconds_remaining"] == 20

    r = (await client.post(f"{play}/prompts/1/answer", json={"text": "Strw man"}, headers=me)).json()
    assert r["status"] == "suggestion" and r["suggestion"] == "Straw man"
    suggestion_id = r["suggestion_answer_id"]

    # Confirming some other answer id is refused: confirms must match what was typed.
    bad = await client.post(
        f"{play}/prompts/1/answer", json={"text": "Strw man", "confirm_answer_id": suggestion_id + 1}, headers=me
    )
    assert bad.json()["status"] == "rejected"

    r = (
        await client.post(
            f"{play}/prompts/1/answer", json={"text": "Strw man", "confirm_answer_id": suggestion_id}, headers=me
        )
    ).json()
    assert r["status"] == "accepted" and r["answer"] == "Straw man"
    assert r["tier"] == "common_ground" and r["points"] == 10 and r["provisional"] is True

    again = await client.post(f"{play}/prompts/1/answer", json={"text": "Ad hominem"}, headers=me)
    assert again.status_code == 409 and again.json()["error"] == "already_resolved"

    # Prompt 2: pass.
    await client.post(f"{play}/prompts/2/serve", headers=me)
    assert (await client.post(f"{play}/prompts/2/pass", headers=me)).json() == {"outcome": "passed"}

    # Prompt 3: time out (25 s + 2 s grace).
    await client.post(f"{play}/prompts/3/serve", headers=me)
    clock.advance(seconds=26)
    late_but_in_grace = (
        await client.post(f"{play}/prompts/3/answer", json={"text": "nonsense"}, headers=me)
    ).json()
    assert late_but_in_grace["status"] == "rejected" and late_but_in_grace["seconds_remaining"] == 0
    clock.advance(seconds=2)
    r = (await client.post(f"{play}/prompts/3/answer", json={"text": "Tu quoque"}, headers=me)).json()
    assert r["status"] == "timed_out"

    # Prompts 4-7: rare answer via alias.
    for pos in range(4, 8):
        await client.post(f"{play}/prompts/{pos}/serve", headers=me)
        r = (await client.post(f"{play}/prompts/{pos}/answer", json={"text": "whataboutism"}, headers=me)).json()
        assert r["status"] == "accepted" and r["answer"] == "Tu quoque"
        assert r["tier"] == "deep_cut"  # rare thanks to the priors

    results = (await client.post(f"{play}/finish", headers=me)).json()
    assert results["total_points"] == 10 + 4 * 85
    outcomes = [p["outcome"] for p in results["prompts"]]
    assert outcomes == ["answered", "passed", "timed_out", "answered", "answered", "answered", "answered"]
    assert results["prompts"][0]["your_answer"] == "Straw man"
    assert results["prompts"][0]["gem"] == "Red herring"
    assert results["prompts"][0]["top_answers"] == [{"answer": "Straw man", "count": 1, "share": 1.0}]
    assert results["share_text"] == "Debatillion #1 ⬜⬛⬛🟥🟥🟥🟥 350 pts 🔥1"
    assert "Straw man" not in results["share_text"]
    assert results["streak"] == 1

    # Finishing is idempotent and results stay available.
    assert (await client.post(f"{play}/finish", headers=me)).status_code == 200
    assert (await client.get(f"{play}/results", headers=me)).json()["total_points"] == 350

    log = (await client.get("/me/logbook", headers=me)).json()
    assert log == {
        "current_streak": 1,
        "best_streak": 1,
        "rounds_played": 1,
        "average_points": 350.0,
        "best_points": 350,
        "last_daily_date": "2026-03-10",
    }
    today_after = (await client.get("/rounds/today", headers=me)).json()
    assert today_after["played"] and today_after["finished"]


async def test_second_daily_play_is_rejected(client, content):
    me = await new_player(client)
    today, started = await start_today(client, me)
    r = await client.post(f"/rounds/{today['id']}/plays", headers=me)
    assert r.status_code == 409
    assert r.json()["error"] == "already_played" and r.json()["play_id"] == started["play_id"]


async def test_prompts_must_be_served_in_order_and_resolved(client, content, clock):
    me = await new_player(client)
    _, started = await start_today(client, me)
    play = f"/plays/{started['play_id']}"
    assert (await client.post(f"{play}/prompts/2/serve", headers=me)).json()["error"] == "out_of_order"
    await client.post(f"{play}/prompts/1/serve", headers=me)
    assert (await client.post(f"{play}/prompts/2/serve", headers=me)).json()["error"] == "prompt_open"
    assert (await client.post(f"{play}/finish", headers=me)).status_code == 409
    assert (await client.get(f"{play}/results", headers=me)).status_code == 409
    assert (await client.post(f"{play}/prompts/8/serve", headers=me)).status_code == 404
    # An expired prompt is resolved lazily when the next one is served.
    clock.advance(seconds=60)
    assert (await client.post(f"{play}/prompts/2/serve", headers=me)).status_code == 200


async def test_other_players_cannot_touch_my_play(client, content):
    me, other = await new_player(client), await new_player(client)
    _, started = await start_today(client, me)
    r = await client.post(f"/plays/{started['play_id']}/prompts/1/serve", headers=other)
    assert r.status_code == 404
    assert (await client.get("/rounds/today")).status_code == 401


async def test_archive_play_does_not_change_streak(client, content, clock):
    me = await new_player(client)
    r = await client.post("/admin/rounds/schedule?days=3", headers=ADMIN)
    assert [x["number"] for x in r.json()["created"]] == [1, 2, 3]
    # Future rounds are hidden.
    assert (await client.get("/rounds/2", headers=me)).status_code == 404

    _, started = await start_today(client, me)
    play = f"/plays/{started['play_id']}"
    for pos in range(1, 8):
        await client.post(f"{play}/prompts/{pos}/serve", headers=me)
        await client.post(f"{play}/prompts/{pos}/pass", headers=me)
    await client.post(f"{play}/finish", headers=me)

    # Skip day 2; on day 3, play day 2 from the archive.
    clock.advance(days=2)
    archive = (await client.get("/archive", headers=me)).json()
    assert [(i["number"], i["played"]) for i in archive["items"]] == [(2, False), (1, True)]
    day2 = archive["items"][0]
    started = (await client.post(f"/rounds/{day2['id']}/plays", headers=me)).json()
    assert started["counts_for_streak"] is False
    play = f"/plays/{started['play_id']}"
    for pos in range(1, 8):
        await client.post(f"{play}/prompts/{pos}/serve", headers=me)
        await client.post(f"{play}/prompts/{pos}/answer", json={"text": "Straw man"}, headers=me)
    results = (await client.post(f"{play}/finish", headers=me)).json()
    assert results["share_text"].startswith("Debatillion #2 (archive) ⬜⬜⬜⬜⬜⬜⬜ 70 pts")
    assert results["streak"] is None

    log = (await client.get("/me/logbook", headers=me)).json()
    assert log["last_daily_date"] == "2026-03-10"
    assert log["current_streak"] == 0 and log["best_streak"] == 1
    assert log["rounds_played"] == 2 and log["best_points"] == 70 and log["average_points"] == 35.0

    # Today's daily (round 3) restarts the streak at 1.
    _, started = await start_today(client, me)
    play = f"/plays/{started['play_id']}"
    for pos in range(1, 8):
        await client.post(f"{play}/prompts/{pos}/serve", headers=me)
        await client.post(f"{play}/prompts/{pos}/pass", headers=me)
    assert (await client.post(f"{play}/finish", headers=me)).json()["streak"] == 1

    # A consecutive day extends it.
    clock.advance(days=1)
    r = await client.post("/admin/rounds/schedule?days=1", headers=ADMIN)
    assert r.json()["warning"] is not None  # 22 test prompts: only one unused one left


async def test_consecutive_dailies_build_a_streak(client, db, clock):
    from tests.integration.conftest import FALLACIES, _yaml
    from debatillion.db import get_sessionmaker
    from debatillion.services.importer import import_content, parse

    async with get_sessionmaker()() as session:
        prompts = [{"text": f"Streak prompt {i}", "answers": FALLACIES} for i in range(14)]
        await import_content(session, parse(_yaml({"prompts": prompts})))
        await session.commit()
    me = await new_player(client)
    for day in range(2):
        _, started = await start_today(client, me)
        play = f"/plays/{started['play_id']}"
        for pos in range(1, 8):
            await client.post(f"{play}/prompts/{pos}/serve", headers=me)
            await client.post(f"{play}/prompts/{pos}/pass", headers=me)
        results = (await client.post(f"{play}/finish", headers=me)).json()
        assert results["streak"] == day + 1
        assert results["share_text"].endswith(f"🔥{day + 1}")
        clock.advance(days=1)
    assert (await client.get("/me/logbook", headers=me)).json()["best_streak"] == 2


async def test_rounds_by_number(client, content):
    me = await new_player(client)
    today = (await client.get("/rounds/today", headers=me)).json()
    assert (await client.get("/rounds/1", headers=me)).json()["id"] == today["id"]
    assert (await client.get("/rounds/99", headers=me)).status_code == 404


async def test_no_round_when_content_runs_out(client, db):
    me = await new_player(client)
    r = await client.get("/rounds/today", headers=me)
    assert r.status_code == 503 and r.json()["error"] == "no_round"


async def test_late_answer_after_deadline_never_scores(client, content, clock):
    me = await new_player(client)
    _, started = await start_today(client, me)
    play = f"/plays/{started['play_id']}"
    await client.post(f"{play}/prompts/1/serve", headers=me)
    clock.advance(seconds=40)
    r = await client.post(f"{play}/prompts/1/answer", json={"text": "Straw man"}, headers=me)
    assert r.json()["status"] == "timed_out"
    # Passing after the deadline also records a timeout, not a pass.
    await client.post(f"{play}/prompts/2/serve", headers=me)
    clock.advance(seconds=40)
    assert (await client.post(f"{play}/prompts/2/pass", headers=me)).json() == {"outcome": "timed_out"}
    r = await client.post(f"{play}/prompts/2/answer", json={"text": "Straw man"}, headers=me)
    assert r.json()["outcome"] == "timed_out"
