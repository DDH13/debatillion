from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from debatillion.api import admin, me, packs, players, plays, rounds
from debatillion.db import dispose_engine
from debatillion.services.errors import GameError


@asynccontextmanager
async def lifespan(_: FastAPI):
    yield
    await dispose_engine()


def create_app() -> FastAPI:
    app = FastAPI(title="Debatillion API", version="0.1.0", lifespan=lifespan)

    @app.exception_handler(GameError)
    async def game_error(_: Request, exc: GameError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status, content={"error": exc.code, "detail": exc.message, **exc.extra}
        )

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    for module in (players, rounds, packs, plays, me, admin):
        app.include_router(module.router, prefix="/v1")
    return app


app = create_app()
