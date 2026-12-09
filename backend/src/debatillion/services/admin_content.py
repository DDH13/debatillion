"""Admin console: CRUD for prompts and answers, plus CSV import of answers.

CSV format, one answer per line (header row optional):

    answer,score,trivia
    Straw man,10,Misrepresenting an argument to make it easier to attack
    Ad hominem,8

`score` becomes the answer's `prior_count`. Answers are matched by display
text, or by any of their aliases, so re-importing updates instead of
duplicating. A blank trivia cell leaves existing trivia alone. Nothing is
ever deleted by an import.
"""

import csv
import io
from dataclasses import dataclass, field
from typing import Any, Literal

from sqlalchemy import delete, exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from debatillion.models import Answer, AnswerAlias, Pack, PlayAnswer, Prompt, PromptStatus, RoundPrompt
from debatillion.services.errors import GameError, not_found
from debatillion.services.normalize import normalize

# --------------------------------------------------------------------------- read


def _prompt_played(prompt_id: Any) -> Any:
    return exists().where(PlayAnswer.prompt_id == prompt_id) | exists().where(RoundPrompt.prompt_id == prompt_id)


async def list_prompts(
    session: AsyncSession, status: PromptStatus | None = None, pack: str | None = None, q: str | None = None
) -> list[dict[str, Any]]:
    answer_count = select(func.count(Answer.id)).where(Answer.prompt_id == Prompt.id).scalar_subquery()
    stmt = (
        select(Prompt, Pack.slug, answer_count, _prompt_played(Prompt.id))
        .outerjoin(Pack, Pack.id == Prompt.pack_id)
        .order_by(Prompt.id)
    )
    if status is not None:
        stmt = stmt.where(Prompt.status == status)
    if pack:
        stmt = stmt.where(Pack.slug == pack)
    if q and q.strip():
        stmt = stmt.where(Prompt.text.ilike(f"%{q.strip()}%"))
    return [
        {
            "id": p.id,
            "text": p.text,
            "pack_slug": slug,
            "status": p.status.value,
            "answer_count": count,
            "played": played,
        }
        for p, slug, count, played in await session.execute(stmt)
    ]


async def _get_prompt(session: AsyncSession, prompt_id: int) -> Prompt:
    prompt = await session.get(Prompt, prompt_id)
    if prompt is None:
        raise not_found("Prompt")
    return prompt


async def _get_answer(session: AsyncSession, answer_id: int) -> Answer:
    answer = await session.get(Answer, answer_id)
    if answer is None:
        raise not_found("Answer")
    return answer


async def answer_out(session: AsyncSession, answer: Answer) -> dict[str, Any]:
    aliases = await session.scalars(
        select(AnswerAlias.alias_norm).where(AnswerAlias.answer_id == answer.id).order_by(AnswerAlias.alias_norm)
    )
    display = normalize(answer.display_text)
    played = await session.scalar(select(exists().where(PlayAnswer.answer_id == answer.id)))
    return {
        "id": answer.id,
        "display_text": answer.display_text,
        "prior_count": answer.prior_count,
        "is_gem": answer.is_gem,
        "trivia": answer.trivia,
        "aliases": [a for a in aliases if a != display],
        "played": bool(played),
    }


async def prompt_out(session: AsyncSession, prompt_id: int) -> dict[str, Any]:
    prompt = await _get_prompt(session, prompt_id)
    slug = await session.scalar(select(Pack.slug).where(Pack.id == prompt.pack_id)) if prompt.pack_id else None
    answers = await session.scalars(
        select(Answer).where(Answer.prompt_id == prompt.id).order_by(Answer.prior_count.desc(), Answer.id)
    )
    return {
        "id": prompt.id,
        "text": prompt.text,
        "rules_note": prompt.rules_note,
        "pack_slug": slug,
        "status": prompt.status.value,
        "min_sample": prompt.min_sample,
        "played": bool(await session.scalar(select(_prompt_played(prompt.id)))),
        "answers": [await answer_out(session, a) for a in answers],
    }


# --------------------------------------------------------------------------- prompts


async def _pack_id(session: AsyncSession, slug: str | None) -> int | None:
    if not slug:
        return None
    pack_id = await session.scalar(select(Pack.id).where(Pack.slug == slug))
    if pack_id is None:
        raise GameError(422, "unknown_pack", f"Unknown pack {slug!r}")
    return pack_id


async def _check_prompt_text(session: AsyncSession, text: str, prompt_id: int | None = None) -> str:
    text = text.strip()
    if not text:
        raise GameError(422, "invalid", "Prompt text is required")
    clash = await session.scalar(select(Prompt.id).where(Prompt.text == text, Prompt.id != (prompt_id or 0)))
    if clash is not None:
        raise GameError(409, "prompt_exists", "Another prompt already has this text", prompt_id=clash)
    return text


def _clean(value: str | None) -> str | None:
    return (value or "").strip() or None


async def create_prompt(session: AsyncSession, data: dict[str, Any]) -> int:
    prompt = Prompt(
        text=await _check_prompt_text(session, data["text"]),
        rules_note=_clean(data.get("rules_note")),
        pack_id=await _pack_id(session, data.get("pack_slug")),
        status=PromptStatus(data.get("status", "draft")),
        min_sample=data.get("min_sample", 30),
    )
    session.add(prompt)
    await session.flush()
    return prompt.id


async def update_prompt(session: AsyncSession, prompt_id: int, changes: dict[str, Any]) -> None:
    """`changes` holds only the fields the client sent (a null pack_slug clears the pack)."""
    prompt = await _get_prompt(session, prompt_id)
    if "text" in changes:
        prompt.text = await _check_prompt_text(session, changes["text"], prompt.id)
    if "rules_note" in changes:
        prompt.rules_note = _clean(changes["rules_note"])
    if "pack_slug" in changes:
        prompt.pack_id = await _pack_id(session, changes["pack_slug"])
    if changes.get("status") is not None:
        prompt.status = PromptStatus(changes["status"])
    if changes.get("min_sample") is not None:
        prompt.min_sample = changes["min_sample"]
    await session.flush()


async def delete_prompt(session: AsyncSession, prompt_id: int) -> None:
    await _get_prompt(session, prompt_id)
    if await session.scalar(select(_prompt_played(prompt_id))):
        raise GameError(
            409, "prompt_in_use", "This prompt has been scheduled or played. Retire it instead of deleting it."
        )
    await session.execute(delete(Prompt).where(Prompt.id == prompt_id))


# --------------------------------------------------------------------------- answers


async def _sync_aliases(session: AsyncSession, answer: Answer, extra: list[str]) -> None:
    """Make the answer's alias rows exactly {display text} ∪ extra, normalised."""
    rows = list(await session.scalars(select(AnswerAlias).where(AnswerAlias.prompt_id == answer.prompt_id)))
    mine = {r.alias_norm: r for r in rows if r.answer_id == answer.id}
    wanted = {normalize(a) for a in [answer.display_text, *extra]}
    wanted.discard("")

    others = {r.alias_norm: r.answer_id for r in rows if r.answer_id != answer.id}
    for alias in sorted(wanted):
        if alias in others:
            owner = await session.scalar(select(Answer.display_text).where(Answer.id == others[alias]))
            raise GameError(
                409,
                "alias_conflict",
                f"{alias!r} already matches the answer {owner!r}",
                alias=alias,
                answer_id=others[alias],
            )
    for alias, row in mine.items():
        if alias not in wanted:
            await session.delete(row)
    for alias in wanted - set(mine):
        session.add(AnswerAlias(answer_id=answer.id, prompt_id=answer.prompt_id, alias_norm=alias))
    await session.flush()


async def _check_display(session: AsyncSession, prompt_id: int, text: str, answer_id: int | None = None) -> str:
    text = text.strip()
    if not normalize(text):
        raise GameError(422, "invalid", "Answer text needs at least one letter or digit")
    clash = await session.scalar(
        select(Answer.id).where(Answer.prompt_id == prompt_id, Answer.display_text == text, Answer.id != (answer_id or 0))
    )
    if clash is not None:
        raise GameError(409, "answer_exists", f"This prompt already has the answer {text!r}", answer_id=clash)
    return text


async def create_answer(session: AsyncSession, prompt_id: int, data: dict[str, Any]) -> Answer:
    await _get_prompt(session, prompt_id)
    answer = Answer(
        prompt_id=prompt_id,
        display_text=await _check_display(session, prompt_id, data["display_text"]),
        prior_count=data.get("prior_count", 0),
        is_gem=data.get("is_gem", False),
        trivia=_clean(data.get("trivia")),
    )
    session.add(answer)
    await session.flush()
    await _sync_aliases(session, answer, data.get("aliases") or [])
    return answer


async def update_answer(session: AsyncSession, answer_id: int, changes: dict[str, Any]) -> Answer:
    answer = await _get_answer(session, answer_id)
    old_display = normalize(answer.display_text)
    if changes.get("display_text") is not None:
        answer.display_text = await _check_display(session, answer.prompt_id, changes["display_text"], answer.id)
    if changes.get("prior_count") is not None:
        answer.prior_count = changes["prior_count"]
    if changes.get("is_gem") is not None:
        answer.is_gem = changes["is_gem"]
    if "trivia" in changes:
        answer.trivia = _clean(changes["trivia"])

    if changes.get("aliases") is not None:
        await _sync_aliases(session, answer, changes["aliases"])
    elif normalize(answer.display_text) != old_display:
        current = await session.scalars(select(AnswerAlias.alias_norm).where(AnswerAlias.answer_id == answer.id))
        await _sync_aliases(session, answer, [a for a in current if a != old_display])
    await session.flush()
    return answer


async def delete_answer(session: AsyncSession, answer_id: int) -> None:
    await _get_answer(session, answer_id)
    if await session.scalar(select(exists().where(PlayAnswer.answer_id == answer_id))):
        raise GameError(409, "answer_in_use", "Players have already given this answer, so it can't be deleted.")
    await session.execute(delete(Answer).where(Answer.id == answer_id))


# --------------------------------------------------------------------------- CSV import


@dataclass
class CsvRow:
    line: int
    text: str
    score: int
    trivia: str | None


@dataclass
class CsvLineError:
    line: int
    message: str


class CsvImportError(ValueError):
    def __init__(self, errors: list[CsvLineError]) -> None:
        super().__init__("; ".join(f"line {e.line}: {e.message}" for e in errors))
        self.errors = errors


_HEADER_SCORE = {"score", "scores", "points", "prior", "prior_count", "count"}


def _is_int(value: str) -> bool:
    try:
        int(value)
    except ValueError:
        return False
    return True


def parse_answer_csv(source: str | bytes) -> list[CsvRow]:
    """Parse `answer,score[,trivia]` lines. Raises CsvImportError listing every bad line."""
    if isinstance(source, bytes):
        try:
            source = source.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise CsvImportError([CsvLineError(0, "the file must be UTF-8 text")]) from exc
    source = source.lstrip("﻿")

    rows: list[CsvRow] = []
    errors: list[CsvLineError] = []
    seen: dict[str, int] = {}
    reader = csv.reader(io.StringIO(source, newline=""))
    first = True
    try:
        for cells in reader:
            line = reader.line_num
            cells = [c.strip() for c in cells]
            if not any(cells):
                continue
            if first:
                first = False
                if len(cells) >= 2 and not _is_int(cells[1]) and cells[1].lower() in _HEADER_SCORE:
                    continue  # header row
            if len(cells) not in (2, 3):
                errors.append(
                    CsvLineError(line, f"expected 2 or 3 columns, got {len(cells)} (quote text that contains commas)")
                )
                continue
            text, score_raw = cells[0], cells[1]
            trivia = cells[2] if len(cells) == 3 and cells[2] else None
            norm = normalize(text)
            if not norm:
                errors.append(CsvLineError(line, "answer is empty or has no letters or digits"))
                continue
            if not _is_int(score_raw) or int(score_raw) < 0:
                errors.append(CsvLineError(line, f"score must be a whole number ≥ 0, got {score_raw!r}"))
                continue
            if norm in seen:
                errors.append(CsvLineError(line, f"{text!r} duplicates line {seen[norm]}"))
                continue
            seen[norm] = line
            rows.append(CsvRow(line=line, text=text, score=int(score_raw), trivia=trivia))
    except csv.Error as exc:
        errors.append(CsvLineError(reader.line_num, f"malformed CSV: {exc}"))

    if not rows and not errors:
        errors.append(CsvLineError(0, "the file has no answers"))
    if errors:
        raise CsvImportError(errors)
    return rows


@dataclass
class CsvReportRow:
    line: int
    answer: str
    score: int
    trivia: str | None
    action: Literal["create", "update", "unchanged"]
    existing: str | None = None  # the stored display text, when matched through an alias


@dataclass
class CsvReport:
    created: int = 0
    updated: int = 0
    unchanged: int = 0
    rows: list[CsvReportRow] = field(default_factory=list)


async def import_answers_csv(session: AsyncSession, prompt_id: int, rows: list[CsvRow]) -> CsvReport:
    """Upsert answers for one prompt. The caller commits, or rolls back for a dry run or a CsvImportError."""
    await _get_prompt(session, prompt_id)
    answers = {a.id: a for a in await session.scalars(select(Answer).where(Answer.prompt_id == prompt_id))}
    by_display = {a.display_text: a for a in answers.values()}
    by_alias = {
        r.alias_norm: answers[r.answer_id]
        for r in await session.scalars(select(AnswerAlias).where(AnswerAlias.prompt_id == prompt_id))
        if r.answer_id in answers
    }

    report = CsvReport()
    errors: list[CsvLineError] = []
    touched: dict[int, int] = {}  # answer id -> first CSV line that matched it
    for row in rows:
        norm = normalize(row.text)
        answer = by_display.get(row.text) or by_alias.get(norm)
        if answer is not None and answer.id in touched:
            errors.append(
                CsvLineError(
                    row.line, f"{row.text!r} is the same answer as line {touched[answer.id]} ({answer.display_text!r})"
                )
            )
            continue
        if answer is None:
            answer = Answer(prompt_id=prompt_id, display_text=row.text, prior_count=row.score, trivia=row.trivia)
            session.add(answer)
            await session.flush()
            session.add(AnswerAlias(answer_id=answer.id, prompt_id=prompt_id, alias_norm=norm))
            by_display[row.text] = by_alias[norm] = answer
            report.created += 1
            action: Literal["create", "update", "unchanged"] = "create"
        else:
            trivia_changes = row.trivia is not None and row.trivia != answer.trivia
            if answer.prior_count == row.score and not trivia_changes:
                report.unchanged += 1
                action = "unchanged"
            else:
                answer.prior_count = row.score
                if trivia_changes:
                    answer.trivia = row.trivia
                report.updated += 1
                action = "update"
        report.rows.append(
            CsvReportRow(
                line=row.line,
                answer=row.text,
                score=row.score,
                trivia=row.trivia,
                action=action,
                existing=answer.display_text if answer.display_text != row.text else None,
            )
        )
        touched[answer.id] = row.line
    if errors:
        raise CsvImportError(errors)
    await session.flush()
    return report
