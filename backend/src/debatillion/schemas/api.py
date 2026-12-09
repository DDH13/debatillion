import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field


class PlayerCreate(BaseModel):
    display_name: str | None = Field(default=None, max_length=40)


class PlayerCreated(BaseModel):
    player_id: uuid.UUID
    token: str = Field(description="Bearer token. Shown once; store it on the device.")


class RoundOut(BaseModel):
    id: int
    kind: str
    number: int | None
    round_date: date | None
    pack_slug: str | None = None
    prompt_count: int
    played: bool
    play_id: uuid.UUID | None = None
    finished: bool = False


class ArchivePage(BaseModel):
    page: int
    page_size: int
    total: int
    items: list[RoundOut]


class PackOut(BaseModel):
    slug: str
    title: str
    description: str | None
    prompt_count: int


class PlayStarted(BaseModel):
    play_id: uuid.UUID
    round: RoundOut
    counts_for_streak: bool


class ServedPrompt(BaseModel):
    position: int
    prompt_count: int
    text: str
    rules_note: str | None
    served_at: datetime
    deadline: datetime
    seconds_remaining: float
    outcome: str


class AnswerIn(BaseModel):
    text: str = Field(max_length=200)
    confirm_answer_id: int | None = None


class AnswerOut(BaseModel):
    status: Literal["accepted", "suggestion", "rejected", "timed_out"]
    seconds_remaining: float = 0.0
    # accepted
    answer: str | None = None
    tier: str | None = None
    tier_label: str | None = None
    points: int | None = None
    provisional: bool | None = None
    # suggestion
    suggestion_answer_id: int | None = None
    suggestion: str | None = None


class PassOut(BaseModel):
    outcome: str


class TopAnswer(BaseModel):
    answer: str
    count: int
    share: float


class PromptResult(BaseModel):
    position: int
    text: str
    rules_note: str | None
    outcome: str
    your_answer: str | None
    tier: str | None
    tier_label: str | None
    points: int
    provisional: bool
    your_count: int
    your_share: float
    total_answers: int
    top_answers: list[TopAnswer]
    gem: str | None


class PlayResults(BaseModel):
    play_id: uuid.UUID
    round: RoundOut
    total_points: int
    rescored: bool
    prompts: list[PromptResult]
    share_text: str
    streak: int | None


class Logbook(BaseModel):
    current_streak: int
    best_streak: int
    rounds_played: int
    average_points: float
    best_points: int
    last_daily_date: date | None


class ImportResult(BaseModel):
    packs: int
    prompts_created: int
    prompts_updated: int
    answers_created: int
    aliases_created: int
    warnings: list[str]


class ScheduleResult(BaseModel):
    created: list[RoundOut]
    warning: str | None


class RescoreResult(BaseModel):
    round_id: int
    plays_rescored: int


# --------------------------------------------------------------------------- admin console

PromptStatusLiteral = Literal["draft", "approved", "retired"]


class AdminPromptSummary(BaseModel):
    id: int
    text: str
    pack_slug: str | None
    status: PromptStatusLiteral
    answer_count: int
    played: bool = Field(description="Scheduled in a round or answered by a player, so it can't be deleted.")


class AdminPromptIn(BaseModel):
    text: str = Field(min_length=1, max_length=300)
    rules_note: str | None = Field(default=None, max_length=500)
    pack_slug: str | None = None
    status: PromptStatusLiteral = "draft"
    min_sample: int = Field(default=30, ge=1, le=100_000)


class AdminPromptPatch(BaseModel):
    """Only the fields sent are changed. Send `pack_slug: null` to remove the prompt from its pack."""

    text: str | None = Field(default=None, min_length=1, max_length=300)
    rules_note: str | None = Field(default=None, max_length=500)
    pack_slug: str | None = None
    status: PromptStatusLiteral | None = None
    min_sample: int | None = Field(default=None, ge=1, le=100_000)


class AdminAnswerIn(BaseModel):
    display_text: str = Field(min_length=1, max_length=200)
    prior_count: int = Field(default=0, ge=0, description="The answer's score: its starting popularity count.")
    is_gem: bool = False
    trivia: str | None = Field(default=None, max_length=1000)
    aliases: list[str] = Field(default_factory=list, description="Extra spellings that also match this answer.")


class AdminAnswerPatch(BaseModel):
    """Only the fields sent are changed. `aliases`, when sent, replaces the full list of extra aliases."""

    display_text: str | None = Field(default=None, min_length=1, max_length=200)
    prior_count: int | None = Field(default=None, ge=0)
    is_gem: bool | None = None
    trivia: str | None = Field(default=None, max_length=1000)
    aliases: list[str] | None = None


class AdminAnswerOut(BaseModel):
    id: int
    display_text: str
    prior_count: int
    is_gem: bool
    trivia: str | None
    aliases: list[str] = Field(description="Normalised extra aliases (the display text always matches too).")
    played: bool


class AdminPromptOut(BaseModel):
    id: int
    text: str
    rules_note: str | None
    pack_slug: str | None
    status: PromptStatusLiteral
    min_sample: int
    played: bool
    answers: list[AdminAnswerOut]


class AnswerCsvRow(BaseModel):
    line: int
    answer: str
    score: int
    trivia: str | None
    action: Literal["create", "update", "unchanged"]
    existing: str | None = Field(default=None, description="Stored display text, when matched through an alias.")


class AnswerCsvResult(BaseModel):
    dry_run: bool
    created: int
    updated: int
    unchanged: int
    rows: list[AnswerCsvRow]
