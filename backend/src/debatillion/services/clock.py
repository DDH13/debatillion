from datetime import UTC, date, datetime, timedelta

from debatillion.config import get_settings


class Clock:
    def now(self) -> datetime:
        return datetime.now(UTC)

    def today(self) -> date:
        """The game day: rounds reset at midnight UTC."""
        return self.now().astimezone(UTC).date()


class FakeClock(Clock):
    def __init__(self, start: datetime) -> None:
        self._now = start

    def now(self) -> datetime:
        return self._now

    def set(self, value: datetime) -> None:
        self._now = value

    def advance(self, **kwargs: float) -> None:
        self._now += timedelta(**kwargs)


system_clock = Clock()


def answer_window() -> timedelta:
    return timedelta(seconds=get_settings().answer_seconds)


def deadline(served_at: datetime) -> datetime:
    """The deadline shown to the player."""
    return served_at + answer_window()


def is_expired(served_at: datetime, now: datetime) -> bool:
    """True once the deadline plus network grace has passed."""
    return now > deadline(served_at) + timedelta(seconds=get_settings().grace_seconds)


def seconds_remaining(served_at: datetime, now: datetime) -> float:
    return max(0.0, (deadline(served_at) - now).total_seconds())
