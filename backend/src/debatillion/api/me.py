from fastapi import APIRouter

from debatillion.api.deps import ClockDep, CurrentPlayer, Session
from debatillion.models import PlayerStats
from debatillion.schemas.api import Logbook
from debatillion.services.streaks import displayed_streak

router = APIRouter(prefix="/me", tags=["me"])


@router.get("/logbook")
async def logbook(session: Session, player: CurrentPlayer, clock: ClockDep) -> Logbook:
    stats = await session.get(PlayerStats, player.id)
    await session.commit()
    played = stats.rounds_played
    return Logbook(
        current_streak=displayed_streak(stats, clock.today()),
        best_streak=stats.best_streak,
        rounds_played=played,
        average_points=round(stats.total_points / played, 1) if played else 0.0,
        best_points=stats.best_points,
        last_daily_date=stats.last_daily_date,
    )
