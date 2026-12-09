import secrets
from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, Header, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from debatillion.config import get_settings
from debatillion.db import get_sessionmaker
from debatillion.models import Player
from debatillion.services.clock import Clock, system_clock
from debatillion.services.players import hash_token


async def get_session() -> AsyncIterator[AsyncSession]:
    async with get_sessionmaker()() as session:
        yield session


def get_clock() -> Clock:
    return system_clock


_bearer = HTTPBearer(auto_error=False)

Session = Annotated[AsyncSession, Depends(get_session)]
ClockDep = Annotated[Clock, Depends(get_clock)]


async def get_current_player(
    session: Session, credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)]
) -> Player:
    if credentials is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing bearer token")
    player = await session.scalar(select(Player).where(Player.token_hash == hash_token(credentials.credentials)))
    if player is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Unknown token")
    await session.execute(update(Player).where(Player.id == player.id).values(last_seen_at=func.now()))
    return player


CurrentPlayer = Annotated[Player, Depends(get_current_player)]


def require_admin(x_admin_key: Annotated[str | None, Header()] = None) -> None:
    expected = get_settings().admin_key
    if not expected or not x_admin_key or not secrets.compare_digest(x_admin_key, expected):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Admin key required")
