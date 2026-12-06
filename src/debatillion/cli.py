import asyncio
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import typer
from sqlalchemy import select

from debatillion.config import get_settings
from debatillion.db import dispose_engine, get_sessionmaker
from debatillion.models import Round, RoundKind
from debatillion.services.importer import ContentImportError, import_content, parse
from debatillion.services.rescore import rescore_round
from debatillion.services.scheduling import schedule_daily_rounds

app = typer.Typer(help="Debatillion admin commands", no_args_is_help=True)


@app.command()
def serve(reload: bool = typer.Option(True, help="Auto-reload on code changes")) -> None:
    """Run the API on DEBATILLION_HOST:DEBATILLION_PORT (default 127.0.0.1:8010)."""
    import uvicorn

    settings = get_settings()
    uvicorn.run("debatillion.main:app", host=settings.host, port=settings.port, reload=reload)


def _run(coro):
    async def wrapper():
        try:
            return await coro
        finally:
            await dispose_engine()

    return asyncio.run(wrapper())


def _today() -> date:
    return datetime.now(UTC).date()


@app.command("import-prompts")
def import_prompts(path: Path) -> None:
    """Import packs, prompts, answers and aliases from a YAML/JSON file."""

    async def go():
        async with get_sessionmaker()() as session:
            report = await import_content(session, parse(path.read_text()))
            await session.commit()
            return report

    try:
        report = _run(go())
    except ContentImportError as exc:
        typer.secho(f"Import failed: {exc}", fg="red", err=True)
        raise typer.Exit(1) from exc
    typer.echo(
        f"packs: {report.packs}  prompts: +{report.prompts_created} / ~{report.prompts_updated}  "
        f"answers: +{report.answers_created}  aliases: +{report.aliases_created}"
    )
    for warning in report.warnings:
        typer.secho(f"warning: {warning}", fg="yellow")


@app.command("schedule-rounds")
def schedule_rounds(
    days: int = typer.Option(7, help="How many consecutive days to schedule"),
    start: str | None = typer.Option(None, help="First date (YYYY-MM-DD); default today (UTC)"),
) -> None:
    """Create daily rounds that don't exist yet."""
    first = date.fromisoformat(start) if start else _today()

    async def go():
        async with get_sessionmaker()() as session:
            created, warning = await schedule_daily_rounds(session, first, days)
            return [(r.number, r.round_date) for r in created], warning

    created, warning = _run(go())
    for number, day in created:
        typer.echo(f"Round #{number}: {day}")
    typer.echo(f"{len(created)} round(s) created")
    if warning:
        typer.secho(f"warning: {warning}", fg="yellow")


@app.command()
def rescore(
    round_id: int | None = typer.Option(None, help="Round id to rescore"),
    day: str | None = typer.Option(None, "--date", help="Rescore the daily for this date (default: yesterday UTC)"),
) -> None:
    """Recompute final points once a round's distribution has settled."""

    async def go():
        async with get_sessionmaker()() as session:
            rid = round_id
            if rid is None:
                target = date.fromisoformat(day) if day else _today() - timedelta(days=1)
                rid = await session.scalar(
                    select(Round.id).where(Round.kind == RoundKind.daily, Round.round_date == target)
                )
                if rid is None:
                    return None, 0
            count = await rescore_round(session, rid)
            await session.commit()
            return rid, count

    rid, count = _run(go())
    if rid is None:
        typer.secho("No daily round found for that date", fg="yellow")
        raise typer.Exit(1)
    typer.echo(f"Round {rid}: rescored {count} play(s)")


if __name__ == "__main__":
    app()
