import hashlib
import secrets
import uuid
from collections.abc import Iterable

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from debatillion.models import Player, PlayerStats


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


async def create_player(session: AsyncSession, display_name: str | None = None) -> tuple[Player, str]:
    token = secrets.token_urlsafe(32)
    player = Player(token_hash=hash_token(token), display_name=display_name)
    session.add(player)
    await session.flush()
    session.add(PlayerStats(player_id=player.id))
    await session.flush()
    return player, token


_REFRESH_TOTALS = text(
    """
    UPDATE player_stats ps
    SET rounds_played = agg.n, total_points = agg.total, best_points = agg.best
    FROM (
        SELECT player_id,
               count(*) AS n,
               coalesce(sum(coalesce(final_total_points, total_points)), 0) AS total,
               coalesce(max(coalesce(final_total_points, total_points)), 0) AS best
        FROM plays
        WHERE finished_at IS NOT NULL AND player_id = ANY(:ids)
        GROUP BY player_id
    ) agg
    WHERE ps.player_id = agg.player_id
    """
)


async def refresh_player_totals(session: AsyncSession, player_ids: Iterable[uuid.UUID]) -> None:
    """Recompute logbook totals from finished plays (final points when rescored)."""
    ids = list(set(player_ids))
    if ids:
        await session.execute(_REFRESH_TOTALS, {"ids": ids})
