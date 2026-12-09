from sqlalchemy import select

from debatillion.db import get_sessionmaker
from debatillion.models import Round, RoundKind, RoundPrompt
from tests.integration.conftest import ADMIN, new_player


async def test_unlimited_round_skips_reserved_daily_prompts(client, content):
    me = await new_player(client)
    # Schedule today + 2 future days: 21 of the 22 approved prompts are reserved.
    await client.post("/admin/rounds/schedule?days=3", headers=ADMIN)
    r = await client.post("/unlimited/plays", headers=me)
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["counts_for_streak"] is False
    assert body["round"]["kind"] == "unlimited" and body["round"]["prompt_count"] == 1

    async with get_sessionmaker()() as session:
        daily_prompts = set(
            await session.scalars(
                select(RoundPrompt.prompt_id).join(Round).where(Round.kind == RoundKind.daily)
            )
        )
        mine = set(
            await session.scalars(select(RoundPrompt.prompt_id).where(RoundPrompt.round_id == body["round"]["id"]))
        )
    assert mine and not (mine & daily_prompts)


async def test_unlimited_prefers_unseen_prompts_and_cannot_be_hijacked(client, content):
    me, other = await new_player(client), await new_player(client)
    first = (await client.post("/unlimited/plays", headers=me)).json()
    second = (await client.post("/unlimited/plays", headers=me)).json()
    assert first["round"]["prompt_count"] == second["round"]["prompt_count"] == 7

    async with get_sessionmaker()() as session:
        def prompts(round_id):
            return session.scalars(select(RoundPrompt.prompt_id).where(RoundPrompt.round_id == round_id))

        a = set(await prompts(first["round"]["id"]))
        b = set(await prompts(second["round"]["id"]))
    assert not (a & b), "the second unlimited round should avoid prompts already seen"

    # Someone else's personal round can't be started via the daily endpoint.
    r = await client.post(f"/rounds/{first['round']['id']}/plays", headers=other)
    assert r.status_code == 404


async def test_pack_round_and_pack_list(client, content):
    me = await new_player(client)
    packs = (await client.get("/packs")).json()
    assert packs == [{"slug": "duo", "title": "Duo Pack", "description": None, "prompt_count": 2}]
    r = await client.post("/packs/duo/plays", headers=me)
    assert r.status_code == 201
    started = r.json()
    assert started["round"]["kind"] == "pack" and started["round"]["prompt_count"] == 2
    play = f"/plays/{started['play_id']}"
    for pos in (1, 2):
        served = (await client.post(f"{play}/prompts/{pos}/serve", headers=me)).json()
        assert served["text"] in {"Test prompt 1", "Test prompt 2"}
        await client.post(f"{play}/prompts/{pos}/answer", json={"text": "Ad hominem"}, headers=me)
    results = (await client.post(f"{play}/finish", headers=me)).json()
    assert results["share_text"].startswith("Debatillion · Duo Pack ")
    assert (await client.post("/packs/nope/plays", headers=me)).status_code == 404


async def test_admin_requires_key(client, content):
    assert (await client.post("/admin/rounds/schedule")).status_code == 403
    assert (await client.post("/admin/rounds/schedule", headers={"X-Admin-Key": "wrong"})).status_code == 403


async def test_admin_import_validates(client, db):
    bad_yaml = await client.post("/admin/prompts/import", content=b"prompts: [", headers=ADMIN)
    assert bad_yaml.status_code == 422
    clash = b"""
prompts:
  - text: Clash
    answers:
      - {text: Alpha, aliases: [Same]}
      - {text: Beta, aliases: [same]}
"""
    r = await client.post("/admin/prompts/import", content=clash, headers=ADMIN)
    assert r.status_code == 422 and "belongs to both" in r.json()["detail"]

    good = b'{"prompts": [{"text": "JSON works too", "answers": ["One", {"text": "Two", "prior": 3}]}]}'
    r = await client.post("/admin/prompts/import", content=good, headers=ADMIN)
    assert r.status_code == 200
    assert r.json()["prompts_created"] == 1 and r.json()["answers_created"] == 2


async def test_seed_file_imports(client, db):
    from pathlib import Path

    seed = (Path(__file__).resolve().parents[2] / "seed" / "prompts.yaml").read_bytes()
    r = await client.post("/admin/prompts/import", content=seed, headers=ADMIN)
    assert r.status_code == 200, r.text
    assert r.json()["prompts_created"] >= 30 and not r.json()["warnings"]
