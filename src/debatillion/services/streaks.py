from datetime import date, timedelta
from typing import Protocol


class StreakState(Protocol):
    current_streak: int
    best_streak: int
    last_daily_date: date | None


def apply_daily_finish(stats: StreakState, round_date: date) -> None:
    """Update the streak when a daily play (counts_for_streak) finishes."""
    last = stats.last_daily_date
    if last is not None and last >= round_date:
        return  # already counted this day (or a later one)
    if last is not None and last == round_date - timedelta(days=1):
        stats.current_streak += 1
    else:
        stats.current_streak = 1
    stats.best_streak = max(stats.best_streak, stats.current_streak)
    stats.last_daily_date = round_date


def displayed_streak(stats: StreakState, today: date) -> int:
    """A streak survives until the end of the day after the last daily played."""
    last = stats.last_daily_date
    if last is None or last < today - timedelta(days=1):
        return 0
    return stats.current_streak
