"""Songsta's rooms as media players: what Songsta plays on each speaker given to it, with search and a media browser.

Each speaker released in Songsta's Home Assistant page gets one, in that speaker's area. Voices find songs, albums,
artists, playlists and mixes through its search (HassMediaSearchAndPlay), automations start them with play_media.
"""

from __future__ import annotations

import time
from typing import Any

from homeassistant.components.media_player import (
    BrowseMedia,
    MediaClass,
    MediaPlayerDeviceClass,
    MediaPlayerEntity,
    MediaPlayerEntityFeature,
    MediaPlayerState,
    MediaType,
    RepeatMode,
    SearchMedia,
    SearchMediaQuery,
)
from homeassistant.components.media_player.errors import BrowseError
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.util import dt as dt_util

from .api import SongstaError
from .const import DOMAIN, SCHEME
from .link import SongstaLink
from .names import asked, fit, is_liked, is_moment

try:
    from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
except ImportError:  # older Home Assistant
    from homeassistant.helpers.entity_platform import AddEntitiesCallback as AddConfigEntryEntitiesCallback

SUPPORTED = (
    MediaPlayerEntityFeature.PLAY
    | MediaPlayerEntityFeature.PAUSE
    | MediaPlayerEntityFeature.STOP
    | MediaPlayerEntityFeature.NEXT_TRACK
    | MediaPlayerEntityFeature.PREVIOUS_TRACK
    | MediaPlayerEntityFeature.SEEK
    | MediaPlayerEntityFeature.VOLUME_SET
    | MediaPlayerEntityFeature.VOLUME_STEP
    | MediaPlayerEntityFeature.SHUFFLE_SET
    | MediaPlayerEntityFeature.REPEAT_SET
    | MediaPlayerEntityFeature.PLAY_MEDIA
    | MediaPlayerEntityFeature.BROWSE_MEDIA
    | MediaPlayerEntityFeature.SEARCH_MEDIA
)
# A play this soon after a search, in the same context, is a voice's (HassMediaSearchAndPlay searches, then plays).
VOICE_SEARCH_SECONDS = 15
MAX_RESULTS = 25

WORDS = {
    "de": {
        "root": "Songsta",
        "queue": "Was gerade läuft",
        "mixes": "Mixe",
        "playlists": "Playlists",
        "liked": "Lieblingssongs",
    },
    "en": {
        "root": "Songsta",
        "queue": "Playing now",
        "mixes": "Mixes",
        "playlists": "Playlists",
        "liked": "Liked Songs",
    },
}


def words(hass: HomeAssistant) -> dict[str, str]:
    return WORDS["de"] if (hass.config.language or "").startswith("de") else WORDS["en"]


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    """One player per speaker given to Songsta; they come and go as speakers are given or taken back in Songsta."""
    link: SongstaLink = entry.runtime_data
    known: dict[str, SongstaRoom] = {}

    @callback
    def follow() -> None:
        added = [SongstaRoom(link, speaker) for speaker in link.rooms if speaker not in known]
        for room in added:
            known[room.speaker] = room
        if added:
            async_add_entities(added)
        registry = er.async_get(hass)
        for speaker in [s for s in known if s not in link.rooms]:
            room = known.pop(speaker)
            if room.entity_id and (reg := registry.async_get(room.entity_id)):
                registry.async_remove(room.entity_id)
                if reg.device_id and not er.async_entries_for_device(registry, reg.device_id, True):
                    dr.async_get(hass).async_remove_device(reg.device_id)

    follow()
    entry.async_on_unload(link.async_add_listener(follow))


class SongstaRoom(MediaPlayerEntity):
    """What Songsta plays on one speaker."""

    _attr_has_entity_name = True
    _attr_name = None
    _attr_should_poll = False
    _attr_device_class = MediaPlayerDeviceClass.SPEAKER
    _attr_media_content_type = MediaType.MUSIC
    _attr_media_image_remotely_accessible = False
    _attr_supported_features = SUPPORTED

    def __init__(self, link: SongstaLink, speaker: str) -> None:
        self.link = link
        self.speaker = speaker
        room = link.rooms.get(speaker, {})
        player = str(room.get("player") or speaker.removeprefix("media_player.").replace("_", " "))
        area = str(room.get("area") or "")
        self._attr_unique_id = f"{link.entry.entry_id}-{speaker}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, f"{link.entry.entry_id}-{speaker}")},
            name=f"Songsta {player}",
            manufacturer="Songsta",
            model="Room",
            entry_type=DeviceEntryType.SERVICE,
            suggested_area=area or None,
        )
        self._at = dt_util.utcnow()

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(self.link.async_add_listener(self._changed))

    @callback
    def _changed(self) -> None:
        self._at = dt_util.utcnow()
        self.async_write_ha_state()

    # ------------------------------------------------------------------ what it shows

    @property
    def _room(self) -> dict[str, Any]:
        return self.link.rooms.get(self.speaker, {})

    @property
    def available(self) -> bool:
        return self.link.connected and self.speaker in self.link.rooms and self._room.get("state") not in ("unavailable", "unknown")

    @property
    def state(self) -> MediaPlayerState:
        room = self._room
        if room.get("playing") and room.get("state") == "buffering":
            return MediaPlayerState.BUFFERING
        if room.get("playing") and room.get("state") == "playing":
            return MediaPlayerState.PLAYING
        if room.get("track"):
            return MediaPlayerState.PAUSED
        return MediaPlayerState.IDLE

    @property
    def media_title(self) -> str | None:
        return self._room.get("title")

    @property
    def media_artist(self) -> str | None:
        return self._room.get("artist")

    @property
    def media_album_name(self) -> str | None:
        return self._room.get("album")

    @property
    def media_playlist(self) -> str | None:
        return self._room.get("list")

    @property
    def media_content_id(self) -> str | None:
        track = self._room.get("track")
        return f"{SCHEME}song/{track['id']}" if isinstance(track, dict) and isinstance(track.get("id"), str) else None

    @property
    def media_duration(self) -> float | None:
        ms = self._room.get("durationMs")
        return ms / 1000 if isinstance(ms, (int, float)) and ms > 0 else None

    @property
    def media_position(self) -> float | None:
        ms = self._room.get("positionMs")
        return ms / 1000 if isinstance(ms, (int, float)) else None

    @property
    def media_position_updated_at(self):
        return self._at if self.media_position is not None else None

    @property
    def media_image_url(self) -> str | None:
        cover = self.link.covers.get(self.speaker)
        if cover and cover.get("url") and cover.get("title") == self._room.get("title"):
            return cover["url"]
        return None

    @property
    def volume_level(self) -> float | None:
        level = self._room.get("volumeLevel")
        return float(level) if isinstance(level, (int, float)) else None

    @property
    def shuffle(self) -> bool:
        return self._room.get("shuffle") is True

    @property
    def repeat(self) -> RepeatMode:
        mode = self._room.get("repeat")
        return RepeatMode(mode) if mode in ("off", "all", "one") else RepeatMode.OFF

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        room = self._room
        out: dict[str, Any] = {"speaker": self.speaker}
        if room.get("queueLength"):
            out["queue_position"] = int(room.get("queueIndex") or 0) + 1
            out["queue_length"] = int(room["queueLength"])
        return out

    # ------------------------------------------------------------------ steering

    async def _command(self, command: dict[str, Any], via: dict[str, Any] | None = None) -> None:
        try:
            await self.link.api.command(self.speaker, command, via)
        except SongstaError as err:
            raise HomeAssistantError(f"Songsta: {err}") from err

    async def async_media_play(self) -> None:
        await self._command({"action": "play"})

    async def async_media_pause(self) -> None:
        await self._command({"action": "pause"})

    async def async_media_stop(self) -> None:
        await self._command({"action": "stop"})

    async def async_media_next_track(self) -> None:
        await self._command({"action": "next"})

    async def async_media_previous_track(self) -> None:
        await self._command({"action": "previous"})

    async def async_media_seek(self, position: float) -> None:
        await self._command({"action": "seek", "positionMs": max(0, round(position * 1000))})

    async def async_set_volume_level(self, volume: float) -> None:
        await self._command({"action": "volume", "level": round(min(1.0, max(0.0, volume)), 3)})

    async def async_set_shuffle(self, shuffle: bool) -> None:
        await self._command({"action": "shuffle", "on": bool(shuffle)})

    async def async_set_repeat(self, repeat: RepeatMode) -> None:
        await self._command({"action": "repeat", "mode": RepeatMode(repeat).value})

    def _via(self) -> dict[str, Any]:
        """Who asked: a voice right after its search, an automation, a script, the dashboard."""
        context = self._context
        search = self.link.searches.get(self.speaker)
        if context is not None and search and search[0] == context.id and time.monotonic() - search[2] < VOICE_SEARCH_SECONDS:
            return {"kind": "voice", "said": search[1]}
        return self.link.via_of(context)

    async def async_play_media(self, media_type: MediaType | str, media_id: str, **kwargs: Any) -> None:
        """Something from the browser or the search, or a name ("Morgen-Mix", "Paper Boats")."""
        via = self._via()
        what: Any
        if media_id.startswith(SCHEME):
            kind, _, ref = media_id[len(SCHEME) :].partition("/")
            if kind == "queue" and ref:
                await self._command({"action": "jump", "trackId": ref}, via)
                return
            if kind == "liked":
                what = {"type": "liked"}
            elif kind in ("mix", "playlist", "song", "album", "artist") and ref:
                what = {"type": kind, "id": ref}
            else:
                raise ServiceValidationError(f"Songsta doesn't know {media_id}")
        elif media_id.startswith(("http://", "https://", "media-source://")):
            raise ServiceValidationError("Songsta plays its own music: a name, or something from its media browser")
        else:
            what = media_id.strip()
            if not what:
                raise ServiceValidationError("Play what?")
        try:
            await self.link.api.play(self.speaker, what, via=via)
        except SongstaError as err:
            raise HomeAssistantError(f"Songsta: {err}") from err

    # ------------------------------------------------------------------ browsing

    async def async_browse_media(
        self, media_content_type: MediaType | str | None = None, media_content_id: str | None = None
    ) -> BrowseMedia:
        say = words(self.hass)
        if not media_content_id or media_content_id in (SCHEME, f"{SCHEME}root"):
            await self._fresh_lists()
            children: list[BrowseMedia] = []
            if self._room.get("queueLength"):
                children.append(_folder(f"{SCHEME}queue", say["queue"], MediaClass.PLAYLIST))
            if self.link.lists.get("mixes"):
                children.append(_folder(f"{SCHEME}mixes", say["mixes"], MediaClass.DIRECTORY))
            if self.link.lists.get("playlists"):
                children.append(_folder(f"{SCHEME}playlists", say["playlists"], MediaClass.DIRECTORY))
            if self.link.lists.get("liked"):
                children.append(_leaf(f"{SCHEME}liked", say["liked"], MediaClass.PLAYLIST, MediaType.PLAYLIST))
            return BrowseMedia(
                media_class=MediaClass.DIRECTORY,
                media_content_id=f"{SCHEME}root",
                media_content_type=MediaType.MUSIC,
                title=say["root"],
                can_play=False,
                can_expand=True,
                children=children,
                can_search=True,
                search_media_classes=[MediaClass.TRACK, MediaClass.ALBUM, MediaClass.ARTIST, MediaClass.PLAYLIST],
            )
        if media_content_id in (f"{SCHEME}mixes", f"{SCHEME}playlists"):
            mixes = media_content_id.endswith("mixes")
            items = self.link.lists.get("mixes" if mixes else "playlists") or []
            return BrowseMedia(
                media_class=MediaClass.DIRECTORY,
                media_content_id=media_content_id,
                media_content_type=MediaType.PLAYLIST,
                title=say["mixes" if mixes else "playlists"],
                can_play=False,
                can_expand=True,
                children_media_class=MediaClass.PLAYLIST,
                children=[
                    _leaf(f"{SCHEME}{'mix' if mixes else 'playlist'}/{i['id']}", i["name"], MediaClass.PLAYLIST, MediaType.PLAYLIST)
                    for i in items
                    if isinstance(i, dict) and isinstance(i.get("id"), str) and isinstance(i.get("name"), str)
                ],
            )
        if media_content_id == f"{SCHEME}queue":
            try:
                queue = (await self.link.api.queue(self.speaker)).get("queue") or {}
            except SongstaError as err:
                raise BrowseError(f"Songsta: {err}") from err
            tracks = queue.get("tracks") if isinstance(queue, dict) else None
            return BrowseMedia(
                media_class=MediaClass.PLAYLIST,
                media_content_id=media_content_id,
                media_content_type=MediaType.PLAYLIST,
                title=say["queue"],
                can_play=False,
                can_expand=True,
                children_media_class=MediaClass.TRACK,
                children=[
                    _leaf(f"{SCHEME}queue/{t['id']}", _song_title(t), MediaClass.TRACK, MediaType.TRACK)
                    for t in (tracks or [])[:500]
                    if isinstance(t, dict) and isinstance(t.get("id"), str)
                ],
            )
        raise BrowseError(f"Songsta has nothing at {media_content_id}")

    async def _fresh_lists(self) -> None:
        if not self.link.lists.get("mixes") and not self.link.lists.get("playlists"):
            await self.link.async_refresh_lists()

    async def async_search_media(self, query: SearchMediaQuery) -> SearchMedia:
        """Songs, albums and artists on the Jellyfin server, and Songsta's playlists and mixes, best first."""
        text = (query.search_query or "").strip()
        if self._context is not None:
            self.link.searches[self.speaker] = (self._context.id, text, time.monotonic())
        if not text:
            return SearchMedia(result=[])
        wanted = {MediaClass(c) for c in (query.media_filter_classes or []) if c in MediaClass._value2member_map_}
        q = asked(text)
        say = words(self.hass)
        await self._fresh_lists()
        named: list[tuple[int, BrowseMedia]] = []
        if not wanted or MediaClass.PLAYLIST in wanted:
            mixes = [m for m in self.link.lists.get("mixes") or [] if isinstance(m, dict)]
            if is_liked(text) and self.link.lists.get("liked"):
                named.append((4, _leaf(f"{SCHEME}liked", say["liked"], MediaClass.PLAYLIST, MediaType.PLAYLIST)))
            for kind, items in (("mix", mixes), ("playlist", self.link.lists.get("playlists") or [])):
                for item in items:
                    if not isinstance(item, dict) or not isinstance(item.get("id"), str):
                        continue
                    score = fit(str(item.get("name") or ""), q)
                    if kind == "mix" and item["id"] == "moment" and is_moment(text):
                        score = max(score, 3)
                    if score:
                        named.append((score, _leaf(f"{SCHEME}{kind}/{item['id']}", str(item["name"]), MediaClass.PLAYLIST, MediaType.PLAYLIST)))
        found: dict[str, Any] = {}
        if not wanted or wanted & {MediaClass.TRACK, MediaClass.ALBUM, MediaClass.ARTIST, MediaClass.MUSIC}:
            try:
                found = await self.link.api.search(text)
            except SongstaError:
                found = {}
        server: list[tuple[int, int, BrowseMedia]] = []
        order = 0
        for key, media_class, media_type in (
            ("songs", MediaClass.TRACK, MediaType.TRACK),
            ("albums", MediaClass.ALBUM, MediaType.ALBUM),
            ("artists", MediaClass.ARTIST, MediaType.ARTIST),
        ):
            if wanted and media_class not in wanted and MediaClass.MUSIC not in wanted:
                continue
            for item in found.get(key) or []:
                if not isinstance(item, dict) or not isinstance(item.get("id"), str):
                    continue
                name = str(item.get("title") or item.get("name") or "")
                ref = item["id"].removeprefix("jf:")
                kind = {"songs": "song", "albums": "album", "artists": "artist"}[key]
                title = _song_title(item) if key == "songs" else (f"{name} · {item['artist']}" if item.get("artist") else name)
                server.append((fit(name, q), order, _leaf(f"{SCHEME}{kind}/{ref}", title, media_class, media_type)))
                order += 1
        named.sort(key=lambda pair: -pair[0])
        server.sort(key=lambda row: (-row[0], row[1]))
        # A list whose name fits as well as a song comes first: "Lange Abende" is the playlist, not a song of that name.
        best_server = server[0][0] if server else 0
        result = [item for score, item in named if score >= best_server] + [row[2] for row in server]
        result += [item for score, item in named if score < best_server]
        return SearchMedia(result=result[:MAX_RESULTS])


def _song_title(track: dict[str, Any]) -> str:
    title = str(track.get("title") or "")
    return f"{title} · {track['artist']}" if track.get("artist") else title


def _folder(content_id: str, title: str, media_class: MediaClass) -> BrowseMedia:
    return BrowseMedia(
        media_class=media_class,
        media_content_id=content_id,
        media_content_type=MediaType.PLAYLIST,
        title=title,
        can_play=False,
        can_expand=True,
    )


def _leaf(content_id: str, title: str, media_class: MediaClass, media_type: MediaType | str) -> BrowseMedia:
    return BrowseMedia(
        media_class=media_class,
        media_content_id=content_id,
        media_content_type=media_type,
        title=title,
        can_play=True,
        can_expand=False,
    )
