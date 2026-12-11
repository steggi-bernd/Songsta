"""Songsta's names in Home Assistant's own voice: "spiel den Morgen-Mix in der Küche", "was läuft gerade?".

Fixed sentences, made from Songsta's mixes and playlists and the areas of the speakers given to it, registered as
sentence triggers: speech-to-phrase learns them as it learns an automation's, and a Whisper pipeline's text matches
them too. Free titles ("Jürgen, spiel Paper Boats") go through the Songsta players' search instead
(HassMediaSearchAndPlay, or an LLM agent calling songsta.play).
"""

from __future__ import annotations

from collections.abc import Callable
import logging
import re
from typing import Any

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er

from .api import SongstaError
from .const import DOMAIN
from .link import SongstaLink
from .names import is_liked, is_moment, plain

_LOGGER = logging.getLogger(__name__)

MAX_NAMES = 80
# hassil's own signs ( ) [ ] { } | < > and other punctuation leave a name; letters, digits, spaces and hyphens stay.
_UNSAFE = re.compile(r"[^\w\s'’-]", re.UNICODE)
MOMENT_DE = ("Morgen-Mix", "Mittags-Mix", "Nachmittags-Mix", "Abend-Mix", "Nacht-Mix")
MOMENT_EN = ("morning mix", "midday mix", "afternoon mix", "evening mix", "night mix")
LIKED_DE = ("Lieblingssongs", "Lieblingslieder", "Favoriten")
LIKED_EN = ("liked songs", "favorites", "favourites")
PREPOSITIONS_DE = ("in der", "im", "in", "auf dem", "auf der", "auf")

MESSAGES = {
    "de": {
        "playing": "{what} läuft {where}.",
        "here": "hier",
        "nothing": "Gerade läuft nichts von Songsta.",
        "now": "{room}: {title} von {artist}.",
        "now_plain": "{room}: {title}.",
        "Which room?": "In welchem Raum?",
        "Nothing of that name": "Das finde ich in Songsta nicht.",
        "None of those songs can play there": "Davon kann dort nichts spielen.",
        "Adapter isn't connected": "Songsta erreicht Home Assistant gerade nicht.",
        "other": "Songsta: {error}",
    },
    "en": {
        "playing": "{what} is playing {where}.",
        "here": "here",
        "nothing": "Songsta isn't playing anything.",
        "now": "{room}: {title} by {artist}.",
        "now_plain": "{room}: {title}.",
        "Which room?": "In which room?",
        "Nothing of that name": "Songsta has nothing of that name.",
        "None of those songs can play there": "None of that can play there.",
        "Adapter isn't connected": "Songsta can't reach Home Assistant right now.",
        "other": "Songsta: {error}",
    },
}


def _say(language: str | None) -> dict[str, str]:
    return MESSAGES["de"] if (language or "").startswith("de") else MESSAGES["en"]


def _variants(name: str) -> list[str]:
    clean = re.sub(r"\s+", " ", _UNSAFE.sub(" ", name)).strip()
    if not clean:
        return []
    out = [clean]
    if "-" in clean:
        out += [clean.replace("-", " "), clean.replace("-", "")]
    return out


class SongstaVoice:
    """Keeps the sentences in step with Songsta's names and rooms."""

    def __init__(self, hass: HomeAssistant, link: SongstaLink) -> None:
        self.hass = hass
        self.link = link
        self._unregister: list[Callable[[], None]] = []
        self._key: tuple[Any, ...] | None = None
        # plain name → what to play: {"type": "mix", "id": …}, {"type": "liked"}, …, and how to say it
        self._names: dict[str, tuple[dict[str, Any], str]] = {}

    # ------------------------------------------------------------------ the sentences

    def _collect(self) -> tuple[dict[str, tuple[dict[str, Any], str]], list[str]]:
        names: dict[str, tuple[dict[str, Any], str]] = {}
        lists = self.link.lists
        mixes = [m for m in lists.get("mixes") or [] if isinstance(m, dict) and isinstance(m.get("id"), str)]
        playlists = [p for p in lists.get("playlists") or [] if isinstance(p, dict) and isinstance(p.get("id"), str)]
        for kind, items in (("playlist", playlists), ("mix", mixes)):
            for item in items:
                for variant in _variants(str(item.get("name") or "")):
                    names.setdefault(variant, ({"type": kind, "id": item["id"]}, str(item["name"])))
        if any(m["id"] == "moment" for m in mixes):
            for alias in (*MOMENT_DE, *MOMENT_EN):
                for variant in _variants(alias):
                    names.setdefault(variant, ({"type": "mix", "id": "moment"}, alias))
        if lists.get("liked"):
            for alias in (*LIKED_DE, *LIKED_EN):
                names.setdefault(alias, ({"type": "liked"}, alias))
        # Keep standard mix/liked commands even with hundreds of playlists.
        priority = [(name, value) for name, value in names.items()
                    if value[0].get("type") == "liked" or value[0] == {"type": "mix", "id": "moment"}]
        reserved = {name for name, _ in priority}
        names = dict((priority + [(name, value) for name, value in names.items() if name not in reserved])[:MAX_NAMES])
        areas = sorted({str(r.get("area")) for r in self.link.rooms.values() if r.get("area")})
        return names, [a for a in (re.sub(r"\s+", " ", _UNSAFE.sub(" ", a)).strip() for a in areas) if a]

    @callback
    def async_update(self) -> None:
        """(Again) the sentences for the names and rooms there are now."""
        names, areas = self._collect()
        key = (tuple((name, tuple(sorted(target.items())), label)
                     for name, (target, label) in sorted(names.items())), tuple(areas))
        if key == self._key:
            return
        self._key = key
        self._names = {plain(name): value for name, value in names.items()}
        self.async_unload()
        if not names:
            return
        try:
            from homeassistant.components.conversation.agent_manager import get_agent_manager  # noqa: PLC0415

            manager = get_agent_manager(self.hass)
        except (ImportError, KeyError) as err:
            _LOGGER.debug("No conversation agent to give Songsta's sentences to: %s", err)
            return
        listed = "|".join(sorted(names, key=len, reverse=True))
        where_de = f" [({'|'.join(PREPOSITIONS_DE)}) ({'|'.join(areas)})]" if areas else ""
        where_en = f" [(in|on) [the] ({'|'.join(areas)})]" if areas else ""
        play = [
            f"(spiel|spiele|spiel mal|starte|starte mal|mach) [mir] [den|die|das|meine|meinen|unsere|unseren] ({listed}){where_de} [an|ab]",
            f"(play|start|put on) [the|my|our] ({listed}){where_en}",
        ]
        now = [
            f"was läuft [gerade|da|grade] [({'|'.join(PREPOSITIONS_DE)}) ({'|'.join(areas)})]" if areas else "was läuft [gerade|da|grade]",
            f"what's playing [(in|on) [the] ({'|'.join(areas)})]" if areas else "what's playing",
            f"what is playing [(in|on) [the] ({'|'.join(areas)})]" if areas else "what is playing",
        ]
        try:
            self._unregister = [
                manager.register_trigger(play, self._on_play),
                manager.register_trigger(now, self._on_now),
            ]
        except Exception as err:  # noqa: BLE001 - another Home Assistant: the players' search still works
            _LOGGER.warning("Songsta's sentences couldn't be registered: %s", err)

    @callback
    def async_unload(self) -> None:
        for unregister in self._unregister:
            unregister()
        self._unregister = []

    # ------------------------------------------------------------------ hearing one

    def _area_of_text(self, text: str) -> tuple[str | None, str | None]:
        """An area named in the sentence (its id), and the words used for it ("in der Küche")."""
        said = f" {plain(text)} "
        best: tuple[str | None, str | None] = (None, None)
        longest = 0
        for area in ar.async_get(self.hass).async_list_areas():
            for name in (area.name, *sorted(area.aliases)):
                spoken = plain(name)
                if spoken and f" {spoken} " in said and len(spoken) > longest:
                    longest = len(spoken)
                    match = re.search(
                        rf"\b((?:{'|'.join(PREPOSITIONS_DE)}|in the|on the|in|on)\s+)?{re.escape(name)}\b", text, re.IGNORECASE
                    )
                    best = (area.id, match.group(0) if match else name)
        return best

    def _satellite_area(self, user_input: Any) -> str | None:
        """Where the satellite spoken to stands: "Jürgen, spiel …" plays there."""
        device_id = getattr(user_input, "device_id", None)
        satellite = getattr(user_input, "satellite_id", None)
        if satellite and (entry := er.async_get(self.hass).async_get(satellite)):
            if entry.area_id:
                return entry.area_id
            device_id = entry.device_id or device_id
        if device_id and (device := dr.async_get(self.hass).async_get(device_id)):
            return device.area_id
        return None

    def _speaker_in(self, area_id: str | None) -> str | None:
        if not area_id:
            return None
        registry = er.async_get(self.hass)
        found: list[str] = []
        for speaker in self.link.rooms:
            songsta = registry.async_get_entity_id("media_player", DOMAIN, f"{self.link.entry.entry_id}-{speaker}")
            if ((songsta and self.link.area_id_of(songsta)) or self.link.area_id_of(speaker)) == area_id:
                found.append(speaker)
        playing = [s for s in found if self.link.rooms[s].get("playing")]
        return (playing or found or [None])[0]

    def _pipeline(self, user_input: Any) -> str | None:
        """The assistant's name ("Deutsch lokal"), for Songsta's "Recently from Home Assistant"."""
        try:
            from homeassistant.components.assist_pipeline import async_get_pipeline, async_get_pipelines  # noqa: PLC0415
        except ImportError:
            return None
        registry = er.async_get(self.hass)
        device_id = getattr(user_input, "device_id", None)
        satellite = getattr(user_input, "satellite_id", None)
        if satellite and (entry := registry.async_get(satellite)):
            device_id = entry.device_id or device_id
        try:
            if device_id:
                for entry in er.async_entries_for_device(registry, device_id):
                    if entry.domain == "select" and (entry.unique_id or "").endswith("-pipeline"):
                        state = self.hass.states.get(entry.entity_id)
                        if state and state.state not in ("preferred", "unknown", "unavailable"):
                            names = {p.name for p in async_get_pipelines(self.hass)}
                            if state.state in names:
                                return state.state[:80]
            return async_get_pipeline(self.hass).name[:80]
        except Exception:  # noqa: BLE001 - only a name for the log
            return None

    def _error(self, err: SongstaError, say: dict[str, str]) -> str:
        message = str(err)
        return say.get(message) or say["other"].format(error=message)

    async def _on_play(self, user_input: Any, _result: Any) -> str | None:
        text = getattr(user_input, "text", "") or ""
        say = _say(getattr(user_input, "language", None))
        spoken = f" {plain(text)} "
        best: tuple[dict[str, Any], str] | None = None
        longest = 0
        for name, value in self._names.items():
            if name and f" {name} " in spoken and len(name) > longest:
                best, longest = value, len(name)
        if best is None:
            return None
        what, label = best
        area_id, area_words = self._area_of_text(text)
        speaker = self._speaker_in(area_id or self._satellite_area(user_input))
        via = {"kind": "voice", "said": text[:200]}
        if pipeline := self._pipeline(user_input):
            via["name"] = pipeline
        try:
            result = await self.link.api.play(speaker or "", what, via=via)
        except SongstaError as err:
            return self._error(err, say)
        shown = label if (is_moment(label) or is_liked(label)) else str(result.get("what") or label)
        return say["playing"].format(what=shown, where=area_words or say["here"])

    async def _on_now(self, user_input: Any, _result: Any) -> str | None:
        text = getattr(user_input, "text", "") or ""
        say = _say(getattr(user_input, "language", None))
        area_id, _words = self._area_of_text(text)
        rooms = list(self.link.rooms.items())
        if area_id:
            speaker = self._speaker_in(area_id)
            rooms = [(s, r) for s, r in rooms if s == speaker]
        playing = [(s, r) for s, r in rooms if r.get("playing") and r.get("title")]
        if not playing:
            return say["nothing"]
        lines = []
        for _speaker, room in playing:
            where = str(room.get("area") or room.get("player") or "")
            key = "now" if room.get("artist") else "now_plain"
            lines.append(say[key].format(room=where, title=room["title"], artist=room.get("artist", "")))
        return " ".join(lines)
