from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="DEBATILLION_", env_file=".env", extra="ignore")

    # Dev server bind; differs from debate-tracker-v2 (8000) so both can run together.
    host: str = "127.0.0.1"
    port: int = 8010
    database_url: str = "postgresql+asyncpg://debatillion:debatillion@localhost:5433/debatillion"
    # Empty means the admin API is disabled.
    admin_key: str = ""
    answer_seconds: int = 25
    grace_seconds: int = 2
    fuzzy_threshold: float = 0.55
    # Tests use NullPool so connections never outlive an event loop.
    db_null_pool: bool = False
    # Used only by the test suite; the database is dropped and recreated.
    test_database_url: str = "postgresql+asyncpg://debatillion:debatillion@localhost:5433/debatillion_test"


@lru_cache
def get_settings() -> Settings:
    return Settings()
