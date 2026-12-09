from dataclasses import dataclass
from datetime import date

from debatillion.services.share import share_text, squares
from debatillion.services.streaks import apply_daily_finish, displayed_streak

D = date(2026, 3, 10)


@dataclass
class Stats:
    current_streak: int = 0
    best_streak: int = 0
    last_daily_date: date | None = None


def test_first_daily_starts_streak():
    s = Stats()
    apply_daily_finish(s, D)
    assert (s.current_streak, s.best_streak, s.last_daily_date) == (1, 1, D)


def test_consecutive_days_extend_streak():
    s = Stats(current_streak=4, best_streak=4, last_daily_date=date(2026, 3, 9))
    apply_daily_finish(s, D)
    assert (s.current_streak, s.best_streak) == (5, 5)


def test_gap_resets_streak_but_keeps_best():
    s = Stats(current_streak=4, best_streak=6, last_daily_date=date(2026, 3, 7))
    apply_daily_finish(s, D)
    assert (s.current_streak, s.best_streak) == (1, 6)


def test_same_day_is_not_counted_twice():
    s = Stats(current_streak=3, best_streak=3, last_daily_date=D)
    apply_daily_finish(s, D)
    assert s.current_streak == 3


def test_displayed_streak_survives_until_end_of_next_day():
    s = Stats(current_streak=3, best_streak=3, last_daily_date=D)
    assert displayed_streak(s, D) == 3
    assert displayed_streak(s, date(2026, 3, 11)) == 3
    assert displayed_streak(s, date(2026, 3, 12)) == 0
    assert displayed_streak(Stats(), D) == 0


def test_share_text():
    keys = ["rare_rebuttal", "strong_case", None, "deep_cut", "best_speaker", "fair_point", "common_ground"]
    assert share_text("Debatillion #42", keys, 385, 5) == "Debatillion #42 🟨🟦⬛🟥🟪🟩⬜ 385 pts 🔥5"


def test_share_text_without_streak_has_no_flame():
    assert share_text("Debatillion Unlimited", [None, None], 0) == "Debatillion Unlimited ⬛⬛ 0 pts"
    assert "🔥" not in share_text("Debatillion #1", ["common_ground"], 10, 0)


def test_squares_one_per_prompt():
    assert squares(["common_ground"] * 7) == "⬜" * 7
