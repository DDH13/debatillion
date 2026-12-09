"""Import curated prompts from YAML/JSON.

Format:

    packs:
      - slug: fallacies
        title: Fallacies & Rhetoric
        description: ...
    prompts:
      - text: Name a logical fallacy
        rules: Latin or English names accepted
        pack: fallacies           # optional
        status: approved          # draft | approved | retired (default approved)
        min_sample: 30            # optional
        answers:
          - Straw man             # plain string, or:
          - text: Ad hominem
            aliases: [argumentum ad hominem]
            prior: 8
            gem: true
            trivia: Named for attacking the person, not the argument   # optional

Prompts are matched by text and answers by display text, so re-importing
updates priors/aliases without deleting anything.
"""

from dataclasses import dataclass, field
from typing import Any

import yaml
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from debatillion.models import Answer, AnswerAlias, Pack, Prompt, PromptStatus
from debatillion.services.normalize import normalize


class ContentImportError(ValueError):
    pass


@dataclass
class ImportReport:
    packs: int = 0
    prompts_created: int = 0
    prompts_updated: int = 0
    answers_created: int = 0
    aliases_created: int = 0
    warnings: list[str] = field(default_factory=list)


def parse(source: str | bytes) -> dict[str, Any]:
    try:
        data = yaml.safe_load(source)
    except yaml.YAMLError as exc:
        raise ContentImportError(f"invalid YAML/JSON: {exc}") from exc
    if not isinstance(data, dict):
        raise ContentImportError("document must be a mapping with 'packs' and/or 'prompts'")
    return data


def _answer_spec(raw: Any) -> dict[str, Any]:
    if isinstance(raw, str):
        return {"text": raw, "aliases": [], "prior": 0, "gem": False, "trivia": None}
    if isinstance(raw, dict) and raw.get("text"):
        return {
            "text": str(raw["text"]),
            "aliases": [str(a) for a in raw.get("aliases") or []],
            "prior": int(raw.get("prior", 0)),
            "gem": bool(raw.get("gem", False)),
            "trivia": str(raw["trivia"]).strip() or None if raw.get("trivia") else None,
        }
    raise ContentImportError(f"invalid answer entry: {raw!r}")


async def import_content(session: AsyncSession, data: dict[str, Any]) -> ImportReport:
    """Validate and import. The caller commits."""
    report = ImportReport()

    packs: dict[str, Pack] = {p.slug: p for p in await session.scalars(select(Pack))}
    for raw in data.get("packs") or []:
        slug = raw.get("slug")
        if not slug or not raw.get("title"):
            raise ContentImportError(f"pack needs slug and title: {raw!r}")
        pack = packs.get(slug) or Pack(slug=slug)
        pack.title = raw["title"]
        pack.description = raw.get("description")
        session.add(pack)
        packs[slug] = pack
        report.packs += 1
    await session.flush()

    for raw in data.get("prompts") or []:
        text = (raw.get("text") or "").strip()
        if not text:
            raise ContentImportError(f"prompt needs text: {raw!r}")
        specs = [_answer_spec(a) for a in raw.get("answers") or []]
        if not specs:
            raise ContentImportError(f"prompt has no answers: {text!r}")

        # Every alias (including the display text) must map to exactly one answer.
        owner: dict[str, str] = {}
        for spec in specs:
            for alias in [spec["text"], *spec["aliases"]]:
                norm = normalize(alias)
                if not norm:
                    continue
                if owner.setdefault(norm, spec["text"]) != spec["text"]:
                    raise ContentImportError(
                        f"{text!r}: alias {alias!r} belongs to both {owner[norm]!r} and {spec['text']!r}"
                    )

        pack_slug = raw.get("pack")
        if pack_slug and pack_slug not in packs:
            raise ContentImportError(f"{text!r}: unknown pack {pack_slug!r}")
        try:
            status = PromptStatus(raw.get("status", "approved"))
        except ValueError as exc:
            raise ContentImportError(f"{text!r}: invalid status {raw.get('status')!r}") from exc

        prompt = await session.scalar(select(Prompt).where(Prompt.text == text))
        if prompt is None:
            prompt = Prompt(text=text)
            session.add(prompt)
            report.prompts_created += 1
        else:
            report.prompts_updated += 1
        prompt.rules_note = raw.get("rules")
        prompt.status = status
        prompt.min_sample = int(raw.get("min_sample", 30))
        prompt.pack_id = packs[pack_slug].id if pack_slug else None
        await session.flush()

        existing_answers = {
            a.display_text: a for a in await session.scalars(select(Answer).where(Answer.prompt_id == prompt.id))
        }
        existing_aliases = {
            a.alias_norm: a.answer_id
            for a in await session.scalars(select(AnswerAlias).where(AnswerAlias.prompt_id == prompt.id))
        }
        for spec in specs:
            answer = existing_answers.get(spec["text"])
            if answer is None:
                answer = Answer(prompt_id=prompt.id, display_text=spec["text"])
                session.add(answer)
                report.answers_created += 1
            answer.prior_count = spec["prior"]
            answer.is_gem = spec["gem"]
            if spec["trivia"] is not None:
                answer.trivia = spec["trivia"]
            await session.flush()
            for alias in {normalize(a) for a in [spec["text"], *spec["aliases"]]} - {""}:
                current = existing_aliases.get(alias)
                if current is None:
                    session.add(AnswerAlias(answer_id=answer.id, prompt_id=prompt.id, alias_norm=alias))
                    existing_aliases[alias] = answer.id
                    report.aliases_created += 1
                elif current != answer.id:
                    report.warnings.append(f"{text!r}: alias {alias!r} already belongs to another answer; skipped")
        await session.flush()
    return report
