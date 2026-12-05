from fastapi import APIRouter, status

from debatillion.api.deps import Session
from debatillion.schemas.api import PlayerCreate, PlayerCreated
from debatillion.services.players import create_player

router = APIRouter(tags=["players"])


@router.post("/players", status_code=status.HTTP_201_CREATED)
async def create(session: Session, body: PlayerCreate | None = None) -> PlayerCreated:
    player, token = await create_player(session, body.display_name if body else None)
    await session.commit()
    return PlayerCreated(player_id=player.id, token=token)
