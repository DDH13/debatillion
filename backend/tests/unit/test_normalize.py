import pytest

from debatillion.services.normalize import normalize


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Straw Man", "straw man"),
        ("  straw   man  ", "straw man"),
        ("The Gettysburg Address!", "gettysburg address"),
        ("A Few Good Men", "few good men"),
        ("an Ad Hominem", "ad hominem"),
        ("Schrödinger's cat", "schrodinger s cat"),
        ("Peña-Nieto", "pena nieto"),
        ("L&H", "l and h"),
        ("STRASSE", "strasse"),
        ("Dáil Éireann", "dail eireann"),
        ("snake_case", "snake case"),
        ("The", "the"),  # a lone article is kept, not erased
        ("Mr. Smith Goes to Washington", "mr smith goes to washington"),
        ("...", ""),
        ("", ""),
    ],
)
def test_normalize(raw, expected):
    assert normalize(raw) == expected


def test_only_leading_articles_are_stripped():
    assert normalize("Ain't I a Woman?") == "ain t i a woman"
