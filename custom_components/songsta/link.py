"""The line to Songsta's sync service: what the speakers do goes out, what to play on them comes in.

The service owns the queue (sync-server/playback.mjs in Songsta's repository). This side only plays the one song it
is given on the speaker it names, says what that speaker does, and tells the service's rooms to the entities. What it
means that one can talk to a speaker is in talks.py.
"""

from __future__ import annotations

import asyncio
from collections import deque
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta
import ipaddress
import logging
import math
import re
import time
from typing import Any
from urllib.parse import urlsplit, urlunsplit

from homeassistant.components.media_player import MediaPlayerEntityFeature
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import ATTR_ENTITY_ID, EVENT_CALL_SERVICE, __version__ as HA_VERSION
from homeassistant.core import Context, CoreState, Event, HomeAssistant, State, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import (
    area_registry as ar,
    device_registry as dr,
    entity_registry as er,
)
from homeassistant.helpers.event import (
    async_call_later,
    async_track_state_added_domain,
    async_track_state_change_event,
    async_track_time_interval,
)
from homeassistant.helpers.start import async_at_started
from homeassistant.util import dt as dt_util

from .api import SongstaApi, SongstaAuthError, SongstaError
from .const import DOMAIN, VERSION, WAIT_SECONDS
from .talks import AWAY, SOUNDING, Talks

_LOGGER = logging.getLogger(__name__)

SPEAKER = re.compile(r"media_player\.[a-z0-9_]{1,200}")
STATES = {"playing", "paused", "idle", "off", "on", "buffering", "standby", "unavailable", "unknown"}
# It has a song: playing it, or held.
HOLDING = ("playing", "buffering", "paused")
# A song's address as the service makes it (sync-server/playback.mjs streamUrl): whoever plays from one plays Songsta's.
TICKET = re.compile(r"/v1/ha/stream/([A-Za-z0-9_-]{16,64})")
# Whose song a speaker plays: Songsta's, still the one it had before it was given Songsta's, or somebody else's.
OURS, BEFORE, OTHER = "ours", "before", "other"
FEATURES = (
    ("play_media", MediaPlayerEntityFeature.PLAY_MEDIA),
    ("pause", MediaPlayerEntityFeature.PAUSE),
    ("stop", MediaPlayerEntityFeature.STOP),
    ("volume_set", MediaPlayerEntityFeature.VOLUME_SET),
    ("turn_on", MediaPlayerEntityFeature.TURN_ON),
    ("turn_off", MediaPlayerEntityFeature.TURN_OFF),
    ("seek", MediaPlayerEntityFeature.SEEK),
    ("grouping", MediaPlayerEntityFeature.GROUPING),
)
# The service's words about the music. A song waits for its speaker (SONGS), and any newer one of these makes it moot.
SONGS = ("play", "resume")
STEERS = (*SONGS, "pause", "stop")
# What somebody else in Home Assistant does with a speaker's music: what a talk interrupted there doesn't go on then.
DECIDES = ("media_stop", "media_pause", "media_play_pause", "turn_off", "toggle", "play_media")
# A speaker's call that takes longer than this failed (a sleeping receiver, a lost Wi-Fi speaker).
CALL_SECONDS = 25
# One that plays one thing at a time gets this long to fall silent before its next song.
STOP_SECONDS = 2
# And this long to begin it. One that hasn't was still at its own words, and dropped the song: given again, so often.
BEGIN_SECONDS, TRIES = 5, 3
# A speaker that names nothing still plays the same after a gap this short; what begins later is something else.
GAP_SECONDS = 2
# One that falls silent by itself plays on as far as one sees for this long: the next song comes, or somebody talks to it.
MOMENT_SECONDS = 0.5
# Music that a talk interrupted goes on from a little before: the wake word was said into it, and a speaker says that it
# plays a moment before one hears it.
BACK_MS = 2000
# "Next song" in a silent room is about the music that played there until this long ago.
LATELY_SECONDS = 30 * 60
# A list that begins in a silent room says how loud first, and its first song this soon after that.
START_SECONDS = 0.3
# What speakers do is told in bundles; that a song is over almost at once, as the next one only comes then.
SAY_SECONDS, OVER_SECONDS = 0.3, 0.05
# News that didn't arrive are said again after this long, and then after twice as long each time.
AGAIN_SECONDS, AGAIN_SECONDS_MOST = 2.0, 60.0
# Where a song is runs on by itself, here and at the service: only a jump this far is news. (It's said anyway this often.)
JUMP_MS, KNOWN_SECONDS = 1500, 30
# What the volume was just turned to is what the next step ("louder" again) goes on from, for this long.
TURNED_SECONDS = 2
# The first thing a speaker plays this soon after it was given a song is that song (it may name it by an address of
# its own, or not at all).
START_WINDOW = 60
# This long after it took the song, a speaker may still name what it had before; one that names the same from then on
# has no other name for it.
SETTLE_SECONDS = 8
# After a restart of Home Assistant: a speaker found again this soon still plays the song Songsta's room plays.
ADOPT_WINDOW = 5 * 60
# And this long after the start, what speakers are found to do is only believed once they're really there.
READY_SECONDS = 15
# A receiver switched on before it plays: this long at most for it to come up.
WAKE_SECONDS = 20
HELLO_EVERY = timedelta(minutes=5)
LISTS_EVERY_SECONDS = 10 * 60


async def async_home_base(hass: HomeAssistant, url: str) -> str:
    """The service's address as the speakers reach it: never this machine's loopback, which a speaker can't."""
    parts = urlsplit(url)
    host = parts.hostname or ""
    loopback = host in ("localhost", "") or host.endswith(".localhost")
    if not loopback:
        try:
            loopback = ipaddress.ip_address(host).is_loopback
        except ValueError:
            loopback = False
    if not loopback:
        return url.rstrip("/")
    from homeassistant.components.network import async_get_source_ip  # noqa: PLC0415

    ip = await async_get_source_ip(hass)
    host = f"[{ip}]" if ":" in ip else ip
    netloc = f"{host}:{parts.port}" if parts.port else host
    return urlunsplit((parts.scheme, netloc, parts.path.rstrip("/"), "", "")).rstrip("/")


def _runs_on(before: Any, now: Any, seconds: float, playing: bool) -> bool:
    """A song that was at `before` ms is where it must be `seconds` later; also where neither is known."""
    if not all(isinstance(ms, (int, float)) for ms in (before, now)):
        return before is None and now is None
    return abs(now - before - seconds * 1000) < JUMP_MS if playing else now == before


@dataclass
class _Line:
    """One speaker's words from the service, in their order."""

    words: deque[dict[str, Any]] = field(default_factory=deque)
    # The song that waits for the speaker, or is being given to it.
    song: dict[str, Any] | None = None
    # A song a newer word made moot before the speaker got it: what that holds is an older one than Songsta's room has.
    skipped: dict[str, Any] | None = None
    # A newer word, or somebody stopped talking to the speaker: looked at again.
    news: asyncio.Event = field(default_factory=asyncio.Event)


class SongstaLink:
    """One linked sync service: its rooms for the entities, Home Assistant's speakers for it."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, api: SongstaApi, base: str) -> None:
        self.hass = hass
        self.entry = entry
        self.api = api
        self.base = base
        # Reached the service lately (its long polls answer).
        self.connected = False
        # speaker → the service's view of it: on (given to Songsta), area, name, volumes, last…
        self.players: dict[str, dict[str, Any]] = {}
        # speaker → what Songsta plays there (only speakers given to Songsta): the service's /now, and when it said so
        self.rooms: dict[str, dict[str, Any]] = {}
        # speaker → when the song there was where its room says ("positionMs"); it runs on from there
        self._placed_at: dict[str, datetime] = {}
        # speaker → the volume somebody just asked for, and when
        self._turned: dict[str, tuple[float, float]] = {}
        # speaker → since when its music doesn't play any more, where one could hear it end
        self._silent_since: dict[str, float] = {}
        # playlists, mixes and liked songs one can ask for by name
        self.lists: dict[str, Any] = {"mixes": [], "playlists": [], "liked": 0}
        self._lists_at = 0.0
        self._listeners: list[Callable[[], None]] = []
        self._list_listeners: list[Callable[[], None]] = []
        # speaker → the song this integration gave it last: "content" is how the speaker names it, once it plays; "sent"
        # when it took it, "busy" while it still does; "ticket" that of its address; "before" what it named until then;
        # "begun" once it played after that; "told" once it was told to stop, "again" when to go on; "silent" when it fell
        # silent by itself, "over" when it ended at all, "lost" once something else began there after that
        self._ours: dict[str, dict[str, Any]] = {}
        # speaker → the service's words for it that aren't done yet
        self._lines: dict[str, _Line] = {}
        # What it means for the music that somebody talks to a speaker.
        self.talks = Talks(hass, self._talk_over, self._talk_news)
        self._interrupted: set[str] = set()
        # speaker → the position it says, and since when, for one that doesn't say that itself
        self._said: dict[str, tuple[tuple[str, float], datetime]] = {}
        # speaker → {"title", "url"}: the picture of the song it was given, for the Songsta entity
        self.covers: dict[str, dict[str, str]] = {}
        # Until the service first said what plays where (after a restart): a speaker playing then may be Songsta's.
        self._adopting = True
        self._since = 0
        self._revision: str | None = None
        self._unsubs: list[Callable[[], None]] = []
        self._watched: frozenset[str] = frozenset()
        # Players nothing can be said of now: switched off, or not up yet. Once they're back, the service hears of it.
        self._away: frozenset[str] = frozenset()
        # False while Home Assistant starts: what speakers seem to do then is only that they aren't up yet.
        self._ready = hass.state is CoreState.running
        self._state_unsub: Callable[[], None] | None = None
        self._outgoing: dict[str, State] = {}
        # speaker → what the service heard of it last, and when
        self._heard: dict[str, tuple[float, dict[str, Any]]] = {}
        self._again = AGAIN_SECONDS
        # One word about them after the other: two on their way at once could arrive the other way round.
        self._saying = asyncio.Lock()
        # speaker → the look at it shortly after it took a song, and whether one that drops songs has begun it
        self._looks: dict[str, Callable[[], None]] = {}
        self._checks: dict[str, Callable[[], None]] = {}
        self._flush_unsub: Callable[[], None] | None = None
        self._hello_unsub: Callable[[], None] | None = None
        self._stopped = False
        self._reauth = False
        # the contexts of this integration's own calls on speakers
        self.own_contexts: deque[str] = deque(maxlen=100)
        # speaker → (context id, query, when) of the last search: the play that follows is a voice's (HassMediaSearchAndPlay)
        self.searches: dict[str, tuple[str, str, float]] = {}

    # ------------------------------------------------------------------ listeners

    @callback
    def async_add_listener(self, listener: Callable[[], None]) -> Callable[[], None]:
        """Called whenever the rooms or the link change."""
        self._listeners.append(listener)

        @callback
        def remove() -> None:
            if listener in self._listeners:
                self._listeners.remove(listener)

        return remove

    @callback
    def async_add_list_listener(self, listener: Callable[[], None]) -> Callable[[], None]:
        """Called when the names one can ask for change (voice sentences follow them)."""
        self._list_listeners.append(listener)

        @callback
        def remove() -> None:
            if listener in self._list_listeners:
                self._list_listeners.remove(listener)

        return remove

    @callback
    def _tell(self, listeners: list[Callable[[], None]]) -> None:
        for listener in list(listeners):
            try:
                listener()
            except Exception:
                # One player's trouble must not end the line to the service.
                _LOGGER.exception("Songsta: something in Home Assistant couldn't follow a change")

    @callback
    def _notify(self) -> None:
        self._tell(self._listeners)

    @callback
    def _set_connected(self, connected: bool) -> None:
        if self.connected != connected:
            self.connected = connected
            self._notify()

    # ------------------------------------------------------------------ start and stop

    @callback
    def async_start(self) -> None:
        """The long polls, and what changes in Home Assistant."""
        self.entry.async_create_background_task(self.hass, self._commands_loop(), "songsta commands")
        self.entry.async_create_background_task(self.hass, self._events_loop(), "songsta rooms")
        self.entry.async_create_background_task(self.hass, self.async_refresh_lists(), "songsta lists")
        for event in (
            er.EVENT_ENTITY_REGISTRY_UPDATED,
            dr.EVENT_DEVICE_REGISTRY_UPDATED,
            ar.EVENT_AREA_REGISTRY_UPDATED,
        ):
            self._unsubs.append(self.hass.bus.async_listen(event, self._registry_changed))
        self._unsubs.append(self.hass.bus.async_listen(EVENT_CALL_SERVICE, self._service_called))
        self._unsubs.append(async_track_state_added_domain(self.hass, "media_player", self._say_hello_soon))
        self._unsubs.append(async_track_time_interval(self.hass, self._every_while, HELLO_EVERY))
        if not self._ready:
            self._unsubs.append(async_at_started(self.hass, self._started))

    async def _started(self, _hass: HomeAssistant) -> None:
        """Home Assistant is up: every speaker it has, and a moment later what Songsta's rooms really do."""
        if self._stopped:
            return
        self._unsubs.append(async_call_later(self.hass, READY_SECONDS, self._ready_now))
        await self._safe_hello()

    async def _ready_now(self, _now: Any) -> None:
        self._ready = True
        if not self._stopped:
            await self._safe_hello()

    @callback
    def async_stop(self) -> None:
        """Unloaded: the background tasks end with the entry."""
        self._stopped = True
        for unsub in self._unsubs:
            unsub()
        self._unsubs.clear()
        looks = (*self._looks.values(), *self._checks.values())
        for unsub in (self._state_unsub, self._flush_unsub, self._hello_unsub, *looks):
            if unsub:
                unsub()
        self._looks.clear()
        self._checks.clear()
        self._state_unsub = self._flush_unsub = self._hello_unsub = None
        self.talks.async_stop()
        self._wake_lines()

    @callback
    def _wake_lines(self) -> None:
        """The link has ended: a song that waits for its speaker isn't given any more."""
        for line in self._lines.values():
            line.news.set()

    @callback
    def _auth_failed(self) -> None:
        """Songsta unlinked this Home Assistant (or another one linked): a new code is needed."""
        if self._reauth:
            return
        self._reauth = True
        self._stopped = True
        self._wake_lines()
        self._set_connected(False)
        _LOGGER.warning("Songsta doesn't take this Home Assistant's key any more: link it again with a code")
        # "Disconnect" in Songsta ends its music too, and only that.
        self.hass.async_create_task(self._stop_ours(), "songsta stops its songs")
        self.entry.async_start_reauth(self.hass)

    async def _stop_ours(self) -> None:
        """Songsta's songs end on the speakers that still play them."""
        for entity in [e for e in self._ours if self._holds(e)]:
            try:
                await self._halt(entity)
            except Exception as err:  # noqa: BLE001 - a speaker that doesn't answer: the next one
                _LOGGER.debug("%s couldn't be stopped: %s", entity, err)

    # ------------------------------------------------------------------ speakers

    @staticmethod
    def _features(state: State | None) -> int:
        features = state.attributes.get("supported_features") if state is not None else 0
        return int(features) if isinstance(features, int) else 0

    def _speakers(self) -> list[State]:
        """Home Assistant's players that can play a song from an address; never Songsta's own."""
        registry = er.async_get(self.hass)
        out: list[State] = []
        for state in self.hass.states.async_all("media_player"):
            if not SPEAKER.fullmatch(state.entity_id):
                continue
            entry = registry.async_get(state.entity_id)
            if entry is not None and entry.platform == DOMAIN:
                continue
            if not self._features(state) & MediaPlayerEntityFeature.PLAY_MEDIA:
                continue
            out.append(state)
        return out[:100]

    def _unheard(self, there: set[str]) -> list[str]:
        """Players Home Assistant has, though it can't say what they do or can: a DLNA speaker that's off can't do a
        thing, and after a start some take a while. Songsta keeps those it knows instead of forgetting their rooms."""
        registry = er.async_get(self.hass)
        found = {state.entity_id for state in self.hass.states.async_all("media_player") if state.state in AWAY}
        found |= {
            entry.entity_id
            for entry in registry.entities.values()
            if entry.domain == "media_player" and not entry.disabled and self.hass.states.get(entry.entity_id) is None
        }
        return sorted(
            entity
            for entity in found - there
            if SPEAKER.fullmatch(entity) and not ((entry := registry.async_get(entity)) and entry.platform == DOMAIN)
        )[:500]

    def area_id_of(self, entity_id: str) -> str | None:
        """An entity's area: its own, or its device's."""
        entry = er.async_get(self.hass).async_get(entity_id)
        if entry is None:
            return None
        if entry.area_id:
            return entry.area_id
        if entry.device_id and (device := dr.async_get(self.hass).async_get(entry.device_id)):
            return device.area_id
        return None

    def area_name_of(self, entity_id: str) -> str:
        area_id = self.area_id_of(entity_id)
        area = ar.async_get(self.hass).async_get_area(area_id) if area_id else None
        return area.name if area else ""

    def _describe(self, state: State) -> dict[str, Any]:
        features = self._features(state)
        return {
            **self._report(state, hello=True),
            "name": state.name[:80],
            "area": self.area_name_of(state.entity_id)[:80],
            "features": [name for name, flag in FEATURES if features & flag],
        }

    def _report(self, state: State, *, hello: bool = False) -> dict[str, Any]:
        """What a speaker does, as the service reads it: its position within the stream it was given."""
        entity = state.entity_id
        out: dict[str, Any] = {"entity": entity, "state": state.state if state.state in STATES else "unknown"}
        if state.state not in SOUNDING and self.talks.interrupted(entity):
            # Only silent while somebody talks to it: it goes on afterwards, nobody stopped it.
            out["talk"] = True
        volume = state.attributes.get("volume_level")
        if isinstance(volume, (int, float)) and not isinstance(volume, bool) and math.isfinite(volume):
            out["volume"] = round(min(1.0, max(0.0, float(volume))), 3)
        if state.state != "playing":
            self._said.pop(entity, None)
        if (instead := self._seems(state)) is not None:
            self._said.pop(entity, None)
            out["state"] = instead
            if not hello:
                out["foreign"] = False
            return out
        if state.state not in HOLDING:
            song = self._ours.get(entity)
            if song is not None and song["content"] is None and "window" in song and state.state not in AWAY:
                # Found with nothing to play after a restart: what it plays next isn't Songsta's by itself.
                self._ours.pop(entity)
            if not hello:
                out["foreign"] = False
            return out
        whose = self._whose(state)
        if whose == BEFORE:
            # It still names what it had before the song it was just given: that one hasn't begun.
            out["state"] = "buffering"
        elif whose == OURS and (position := self._position(state)) is not None:
            out["positionMs"] = position
        # Said only when known: after a restart, and in a hello, a playing speaker isn't taken from Songsta on a guess.
        if whose is not None and not hello:
            out["foreign"] = whose == OTHER
        return out

    def _seems(self, state: State) -> str | None:
        """What Songsta should take a speaker to do, where that isn't what it says: with a song on its way to it, it
        hasn't stopped; and what it says itself (an answer) isn't music."""
        if state.state in AWAY:
            return None
        line = self._lines.get(state.entity_id)
        if line is not None and line.song is not None:
            return "buffering"
        if (beneath := self.talks.beneath(state.entity_id)) is not None:
            return beneath if beneath in STATES else "idle"
        if state.state == "paused":
            # Told to go on a moment ago.
            song = self._ours.get(state.entity_id) or {}
            return "buffering" if time.monotonic() - song.get("again", -math.inf) <= SETTLE_SECONDS else None
        return "buffering" if state.state not in HOLDING and self._just_given(state.entity_id) else None

    def _just_given(self, entity: str) -> bool:
        """It took a song of Songsta's a moment ago, or is taking it, and hasn't begun it yet."""
        song = self._ours.get(entity)
        if song is None or song["content"] is not None or song.get("told") or "window" in song:
            return False
        return bool(song.get("busy")) or time.monotonic() - song["sent"] <= SETTLE_SECONDS

    def coming(self, entity: str) -> bool:
        """A song of Songsta's is on its way to this speaker."""
        line = self._lines.get(entity)
        if line is not None and (line.song is not None or any(w.get("type") in SONGS for w in line.words)):
            return True
        return self._just_given(entity)

    def _silent_for_now(self, entity: str) -> bool:
        """Songsta's music is only silent for a moment: somebody talks to the speaker, or the next song comes."""
        silent = (self._ours.get(entity) or {}).get("silent", -math.inf)
        return self.talks.interrupted(entity) or time.monotonic() - silent < MOMENT_SECONDS

    def shows(self, entity: str) -> str:
        """What Songsta's player for this speaker does, while there's a song: playing, buffering or paused."""
        if self._silent_for_now(entity):
            # What one asks about the music while talking to the speaker finds it playing.
            return "playing"
        if self.coming(entity):
            return "buffering"
        room = self.rooms.get(entity) or {}
        if (state := self.hass.states.get(entity)) is None:
            does = room.get("state")
        else:
            does = self._seems(state) or (
                "buffering" if state.state in HOLDING and self._whose(state) == BEFORE else state.state
            )
        # (The service may only hear in a moment that its song plays there.)
        ours = self._holds(entity) and not self._ours[entity].get("told")
        return does if does in SOUNDING and (room.get("playing") or ours) else "paused"

    def plays(self, entity: str) -> bool:
        """Songsta plays there, or is only silent for a moment."""
        room = self.rooms.get(entity) or {}
        return bool(room.get("track")) and (room.get("playing") is True or self._silent_for_now(entity))

    def lately(self, entity: str) -> bool:
        """Songsta's music there isn't long gone: what one says about music may still be about this."""
        return time.monotonic() - self._silent_since.get(entity, -math.inf) < LATELY_SECONDS

    def _position(self, state: State) -> int | None:
        """Where the song stands now, in milliseconds."""
        position = state.attributes.get("media_position")
        if not isinstance(position, (int, float)) or isinstance(position, bool) or not math.isfinite(position):
            return None
        seconds = float(position)
        if state.state == "playing":
            since = state.attributes.get("media_position_updated_at")
            if not isinstance(since, datetime) or since.tzinfo is None:
                # Since it said so first: a later word about its volume doesn't take the song back there.
                now_at = (str(state.attributes.get("media_content_id") or ""), seconds)
                if (said := self._said.get(state.entity_id)) is None or said[0] != now_at:
                    said = self._said[state.entity_id] = (now_at, state.last_updated)
                since = said[1]
            seconds += max(0.0, (dt_util.utcnow() - since).total_seconds())
        return max(0, round(seconds * 1000)) if math.isfinite(seconds * 1000) else None

    def _whose(self, state: State) -> str | None:
        """Whose song a speaker has: Songsta's (OURS), still the one before it (BEFORE), or another's (OTHER); None
        while nobody can say, after a restart."""
        content = str(state.attributes.get("media_content_id") or "")
        ticket = found.group(1) if (found := TICKET.search(content)) else None
        song = self._ours.get(state.entity_id)
        if song is None:
            if ticket is None:
                return None if self._adopting else OTHER
            self._ours[state.entity_id] = {"sent": 0.0, "content": content, "ticket": ticket}
            return OURS
        age = time.monotonic() - song["sent"]
        fresh = song.get("busy") or age <= song.get("window", START_WINDOW)
        if ticket is not None:
            # Its address tells which of Songsta's songs it is.
            if song.get("ticket") in (None, ticket):
                song["ticket"], song["content"] = ticket, content
                return OURS
            return BEFORE if song["content"] is None and fresh else OURS
        if song["content"] is not None:
            if song.get("lost"):
                return OTHER
            if content == song["content"]:
                return OURS
            if age > SETTLE_SECONDS or TICKET.search(song["content"]):
                return OTHER
            # A speaker with names of its own: the state came first, the new song's name a moment later.
            song["content"] = content
            return OURS
        # It doesn't show Songsta's address: its song is what it names first, once it has taken it.
        if song.get("busy") or (content and content == song.get("before") and age <= SETTLE_SECONDS):
            return BEFORE
        if not fresh:
            return OTHER
        if state.state != "paused":
            song["content"] = content
        return OURS

    def _holds(self, entity: str) -> bool:
        """A speaker that has a song of Songsta's now (or is about to): Songsta may stop it, also once it's taken back."""
        state = self.hass.states.get(entity)
        return (
            entity in self._ours
            and state is not None
            and state.state in HOLDING
            and self._whose(state) in (OURS, BEFORE)
        )

    @callback
    def _watch(self, entities: frozenset[str]) -> None:
        if entities == self._watched:
            return
        if self._state_unsub:
            self._state_unsub()
        self._watched = entities
        self._state_unsub = (
            async_track_state_change_event(self.hass, list(entities), self._speaker_changed) if entities else None
        )

    @callback
    def _speaker_changed(self, event: Event) -> None:
        new: State | None = event.data.get("new_state")
        if new is None:
            return
        old: State | None = event.data.get("old_state")
        if new.state in AWAY:
            if not self._ready:
                # Home Assistant is only starting: it isn't up yet, which says nothing about its music.
                return
        elif new.entity_id in self._away:
            # It's back: what it can do, and its name, said again.
            self._say_hello_soon()
        if old is None or old.state != new.state:
            self._began_or_ended(old, new)
        # Only what the service reads: the state, the volume, a jump in the position, the song.
        def same(*attributes: str) -> bool:
            return old is not None and all(old.attributes.get(a) == new.attributes.get(a) for a in attributes)

        if (
            old is not None
            and old.state == new.state
            and same("volume_level", "media_content_id")
            and (same("media_position", "media_position_updated_at") or self._known(new))
        ):
            return
        song = self._ours.get(new.entity_id)
        over = old is not None and old.state in SOUNDING and new.state == "idle" and song is not None and not song.get("told")
        self._say_soon(new, OVER_SECONDS if over else SAY_SECONDS)

    def _known(self, state: State) -> bool:
        """The service knows it already: its song is where it must be by now. Some speakers say so every second."""
        if state.entity_id in self._outgoing or (heard := self._heard.get(state.entity_id)) is None:
            return False
        (at, before), now = heard, self._report(state)
        since = time.monotonic() - at
        if since > KNOWN_SECONDS or {**now, "positionMs": None} != {**before, "positionMs": None}:
            return False
        return _runs_on(before.get("positionMs"), now.get("positionMs"), since, now["state"] == "playing")

    @callback
    def _began_or_ended(self, old: State | None, new: State) -> None:
        """Whose music it was that ended there, and whose begins."""
        entity, now = new.entity_id, time.monotonic()
        song = self._ours.get(entity)
        ours = (
            song is not None
            and not song.get("told")
            and old is not None
            and old.state in HOLDING
            and self._whose(old) == OURS
        )
        given = song is not None and (self._just_given(entity) or now - song.get("again", -math.inf) < SETTLE_SECONDS)
        self.talks.speaker_changed(old, new, ours=ours, given=given)
        if song is None or new.state in AWAY:
            return
        if new.state in SOUNDING:
            song.pop("silent", None)
        elif ours and old is not None and old.state in SOUNDING:
            song["silent"] = now
            self._look_again(entity, MOMENT_SECONDS)
        if new.state not in HOLDING:
            song.setdefault("over", now)
            return
        if new.state == "playing":
            song["begun"] = True
            song.pop("told", None)
            song.pop("again", None)
        if now - song.pop("over", now) > GAP_SECONDS and song["content"] == "":
            # It never names what it plays, and began this after a silence without a word from here.
            song["lost"] = True

    @callback
    def _say_again(self, entity: str) -> None:
        """What a speaker does, said once more: a song is on its way to it now, or isn't any more."""
        if not self._stopped and (state := self.hass.states.get(entity)) is not None:
            self._say_soon(state)
            self._notify()

    @callback
    def _say_soon(self, state: State, seconds: float = SAY_SECONDS) -> None:
        self._outgoing[state.entity_id] = state
        if self._flush_unsub is not None:
            if seconds >= SAY_SECONDS:
                return
            self._flush_unsub()
        self._flush_unsub = async_call_later(self.hass, seconds, self._flush_soon)

    @callback
    def _flush_soon(self, _now: Any) -> None:
        self._flush_unsub = None
        self.entry.async_create_background_task(self.hass, self._flush(), "songsta speaker states")

    async def _flush(self) -> None:
        async with self._saying:
            states = list(self._outgoing.values())
            self._outgoing.clear()
            if not states or self._stopped:
                return
            reports = [self._report(s) for s in states]
            if any(s.entity_id in self.rooms for s in states):
                # A song that was on its way has begun, for one: Songsta's player shows it without asking the service.
                self._notify()
            try:
                await self._tell_service(reports)
            except SongstaAuthError:
                self._auth_failed()
            except SongstaError as err:
                _LOGGER.debug("Speaker states not sent: %s", err)
                if err.status is None or err.status >= 500:
                    self._say_later(states)
            else:
                self._again = AGAIN_SECONDS

    async def _tell_service(self, reports: list[dict[str, Any]]) -> None:
        """What speakers do now, said to the service (one after the other: in `_saying`)."""
        now = time.monotonic()
        for report in reports:
            self._heard.pop(report["entity"], None)
        await self.api.states(reports)
        for report in reports:
            self._heard[report["entity"]] = (now, report)

    @callback
    def _say_later(self, states: list[State]) -> None:
        """These news didn't arrive: said again in a moment, with whatever is new by then."""
        if self._stopped or not self.connected:
            # (The service isn't there: once it's back, it hears about all of them.)
            return
        for state in states:
            self._outgoing.setdefault(state.entity_id, state)
        if self._flush_unsub is None:
            self._flush_unsub = async_call_later(self.hass, self._again, self._flush_soon)
            self._again = min(self._again * 2, AGAIN_SECONDS_MOST)

    # ------------------------------------------------------------------ speakers one can talk to

    @callback
    def _follow_talks(self) -> None:
        self.talks.async_follow([e for e in dict.fromkeys([*self.rooms, *self.players]) if self.given(e)])

    @callback
    def _talk_news(self, speaker: str) -> None:
        if line := self._lines.get(speaker):
            line.news.set()
        if self.talks.interrupted(speaker) != (speaker in self._interrupted):
            self._interrupted ^= {speaker}
            self._notify()

    @callback
    def _talk_over(self, speaker: str, cut: bool) -> None:
        """Nobody talks to this speaker any more. `cut`: that had ended Songsta's music there."""
        if self._stopped:
            return
        state = self.hass.states.get(speaker)
        if cut and state is not None and state.state not in (*SOUNDING, "off", "standby", *AWAY):
            self.entry.async_create_background_task(self.hass, self._go_on(speaker), "songsta goes on after a talk")
        elif cut:
            if state is not None and state.state in SOUNDING:
                # The speaker went on with it by itself, which the service hears of in a moment.
                self._ours.get(speaker, {}).pop("lost", None)
                self._plays_now(speaker, True)
            self.talks.hush(speaker)
        if state is not None:
            self._say_soon(state)

    async def _go_on(self, speaker: str) -> None:
        """Songsta's music goes on where somebody talking to the speaker interrupted it."""
        result: dict[str, Any] = {}
        try:
            if (state := self.hass.states.get(speaker)) is not None:
                # It must have heard that the music ended there, or going on means nothing to it.
                async with self._saying:
                    await self._tell_service([self._report(state)])
            rooms = (await self.api.now()).get("rooms")
            room: dict[str, Any] = next(
                (r for r in rooms if isinstance(r, dict) and r.get("entity") == speaker), {}
            ) if isinstance(rooms, list) else {}
            if not room.get("track") or not self.talks.interrupted(speaker):
                # It plays elsewhere now, or somebody decided otherwise meanwhile.
                return
            position = room.get("positionMs") or 0
            if not room.get("playing"):
                # (Stopped at the very start of a song: that was the end of the list.)
                if position > 0:
                    if state is None or state.state != "paused":
                        back = max(0, round(position - BACK_MS))
                        await self.api.command(speaker, {"action": "seek", "positionMs": back})
                    result = await self.api.command(speaker, {"action": "play"})
            elif not self.coming(speaker):
                # Ended so soon that Songsta never heard it begin.
                result = await self.api.command(speaker, {"action": "seek", "positionMs": position})
        except SongstaAuthError:
            self._auth_failed()
        except SongstaError as err:
            _LOGGER.debug("The music on %s doesn't go on: %s", speaker, err)
        finally:
            if not (result.get("now") or {}).get("playing"):
                # (Otherwise the song that comes now ends the interruption.)
                self.talks.hush(speaker)

    @callback
    def _service_called(self, event: Event) -> None:
        """Somebody else tells a speaker what to play, or to stop: after a talk its music doesn't go on by itself then."""
        called = event.data
        if (
            called.get("domain") != "media_player"
            or called.get("service") not in DECIDES
            or event.context.id in self.own_contexts
        ):
            return
        data = called.get("service_data") or {}
        if data.get("announce"):
            return
        meant = {
            key: {v.strip() for v in value.split(",")} if isinstance(value := data.get(key), str) else set(value or ())
            for key in (ATTR_ENTITY_ID, "device_id", "area_id")
        }
        registry = er.async_get(self.hass)
        for speaker in list(self._ours):
            entry = registry.async_get(speaker)
            if (
                meant[ATTR_ENTITY_ID] & {speaker, "all"}
                or (entry is not None and entry.device_id in meant["device_id"])
                or self.area_id_of(speaker) in meant["area_id"]
            ):
                self._told(speaker)
                self.talks.hush(speaker)

    @callback
    def _told(self, entity: str) -> None:
        """Songsta's song is told to end there: that isn't somebody talking to the speaker."""
        if song := self._ours.get(entity):
            song["told"] = True
            song.pop("again", None)
            song.pop("silent", None)

    async def async_command(
        self, speaker: str, command: dict[str, Any], via: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        """A button, an automation or a voice steers one of Songsta's rooms."""
        if command.get("action") in ("pause", "stop", "next", "previous", "jump"):
            # Decided anew, at once. ("play": the music goes on after the talk, by the service's word or by itself.)
            self.talks.hush(speaker)
        if command.get("action") == "volume":
            self._turned[speaker] = (command["level"], time.monotonic())
        try:
            return await self.api.command(speaker, command, via)
        except SongstaError:
            self._turned.pop(speaker, None)
            raise

    def volume_of(self, speaker: str) -> float | None:
        """How loud Songsta's music is there, for the next step up or down: as it was turned just now, also before the
        news of the rooms say so."""
        level, at = self._turned.get(speaker, (None, -math.inf))
        if time.monotonic() - at > TURNED_SECONDS:
            level = (self.rooms.get(speaker) or {}).get("volumeLevel")
        return float(level) if isinstance(level, (int, float)) else None

    # ------------------------------------------------------------------ hello

    async def async_hello(self) -> None:
        """Home Assistant's speakers and rooms to the service; it answers which speakers Songsta may play on."""
        speakers = self._speakers()
        there = {s.entity_id for s in speakers}
        unheard = self._unheard(there)
        self._away = frozenset([*unheard, *(s.entity_id for s in speakers if s.state in AWAY)])
        self._watch(frozenset([*there, *unheard]))
        body = await self.api.hello(
            {
                "base": self.base,
                "starting": self.hass.state is not CoreState.running,
                "away": unheard,
                "version": VERSION,
                "haVersion": HA_VERSION,
                "areas": [area.name for area in ar.async_get(self.hass).async_list_areas()][:50],
                "players": [self._describe(s) for s in speakers],
            }
        )
        players = body.get("players")
        if isinstance(players, list):
            self.players = {
                p["entity"]: p for p in players if isinstance(p, dict) and isinstance(p.get("entity"), str)
            }
        self._follow_talks()
        self._set_connected(True)
        self._notify()

    async def _safe_hello(self) -> None:
        try:
            await self.async_hello()
            # And what Songsta's rooms do: one that missed a change while the line was down catches up.
            async with self._saying:
                rooms = [s for e in self.players if self.given(e) and (s := self.hass.states.get(e)) is not None]
                if self._ready and rooms:
                    await self._tell_service([self._report(s) for s in rooms])
        except SongstaAuthError:
            self._auth_failed()
        except SongstaError as err:
            _LOGGER.debug("Songsta not reached: %s", err)
        except Exception:
            _LOGGER.exception("Songsta: Home Assistant's speakers couldn't be told to the service")

    @callback
    def _registry_changed(self, event: Event) -> None:
        # A new speaker, another name, another room. Home Assistant's other things (lights, sensors) don't matter here.
        if str(event.data.get("entity_id") or "media_player.").startswith(("media_player.", "assist_satellite.")):
            self._say_hello_soon()

    @callback
    def _say_hello_soon(self, _event: Event | None = None) -> None:
        """Told in a moment, once for a burst of changes."""
        if self._stopped:
            return
        if self._hello_unsub:
            self._hello_unsub()
        self._hello_unsub = async_call_later(self.hass, 3, self._hello_soon)

    @callback
    def _hello_soon(self, _now: Any) -> None:
        self._hello_unsub = None
        if not self._stopped:
            self.entry.async_create_background_task(self.hass, self._safe_hello(), "songsta hello")

    async def _every_while(self, _now: Any) -> None:
        if self._stopped:
            return
        await self._safe_hello()
        if time.monotonic() - self._lists_at >= LISTS_EVERY_SECONDS:
            await self.async_refresh_lists()

    async def async_refresh_lists(self) -> None:
        """The names of playlists, mixes and liked songs (voice sentences and the media browser use them)."""
        try:
            lists = await self.api.lists()
        except SongstaAuthError:
            self._auth_failed()
            return
        except SongstaError as err:
            _LOGGER.debug("Songsta's lists not read: %s", err)
            return
        self._lists_at = time.monotonic()
        changed = lists != self.lists
        self.lists = lists
        if changed:
            self._tell(self._list_listeners)

    # ------------------------------------------------------------------ the rooms

    async def _keep(self, turn: Callable[[], Awaitable[None]], again: Callable[[], Awaitable[None]] | None = None) -> None:
        """One turn after the other until the link ends; after trouble a little later, and `again` first."""
        delay = 2.0
        while not self._stopped:
            try:
                await turn()
                delay = 2.0
                continue
            except SongstaAuthError:
                self._auth_failed()
                return
            except SongstaError as err:
                _LOGGER.debug("Songsta not reached: %s", err)
                self._set_connected(False)
            except Exception:
                # A speaker that says something nobody expected must not end the line to the service.
                _LOGGER.exception("Songsta: something went wrong with the service's news, going on")
            await asyncio.sleep(delay)
            delay = min(delay * 2, 30.0)
            if again is not None and not self._stopped:
                await again()

    async def _events_loop(self) -> None:
        await self._keep(self._next_rooms)

    async def _next_rooms(self) -> None:
        # (After trouble answered at once: the players aren't back before.)
        snapshot = await self.api.events(self._revision, WAIT_SECONDS if self.connected else 0)
        revision = snapshot.get("revision")
        self._revision = revision if isinstance(revision, str) else None
        self._take_rooms(snapshot.get("rooms"))
        if self._adopting:
            self._adopt()
        self._set_connected(True)
        self._notify()

    @callback
    def _take_rooms(self, rooms: Any) -> bool:
        if not isinstance(rooms, list):
            return False
        before, self.rooms = self.rooms, {
            r["entity"]: r for r in rooms if isinstance(r, dict) and isinstance(r.get("entity"), str)
        }
        now = dt_util.utcnow()
        for entity, room in self.rooms.items():
            was, at = before.get(entity) or {}, self._placed_at.get(entity)
            song, playing = (was.get("track") or {}).get("id"), was.get("playing")
            if (
                at is not None
                and playing == room.get("playing")
                and song == (room.get("track") or {}).get("id")
                and _runs_on(was.get("positionMs"), room.get("positionMs"), (now - at).total_seconds(), bool(playing))
            ):
                # Its song only ran on: nothing new for Home Assistant and its history.
                room["positionMs"] = was.get("positionMs")
            else:
                self._placed_at[entity] = now
            if room.get("playing"):
                self._silent_since.pop(entity, None)
            elif before.get(entity, {}).get("playing"):
                self._silent_since[entity] = time.monotonic()
        self._follow_talks()
        return True

    @callback
    def _plays_now(self, entity: str, playing: bool) -> None:
        """The music there goes on, or falls silent, as of now: the news of the rooms say so too, a moment later."""
        room = self.rooms.get(entity)
        if room is None or bool(room.get("playing")) is playing:
            return
        now, at = dt_util.utcnow(), self._placed_at.get(entity)
        if room.get("playing") and at is not None and isinstance(room.get("positionMs"), (int, float)):
            room["positionMs"] += (now - at).total_seconds() * 1000
        room["playing"], self._placed_at[entity] = playing, now

    def placed_at(self, entity: str) -> datetime | None:
        """When the song was where the room says that it is."""
        return self._placed_at.get(entity)

    @callback
    def _adopt(self) -> None:
        """After a restart: what plays where Songsta's rooms play is Songsta's."""
        self._adopting = False
        for entity, room in self.rooms.items():
            if not room.get("playing") or entity in self._ours:
                continue
            state = self.hass.states.get(entity)
            if state is not None and state.state in HOLDING:
                self._ours[entity] = {"sent": 0.0, "content": str(state.attributes.get("media_content_id") or "")}
            else:
                # Not up yet: what it's found to play in a moment.
                self._ours[entity] = {"sent": time.monotonic(), "content": None, "window": ADOPT_WINDOW}

    async def async_first_rooms(self) -> None:
        """The rooms once at the start, so the entities are there before the first long poll answers."""
        try:
            now = await self.api.now()
        except SongstaError as err:
            _LOGGER.debug("Songsta's rooms not read at the start: %s", err)
            return
        if self._take_rooms(now.get("rooms")):
            self._adopt()

    def given(self, entity: str) -> bool:
        """Songsta may play on this speaker (released in Songsta's Home Assistant page)."""
        return entity in self.rooms or bool(self.players.get(entity, {}).get("on"))

    # ------------------------------------------------------------------ words from the service

    async def _commands_loop(self) -> None:
        # Back after trouble: the speakers and what they do again.
        await self._keep(self._next_words, self._safe_hello)

    async def _next_words(self) -> None:
        body = await self.api.commands(self._since, WAIT_SECONDS)
        commands = body.get("commands")
        words = [
            c
            for c in (commands if isinstance(commands, list) else ())
            if isinstance(c, dict)
            and isinstance(c.get("n"), int)
            and isinstance(c.get("entity"), str)
            and SPEAKER.fullmatch(c["entity"])
            and c["n"] > self._since
        ]
        if any(not self.given(word["entity"]) for word in words):
            # Given to Songsta a moment ago: asked again before anything is refused.
            await self._safe_hello()
        self._hand_over(words)
        seq = body.get("seq")
        if isinstance(seq, int):
            self._since = seq

    @callback
    def _hand_over(self, words: list[dict[str, Any]]) -> None:
        """Each speaker does its words in their order, the speakers side by side: one that takes long, or that somebody
        talks to, holds up no other one, and no newer word of its own."""
        begins: list[str] = []
        for word in words:
            entity = word["entity"]
            if word.get("type") == "volume" and self.talks.interrupted(entity):
                word["interrupted"] = True
            if (line := self._lines.get(entity)) is None:
                line = self._lines[entity] = _Line()
                begins.append(entity)
            line.words.append(word)
            line.news.set()
            if word.get("type") in STEERS:
                self._plays_now(entity, word["type"] in SONGS)
                # Decided anew: what a talk interrupted there doesn't go on by itself.
                self.talks.hush(entity)
        for entity in begins:
            self.entry.async_create_background_task(
                self.hass, self._work(entity, self._lines[entity]), f"songsta words for {entity}"
            )

    async def _work(self, entity: str, line: _Line) -> None:
        """One speaker's words. A song waits until nobody talks to the speaker and it has fallen silent; until then a
        newer word about the music makes it moot, and the volume is set all the same."""
        results: list[dict[str, Any]] = []
        emptied = at_once = False
        try:
            while not self._stopped:
                line.news.clear()
                word: dict[str, Any] | None = None
                if line.song is None and line.words:
                    word = line.words.popleft()
                    if word.get("type") == "volume" and await self._moot(word, line):
                        results.append({"n": word["n"], "state": "succeeded"})
                        continue
                    if word.get("type") == "resume" and line.skipped is not None:
                        word = {**line.skipped, "n": word["n"]}
                    if word.get("type") in SONGS:
                        line.song, line.skipped, emptied, at_once = word, None, False, False
                        self._say_again(entity)
                if line.song is not None:
                    newer = next((w for w in line.words if w.get("type") in STEERS), None)
                    if newer is not None:
                        # Nobody hears this one any more.
                        if line.song["type"] == "play":
                            line.skipped = line.song
                        results.append({"n": line.song["n"], "state": "succeeded"})
                        line.song = None
                        continue
                    word = line.song
                    if not at_once and self._wait(entity) > 0:
                        word = next((w for w in line.words if w.get("type") == "volume"), None)
                        if word is not None:
                            line.words.remove(word)
                    elif word["type"] == "play" and not emptied and self._takes_one(entity):
                        # (Somebody talks to it and it plays on all the same: that goes for the next song, too.)
                        emptied, at_once = True, self.talks.wait(entity) > 0
                        await self._empty(entity)
                        continue
                if word is not None:
                    results.append(await self._carry_out(word))
                    if word is line.song:
                        line.song = None
                        self._say_again(entity)
                elif results:
                    done, results = results, []
                    await self._say_results(done)
                elif line.song is None:
                    break
                else:
                    try:
                        async with asyncio.timeout(self._wait(entity)):
                            await line.news.wait()
                    except TimeoutError:
                        pass
        finally:
            if self._lines.get(entity) is line:
                self._lines.pop(entity)

    async def _moot(self, word: dict[str, Any], line: _Line) -> bool:
        """A volume that needn't be set: it's still being turned, or a list begins there, and the music before it is only
        silent because somebody talks to the speaker. Then it's as loud as that was."""
        if word.get("interrupted") and not line.words:
            try:
                async with asyncio.timeout(START_SECONDS):
                    await line.news.wait()
            except TimeoutError:
                pass
        begins = bool(word.get("interrupted")) and bool(line.words) and line.words[0].get("type") == "play"
        return begins or any(w.get("type") == "volume" for w in line.words)

    async def _carry_out(self, word: dict[str, Any]) -> dict[str, Any]:
        """One word done, and what came of it for the service."""
        try:
            await self._execute(word)
        except Exception as err:  # noqa: BLE001 - a speaker's trouble is said back, never raised here
            _LOGGER.debug("%s on %s failed: %s", word.get("type"), word["entity"], err)
            return {"n": word["n"], "state": "failed", "error": (str(err) or type(err).__name__)[:200]}
        return {"n": word["n"], "state": "succeeded"}

    async def _say_results(self, results: list[dict[str, Any]]) -> None:
        try:
            await self.api.results(results)
        except SongstaAuthError:
            self._auth_failed()
        except SongstaError as err:
            _LOGGER.debug("Results not sent: %s", err)

    def _wait(self, entity: str) -> float:
        """How long a song for this speaker still waits for the end of a talk. One that plays on while somebody talks to
        it (it only turns the music down) takes the next song at any time."""
        state = self.hass.states.get(entity)
        if state is not None and state.state == "playing" and self.talks.beneath(entity) is None:
            return 0.0
        return self.talks.wait(entity)

    def _takes_one(self, entity: str) -> bool:
        """A speaker of the kind one can talk to that still has something: many of them play one thing at a time, and
        drop a song that comes while another plays."""
        state = self.hass.states.get(entity)
        return (
            state is not None
            and state.state in HOLDING
            and bool(self._features(state) & MediaPlayerEntityFeature.STOP)
            and self._one_at_a_time(entity)
        )

    def _one_at_a_time(self, entity: str) -> bool:
        """One can talk to this speaker, or it's built like those."""
        entry = er.async_get(self.hass).async_get(entity)
        return self.talks.knows(entity) or (entry is not None and entry.platform == "esphome")

    async def _empty(self, entity: str) -> None:
        """What plays there ends before the next song begins."""
        silent = asyncio.Event()

        @callback
        def changed(event: Event) -> None:
            new: State | None = event.data.get("new_state")
            if new is None or new.state not in HOLDING:
                silent.set()

        self._told(entity)
        unsub = async_track_state_change_event(self.hass, [entity], changed)
        try:
            await self._call("media_stop", entity)
            async with asyncio.timeout(STOP_SECONDS):
                await silent.wait()
        except (HomeAssistantError, TimeoutError) as err:
            # Given the song all the same: it may take it, or say what's wrong.
            _LOGGER.debug("%s doesn't say that it stopped: %s", entity, err or "nothing heard")
        finally:
            unsub()

    async def _call(
        self, service: str, entity: str, data: dict[str, Any] | None = None, *, after: bool = False
    ) -> None:
        """A speaker's own action; `after`: also once the link has ended, to stop Songsta's music."""
        if self._stopped and not after:
            raise HomeAssistantError("Songsta's link has stopped")
        context = Context()
        self.own_contexts.append(context.id)
        async with asyncio.timeout(CALL_SECONDS):
            await self.hass.services.async_call(
                "media_player",
                service,
                {ATTR_ENTITY_ID: entity, **(data or {})},
                blocking=True,
                context=context,
            )

    async def _halt(self, entity: str) -> None:
        """Songsta's song ends on a speaker."""
        self._told(entity)
        stops = self._features(self.hass.states.get(entity)) & MediaPlayerEntityFeature.STOP
        await self._call("media_stop" if stops else "media_pause", entity, after=True)

    async def _execute(self, word: dict[str, Any]) -> None:
        entity: str = word["entity"]
        kind = word.get("type")
        if self._stopped:
            raise HomeAssistantError("Songsta's link has stopped")
        # Taken back while it plays: Songsta's own song may still be ended there, and the volume put back as it was before
        # that, and nothing else.
        ends = kind in ("stop", "pause") and self._holds(entity)
        if not self.given(entity) and not ends and not (kind == "volume" and self._ours.get(entity, {}).get("told")):
            raise HomeAssistantError("This speaker isn't given to Songsta")
        state = self.hass.states.get(entity)
        if state is None:
            raise HomeAssistantError("Home Assistant has no such speaker")
        if kind == "play":
            url = word.get("url")
            if not isinstance(url, str) or not url.startswith(("http://", "https://")):
                raise HomeAssistantError("No song address")
            await self._wake(entity)
            if self._overtaken(entity):
                # Decided otherwise while it woke up: this one doesn't begin any more.
                self._lines[entity].skipped = word
                return
            content_type = await self._content_type(entity, word)
            if self._stopped or not self.given(entity):
                raise HomeAssistantError("This speaker is no longer given to Songsta")
            cover = word.get("cover") if isinstance(word.get("cover"), str) else None
            self.covers[entity] = {"title": str(word.get("title") or ""), "url": cover or ""}
            before = self._ours.get(entity)
            state = self.hass.states.get(entity)
            foreign = state is not None and state.state in HOLDING and self._whose(state) == OTHER
            song = self._ours[entity] = {
                "sent": time.monotonic(),
                "busy": True,
                "content": None,
                "ticket": found.group(1) if (found := TICKET.search(url)) else None,
                "before": str(state.attributes.get("media_content_id") or "") if foreign else "",
            }
            try:
                await self._call(
                    "play_media",
                    entity,
                    {
                        "media_content_id": url,
                        "media_content_type": content_type,
                        "extra": self._extra(word, cover),
                    },
                )
            except BaseException:
                # It didn't take the song: what it has is what it had.
                if self._ours.get(entity) is song:
                    self._ours.pop(entity)
                    if before is not None:
                        self._ours[entity] = before
                raise
            song["busy"], song["sent"] = False, time.monotonic()
            if self._reauth:
                # Disconnected while it took the song.
                await self._halt(entity)
                return
            self._look_again(entity)
            if self._one_at_a_time(entity):
                self._check(word, song)
        elif kind in ("pause", "stop"):
            if state.state == "unavailable":
                # Home Assistant would pass over it without a word. Said to have failed, it's told again once it's back.
                raise HomeAssistantError("Home Assistant can't reach this speaker")
            if self._nothing_of_ours(state):
                return
            # What it holds may be an older song than Songsta's room has: that one isn't held, it ends.
            stale = (line := self._lines.get(entity)) is not None and line.skipped is not None
            # One that can't hold a song (some receivers, with an address) is stopped: "play" gives it the song again,
            # from where it was.
            can = self._features(state)
            if kind == "stop" or stale or (not can & MediaPlayerEntityFeature.PAUSE and can & MediaPlayerEntityFeature.STOP):
                await self._halt(entity)
            else:
                self._told(entity)
                await self._call("media_pause", entity)
        elif kind == "resume":
            if song := self._ours.get(entity):
                song.pop("told", None)
                song["again"] = time.monotonic()
            await self._call("media_play", entity)
            self._look_again(entity)
        elif kind == "volume":
            level = word.get("level")
            if not isinstance(level, (int, float)):
                raise HomeAssistantError("No volume")
            await self._call("volume_set", entity, {"volume_level": round(min(1.0, max(0.0, float(level))), 3)})
        else:
            raise HomeAssistantError(f"Unknown word: {kind}")

    def _overtaken(self, entity: str) -> bool:
        """A newer word about the music there waits behind the one that's being done."""
        line = self._lines.get(entity)
        return line is not None and any(w.get("type") in STEERS for w in line.words)

    def _nothing_of_ours(self, state: State) -> bool:
        """A speaker one can talk to that has no song now: a word to stop would only end its own words, or its alarm."""
        entity = state.entity_id
        if not self.talks.knows(entity):
            return False
        if self.talks.beneath(entity) is not None:
            return True
        return state.state not in HOLDING and not self._just_given(entity)

    @callback
    def _check(self, word: dict[str, Any], song: dict[str, Any]) -> None:
        """Has it begun the song it took? It may have dropped it without a word, still at its own words."""
        entity = word["entity"]
        if unsub := self._checks.pop(entity, None):
            unsub()

        @callback
        def check(_now: Any) -> None:
            self._checks.pop(entity, None)
            state = self.hass.states.get(entity)
            if (
                self._stopped
                or self._ours.get(entity) is not song
                or song.get("begun")
                or song.get("told")
                or entity in self._lines
                or state is None
                or state.state in (*HOLDING, "off", "standby", *AWAY)
                or word.get("tries", 1) >= TRIES
            ):
                return
            _LOGGER.debug("%s hasn't begun %s: given again", entity, word.get("title"))
            self._hand_over([{**word, "tries": word.get("tries", 1) + 1}])

        self._checks[entity] = async_call_later(self.hass, BEGIN_SECONDS, check)

    @callback
    def _look_again(self, entity: str, seconds: float = SETTLE_SECONDS + 1) -> None:
        """What the speaker does shortly after it took a song, or fell silent, said once more: not every one says when it
        begins, and Songsta's player shows a pause only then."""
        if unsub := self._looks.pop(entity, None):
            unsub()

        @callback
        def look(_now: Any) -> None:
            self._looks.pop(entity, None)
            if not self._stopped and (state := self.hass.states.get(entity)) is not None:
                self._say_soon(state)

        self._looks[entity] = async_call_later(self.hass, seconds, look)

    async def _wake(self, entity: str) -> None:
        """A receiver that's off is switched on first (the Denon behind HEOS), and given a moment to come up."""
        registry = er.async_get(self.hass)
        entry = registry.async_get(entity)
        woken: list[str] = []
        candidates = [entity]
        if entry is not None and entry.device_id:
            candidates += [
                e.entity_id
                for e in er.async_entries_for_device(registry, entry.device_id)
                if e.domain == "media_player" and e.entity_id != entity and e.platform != DOMAIN
            ]
        for candidate in candidates:
            state = self.hass.states.get(candidate)
            if (
                state is not None
                and state.state == "off"
                and self._features(state) & MediaPlayerEntityFeature.TURN_ON
            ):
                await self._call("turn_on", candidate)
                woken.append(candidate)
        deadline = time.monotonic() + WAKE_SECONDS
        while woken and time.monotonic() < deadline and not self._overtaken(entity):
            if all((s := self.hass.states.get(c)) is not None and s.state != "off" for c in woken):
                break
            await asyncio.sleep(0.5)

    async def _content_type(self, entity: str, word: dict[str, Any]) -> str:
        """Cast wants a MIME type; Home Assistant's other players take "music" for an address."""
        entry = er.async_get(self.hass).async_get(entity)
        if entry is not None and entry.platform == "cast":
            declared = word.get("contentType")
            if isinstance(declared, str) and re.fullmatch(r"audio/[a-z0-9.+-]+", declared):
                return declared
            return await self.api.stream_content_type(str(word.get("url") or ""))
        return "music"

    @staticmethod
    def _extra(word: dict[str, Any], cover: str | None) -> dict[str, Any]:
        """The song's name and picture, for speakers that show them (Cast)."""
        title = str(word.get("title") or "")
        metadata: dict[str, Any] = {"metadataType": 3, "title": title, "artist": str(word.get("artist") or "")}
        if word.get("album"):
            metadata["albumName"] = str(word["album"])
        if cover:
            metadata["images"] = [{"url": cover}]
        extra: dict[str, Any] = {"title": title, "metadata": metadata}
        if cover:
            extra["thumb"] = cover
        return extra

    # ------------------------------------------------------------------ who asked

    def via_of(self, context: Context | None) -> dict[str, Any]:
        """What started it, for Songsta's "Recently from Home Assistant": an automation, a script, the dashboard."""
        if context is not None:
            for state in self.hass.states.async_all(("automation", "script")):
                if state.context.id in (context.id, context.parent_id):
                    kind = "automation" if state.domain == "automation" else "script"
                    return {"kind": kind, "name": state.name[:80]}
            if context.user_id:
                return {"kind": "dashboard"}
        return {"kind": "other"}
