"""The line to Songsta's sync service: what the speakers do goes out, what to play on them comes in.

The service owns the queue (sync-server/playback.mjs in Songsta's repository). This side only plays the one song it
is given on the speaker it names, says what that speaker does, and tells the service's rooms to the entities.
"""

from __future__ import annotations

import asyncio
from collections import deque
from collections.abc import Awaitable, Callable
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
from homeassistant.const import ATTR_ENTITY_ID, __version__ as HA_VERSION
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

_LOGGER = logging.getLogger(__name__)

SPEAKER = re.compile(r"media_player\.[a-z0-9_]{1,200}")
STATES = {"playing", "paused", "idle", "off", "on", "buffering", "standby", "unavailable", "unknown"}
# It has a song: playing it, or held.
HOLDING = ("playing", "buffering", "paused")
# Nothing can be said of it now.
AWAY = ("unavailable", "unknown")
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
# A speaker's call that takes longer than this failed (a sleeping receiver, a lost Wi-Fi speaker).
CALL_SECONDS = 25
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
        # speaker → what Songsta plays there (only speakers given to Songsta): the service's /now
        self.rooms: dict[str, dict[str, Any]] = {}
        # playlists, mixes and liked songs one can ask for by name
        self.lists: dict[str, Any] = {"mixes": [], "playlists": [], "liked": 0}
        self._lists_at = 0.0
        self._listeners: list[Callable[[], None]] = []
        self._list_listeners: list[Callable[[], None]] = []
        # speaker → the song this integration gave it last: "content" is how the speaker names it, once it plays; "sent"
        # when it took it, "busy" while it still does; "ticket" that of its address; "before" what it named until then
        self._ours: dict[str, dict[str, Any]] = {}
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
        # speaker → the look at it shortly after it took a song
        self._looks: dict[str, Callable[[], None]] = {}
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
        for unsub in (self._state_unsub, self._flush_unsub, self._hello_unsub, *self._looks.values()):
            if unsub:
                unsub()
        self._looks.clear()
        self._state_unsub = self._flush_unsub = self._hello_unsub = None

    @callback
    def _auth_failed(self) -> None:
        """Songsta unlinked this Home Assistant (or another one linked): a new code is needed."""
        if self._reauth:
            return
        self._reauth = True
        self._stopped = True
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
        volume = state.attributes.get("volume_level")
        if isinstance(volume, (int, float)) and not isinstance(volume, bool) and math.isfinite(volume):
            out["volume"] = round(min(1.0, max(0.0, float(volume))), 3)
        if state.state != "playing":
            self._said.pop(entity, None)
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
        # Only what the service reads: the state, the volume, a jump in the position, the song.
        if old is not None and old.state == new.state and all(
            old.attributes.get(k) == new.attributes.get(k)
            for k in ("volume_level", "media_content_id", "media_position", "media_position_updated_at")
        ):
            return
        self._say_soon(new)

    @callback
    def _say_soon(self, state: State) -> None:
        self._outgoing[state.entity_id] = state
        if self._flush_unsub is None:
            self._flush_unsub = async_call_later(self.hass, 0.3, self._flush_soon)

    @callback
    def _flush_soon(self, _now: Any) -> None:
        self._flush_unsub = None
        self.entry.async_create_background_task(self.hass, self._flush(), "songsta speaker states")

    async def _flush(self) -> None:
        states = list(self._outgoing.values())
        self._outgoing.clear()
        if not states or self._stopped:
            return
        try:
            await self.api.states([self._report(s) for s in states])
        except SongstaAuthError:
            self._auth_failed()
        except SongstaError as err:
            # The next hello says it again.
            _LOGGER.debug("Speaker states not sent: %s", err)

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
        self._set_connected(True)
        self._notify()

    async def _safe_hello(self) -> None:
        try:
            await self.async_hello()
            # And what Songsta's rooms do: one that missed a change while the line was down catches up.
            rooms = [s for e in self.players if self.given(e) and (s := self.hass.states.get(e)) is not None]
            if self._ready and rooms:
                await self.api.states([self._report(s) for s in rooms])
        except SongstaAuthError:
            self._auth_failed()
        except SongstaError as err:
            _LOGGER.debug("Songsta not reached: %s", err)
        except Exception:
            _LOGGER.exception("Songsta: Home Assistant's speakers couldn't be told to the service")

    @callback
    def _registry_changed(self, event: Event) -> None:
        # A new speaker, another name, another room. Home Assistant's other things (lights, sensors) don't matter here.
        if str(event.data.get("entity_id") or "media_player.").startswith("media_player."):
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
        snapshot = await self.api.events(self._revision, WAIT_SECONDS)
        revision = snapshot.get("revision")
        self._revision = revision if isinstance(revision, str) else None
        rooms = snapshot.get("rooms")
        if isinstance(rooms, list):
            self.rooms = {r["entity"]: r for r in rooms if isinstance(r, dict) and isinstance(r.get("entity"), str)}
        if self._adopting:
            self._adopt()
        self._set_connected(True)
        self._notify()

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
        rooms = now.get("rooms")
        if isinstance(rooms, list):
            self.rooms = {r["entity"]: r for r in rooms if isinstance(r, dict) and isinstance(r.get("entity"), str)}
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
        if isinstance(commands, list) and commands:
            await self._run(commands)
        seq = body.get("seq")
        if isinstance(seq, int):
            self._since = seq

    async def _run(self, commands: list[Any]) -> None:
        """In order for each speaker, the speakers side by side; each word's outcome said back."""
        by_speaker: dict[str, list[dict[str, Any]]] = {}
        for c in commands:
            if (
                isinstance(c, dict)
                and isinstance(c.get("n"), int)
                and isinstance(c.get("entity"), str)
                and SPEAKER.fullmatch(c["entity"])
                and c["n"] > self._since
            ):
                by_speaker.setdefault(c["entity"], []).append(c)
        if any(not self.given(entity) for entity in by_speaker):
            # Given to Songsta a moment ago: asked again before anything is refused.
            await self._safe_hello()

        async def run_for(entity: str, words: list[dict[str, Any]]) -> list[dict[str, Any]]:
            out: list[dict[str, Any]] = []
            for word in words:
                try:
                    await self._execute(word)
                    out.append({"n": word["n"], "state": "succeeded"})
                except Exception as err:  # noqa: BLE001 - a speaker's trouble is said back, never raised here
                    _LOGGER.debug("%s on %s failed: %s", word.get("type"), entity, err)
                    out.append({"n": word["n"], "state": "failed", "error": (str(err) or type(err).__name__)[:200]})
            return out

        batches = await asyncio.gather(*(run_for(e, w) for e, w in by_speaker.items()))
        results = [r for batch in batches for r in batch]
        if not results:
            return
        try:
            await self.api.results(results)
        except SongstaAuthError:
            self._auth_failed()
        except SongstaError as err:
            _LOGGER.debug("Results not sent: %s", err)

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
        stops = self._features(self.hass.states.get(entity)) & MediaPlayerEntityFeature.STOP
        await self._call("media_stop" if stops else "media_pause", entity, after=True)

    async def _execute(self, word: dict[str, Any]) -> None:
        entity: str = word["entity"]
        kind = word.get("type")
        if self._stopped:
            raise HomeAssistantError("Songsta's link has stopped")
        # Taken back while it plays: Songsta's own song may still be ended there, and nothing else.
        if not self.given(entity) and not (kind in ("stop", "pause") and self._holds(entity)):
            raise HomeAssistantError("This speaker isn't given to Songsta")
        state = self.hass.states.get(entity)
        if state is None:
            raise HomeAssistantError("Home Assistant has no such speaker")
        if kind == "play":
            url = word.get("url")
            if not isinstance(url, str) or not url.startswith(("http://", "https://")):
                raise HomeAssistantError("No song address")
            await self._wake(entity)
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
        elif kind == "pause":
            # One that can't hold a song (some receivers, with an address) is stopped: "play" gives it the song again,
            # from where it was.
            can = self._features(state)
            stops = not can & MediaPlayerEntityFeature.PAUSE and can & MediaPlayerEntityFeature.STOP
            await self._call("media_stop" if stops else "media_pause", entity)
        elif kind == "resume":
            await self._call("media_play", entity)
        elif kind == "stop":
            await self._halt(entity)
        elif kind == "volume":
            level = word.get("level")
            if not isinstance(level, (int, float)):
                raise HomeAssistantError("No volume")
            await self._call("volume_set", entity, {"volume_level": round(min(1.0, max(0.0, float(level))), 3)})
        else:
            raise HomeAssistantError(f"Unknown word: {kind}")

    @callback
    def _look_again(self, entity: str) -> None:
        """What the speaker does shortly after it took a song, said once more: not every one says when it begins."""
        if unsub := self._looks.pop(entity, None):
            unsub()

        @callback
        def look(_now: Any) -> None:
            self._looks.pop(entity, None)
            if not self._stopped and (state := self.hass.states.get(entity)) is not None:
                self._say_soon(state)

        self._looks[entity] = async_call_later(self.hass, SETTLE_SECONDS + 1, look)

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
        while woken and time.monotonic() < deadline:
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
