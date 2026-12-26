"""Songsta in Home Assistant's own voice: "spiel den Morgen-Mix in der Küche", "nächstes Lied", "was läuft gerade?".

Fixed sentences (sentences.py), with Songsta's mixes and playlists and the areas of the speakers given to it,
registered as sentence triggers: speech-to-phrase learns the short ones as it learns an automation's, and a Whisper
pipeline's text matches them all. They mean the speaker one talks to first, so they also work where that stands in no
area, and while its music is only silent because somebody talks to it: Home Assistant's own sentences need both, an
area and a player that plays. Free titles ("Jürgen, spiel Paper Boats") go through the Songsta players' search instead
(HassMediaSearchAndPlay, or an LLM agent calling songsta.play).
"""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable, Iterable
from dataclasses import dataclass, field
import logging
import re
from typing import Any

from homeassistant.core import HomeAssistant, State, callback
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er, intent

from .api import SongstaError
from .const import DOMAIN
from .link import SongstaLink
from .names import asked, fit, is_liked, is_moment, plain
from .sentences import BEGINNING, ENDING, EVERYWHERE, FREELY, KINDS, PREPOSITIONS_DE, SHORT, TOWARDS_DE, freely

_LOGGER = logging.getLogger(__name__)

MAX_NAMES = 80
# hassil's own signs ( ) [ ] { } | < > and other punctuation leave a name; letters, digits, spaces and hyphens stay.
_UNSAFE = re.compile(r"[^\w\s'’-]", re.UNICODE)
# The mix of the moment by the part of the day, and the liked songs, as one calls them.
MOMENT = {
    "de": ("Morgen-Mix", "Mittags-Mix", "Nachmittags-Mix", "Abend-Mix", "Nacht-Mix"),
    "en": ("morning mix", "midday mix", "afternoon mix", "evening mix", "night mix"),
}
LIKED = {"de": ("Lieblingssongs", "Lieblingslieder", "Favoriten"), "en": ("liked songs", "favorites", "favourites")}
# As a small Whisper writes them down, with a hyphen or a blank: not for a voice that learns its sentences.
LIKED_HEARD = {"Lieblings Songs": "Lieblingssongs", "Liebling Songs": "Lieblingssongs", "Lieblings Lieder": "Lieblingslieder"}
# "Lauter": a tenth of what the room may be turned up to, as Home Assistant's own volume buttons do it.
VOLUME_STEP = 0.1
# A song this far in has begun: "previous" begins it again (sync-server/playback.mjs RESTART_FROM_MS is 3 s).
BEGUN_MS = 5000
# The same asked of music that isn't Songsta's: Home Assistant's own intents.
INTENTS: dict[str, tuple[str, dict[str, Any]]] = {
    "next": ("HassMediaNext", {}),
    "previous": ("HassMediaPrevious", {}),
    "stop": ("HassMediaPause", {}),
    "pause": ("HassMediaPause", {}),
    "play": ("HassMediaUnpause", {}),
    "louder": ("HassSetVolumeRelative", {"volume_step": {"value": "up"}}),
    "quieter": ("HassSetVolumeRelative", {"volume_step": {"value": "down"}}),
}

MESSAGES = {
    "de": {
        "playing": "{what} läuft {where}.",
        "here": "Hier kommt {what}.",
        "nowhere": "Dort hat Songsta keinen Lautsprecher.",
        "asleep": "Der Lautsprecher dort ist gerade nicht erreichbar.",
        "nothing": "Gerade läuft nichts von Songsta.",
        "now": "{room}: {title} von {artist}.",
        "now_plain": "{room}: {title}.",
        "this": "Das ist {title} von {artist}.",
        "this_plain": "Das ist {title}.",
        "done": "Okay.",
        "last": "Das war das letzte Lied.",
        "Which room?": "In welchem Raum?",
        "Nothing of that name": "Das finde ich in Songsta nicht.",
        "None of those songs can play there": "Davon kann dort nichts spielen.",
        "Adapter isn't connected": "Songsta erreicht Home Assistant gerade nicht.",
        "moved": "Songsta spielt jetzt {where}.",
        "moved_to": "Die Musik geht {where}.",
        "moved_plain": "Songsta spielt jetzt: {room}.",
        "everywhere": "{what} läuft überall.",
        "moved_everywhere": "Songsta spielt jetzt überall.",
        "along": "Die Musik läuft jetzt auch {where}.",
        "along_no": "Dort kann Songsta gerade nicht mitspielen.",
        "away": "Songsta antwortet gerade nicht.",
        "elsewhere": "Die Musik läuft gerade auf einem Computer oder Handy, da kann kein Lautsprecher mitspielen. Mit „Spiel hier weiter“ kommt sie hierher.",
        "where": "Songsta spielt gerade: {rooms}.",
        "and": " und ",
        "here_word": "hier",
        "other": "Songsta: {error}",
    },
    "en": {
        "playing": "{what} is playing {where}.",
        "here": "Here's {what}.",
        "nowhere": "Songsta has no speaker there.",
        "asleep": "The speaker there can't be reached right now.",
        "nothing": "Songsta isn't playing anything.",
        "now": "{room}: {title} by {artist}.",
        "now_plain": "{room}: {title}.",
        "this": "This is {title} by {artist}.",
        "this_plain": "This is {title}.",
        "done": "Okay.",
        "last": "That was the last song.",
        "Which room?": "In which room?",
        "Nothing of that name": "Songsta has nothing of that name.",
        "None of those songs can play there": "None of that can play there.",
        "Adapter isn't connected": "Songsta can't reach Home Assistant right now.",
        "moved": "Songsta is playing {where} now.",
        "moved_to": "The music goes {where}.",
        "moved_plain": "Songsta is playing now: {room}.",
        "everywhere": "{what} is playing everywhere.",
        "moved_everywhere": "Songsta is playing everywhere now.",
        "along": "The music is playing {where} too now.",
        "along_no": "Songsta can't play along there right now.",
        "away": "Songsta isn't answering right now.",
        "elsewhere": "The music is playing on a computer or a phone; a speaker can't play along with that. Say “continue here” to bring it here.",
        "where": "Songsta is playing: {rooms}.",
        "and": " and ",
        "here_word": "here",
        "other": "Songsta: {error}",
    },
}


def _say(language: str | None) -> dict[str, str]:
    return MESSAGES["de"] if (language or "").startswith("de") else MESSAGES["en"]


def _and(say: dict[str, str], parts: Iterable[str]) -> str:
    """ "die Küche und das Bad", "A, B und C"."""
    listed = [p for p in parts if p]
    return listed[0] if len(listed) < 2 else ", ".join(listed[:-1]) + say["and"] + listed[-1]


# Alternatives of a template that need a named room: without areas they go ("(hier|{in})" → "(hier)").
_NEEDS_ROOM = re.compile(r"\|[^|()\[\]]*\{(?:in|area|to)\}[^|()\[\]]*(?=[|)\]])|(?<=[(\[])[^|()\[\]]*\{(?:in|area|to)\}[^|()\[\]]*\|")


def _unplaced(template: str) -> str | None:
    """A template as it is without areas: what needs one taken out, or nothing left of it."""
    while (shorter := _NEEDS_ROOM.sub("", template, count=1)) != template:
        template = shorter
    return None if re.search(r"\{(?:in|area|to)\}", template) else template


@dataclass
class Places:
    """Where a sentence wants the music: the areas named (their ids, and the words for them) in the order said, "hier",
    "nur" and "überall"."""

    areas: list[tuple[str, str]] = field(default_factory=list)
    here: bool = False
    only: bool = False
    everywhere: bool = False

    @property
    def first(self) -> tuple[str | None, str | None]:
        """Where it begins: the first area named, or where one is."""
        return (None, None) if self.here or not self.areas else self.areas[0]

    @property
    def more(self) -> list[tuple[str, str]]:
        """The areas that play along with it ("und im Schlafzimmer")."""
        return self.areas if self.here else self.areas[1:]

    @property
    def spread(self) -> bool:
        return self.everywhere or bool(self.more)


def _clean(name: str) -> str:
    return re.sub(r"\s+", " ", _UNSAFE.sub(" ", name)).strip()


def _variants(name: str) -> list[str]:
    clean = _clean(name)
    if not clean:
        return []
    out = [clean]
    if "-" in clean:
        out += [clean.replace("-", " "), clean.replace("-", "")]
    return out


class SongstaVoice:
    """Keeps the sentences in step with Songsta's names and rooms, and does what they ask for."""

    def __init__(self, hass: HomeAssistant, link: SongstaLink) -> None:
        self.hass = hass
        self.link = link
        self._unregister: list[Callable[[], None]] = []
        self._key: tuple[Any, ...] | None = None
        # plain name → what to play: {"type": "mix", "id": …}, {"type": "liked"}, …, and how to say it
        self._names: dict[str, tuple[dict[str, Any], str]] = {}
        # What somebody just said (by its id, and itself), and which of the sentences it fits, until the first is heard.
        self._fits: dict[int, tuple[Any, list[int]]] = {}

    # ------------------------------------------------------------------ the sentences

    def _collect(self, languages: tuple[str, ...]) -> tuple[dict[str, tuple[dict[str, Any], str]], list[str]]:
        names: dict[str, tuple[dict[str, Any], str]] = {}
        lists = self.link.lists
        mixes = [m for m in lists.get("mixes") or [] if isinstance(m, dict) and isinstance(m.get("id"), str)]
        playlists = [p for p in lists.get("playlists") or [] if isinstance(p, dict) and isinstance(p.get("id"), str)]
        for kind, items in (("playlist", playlists), ("mix", mixes)):
            for item in items:
                for variant in _variants(str(item.get("name") or "")):
                    names.setdefault(variant, ({"type": kind, "id": item["id"]}, str(item["name"])))
        if any(m["id"] == "moment" for m in mixes):
            for alias in (alias for lang in languages for alias in MOMENT[lang]):
                for variant in _variants(alias):
                    names.setdefault(variant, ({"type": "mix", "id": "moment"}, alias))
        if lists.get("liked"):
            for alias in (alias for lang in languages for alias in LIKED[lang]):
                names.setdefault(alias, ({"type": "liked"}, alias))
                for heard in (heard for heard, meant in LIKED_HEARD.items() if meant == alias):
                    names.setdefault(heard, ({"type": "liked"}, alias))
        # Keep standard mix/liked commands even with hundreds of playlists.
        priority = [(name, value) for name, value in names.items()
                    if value[0].get("type") == "liked" or value[0] == {"type": "mix", "id": "moment"}]
        reserved = {name for name, _ in priority}
        names = dict((priority + [(name, value) for name, value in names.items() if name not in reserved])[:MAX_NAMES])
        areas = sorted({str(r.get("area")) for r in self.link.rooms.values() if r.get("area")})
        return names, [a for a in map(_clean, areas) if a]

    def _languages(self) -> tuple[str, ...]:
        """The languages one talks to this Home Assistant in, of those Songsta has sentences for: a voice that learns
        them all (speech-to-phrase) would hear words of another one in its own. All, while that can't be said."""
        try:
            from homeassistant.components.assist_pipeline import async_get_pipelines  # noqa: PLC0415

            pipelines = list(async_get_pipelines(self.hass))
        except (ImportError, KeyError):
            return tuple(SHORT)
        # An assistant that hears nothing, such as the English one Home Assistant begins with, is only written to.
        pipelines = [p for p in pipelines if p.stt_engine] or pipelines
        spoken = {str(lang or "")[:2] for p in pipelines for lang in (p.language, p.conversation_language, p.stt_language)}
        return tuple(lang for lang in SHORT if lang in spoken) or ("en",)

    @callback
    def async_update(self) -> None:
        """(Again) the sentences for the names and rooms there are now."""
        languages = self._languages()
        names, areas = self._collect(languages)
        key = (tuple((name, tuple(sorted(target.items())), label)
                     for name, (target, label) in sorted(names.items())), tuple(areas), languages)
        if key == self._key:
            return
        self.async_unload()
        self._names = {plain(name): value for name, value in names.items()}
        try:
            from homeassistant.components.conversation.agent_manager import get_agent_manager  # noqa: PLC0415

            manager = get_agent_manager(self.hass)
        except (ImportError, KeyError) as err:
            _LOGGER.debug("No conversation agent to give Songsta's sentences to: %s", err)
            return
        self._key = key
        # Each by itself: Home Assistant stops looking as soon as something fits the same trigger twice, and whoever
        # registered the same words later (an automation, another integration) would never be asked.
        every = [(sentence, hear) for sentences, hear in self._sentences(names, areas, languages) for sentence in sentences]
        try:
            for rank, (sentence, hear) in enumerate(every):
                self._unregister.append(manager.register_trigger([sentence], self._heard_once(rank, hear)))
        except Exception as err:  # noqa: BLE001 - another Home Assistant: the players' search still works
            _LOGGER.warning("Songsta's sentences couldn't be registered: %s", err)

    def _sentences(
        self, names: dict[str, Any], areas: list[str], languages: tuple[str, ...]
    ) -> list[tuple[list[str], Callable[[Any, Any], Awaitable[str | None]]]]:
        """What is said, and who hears it; what fits more than one of these, the first."""
        places = "|".join(areas)
        room = {"de": f"({'|'.join(PREPOSITIONS_DE)}) ({places})", "en": f"(in|on) [the] ({places})"}
        everywhere = {lang: f"({'|'.join(EVERYWHERE[lang])})" for lang in EVERYWHERE}
        where = {lang: f" [{room[lang]}]" if areas else "" for lang in room}
        # Where something begins: here or there and nowhere else ("nur im Schlafzimmer"), here and there, or everywhere.
        alone, also, here = {"de": "[nur [noch]]", "en": "[only]"}, {"de": "und", "en": "and"}, {"de": "hier", "en": "here"}
        only = {
            lang: f" [({alone[lang]} ({room[lang]}|{here[lang]}) [{also[lang]} {room[lang]}]|{everywhere[lang]})]"
            if areas
            else f" [({alone[lang]} {here[lang]}|{everywhere[lang]})]"
            for lang in room
        }
        # Where the music ends: "hier" (only there, where others play along), there, or everywhere.
        off = {lang: f" [({room[lang]}|{here[lang]}|{everywhere[lang]})]" if areas else f" [({here[lang]}|{everywhere[lang]})]" for lang in room}
        to = {"de": f" ({'|'.join(TOWARDS_DE)}) ({places})", "en": f" to [the] ({places})"}
        area = {"de": f"[die|das|den] ({places})", "en": f"[the] ({places})"}

        def one_of(listed: Iterable[str]) -> list[str]:
            """Names with a hyphen go apart: "Morgen-Mix" fits "Morgen Mix", too, and nothing may fit one trigger twice."""
            apart = ([], [])
            for name in sorted(listed, key=len, reverse=True):
                apart["-" in name].append(name)
            return [f"({'|'.join(some)})" for some in apart if some]

        learned, every = one_of(name for name in names if name not in LIKED_HEARD), one_of(names)

        def said(kind: str) -> list[str]:
            there = only if kind in BEGINNING else off if kind in ENDING else where
            return [
                template.replace("{where}", there[lang])
                .replace("{to}", to[lang])
                .replace("{in}", room[lang])
                .replace("{area}", area[lang])
                .replace("{everywhere}", everywhere[lang])
                .replace("{listed}", some)
                for lang in languages
                for written, listed in (
                    *((t, learned) for t in SHORT[lang].get(kind, ())),
                    *((freely(lang, t), every) for t in FREELY[lang].get(kind, ())),
                )
                if (template := written if areas else _unplaced(written))
                for some in (listed if "{listed}" in template else ("",))
            ]

        hears = {
            "list": self._on_play,
            "along": self._on_along,
            "apart": self._on_apart,
            "songsta": self._on_songsta,
            "now": self._on_now,
            "wherever": self._on_wherever,
            **{kind: self._finding(kind) for kind in ("song", "album", "artist", "genre")},
        }
        return [(said(kind), hears.get(kind) or self._steering(kind)) for kind in KINDS if names or kind != "list"]

    def _heard_once(
        self, rank: int, hear: Callable[[Any, Any], Awaitable[str | None]]
    ) -> Callable[[Any, Any], Awaitable[str | None]]:
        """Home Assistant hands a sentence to all it fits, at once ("spiel das Lied weiter" could be a title, too). Only
        the first of Songsta's hears it."""

        def heard(user_input: Any, result: Any) -> Awaitable[str | None]:
            _, ranks = self._fits.setdefault(id(user_input), (user_input, []))
            ranks.append(rank)

            async def alone() -> str | None:
                self._fits.pop(id(user_input), None)
                return await hear(user_input, result) if rank == min(ranks) else None

            return alone()

        return heard

    @callback
    def async_unload(self) -> None:
        self._key = None
        for unregister in self._unregister:
            unregister()
        self._unregister = []

    async def _others_hear(self, user_input: Any) -> bool:
        """Whether an automation or another integration has this sentence as well: Home Assistant asks them all, and says
        "Done" where none of them answers."""
        try:
            from homeassistant.components.conversation.agent_manager import get_agent_manager  # noqa: PLC0415

            manager = get_agent_manager(self.hass)
            heard = await manager.default_agent.async_recognize_sentence_trigger(user_input)
            # (What _heard_once made is Songsta's, a second Songsta's linked here, too.)
            return any(manager.get_trigger_callback(name).__module__ != __name__ for name in heard.matched_triggers)
        except Exception as err:  # noqa: BLE001 - another Home Assistant: then Songsta answers
            _LOGGER.debug("Can't say who else has this sentence: %s", err)
            return False

    # ------------------------------------------------------------------ where one is, and which room one means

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
                        rf"\b((?:{'|'.join((*TOWARDS_DE, *PREPOSITIONS_DE))}|to the|in the|on the|to|in|on)\s+)?{re.escape(name)}\b",
                        text,
                        re.IGNORECASE,
                    )
                    best = (area.id, match.group(0) if match else name)
        return best

    def _places(self, text: str, inside: str = "") -> Places:
        """Where the sentence wants the music. A word of the name in it (inside: a list's, a title's) doesn't count."""
        named = f" {plain(inside)} "
        preps = "|".join((*TOWARDS_DE, *PREPOSITIONS_DE, "to the", "in the", "on the", "to", "in", "on"))
        hits = []
        for area in ar.async_get(self.hass).async_list_areas():
            for name in dict.fromkeys((area.name, *sorted(area.aliases))):
                if not plain(name) or f" {plain(name)} " in named:
                    continue
                for match in re.finditer(rf"(?<!\w)(?:(?:{preps})\s+)?{re.escape(name)}(?!\w)", text, re.IGNORECASE):
                    hits.append((match.start(), -match.end(), area.id, match.group(0)))
        areas: list[tuple[str, str]] = []
        end = -1
        for start, minus_end, area_id, words in sorted(hits):
            if start >= end:
                end = -minus_end
                if all(area_id != a for a, _ in areas):
                    areas.append((area_id, words))

        def said(*words: str) -> bool:
            words = tuple(w for w in words if f" {plain(w)} " not in named)
            return bool(words) and bool(re.search(rf"(?<!\w)(?:{'|'.join(map(re.escape, words))})(?!\w)", text, re.IGNORECASE))

        return Places(areas, here=said("hier", "here"), only=said("nur", "only"), everywhere=said(*EVERYWHERE["de"], *EVERYWHERE["en"]))

    def _tail(self, name: str) -> tuple[str, str]:
        """A title and the place said after it ("Paper Boats nur in der Küche"), apart."""
        names = sorted(
            (re.escape(n) for area in ar.async_get(self.hass).async_list_areas() for n in (area.name, *area.aliases) if plain(n)),
            key=len,
            reverse=True,
        )
        preps = "|".join((*TOWARDS_DE, *PREPOSITIONS_DE, "to the", "in the", "on the", "to", "in", "on"))
        place = rf"(?:(?:{preps})\s+)?(?:{'|'.join([*names, 'hier', 'here'])})"
        every = "|".join(map(re.escape, (*EVERYWHERE["de"], *EVERYWHERE["en"])))
        match = re.search(rf"\s+(?:(?:(?:nur|only)\s+(?:noch\s+)?)?{place}(?:\s+(?:und|and)\s+{place})?|{every})$", name, re.IGNORECASE)
        if not match or not name[: match.start()].strip():
            return name, ""
        return name[: match.start()].strip(), match.group(0).strip()

    def _grouped(self, speaker: str) -> bool:
        """Other rooms play along with this one, or it plays along with another, or with a computer or phone."""
        room = self.link.rooms.get(speaker) or {}
        return bool(room.get("follows") or room.get("followsDevice") or room.get("with"))

    def area_words(self, area_id: str) -> str | None:
        """An area's name, to say where (a language model puts it in its own words)."""
        area = ar.async_get(self.hass).async_get_area(area_id)
        return area.name if area else None

    def area_named(self, name: str) -> str | None:
        """An area by its name or one of its aliases, as a language model gives it."""
        wanted = plain(name)
        return next(
            (area.id for area in ar.async_get(self.hass).async_list_areas()
             if wanted and wanted in (plain(n) for n in (area.name, *area.aliases))),
            None,
        )

    @property
    def names(self) -> list[str]:
        """Songsta's own names as one says them: mixes, playlists, the liked songs."""
        return list(dict.fromkeys(label for _, label in self._names.values()))

    @property
    def areas(self) -> list[str]:
        """The areas Songsta has a speaker in."""
        return sorted({str(r.get("area")) for r in self.link.rooms.values() if r.get("area")})

    def _device_of(self, user_input: Any) -> str | None:
        """The satellite one talks to, as a device."""
        satellite = getattr(user_input, "satellite_id", None)
        if satellite and (entry := er.async_get(self.hass).async_get(satellite)) and entry.device_id:
            return entry.device_id
        return getattr(user_input, "device_id", None)

    def _satellite_area(self, user_input: Any) -> str | None:
        """Where the satellite spoken to stands: "Jürgen, spiel …" plays there."""
        satellite = getattr(user_input, "satellite_id", None)
        if satellite and (entry := er.async_get(self.hass).async_get(satellite)) and entry.area_id:
            return entry.area_id
        device_id = self._device_of(user_input)
        if device_id and (device := dr.async_get(self.hass).async_get(device_id)):
            return device.area_id
        return None

    def _own_speaker(self, user_input: Any) -> str | None:
        """The speaker one talks to, where Songsta may play on it: an Echo is satellite and speaker in one."""
        device_id = self._device_of(user_input)
        if not device_id:
            return None
        entries = er.async_entries_for_device(er.async_get(self.hass), device_id)
        return next((e.entity_id for e in entries if e.entity_id in self.link.rooms), None)

    def _area_of(self, speaker: str) -> str | None:
        """Where one of Songsta's rooms is: its player's area, or the speaker's."""
        songsta = er.async_get(self.hass).async_get_entity_id(
            "media_player", DOMAIN, f"{self.link.entry.entry_id}-{speaker}"
        )
        return (songsta and self.link.area_id_of(songsta)) or self.link.area_id_of(speaker)

    def _near(self, user_input: Any, area_id: str | None = None) -> list[str]:
        """Songsta's rooms where one is (or in the area named): the speaker one talks to first."""
        own = None if area_id else self._own_speaker(user_input)
        here = area_id or self._satellite_area(user_input)
        there = [s for s in self.link.rooms if s != own and here and self._area_of(s) == here]
        return [own, *there] if own else there

    def _speaker_to_play(self, user_input: Any, area_id: str | None) -> str:
        """Where something new begins: in the room named, on the speaker one talks to, in its room, or where Songsta
        plays already. "": the service takes its only room, or asks for one."""
        near = self._near(user_input, area_id)
        if near and (area_id or near[0] != self._own_speaker(user_input)):
            near.sort(key=lambda s: (self._asleep(s), not self.link.plays(s)))
        if near or area_id:
            return near[0] if near else ""
        playing = [s for s in self.link.rooms if self.link.plays(s)]
        return playing[0] if len(playing) == 1 else ""

    def _asleep(self, speaker: str) -> bool:
        """Home Assistant can't reach this speaker: unplugged, or off so far that nothing wakes it."""
        state = self.hass.states.get(speaker)
        return state is None or state.state == "unavailable"

    def _speaker_meant(self, user_input: Any, area_id: str | None, what: str) -> str | None:
        """The room whose music a sentence means: where one is (or in the area named), or else the only one that plays."""
        near = self._near(user_input, area_id)
        playing = [s for s in self.link.rooms if self.link.plays(s)]
        held = [s for s, room in self.link.rooms.items() if room.get("track") and s not in playing]
        sounds, waits = (next((s for s in near if s in rooms), None) for rooms in (playing, held))
        if what == "play" and waits:
            return waits
        if sounds:
            return sounds
        here = self._satellite_area(user_input)
        # A radio or the television playing here is what one hears; and "stop" may only mean the speaker's own words.
        if not area_id and not (here and self._others_in(here, "playing")) and not (what == "stop" and self._device_of(user_input)):
            if len(playing) == 1:
                return playing[0]
            if what == "play" and not near and len(held) == 1:
                return held[0]
        # (A voice may mishear, too: nobody wants yesterday's music for a "thank you" at night.)
        return waits if waits and what in ("next", "previous", "again") and self.link.lately(waits) else None

    def _others_in(self, area_id: str, doing: str) -> State | None:
        """A player in this area that isn't Songsta's and does this now: a radio, the television."""
        registry = er.async_get(self.hass)
        return next(
            (
                state
                for state in self.hass.states.async_all("media_player")
                if state.state == doing
                and state.entity_id not in self.link.rooms
                and not ((entry := registry.async_get(state.entity_id)) and entry.platform == DOMAIN)
                and self.link.area_id_of(state.entity_id) == area_id
            ),
            None,
        )

    def _pipeline(self, user_input: Any) -> str | None:
        """The assistant's name ("Deutsch lokal"), for Songsta's "Recently from Home Assistant"."""
        try:
            from homeassistant.components.assist_pipeline import async_get_pipeline, async_get_pipelines  # noqa: PLC0415
        except ImportError:
            return None
        registry = er.async_get(self.hass)
        device_id = self._device_of(user_input)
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

    def _via(self, user_input: Any, text: str) -> dict[str, Any]:
        via = {"kind": "voice", "said": text[:200]}
        if pipeline := self._pipeline(user_input):
            via["name"] = pipeline
        return via

    # ------------------------------------------------------------------ hearing one

    def _error(self, err: SongstaError, say: dict[str, str]) -> str:
        if err.status is None:
            # No answer at all: nobody wants to hear which address didn't.
            return say["away"]
        message = str(err)
        return say.get(message) or say["other"].format(error=message)

    async def _play(
        self,
        user_input: Any,
        text: str,
        what: Any,
        label: str | None,
        area_id: str | None,
        area_words: str | None,
        places: Places | None = None,
    ) -> str:
        """Something new to hear, and what is said about it. Places: only there, or other rooms along with it."""
        say = _say(getattr(user_input, "language", None))
        places = places or Places()
        speaker = self._speaker_to_play(user_input, area_id)
        if area_id and not speaker:
            # Another room isn't taken instead.
            return say["nowhere"]
        if speaker and self._asleep(speaker):
            return say["asleep"]
        if not speaker and places.spread:
            speaker = next(iter(self.link.rooms), "")
        try:
            result = await self.link.api.play(speaker, what, via=self._via(user_input, text), alone=places.only)
        except SongstaError as err:
            return self._error(err, say)
        label = label or str(result.get("what") or "")
        if places.spread and speaker and (joined := await self._spread(user_input, text, speaker, places)):
            if places.everywhere:
                return say["everywhere"].format(what=label)
            words = [say["here_word"]] if places.here else [area_words or self._room_name(speaker)]
            return say["playing"].format(what=label, where=_and(say, [*words, *(w for a, w in places.more if self._speaker_to_play(user_input, a) in joined)]))
        if area_words:
            return say["playing"].format(what=label, where=area_words)
        if speaker in self._near(user_input):
            return say["here"].format(what=label)
        return say["now_plain"].format(room=self._room_name(speaker) or str(result.get("room") or "Songsta"), title=label)

    async def _spread(self, user_input: Any, text: str, started: str, places: Places) -> list[str]:
        """After something began in one room: the rooms named too, or one speaker in every room ("überall"), play
        along with it. The ones that do."""
        if places.everywhere:
            seen, others = {self._area_of(started) or started}, []
            for speaker, room in self.link.rooms.items():
                key = self._area_of(speaker) or speaker
                if key not in seen and room.get("state") != "unavailable":
                    seen.add(key)
                    others.append(speaker)
        else:
            others = [s for area_id, _ in places.more if (s := self._speaker_to_play(user_input, area_id)) and s != started]
        via = self._via(user_input, text)
        joined = []
        for speaker in dict.fromkeys(others):
            try:
                result = await self.link.async_command(speaker, {"action": "join", "to": started}, via)
            except SongstaError as err:
                # (A service from before rooms played along: 2.1.0.)
                _LOGGER.debug("%s doesn't play along with %s: %s", speaker, started, err)
                continue
            if result.get("result") == "done":
                joined.append(speaker)
        return joined

    def _room_name(self, speaker: str) -> str:
        room = self.link.rooms.get(speaker) or {}
        return str(room.get("area") or room.get("player") or "")

    async def _on_play(self, user_input: Any, _result: Any) -> str | None:
        """One of Songsta's own names: "spiel den Morgen-Mix"."""
        text = getattr(user_input, "text", "") or ""
        spoken = f" {plain(text)} "
        best: tuple[dict[str, Any], str] | None = None
        longest = 0
        for name, value in self._names.items():
            if name and f" {name} " in spoken and len(name) > longest:
                best, longest = value, len(name)
        if best is None:
            return None
        what, label = best
        # (A playlist named after a room, "Küche", or "Nur für dich": nobody said where.)
        places = self._places(text, inside=label)
        shown = label if is_moment(label) or is_liked(label) else None
        return await self._play(user_input, text, what, shown, *places.first, places=places)

    def _finding(self, kind: str) -> Callable[[Any, Any], Awaitable[str | None]]:
        async def on_find(user_input: Any, result: Any) -> str | None:
            """Any title, said to be a song, an album or an artist: "spiel das Lied Paper Boats in der Küche"."""
            text = getattr(user_input, "text", "") or ""
            entity = (getattr(result, "entities", None) or {}).get("songsta_name")
            name = str(getattr(entity, "text", None) or getattr(entity, "value", None) or "")
            name = re.sub(r"[\s,]+(?:bitte|please)$", "", name.strip(" .,!?"), flags=re.IGNORECASE)
            # Said after the title ("… in der Küche"), or before it ("spiel im Schlafzimmer das Album …"); a room's name
            # within the title belongs to it.
            name, tail = self._tail(name)
            at = text.lower().rfind(name.lower()) if name else -1
            places = self._places(f"{text[:at] if at > 0 else ''} {tail}")
            return await self.play_named(user_input, text, kind, name, *places.first, places=places)

        return on_find

    async def play_named(
        self,
        user_input: Any,
        text: str,
        kind: str | None,
        name: str,
        area_id: str | None,
        area_words: str | None,
        places: Places | None = None,
    ) -> str:
        """A name said to be a song, an album, an artist or a genre; one of Songsta's lists; or, with no kind, whatever
        the service finds by it."""
        say = _say(getattr(user_input, "language", None))
        if not name:
            return say["Nothing of that name"]
        what: Any = name
        label = None
        if kind == "list" or (kind is None and plain(name) in self._names):
            found = self._names.get(plain(name)) or max(
                self._names.values(), key=lambda value: fit(value[1], asked(name)), default=None
            )
            if found is None or (plain(name) not in self._names and not fit(found[1], asked(name))):
                return say["Nothing of that name"]
            what, label = found
            return await self._play(user_input, text, what, label if is_moment(label) or is_liked(label) else None, area_id, area_words, places)
        if kind == "genre":
            return await self._play_genre(user_input, text, name, area_id, area_words, places)
        if kind in ("song", "album", "artist") and (kind != "song" or self._names_a_list(name)):
            try:
                found = (await self.link.api.search(name)).get(f"{kind}s")
            except SongstaError as err:
                return self._error(err, say)
            query = asked(name)
            best = max(
                (f for f in found or [] if isinstance(f, dict) and f.get("id")),
                key=lambda f: fit(str(f.get("title") or f.get("name") or ""), query),
                default=None,
            )
            if best is not None:
                what = {"type": kind, "id": str(best["id"])}
                label = str(best.get("title") or best.get("name") or name)
        return await self._play(user_input, text, what, label, area_id, area_words, places)

    async def _play_genre(
        self, user_input: Any, text: str, name: str, area_id: str | None, area_words: str | None, places: Places | None = None
    ) -> str:
        """A genre by that name; a service from before genres (2.1.0) takes it as any name: an artist, a list."""
        if not re.search(r"\bgenre\b", text, re.IGNORECASE):
            return await self._play(user_input, text, name, None, area_id, area_words, places)
        say = _say(getattr(user_input, "language", None))
        answer = await self._play(user_input, text, {"type": "genre", "name": name}, None, area_id, area_words, places)
        if answer == self._error(SongstaError("Invalid content reference", 400), say):
            return await self._play(user_input, text, name, None, area_id, area_words, places)
        return answer

    async def _on_songsta(self, user_input: Any, _result: Any) -> str | None:
        """ "Spiel Songsta", "hol die Musik hierher", "Musik in die Küche": Songsta's music as it is, here or in the
        room named; the computer playing it stops (one stream). Where nothing played lately, where it stopped last;
        with nothing at all, some music."""
        text = getattr(user_input, "text", "") or ""
        places = self._places(text)
        return await self.go_on(user_input, text, *places.first, places=places)

    async def go_on(
        self, user_input: Any, text: str, area_id: str | None, area_words: str | None, places: Places | None = None
    ) -> str:
        """Songsta's music brought here, or into the area named; only there, or with other rooms along. What is said
        about it ("" where one hears it)."""
        say = _say(getattr(user_input, "language", None))
        places = places or Places()
        speaker = self._speaker_to_play(user_input, area_id)
        if not speaker:
            if area_id:
                return say["nowhere"]
            rooms = list(self.link.rooms)
            if not rooms or (len(rooms) != 1 and not places.everywhere):
                return say["Which room?"]
            speaker = rooms[0]
        if self._asleep(speaker):
            return say["asleep"]
        via = self._via(user_input, text)
        if places.only and self._grouped(speaker):
            # The others stop; this one goes on (or takes the lead with the song it plays along with).
            try:
                await self.link.async_command(speaker, {"action": "alone"}, via)
            except SongstaError as err:
                return self._error(err, say)
        elif not self.link.plays(speaker):
            try:
                taken = await self.link.async_command(speaker, {"action": "takeOver"}, via)
            except SongstaError as err:
                return self._error(err, say)
            if taken.get("result") != "done":
                # Nothing to take over: this room's own music goes on, or else something begins.
                if not self._goes_on(self.link.rooms.get(speaker) or {}):
                    return await self._some_music(user_input, text, area_id, area_words, places)
                try:
                    await self._command(speaker, "play", via)
                except SongstaError as err:
                    return self._error(err, say)
        if places.spread and (joined := await self._spread(user_input, text, speaker, places)):
            if places.everywhere:
                return say["moved_everywhere"]
            words = [say["here_word"]] if places.here else [area_words or self._room_name(speaker)]
            return say["moved"].format(where=_and(say, [*words, *(w for a, w in places.more if self._speaker_to_play(user_input, a) in joined)]))
        if speaker in self._near(user_input):
            return ""
        if not area_words or plain(area_words) == plain(self._room_name(speaker)):
            return say["moved_plain"].format(room=self._room_name(speaker) or "Songsta")
        towards = re.match(rf"(?:{'|'.join(TOWARDS_DE)}|to)\s", area_words, re.IGNORECASE)
        return say["moved_to" if towards else "moved"].format(where=area_words)

    async def _on_along(self, user_input: Any, _result: Any) -> str | None:
        return await self.along(user_input, self._places(getattr(user_input, "text", "") or ""))

    async def along(self, user_input: Any, places: Places) -> str:
        """ "Spiel hier auch", "Musik auch in der Küche": the same song there too, along with the room that plays."""
        text = getattr(user_input, "text", "") or ""
        say = _say(getattr(user_input, "language", None))
        if places.areas:
            targets = [self._speaker_to_play(user_input, area_id) for area_id, _ in places.areas]
            if not all(targets):
                return say["nowhere"]
        else:
            targets = self._near(user_input)[:1]
            if not targets:
                return say["Which room?"]
        via = self._via(user_input, text)
        result = "done"
        for speaker in dict.fromkeys(targets):
            if self.link.plays(speaker):
                continue
            try:
                result = (await self.link.async_command(speaker, {"action": "join"}, via)).get("result") or "done"
            except SongstaError as err:
                return self._error(err, say)
            if result != "done":
                break
        if result == "nothing":
            # Nothing plays anywhere: the music begins there.
            return await self.go_on(user_input, text, *places.first, places=places)
        if result == "elsewhere":
            return say["elsewhere"]
        if result != "done":
            return say["along_no"]
        if not places.areas:
            return ""
        return say["along"].format(where=_and(say, [w for _, w in places.areas]))

    async def _on_apart(self, user_input: Any, _result: Any) -> str | None:
        return await self.apart(user_input, self._places(getattr(user_input, "text", "") or ""))

    async def apart(self, user_input: Any, places: Places) -> str | None:
        """ "Hier nicht mehr", "keine Musik mehr in der Küche": the others play on; where it plays alone, it pauses."""
        text = getattr(user_input, "text", "") or ""
        say = _say(getattr(user_input, "language", None))
        area_id = places.areas[0][0] if places.areas else None
        speaker = self._speaker_meant(user_input, area_id, "pause")
        if speaker is None:
            return await self._others(user_input, text, "pause", area_id)
        via = self._via(user_input, text)
        try:
            if self._grouped(speaker):
                await self.link.async_command(speaker, {"action": "leave"}, via)
            else:
                await self._command(speaker, "pause", via)
        except SongstaError as err:
            return self._error(err, say)
        return "" if speaker in self._near(user_input) else say["done"]

    async def _on_wherever(self, user_input: Any, _result: Any) -> str | None:
        """ "Wo läuft Songsta?": the rooms that play, together."""
        say = _say(getattr(user_input, "language", None))
        rooms: list[str] = []
        for speaker, room in self.link.rooms.items():
            if self.link.plays(speaker) and not room.get("follows"):
                rooms += [self._room_name(speaker), *(self._room_name(s) for s in room.get("with") or [])]
        return say["where"].format(rooms=_and(say, dict.fromkeys(rooms))) if rooms else say["nothing"]

    async def _pause_all(self, user_input: Any, text: str) -> str:
        """ "Musik überall aus": every room that plays (and the ones along with it) pauses."""
        say = _say(getattr(user_input, "language", None))
        leading = [s for s, room in self.link.rooms.items() if self.link.plays(s) and not room.get("follows")]
        if not leading:
            return say["nothing"]
        hears = any(self.link.plays(s) for s in self._near(user_input))
        via = self._via(user_input, text)
        try:
            for speaker in leading:
                await self._command(speaker, "pause", via)
        except SongstaError as err:
            return self._error(err, say)
        return "" if hears else say["done"]

    def _names_a_list(self, name: str) -> bool:
        """Asked for this name, the service would rather play one of Songsta's lists than a song ("Love" has a say in
        "Crazy in Love")."""
        query, lists = asked(name), self.link.lists
        return is_liked(name) or is_moment(name) or any(
            isinstance(item, dict) and fit(str(item.get("name") or ""), query)
            for item in (*(lists.get("mixes") or []), *(lists.get("playlists") or []))
        )

    def _steering(self, what: str) -> Callable[[Any, Any], Awaitable[str | None]]:
        async def on_steer(user_input: Any, _result: Any) -> str | None:
            """ "Nächstes Lied", "Pause", "lauter": done even where the talk ends at once, as a satellite that hears a
            "stop" itself ends it."""
            return await asyncio.shield(
                self.link.entry.async_create_task(self.hass, self._steer(user_input, what), f"songsta voice: {what}")
            )

        return on_steer

    async def _steer(
        self, user_input: Any, what: str, place: tuple[str | None, str | None] | None = None
    ) -> str | None:
        """What was asked for, done where it's meant; place: the area (and its words) when it's given apart from the text."""
        text = getattr(user_input, "text", "") or ""
        say = _say(getattr(user_input, "language", None))
        area_id, area_words = place or self._area_of_text(text)
        places = self._places(text) if place is None else Places()
        if what in ENDING and places.everywhere:
            return await self._pause_all(user_input, text)
        if what == "music" and (places.only or places.spread):
            return await self.go_on(user_input, text, *places.first, places=places)
        if what == "music":
            # Here, whatever plays elsewhere; with something to go on with, that.
            speaker = self._speaker_to_play(user_input, area_id) or None
            if speaker is None or not self._goes_on(self.link.rooms.get(speaker) or {}):
                return await self._some_music(user_input, text, area_id, area_words)
        else:
            speaker = self._speaker_meant(user_input, area_id, what)
        if speaker is None:
            return await self._others(user_input, text, what, area_id)
        if what in ENDING and (places.here or places.areas) and self._grouped(speaker):
            # "Musik hier aus" where other rooms play along: only here.
            try:
                await self.link.async_command(speaker, {"action": "leave"}, self._via(user_input, text))
            except SongstaError as err:
                return self._error(err, say)
            return "" if speaker in self._near(user_input) else say["done"]
        try:
            now = await self._command(speaker, what, self._via(user_input, text))
        except SongstaError as err:
            return self._error(err, say)
        if what == "next" and now.get("playing") is False:
            return say["last"]
        # Heard where one is: the music is the answer. Anything said would only come before it.
        return "" if speaker in self._near(user_input) else say["done"]

    def _goes_on(self, room: dict[str, Any]) -> bool:
        """There's something to go on with; not where the list has played to its end."""
        ended = not room.get("playing") and not room.get("positionMs") and (room.get("queueIndex") or 0) + 1 >= (room.get("queueLength") or 1)
        return bool(room.get("track")) and not ended

    async def _command(self, speaker: str, what: str, via: dict[str, Any]) -> dict[str, Any]:
        """What was asked for, done in this room; how it is there then."""
        commands: list[dict[str, Any]]
        if what in ("louder", "quieter"):
            level = self.link.volume_of(speaker)
            level = (0.5 if level is None else level) + (VOLUME_STEP if what == "louder" else -VOLUME_STEP)
            commands = [{"action": "volume", "level": round(min(1.0, max(0.0, level)), 3)}]
        elif what in ("previous", "again"):
            # The service's "previous" begins a song anew that has played for a few seconds, and goes back before that.
            # A paused one only notes where it is put, so it's put where either is what was asked for.
            at = 0 if what == "previous" else BEGUN_MS
            commands = [{"action": "pause"}, {"action": "seek", "positionMs": at}, {"action": "previous"}]
        else:
            commands = [{"action": {"music": "play", "stop": "pause"}.get(what, what)}]
        result: dict[str, Any] = {}
        for command in commands:
            result = await self.link.async_command(speaker, command, via)
        now = result.get("now")
        return now if isinstance(now, dict) else {}

    async def _some_music(
        self, user_input: Any, text: str, area_id: str | None, area_words: str | None, places: Places | None = None
    ) -> str:
        """ "Mach Musik an" with nothing to go on with: the mix of the moment, or else the liked songs."""
        say = _say(getattr(user_input, "language", None))
        lists = self.link.lists
        moment = next((m for m in lists.get("mixes") or [] if isinstance(m, dict) and m.get("id") == "moment"), None)
        if moment is not None:
            return await self._play(user_input, text, {"type": "mix", "id": "moment"}, None, area_id, area_words, places)
        if lists.get("liked"):
            label = LIKED["de" if say is MESSAGES["de"] else "en"][0]
            return await self._play(user_input, text, {"type": "liked"}, label, area_id, area_words, places)
        return say["nothing"]

    async def _others(self, user_input: Any, text: str, what: str, area_id: str | None) -> str | None:
        """Nothing of Songsta's to steer there: a radio in this room is asked through Home Assistant's own intents."""
        say = _say(getattr(user_input, "language", None))
        here = ar.async_get(self.hass).async_get_area(area_id or self._satellite_area(user_input) or "")
        playing = [s for s in self.link.rooms if self.link.plays(s)]
        if not playing and what not in ("stop", "pause") and self._device_of(user_input):
            # In silence, "lauter" may mean the speaker one talks to: whoever else has the sentence answers, for that.
            radio = here is not None and any(
                state.state == ("paused" if what == "play" else "playing") and self.link.area_id_of(state.entity_id) == here.id
                for state in self.hass.states.async_all("media_player")
            )
            if not radio and await self._others_hear(user_input):
                return None
        if here is not None and what in INTENTS:
            name, slots = INTENTS[what]
            slots = {"area": {"value": here.name}, **slots}
            if what == "play" and (held := self._others_in(here.id, "paused")):
                # By its name: Home Assistant would rather take what last did anything there, the speaker one talks to.
                slots["name"] = {"value": held.name}
            try:
                await intent.async_handle(
                    self.hass,
                    "conversation",
                    name,
                    slots,
                    text,
                    getattr(user_input, "context", None),
                    getattr(user_input, "language", None),
                    "conversation",
                    getattr(user_input, "device_id", None),
                    getattr(user_input, "satellite_id", None),
                )
            except intent.IntentError as err:
                _LOGGER.debug("%s had nothing to do in %s: %s", name, here.name, err)
            else:
                return say["done"]
        if what in ("stop", "pause") and self._device_of(user_input):
            # Silent already.
            return ""
        return say["Which room?"] if len(playing) > 1 and not area_id else say["nothing"]

    async def _on_now(self, user_input: Any, _result: Any, area_id: str | None = None) -> str | None:
        text = getattr(user_input, "text", "") or ""
        say = _say(getattr(user_input, "language", None))
        area_id = area_id or self._area_of_text(text)[0]
        playing = [(s, r) for s, r in self.link.rooms.items() if self.link.plays(s) and r.get("title")]
        if area_id:
            playing = [(s, r) for s, r in playing if self._area_of(s) == area_id]
        elif near := next((r for n in self._near(user_input) for s, r in playing if s == n), None):
            return say["this" if near.get("artist") else "this_plain"].format(title=near["title"], artist=near.get("artist", ""))
        if not playing:
            return say["nothing"]
        lines = []
        for speaker, room in playing:
            key = "now" if room.get("artist") else "now_plain"
            lines.append(say[key].format(room=self._room_name(speaker), title=room["title"], artist=room.get("artist", "")))
        return " ".join(lines)
