from tests.integration.conftest import ADMIN, new_player
from tests.integration.test_daily_flow import start_today


async def prompt_id(client, text):
    rows = (await client.get("/admin/prompts", params={"q": text}, headers=ADMIN)).json()
    return next(r["id"] for r in rows if r["text"] == text)


async def test_console_requires_key(client, content):
    assert (await client.get("/admin/prompts")).status_code == 403
    assert (await client.get("/admin/prompts", headers={"X-Admin-Key": "nope"})).status_code == 403
    assert (await client.patch("/admin/answers/1", json={}, headers={"X-Admin-Key": "nope"})).status_code == 403


async def test_list_filters(client, content):
    rows = (await client.get("/admin/prompts", headers=ADMIN)).json()
    assert len(rows) == 23
    assert rows[0] == {
        "id": rows[0]["id"],
        "text": "Test prompt 1",
        "pack_slug": "duo",
        "status": "approved",
        "answer_count": 5,
        "played": False,
    }
    drafts = (await client.get("/admin/prompts", params={"status": "draft"}, headers=ADMIN)).json()
    assert [r["text"] for r in drafts] == ["Draft prompt"]
    duo = (await client.get("/admin/prompts", params={"pack": "duo"}, headers=ADMIN)).json()
    assert {r["text"] for r in duo} == {"Test prompt 1", "Test prompt 2"}
    assert len((await client.get("/admin/prompts", params={"q": "prompt 2"}, headers=ADMIN)).json()) == 4


async def test_prompt_crud(client, content):
    r = await client.post(
        "/admin/prompts", json={"text": "  Name a famous debater ", "pack_slug": "duo"}, headers=ADMIN
    )
    assert r.status_code == 201, r.text
    created = r.json()
    assert created["text"] == "Name a famous debater" and created["status"] == "draft"
    assert created["pack_slug"] == "duo" and created["answers"] == [] and created["min_sample"] == 30

    pid = created["id"]
    dup = await client.post("/admin/prompts", json={"text": "Test prompt 1"}, headers=ADMIN)
    assert dup.status_code == 409 and dup.json()["error"] == "prompt_exists"
    bad_pack = await client.patch(f"/admin/prompts/{pid}", json={"pack_slug": "nope"}, headers=ADMIN)
    assert bad_pack.status_code == 422 and bad_pack.json()["error"] == "unknown_pack"

    r = await client.patch(
        f"/admin/prompts/{pid}",
        json={"pack_slug": None, "status": "approved", "rules_note": "Living or dead"},
        headers=ADMIN,
    )
    assert r.status_code == 200
    assert r.json()["pack_slug"] is None and r.json()["status"] == "approved"
    assert r.json()["rules_note"] == "Living or dead" and r.json()["text"] == "Name a famous debater"

    assert (await client.delete(f"/admin/prompts/{pid}", headers=ADMIN)).status_code == 204
    assert (await client.get(f"/admin/prompts/{pid}", headers=ADMIN)).status_code == 404


async def test_answer_crud_and_aliases(client, content):
    pid = await prompt_id(client, "Test prompt 1")
    detail = (await client.get(f"/admin/prompts/{pid}", headers=ADMIN)).json()
    straw = next(a for a in detail["answers"] if a["display_text"] == "Straw man")
    assert straw["aliases"] == ["strawman"] and straw["prior_count"] == 10 and straw["trivia"] is None

    r = await client.post(
        f"/admin/prompts/{pid}/answers",
        json={"display_text": "Appeal to authority", "prior_count": 4, "trivia": "Argumentum ab auctoritate",
              "aliases": ["Argument from authority"]},
        headers=ADMIN,
    )
    assert r.status_code == 201, r.text
    new = r.json()
    assert new["aliases"] == ["argument from authority"] and new["trivia"] == "Argumentum ab auctoritate"

    clash = await client.post(
        f"/admin/prompts/{pid}/answers", json={"display_text": "Strawman"}, headers=ADMIN
    )
    assert clash.status_code == 409 and clash.json()["error"] == "alias_conflict"
    clash = await client.patch(f"/admin/answers/{new['id']}", json={"aliases": ["Whataboutism"]}, headers=ADMIN)
    assert clash.status_code == 409 and clash.json()["answer_id"] != new["id"]
    dup = await client.patch(f"/admin/answers/{new['id']}", json={"display_text": "Ad hominem"}, headers=ADMIN)
    assert dup.status_code == 409

    # Renaming keeps the extra aliases and swaps the display alias.
    r = await client.patch(
        f"/admin/answers/{new['id']}", json={"display_text": "Appeal to expertise", "prior_count": 6}, headers=ADMIN
    )
    assert r.status_code == 200
    assert r.json()["aliases"] == ["argument from authority"] and r.json()["prior_count"] == 6
    r = await client.patch(f"/admin/answers/{new['id']}", json={"trivia": None, "aliases": []}, headers=ADMIN)
    assert r.json()["trivia"] is None and r.json()["aliases"] == []

    # The old name no longer matches anything, so it can be used again.
    r = await client.post(f"/admin/prompts/{pid}/answers", json={"display_text": "Appeal to authority"}, headers=ADMIN)
    assert r.status_code == 201
    assert (await client.delete(f"/admin/answers/{r.json()['id']}", headers=ADMIN)).status_code == 204


async def test_renamed_answer_matches_in_play(client, content):
    for i in range(1, 23):
        pid = await prompt_id(client, f"Test prompt {i}")
        detail = (await client.get(f"/admin/prompts/{pid}", headers=ADMIN)).json()
        tu = next(a for a in detail["answers"] if a["display_text"] == "Tu quoque")
        await client.patch(f"/admin/answers/{tu['id']}", json={"display_text": "You too"}, headers=ADMIN)

    me = await new_player(client)
    _, started = await start_today(client, me)
    play = f"/plays/{started['play_id']}"
    await client.post(f"{play}/prompts/1/serve", headers=me)
    r = (await client.post(f"{play}/prompts/1/answer", json={"text": "you too"}, headers=me)).json()
    assert r["status"] == "accepted" and r["answer"] == "You too"


async def test_played_content_cannot_be_deleted(client, content):
    me = await new_player(client)
    _, started = await start_today(client, me)
    play = f"/plays/{started['play_id']}"
    served = (await client.post(f"{play}/prompts/1/serve", headers=me)).json()
    await client.post(f"{play}/prompts/1/answer", json={"text": "Ad hominem"}, headers=me)

    pid = await prompt_id(client, served["text"])
    detail = (await client.get(f"/admin/prompts/{pid}", headers=ADMIN)).json()
    assert detail["played"] is True
    used = next(a for a in detail["answers"] if a["display_text"] == "Ad hominem")
    unused = next(a for a in detail["answers"] if a["display_text"] == "Red herring")
    assert used["played"] is True and unused["played"] is False

    r = await client.delete(f"/admin/prompts/{pid}", headers=ADMIN)
    assert r.status_code == 409 and r.json()["error"] == "prompt_in_use"
    r = await client.delete(f"/admin/answers/{used['id']}", headers=ADMIN)
    assert r.status_code == 409 and r.json()["error"] == "answer_in_use"
    assert (await client.delete(f"/admin/answers/{unused['id']}", headers=ADMIN)).status_code == 204
    r = await client.patch(f"/admin/prompts/{pid}", json={"status": "retired"}, headers=ADMIN)
    assert r.json()["status"] == "retired"


async def test_csv_import(client, content):
    pid = await prompt_id(client, "Test prompt 3")
    csv = (
        "answer,score,trivia\n"
        "Straw man,10,Knock down a scarecrow\n"  # trivia only -> update
        "Ad hominem,8\n"  # unchanged
        "strawman,10\n"  # the same answer again, through its alias
    )
    r = await client.post(f"/admin/prompts/{pid}/answers/import", content=csv, headers=ADMIN)
    assert r.status_code == 422
    assert r.json()["error"] == "invalid_csv" and r.json()["errors"][0]["line"] == 4
    assert "same answer as line 2" in r.json()["errors"][0]["message"]
    bad = await client.post(f"/admin/prompts/{pid}/answers/import", content="Straw man,lots\n", headers=ADMIN)
    assert bad.status_code == 422 and bad.json()["errors"] == [{"line": 1, "message": "score must be a whole number ≥ 0, got 'lots'"}]
    detail = (await client.get(f"/admin/prompts/{pid}", headers=ADMIN)).json()
    assert next(a for a in detail["answers"] if a["display_text"] == "Straw man")["trivia"] is None

    csv = (
        "answer,score,trivia\n"
        "STRAWMAN,12,Knock down a scarecrow\n"  # matched through the alias
        "Ad hominem,8\n"
        "Appeal to nature,2,\"Natural, therefore good\"\n"
    )
    r = await client.post(
        f"/admin/prompts/{pid}/answers/import", params={"dry_run": "true"}, content=csv, headers=ADMIN
    )
    assert r.status_code == 200, r.text
    preview = r.json()
    assert preview["dry_run"] is True
    assert (preview["created"], preview["updated"], preview["unchanged"]) == (1, 1, 1)
    assert [(row["line"], row["action"], row["existing"]) for row in preview["rows"]] == [
        (2, "update", "Straw man"),
        (3, "unchanged", None),
        (4, "create", None),
    ]
    detail = (await client.get(f"/admin/prompts/{pid}", headers=ADMIN)).json()
    assert len(detail["answers"]) == 5, "a dry run must not save anything"

    r = await client.post(f"/admin/prompts/{pid}/answers/import", content=csv, headers=ADMIN)
    assert r.status_code == 200 and r.json()["dry_run"] is False
    answers = {a["display_text"]: a for a in (await client.get(f"/admin/prompts/{pid}", headers=ADMIN)).json()["answers"]}
    assert answers["Straw man"]["prior_count"] == 12 and answers["Straw man"]["trivia"] == "Knock down a scarecrow"
    assert answers["Appeal to nature"]["trivia"] == "Natural, therefore good"
    assert answers["Appeal to nature"]["prior_count"] == 2

    # A blank trivia cell keeps what is there.
    await client.post(f"/admin/prompts/{pid}/answers/import", content="Straw man,12,\n", headers=ADMIN)
    detail = (await client.get(f"/admin/prompts/{pid}", headers=ADMIN)).json()
    assert next(a for a in detail["answers"] if a["display_text"] == "Straw man")["trivia"] == "Knock down a scarecrow"

    missing = await client.post("/admin/prompts/999999/answers/import", content="A,1\n", headers=ADMIN)
    assert missing.status_code == 404


async def test_yaml_import_sets_trivia(client, db):
    doc = b"prompts:\n  - text: Trivia prompt\n    answers:\n      - {text: One, trivia: The first}\n      - Two\n"
    assert (await client.post("/admin/prompts/import", content=doc, headers=ADMIN)).status_code == 200
    pid = await prompt_id(client, "Trivia prompt")
    answers = {a["display_text"]: a for a in (await client.get(f"/admin/prompts/{pid}", headers=ADMIN)).json()["answers"]}
    assert answers["One"]["trivia"] == "The first" and answers["Two"]["trivia"] is None
