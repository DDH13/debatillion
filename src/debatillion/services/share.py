from collections.abc import Sequence

from debatillion.services.scoring import MISS_SQUARE, TIERS_BY_KEY


def squares(tier_keys: Sequence[str | None]) -> str:
    """One square per prompt: a tier colour, or the miss square for pass/timeout."""
    return "".join(TIERS_BY_KEY[k].square if k else MISS_SQUARE for k in tier_keys)


def share_text(title: str, tier_keys: Sequence[str | None], points: int, streak: int | None = None) -> str:
    """e.g. 'Debatillion #42 🟨🟦⬛🟥🟪🟩⬜ 385 pts 🔥5'. Never includes answers."""
    text = f"{title} {squares(tier_keys)} {points} pts"
    if streak:
        text += f" 🔥{streak}"
    return text
