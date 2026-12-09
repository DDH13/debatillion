from collections.abc import AsyncIterator

import httpx
import pytest
from sqlalchemy import text

from debatillion.api.deps import get_clock
from debatillion.db import dispose_engine, get_sessionmaker
from debatillion.main import app
from debatillion.services.clock import FakeClock
from debatillion.services.importer import import_content, parse
from tests.conftest import START

TABLES = (
    "play_answers, plays, round_prompts, rounds, answer_stats, prompt_stats, "
    "answer_aliases, answers, prompts, packs, player_stats, players"
)

FALLACIES = [
    {"text": "Straw man", "aliases": ["strawman"], "prior": 10},
    {"text": "Ad hominem", "prior": 8},
    {"text": "Red herring", "prior": 5, "gem": True},
    {"text": "Slippery slope", "prior": 3},
    {"text": "Tu quoque", "aliases": ["whataboutism"], "prior": 1},
]

# Twenty-two interchangeable prompts with the same answers, so tests don't care which prompt is served.
TEST_CONTENT = {
    "packs": [{"slug": "duo", "title": "Duo Pack"}],
    "prompts": [
        {"text": f"Test prompt {i}", "rules": "test", "pack": "duo" if i <= 2 else None, "answers": FALLACIES}
        for i in range(1, 23)
    ]
    + [{"text": "Draft prompt", "status": "draft", "answers": FALLACIES}],
}


@pytest.fixture
async def db(migrated_db) -> AsyncIterator[None]:
    async with get_sessionmaker()() as session:
        await session.execute(text(f"TRUNCATE {TABLES} RESTART IDENTITY CASCADE"))
        await session.commit()
    yield
    await dispose_engine()


@pytest.fixture
async def content(db) -> None:
    async with get_sessionmaker()() as session:
        await import_content(session, parse(_yaml(TEST_CONTENT)))
        await session.commit()


def _yaml(data) -> str:
    import yaml

    return yaml.safe_dump(data)


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock(START)


@pytest.fixture
async def client(db, clock) -> AsyncIterator[httpx.AsyncClient]:
    app.dependency_overrides[get_clock] = lambda: clock
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test/v1") as c:
        yield c
    app.dependency_overrides.clear()


async def new_player(client: httpx.AsyncClient) -> dict[str, str]:
    r = await client.post("/players", json={})
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


ADMIN = {"X-Admin-Key": "test-admin"}
