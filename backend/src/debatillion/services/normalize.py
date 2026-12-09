"""Text normalisation shared by alias import and answer matching."""

import re
import unicodedata

LEADING_ARTICLES = ("the", "a", "an")
_NON_WORD = re.compile(r"[\W_]+", re.UNICODE)


def normalize(text: str) -> str:
    """Unaccent, casefold, strip punctuation and leading articles, collapse whitespace.

    "The Gettysburg Address!" -> "gettysburg address"
    "Peña-Nieto" -> "pena nieto"
    """
    decomposed = unicodedata.normalize("NFKD", text)
    stripped = "".join(c for c in decomposed if not unicodedata.combining(c))
    folded = stripped.casefold().replace("&", " and ")
    words = _NON_WORD.sub(" ", folded).split()
    while len(words) > 1 and words[0] in LEADING_ARTICLES:
        words = words[1:]
    return " ".join(words)
