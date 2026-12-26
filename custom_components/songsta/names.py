"""Names as Songsta compares them: "den Morgen-Mix" asks for the mix of the morning (sync-server/playback.mjs asked/fit)."""

from __future__ import annotations

import re
import unicodedata

_ARTICLE = re.compile(
    r"^(?:den|die|das|der|dem|meinen|meine|mein|unseren|unsere|unser|the|my|our|a|an|ein|eine|einen)\s+"
)
_LIKED = re.compile(
    r"^(?:lieblingssongs|lieblingslieder|lieblingstitel|favoriten|liked|liked songs|favorites|favourites|"
    r"gelikte songs|meine lieblingssongs)$"
)
# The part of the day Songsta's mix of the moment is named after ("Samstag Morgen").
PARTS_DE = ("Morgen", "Mittag", "Nachmittag", "Abend", "Nacht")
PARTS_EN = ("morning", "midday", "afternoon", "evening", "night")
_PART = re.compile(
    r"^(?:(?:montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|monday|tuesday|wednesday|thursday|"
    r"friday|saturday|sunday)\s+)?(?:morgen|mittag|mittags|nachmittag|nachmittags|abend|abends|nacht|"
    r"morning|midday|afternoon|evening|night|moment|jetzt|now)$"
)


def plain(value: str) -> str:
    """Small letters of any script, no accents, no punctuation."""
    text = str(value or "").lower().replace("ß", "ss")
    text = "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.category(c).startswith("M"))
    return re.sub(r"[\W_]+", " ", text).strip()


def asked(value: str) -> str:
    """What somebody asked for, without "den", "my" or a "mix" at its end."""
    query = plain(value)
    for _ in range(2):
        query = _ARTICLE.sub("", query)
    return re.sub(r"\s*(?:mix|playlist|liste)$", "", query).strip()


def fit(name: str, query: str) -> int:
    """3 the same, 2 it starts so, 1 one holds the other, 0 not at all."""
    n = asked(name)
    if not n or not query:
        return 0
    if n == query:
        return 3
    if n.startswith(f"{query} ") or query.startswith(f"{n} "):
        return 2
    if f" {query} " in f" {n} " or f" {n} " in f" {query} ":
        return 1
    return 0


def is_liked(value: str) -> bool:
    return bool(_LIKED.match(asked(value)) or _LIKED.match(plain(value)))


def is_moment(value: str) -> bool:
    """ "Morgen-Mix", "den Abend-Mix", "evening mix": Songsta's mix of the moment."""
    query = asked(value).replace("mix des ", "").replace("mix fur ", "")
    return bool(_PART.match(query))
