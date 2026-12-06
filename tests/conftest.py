import asyncio
import os
from datetime import UTC, datetime
from pathlib import Path

import asyncpg
import pytest
from sqlalchemy.engine import make_url

from debatillion.config import Settings, get_settings

ROOT = Path(__file__).resolve().parent.parent
TEST_URL = Settings().test_database_url

# Point the app at the test database before anything creates an engine.
os.environ["DEBATILLION_DATABASE_URL"] = TEST_URL
os.environ["DEBATILLION_DB_NULL_POOL"] = "true"
os.environ["DEBATILLION_ADMIN_KEY"] = "test-admin"
get_settings.cache_clear()

START = datetime(2026, 3, 10, 12, 0, tzinfo=UTC)


async def _recreate_database() -> None:
    url = make_url(TEST_URL)
    conn = await asyncpg.connect(
        user=url.username, password=url.password, host=url.host, port=url.port or 5433, database="postgres"
    )
    try:
        await conn.execute(f'DROP DATABASE IF EXISTS "{url.database}" WITH (FORCE)')
        await conn.execute(f'CREATE DATABASE "{url.database}"')
    finally:
        await conn.close()


@pytest.fixture(scope="session")
def migrated_db() -> str:
    """A fresh test database migrated with Alembic (the real migration, not create_all)."""
    from alembic import command
    from alembic.config import Config

    asyncio.run(_recreate_database())
    cfg = Config(str(ROOT / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", TEST_URL)
    command.upgrade(cfg, "head")
    return TEST_URL
