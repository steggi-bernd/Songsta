"""Speakers one can talk to: music on an Echo or a Voice PE, skipped from an app and steered by voice.

A real Home Assistant and the real sync service (bridge.mjs). FakeEcho behaves as such a speaker does at home: one song
at a time, the wake word ends the music, and its answers come out of the same player.
"""

from __future__ import annotations

import asyncio
import time
from typing import Any
from unittest.mock import AsyncMock, patch

import pytest

from custom_components.songsta import link as songsta_link
from custom_components.songsta.talks import CALM_SECONDS, GOING_SECONDS
from custom_components.songsta.voice import SongstaVoice

from homeassistant.components import conversation
from homeassistant.components.conversation.agent_manager import get_agent_manager
from homeassistant.components.media_player import MediaPlayerEntityFeature, MediaPlayerState
from homeassistant.config_entries import ConfigFlow
from homeassistant.const import EVENT_HOMEASSISTANT_STOP
from homeassistant.core import Context, Event, HomeAssistant, callback
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry,
    MockModule,
    MockPlatform,
    mock_config_flow,
    mock_integration,
    mock_platform,
)

from test_songsta import KITCHEN, Bridge, FakeSpeaker, bridge, fake_flow, link, speakers, until  # noqa: F401

ECHO = "media_player.echo_dot"
SATELLITE = "assist_satellite.echo_dot"
ECHO_CAN = MediaPlayerEntityFeature.PLAY_MEDIA | MediaPlayerEntityFeature.STOP | MediaPlayerEntityFeature.VOLUME_SET


class EspHomeFlow(ConfigFlow):
    """ESPHome itself isn't needed here, only speakers that come from it."""

    VERSION = 1


@pytest.fixture(autouse=True)
def esphome_flow():
    with mock_config_flow("esphome", EspHomeFlow):
        yield


class FakeEcho(FakeSpeaker):
    """An Echo Dot with firmware of its own, as its source and Home Assistant's history of it have it."""

    _attr_supported_features = ECHO_CAN

    def __init__(self) -> None:
        super().__init__("echo", "Echo Dot")
        self.entity_id = ECHO
        self._attr_device_info = DeviceInfo(identifiers={("esphome", "echo")}, name="Echo Dot")
        # One at a time: what comes while something plays is dropped without a word.
        self.busy = False
        self.sounding: str | None = None
        self.dropped: list[str] = []
        # Talks with it that a song broke off.
        self.broken_off = 0
        self._over: asyncio.TimerHandle | None = None

    async def async_added_to_hass(self) -> None:
        self.hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STOP, self._unplugged)

    @callback
    def _unplugged(self, _event: Event) -> None:
        """A test may end while it's still falling silent: its timer goes with it."""
        if self._over:
            self._over.cancel()
            self._over = None

    def _say(self, state: MediaPlayerState) -> None:
        self._attr_state = state
        self.async_write_ha_state()

    def satellite(self, state: str) -> None:
        self.hass.states.async_set(SATELLITE, state)

    def _begin(self, what: str) -> bool:
        if self.busy:
            self.dropped.append(what)
            return False
        self.busy, self.sounding = True, what
        self._say(MediaPlayerState.PLAYING)
        return True

    def silent(self) -> None:
        if self._over:
            self._over.cancel()
            self._over = None
        self.busy, self.sounding = False, None
        self._say(MediaPlayerState.IDLE)

    async def async_play_media(self, media_type: str, media_id: str, **kwargs: Any) -> None:
        title = (kwargs.get("extra") or {}).get("title") or media_id
        self.calls.append(("play_media", media_type, media_id, kwargs.get("extra")))
        if self._begin(title) and self.hass.states.get(SATELLITE).state in ("listening", "processing"):
            self.broken_off += 1
            self.satellite("idle")

    async def async_media_stop(self) -> None:
        self.calls.append(("stop",))
        if self.busy:
            self._over = self.hass.loop.call_later(0.045, self.silent)

    async def wake(self) -> None:
        """ "Jürgen": the music ends, and a moment later it listens."""
        if self.busy:
            self.silent()
            await asyncio.sleep(0.03)
        self.satellite("listening")

    async def answer(self, words: str, seconds: float = 1.0, *, listens_on: bool = False) -> None:
        self.satellite("responding")
        await asyncio.sleep(0.07)
        self._begin(words)
        await asyncio.sleep(seconds)
        self.satellite("idle")
        await asyncio.sleep(0.002)
        self.silent()
        if listens_on:
            await asyncio.sleep(0.005)
            self.satellite("listening")

    async def ask(self, text: str, *, language: str = "de", thinks: float = 0.1) -> str:
        """A whole talk, from the wake word to its answer; an empty answer stays unspoken."""
        await self.wake()
        await asyncio.sleep(0.5)
        self.satellite("processing")
        await asyncio.sleep(thinks)
        device = er.async_get(self.hass).async_get(SATELLITE).device_id
        result = await conversation.async_converse(
            self.hass, text, None, Context(), language=language, device_id=device, satellite_id=SATELLITE
        )
        speech = result.response.speech.get("plain", {}).get("speech", "")
        if speech:
            await self.answer(speech)
        else:
            self.satellite("idle")
        return speech

    @property
    def songs(self) -> list[str]:
        """The songs it was given, in order."""
        return [c[3]["title"] for c in self.calls if c[0] == "play_media"]


class FakeMuse(FakeEcho):
    """Another firmware: it can hold a song, keeps its answers to itself, and does with its music what it likes while
    somebody talks to it: holds it, or only turns it down."""

    _attr_supported_features = ECHO_CAN | MediaPlayerEntityFeature.PAUSE | MediaPlayerEntityFeature.PLAY

    def __init__(self, *, holds: bool = True) -> None:
        super().__init__()
        self.holds = holds
        self.held: str | None = None

    def _hold(self) -> None:
        self.held, self.sounding = self.sounding, None
        self._say(MediaPlayerState.PAUSED)

    def go_on(self) -> None:
        self.sounding, self.held = self.held, None
        self._say(MediaPlayerState.PLAYING)

    async def async_media_pause(self) -> None:
        self.calls.append(("pause",))
        if self.sounding:
            self._hold()

    async def async_media_play(self) -> None:
        self.calls.append(("play",))
        if self.held:
            self.go_on()

    async def wake(self) -> None:
        if self.sounding and self.holds:
            self._hold()
            await asyncio.sleep(0.03)
        self.satellite("listening")

    async def answer(self, words: str, seconds: float = 1.0, *, listens_on: bool = False) -> None:
        self.satellite("responding")
        await asyncio.sleep(seconds)
        self.satellite("listening" if listens_on else "idle")


async def esphome(hass: HomeAssistant, *players: FakeSpeaker) -> None:
    """Speakers of Home Assistant's ESPHome integration; the Echo's satellite is on its device."""

    async def setup_platform(hass: HomeAssistant, entry: Any, add: Any) -> None:
        add(players)

    async def setup_entry(hass: HomeAssistant, entry: Any) -> bool:
        await hass.config_entries.async_forward_entry_setups(entry, ["media_player"])
        return True

    mock_integration(hass, MockModule("esphome", async_setup_entry=setup_entry), built_in=False)
    mock_platform(hass, "esphome.media_player", MockPlatform(async_setup_entry=setup_platform))
    mock_platform(hass, "esphome.config_flow")
    entry = MockConfigEntry(domain="esphome")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    registry = er.async_get(hass)
    satellite = registry.async_get_or_create(
        "assist_satellite",
        "esphome",
        "echo-satellite",
        suggested_object_id="echo_dot",
        config_entry=entry,
        device_id=registry.async_get(ECHO).device_id,
    )
    assert satellite.entity_id == SATELLITE
    hass.states.async_set(SATELLITE, "idle")


async def with_echo(hass: HomeAssistant, bridge: Bridge, echo: FakeEcho | None = None) -> tuple[Any, FakeEcho, str]:  # noqa: F811
    """Linked, with an Echo given to Songsta that stands in no area: the entry, the Echo and Songsta's player for it."""
    for component in ("homeassistant", "intent", "conversation", "media_player"):
        assert await async_setup_component(hass, component, {})
    echo = echo or FakeEcho()
    await esphome(hass, echo)
    entry = await link(hass, bridge)
    return entry, echo, await given(hass, bridge, entry, ECHO)


async def given(hass: HomeAssistant, bridge: Bridge, entry: Any, speaker: str) -> str:  # noqa: F811
    """A speaker given to Songsta: Songsta's player for it."""
    registry = er.async_get(hass)
    await hass.async_add_executor_job(bridge.say, f"release {speaker}")
    return await until(
        hass, lambda: registry.async_get_entity_id("media_player", "songsta", f"{entry.entry_id}-{speaker}"), "the Songsta player"
    )


async def room(hass: HomeAssistant, bridge: Bridge, speaker: str = ECHO) -> dict[str, Any]:  # noqa: F811
    """What Songsta's apps show for it."""
    status = await hass.async_add_executor_job(bridge.say, "status")
    return next(p for p in status["players"] if p["entity"] == speaker)


async def plays(hass: HomeAssistant, room_id: str, what: str = "Lange Abende") -> None:
    """The list "Lange Abende" (Evening Tide, then QA song 1), begun."""
    await hass.services.async_call("songsta", "play", {"entity_id": room_id, "what": what}, blocking=True)
    await until(hass, lambda: hass.states.get(room_id).state == "playing", "the room playing")


async def press(hass: HomeAssistant, action: str, room_id: str) -> None:
    """A button of Songsta's player, as the apps press it too."""
    await hass.services.async_call("media_player", action, {"entity_id": room_id}, blocking=True)


# ---------------------------------------------------------------------- one song at a time


@pytest.mark.enable_socket
async def test_a_skip_reaches_a_speaker_that_plays_one_song_at_a_time(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """The Echo drops a song while one plays: skipped in Songsta, it must play the next one too, not the old one on."""
    entry, echo, room_id = await with_echo(hass, bridge)
    await plays(hass, room_id)
    assert echo.sounding == "Evening Tide"

    await press(hass, "media_next_track", room_id)
    await until(hass, lambda: echo.sounding == "QA song 1", "the next song on the speaker", seconds=5)
    assert echo.dropped == []
    # The apps hear at once that it plays, not only when somebody looks again: their clock runs with the song.
    await asyncio.sleep(1)
    now = await room(hass, bridge)
    assert now["playing"] and now["state"] == "playing" and now["track"]["title"] == "QA song 1"
    position = hass.states.get(room_id).attributes["media_position"]
    assert hass.states.get(room_id).state == "playing" and position < 2
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_the_change_between_songs_never_looks_like_a_stop(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """In the moment between two songs the room stays a playing one: no "paused" flickers through the apps."""
    entry, echo, room_id = await with_echo(hass, bridge)
    await plays(hass, room_id)
    seen: list[str] = []
    hass.bus.async_listen(
        "state_changed", lambda e: seen.append(e.data["new_state"].state) if e.data["entity_id"] == room_id else None
    )
    for title in ("QA song 1", "Evening Tide"):
        await press(hass, "media_next_track" if title == "QA song 1" else "media_previous_track", room_id)
        await until(hass, lambda title=title: echo.sounding == title, title, seconds=5)
        await asyncio.sleep(0.8)
    assert "paused" not in seen and "idle" not in seen, seen
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_quick_skips_end_on_the_song_the_apps_show(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """Next, next, next: the last one counts, and the speaker isn't dragged through all of them."""
    entry, echo, room_id = await with_echo(hass, bridge)
    await plays(hass, room_id)
    await hass.services.async_call("media_player", "repeat_set", {"entity_id": room_id, "repeat": "all"}, blocking=True)
    for _ in range(5):
        await press(hass, "media_next_track", room_id)
    await asyncio.sleep(1.5)
    await hass.async_block_till_done()
    now = await room(hass, bridge)
    assert now["track"]["title"] == "QA song 1"
    assert echo.sounding == "QA song 1", echo.calls
    assert echo.dropped == []
    assert await hass.config_entries.async_unload(entry.entry_id)


# ---------------------------------------------------------------------- somebody talks to it


async def settled(seconds: float = 1.6) -> None:
    """Long enough for the music to go on after a talk, if it does."""
    await asyncio.sleep(seconds)


async def states_of(hass: HomeAssistant, entity_id: str) -> list[str]:
    """From now on: what an entity goes through."""
    seen: list[str] = []
    hass.bus.async_listen(
        "state_changed", lambda e: seen.append(e.data["new_state"].state) if e.data["entity_id"] == entity_id else None
    )
    return seen


@pytest.mark.enable_socket
async def test_the_music_goes_on_after_a_talk(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """The wake word ends the music on an Echo, and its answer looks like a song. Both are over with the talk."""
    entry, echo, room_id = await with_echo(hass, bridge)
    await plays(hass, room_id)
    await settled()
    seen = await states_of(hass, room_id)

    await echo.wake()
    await asyncio.sleep(0.6)
    # Whoever asks about the music meanwhile finds it playing; Songsta's apps know that it's silent.
    assert hass.states.get(room_id).state == "playing"
    paused = await room(hass, bridge)
    assert not paused["playing"] and paused["state"] == "idle"
    echo.satellite("processing")
    await asyncio.sleep(0.2)
    await echo.answer("Es sind zwölf Grad.", 0.8)
    # While it spoke, nobody took that for a song of Songsta's.
    assert not (await room(hass, bridge))["playing"]
    await until(hass, lambda: echo.sounding == "Evening Tide", "the music going on", seconds=5)
    await asyncio.sleep(0.6)
    now = await room(hass, bridge)
    assert now["playing"] and now["track"]["title"] == "Evening Tide" and now["state"] == "playing"
    assert echo.dropped == [] and echo.broken_off == 0
    assert "paused" not in seen and "idle" not in seen, seen
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_the_music_waits_while_the_talk_goes_on(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """Some listen on right after an answer: that's still the same talk."""
    entry, echo, room_id = await with_echo(hass, bridge)
    await plays(hass, room_id)
    await settled()
    await echo.wake()
    await asyncio.sleep(0.4)
    echo.satellite("processing")
    await echo.answer("Noch etwas?", 0.5, listens_on=True)
    given = len(echo.songs)
    await asyncio.sleep(1.5)
    assert len(echo.songs) == given and echo.broken_off == 0, "a song broke off what somebody was saying"
    echo.satellite("idle")
    await until(hass, lambda: echo.sounding == "Evening Tide", "the music going on", seconds=5)
    assert echo.broken_off == 0
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_a_song_from_the_apps_waits_for_the_end_of_a_talk(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """Skipped on the computer while somebody talks to the Echo: the talk isn't broken off, then comes the next song."""
    entry, echo, room_id = await with_echo(hass, bridge)
    await plays(hass, room_id)
    await settled()
    await echo.wake()
    await asyncio.sleep(0.4)
    await press(hass, "media_next_track", room_id)
    # The volume is set all the same.
    await hass.services.async_call("media_player", "volume_set", {"entity_id": room_id, "volume_level": 0.8}, blocking=True)
    await until(hass, lambda: ("volume", 0.4) in echo.calls, "the volume", seconds=2)
    echo.satellite("processing")
    await asyncio.sleep(0.3)
    waiting = await room(hass, bridge)
    assert waiting["playing"] and waiting["state"] == "buffering" and waiting["track"]["title"] == "QA song 1"
    await echo.answer("Es sind zwölf Grad.", 0.5)
    assert echo.songs == ["Evening Tide"] and echo.broken_off == 0 and echo.dropped == []
    await until(hass, lambda: echo.sounding == "QA song 1", "the next song after the talk", seconds=5)
    await settled()
    # Once: the interrupted music doesn't come back on top of it.
    assert echo.songs == ["Evening Tide", "QA song 1"] and echo.sounding == "QA song 1"
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_paused_in_the_apps_while_a_song_waits(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """What was decided last counts: the song that waits for the end of the talk isn't played any more."""
    entry, echo, room_id = await with_echo(hass, bridge)
    await plays(hass, room_id)
    await settled()
    await echo.wake()
    await asyncio.sleep(0.4)
    await press(hass, "media_next_track", room_id)
    await asyncio.sleep(0.2)
    await press(hass, "media_pause", room_id)
    echo.satellite("idle")
    await settled()
    assert echo.songs == ["Evening Tide"] and echo.sounding is None
    now = await room(hass, bridge)
    assert not now["playing"] and now["track"]["title"] == "QA song 1"
    # And on demand it's the song the apps show.
    await press(hass, "media_play", room_id)
    await until(hass, lambda: echo.sounding == "QA song 1", "the song the apps show", seconds=5)
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_music_paused_before_a_talk_stays_paused(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    entry, echo, room_id = await with_echo(hass, bridge)
    await plays(hass, room_id)
    await settled()
    await press(hass, "media_pause", room_id)
    await until(hass, lambda: echo.sounding is None, "the speaker silent", seconds=5)
    # Right away: the silence is the pause's, not the wake word's.
    await echo.ask("wie wird das Wetter")
    await settled()
    assert echo.songs == ["Evening Tide"] and echo.sounding is None
    assert hass.states.get(room_id).state == "paused"
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_an_announcement_is_neither_songstas_song_nor_the_end_of_its_list(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """ "The washing machine is done", spoken on a speaker whose music is paused: it's still paused afterwards."""
    entry, echo, room_id = await with_echo(hass, bridge)
    await plays(hass, room_id)
    await settled()
    await press(hass, "media_pause", room_id)
    await until(hass, lambda: echo.sounding is None, "the speaker silent", seconds=5)
    await asyncio.sleep(2.2)
    seen = await states_of(hass, room_id)
    echo._begin("Die Waschmaschine ist fertig.")
    await asyncio.sleep(1)
    spoken = await room(hass, bridge)
    assert not spoken["playing"] and spoken["track"]["title"] == "Evening Tide"
    echo.silent()
    await settled(1)
    now = await room(hass, bridge)
    assert not now["playing"] and now["track"]["title"] == "Evening Tide"
    assert "playing" not in seen, seen
    await press(hass, "media_play", room_id)
    await until(hass, lambda: echo.sounding == "Evening Tide", "the music on demand", seconds=5)
    assert await hass.config_entries.async_unload(entry.entry_id)


# ---------------------------------------------------------------------- what one says to it


@pytest.mark.enable_socket
async def test_next_previous_and_pause_by_voice(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """On an Echo in no area, whose music is silent while it listens: Home Assistant's own sentences find nothing there.
    Songsta's are done without a word, the music is the answer."""
    entry, echo, room_id = await with_echo(hass, bridge)
    await plays(hass, room_id)
    await settled()

    assert await echo.ask("Nächstes Lied.") == ""
    await until(hass, lambda: echo.sounding == "QA song 1", "the next song", seconds=5)
    await settled()
    assert echo.songs == ["Evening Tide", "QA song 1"]

    # It has played for a while by now: "previous" means the one before it, not its start.
    entry.runtime_data.talks.hush(ECHO)
    await hass.services.async_call("media_player", "media_seek", {"entity_id": room_id, "seek_position": 60}, blocking=True)
    await settled()
    assert await echo.ask("Vorheriges Lied") == ""
    await until(hass, lambda: echo.sounding == "Evening Tide", "the previous song", seconds=5)
    await settled()

    given = len(echo.songs)
    assert await echo.ask("Pause") == ""
    await settled()
    assert echo.sounding is None and len(echo.songs) == given, "the music came back after a pause"
    assert hass.states.get(room_id).state == "paused"

    assert await echo.ask("Spiel weiter") == ""
    await until(hass, lambda: echo.sounding == "Evening Tide", "the music going on", seconds=5)
    assert echo.dropped == [] and echo.broken_off == 0
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_next_song_after_a_pause(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """One goes on from a short pause with it. Hours later it was something else that was said, and misheard."""
    entry, echo, room_id = await with_echo(hass, bridge)
    await plays(hass, room_id)
    await settled()
    assert await echo.ask("Pause") == ""
    await until(hass, lambda: hass.states.get(room_id).state == "paused", "the pause", seconds=5)
    assert await echo.ask("Nächstes Lied") == ""
    await until(hass, lambda: echo.sounding == "QA song 1", "the next song", seconds=5)
    await settled()
    assert await echo.ask("Pause") == ""
    await settled()
    with patch.object(songsta_link, "LATELY_SECONDS", 0):
        for said in ("Nächstes Lied", "Vorheriges Lied", "Spiel das Lied nochmal"):
            assert await echo.ask(said) == "Gerade läuft nichts von Songsta."
        await settled()
        assert echo.sounding is None and echo.songs == ["Evening Tide", "QA song 1"]
        assert await echo.ask("Spiel weiter") == ""
        await until(hass, lambda: echo.sounding == "QA song 1", "the music going on", seconds=5)
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_a_stop_the_speaker_hears_itself_keeps_the_music_off(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """The Echo acts on a bare "stop" by itself and breaks the talk off, with Home Assistant still at it."""
    entry, echo, room_id = await with_echo(hass, bridge)
    await plays(hass, room_id)
    await settled()
    await echo.wake()
    await asyncio.sleep(0.5)
    echo.satellite("processing")
    device = er.async_get(hass).async_get(SATELLITE).device_id
    heard = asyncio.create_task(
        conversation.async_converse(hass, "Stopp.", None, Context(), language="de", device_id=device, satellite_id=SATELLITE)
    )
    await asyncio.sleep(0.005)
    heard.cancel()
    echo.satellite("idle")
    await settled()
    assert echo.sounding is None and echo.songs == ["Evening Tide"]
    assert not (await room(hass, bridge))["playing"]
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_louder_and_what_plays_by_voice(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """The music goes on by itself after both: neither decides what becomes of it."""
    entry, echo, room_id = await with_echo(hass, bridge)
    await plays(hass, room_id)
    await settled()
    level = hass.states.get(room_id).attributes["volume_level"]
    assert await echo.ask("mach die Musik etwas lauter") == ""
    await until(hass, lambda: echo.sounding == "Evening Tide", "the music going on", seconds=5)
    await until(hass, lambda: hass.states.get(room_id).attributes["volume_level"] > level + 0.09, "a louder room", seconds=5)
    await settled()
    assert await echo.ask("Was läuft gerade?") == "Das ist Evening Tide von QA Artist."
    await until(hass, lambda: echo.sounding == "Evening Tide", "the music going on", seconds=5)
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
@pytest.mark.parametrize("before", [True, False])
async def test_louder_without_music_is_left_to_whoever_else_has_it(hass: HomeAssistant, bridge: Bridge, before: bool) -> None:  # noqa: F811
    """In silence, "mach lauter" may mean the speaker one talks to. Another integration that turns it up answers then,
    whichever of the two registered its sentences first; while Songsta's music plays, it's the music that's meant."""
    for component in ("homeassistant", "intent", "conversation"):
        assert await async_setup_component(hass, component, {})
    asked: list[str] = []

    async def the_speaker_itself(user_input: Any, _result: Any) -> str | None:
        asked.append(user_input.text)
        sounds = any(state.state == "playing" for state in hass.states.async_all("media_player"))
        return None if sounds else "Okay, Lautstärke 5 von 10."

    def register() -> Any:
        sentence = "[bitte] [mach|mache] [bitte|mal] [etwas|noch] (lauter|leiser)"
        return get_agent_manager(hass).register_trigger([sentence], the_speaker_itself)

    unregister = register() if before else None
    entry, echo, room_id = await with_echo(hass, bridge)
    unregister = unregister or register()
    for said in ("Lauter", "Mach lauter", "Mach mal etwas leiser."):
        assert await echo.ask(said) == "Okay, Lautstärke 5 von 10."
    # Nobody else has this one.
    assert await echo.ask("Mach die Musik lauter") == "Gerade läuft nichts von Songsta."

    await plays(hass, room_id)
    await settled()
    level = hass.states.get(room_id).attributes["volume_level"]
    asked.clear()
    assert await echo.ask("Mach lauter") == ""
    assert asked == ["Mach lauter"]
    await until(hass, lambda: hass.states.get(room_id).attributes["volume_level"] > level + 0.09, "a louder room", seconds=5)
    await until(hass, lambda: echo.sounding == "Evening Tide", "the music going on", seconds=5)
    await settled()

    assert await echo.ask("Pause") == ""
    await settled()
    level = hass.states.get(room_id).attributes["volume_level"]
    assert await echo.ask("Mach leiser") == "Okay, Lautstärke 5 von 10."
    unregister()
    # (A second Songsta linked to this Home Assistant is nobody else.)
    second = SongstaVoice(hass, entry.runtime_data)
    second.async_update()
    assert await echo.ask("Mach leiser") == "Gerade läuft nichts von Songsta."
    second.async_unload()
    assert hass.states.get(room_id).attributes["volume_level"] == level
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_the_speaker_one_talks_to_is_meant(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """Two speakers are Songsta's and the Echo stands in no area: "spiel den Morgen-Mix" still plays on it, after its
    answer, and needn't ask for a room."""
    entry, echo, room_id = await with_echo(hass, bridge)
    fakes = await speakers(hass)
    await entry.runtime_data.async_hello()
    kitchen = await given(hass, bridge, entry, KITCHEN)
    assert await echo.ask("spiel den Morgen-Mix") == "Hier kommt Morgen-Mix."
    await until(hass, lambda: echo.sounding == "QA song 1", "the mix on the Echo", seconds=5)
    assert echo.dropped == [] and echo.broken_off == 0
    assert [c for c in fakes[KITCHEN].calls if c[0] == "play_media"] == []
    # Named, another room is meant, and said to be done: one doesn't hear it from here.
    assert await echo.ask("spiel die Lange Abende in der Küche") == "Lange Abende läuft in der Küche."
    await until(hass, lambda: hass.states.get(kitchen).state == "playing", "the kitchen playing", seconds=5)
    await settled()
    assert await echo.ask("nächstes Lied in der Küche") == "Okay."
    await until(hass, lambda: hass.states.get(kitchen).attributes.get("media_title") == "QA song 1", "the next song there", seconds=5)
    # The only music there is: meant from anywhere, and it ends with its last song.
    assert await echo.ask("nächstes Lied") == "Das war das letzte Lied."
    assert await echo.ask("nächstes Lied") == "Gerade läuft nichts von Songsta."
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_a_title_by_voice_without_an_area(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """Any song, said to be one: no area and no list of names needed."""
    entry, echo, _room_id = await with_echo(hass, bridge)
    assert await echo.ask("Spiel das Lied Evening Tide, bitte") == "Hier kommt Evening Tide."
    await until(hass, lambda: echo.sounding == "Evening Tide", "the song asked for", seconds=5)
    assert await echo.ask("spiel das Lied Gibt Es Nicht") == "Das finde ich in Songsta nicht."
    await until(hass, lambda: echo.sounding == "Evening Tide", "the music going on", seconds=5)
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_some_music_by_voice(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """With nothing to go on with, "mach Musik an" is the mix of the moment; paused music goes on instead."""
    entry, echo, room_id = await with_echo(hass, bridge)
    assert await echo.ask("Mach Musik an") == "Hier kommt Samstag Abend."
    await until(hass, lambda: echo.sounding == "QA song 1", "the mix", seconds=5)
    await settled()
    assert await echo.ask("Musik aus") == ""
    await settled()
    assert echo.sounding is None
    assert await echo.ask("Mach die Musik wieder an") == ""
    await until(hass, lambda: echo.sounding == "QA song 1", "the same song again", seconds=5)
    assert echo.songs == ["QA song 1", "QA song 1"]
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_the_same_song_again_by_voice(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """"Spiel das Lied nochmal" names no title, though it would fit as one."""
    entry, echo, room_id = await with_echo(hass, bridge)
    await plays(hass, room_id)
    await settled()
    with patch.object(type(entry.runtime_data.api), "search", side_effect=AssertionError("looked up as a title")):
        assert await echo.ask("Spiel das Lied nochmal") == ""
        await until(hass, lambda: echo.songs == ["Evening Tide", "Evening Tide"], "the song from its start", seconds=5)
        await settled()
        assert await echo.ask("next song", language="en") == ""
        await until(hass, lambda: echo.sounding == "QA song 1", "the next song", seconds=5)
    assert hass.states.get(room_id).attributes["queue_position"] == 2
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_a_title_that_holds_the_name_of_a_list(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """Said to be a song, it's the song, not the playlist "Tide"."""
    entry, echo, room_id = await with_echo(hass, bridge)
    songsta = entry.runtime_data
    await until(hass, lambda: songsta.lists.get("playlists"), "Songsta's lists")
    songsta.lists["playlists"].append({"id": "pl-tide", "name": "Tide", "songs": 3})
    with patch.object(type(songsta.api), "play", autospec=True, side_effect=type(songsta.api).play) as asked:
        assert await echo.ask("spiel das Lied Evening Tide") == "Hier kommt Evening Tide."
    assert asked.call_args.args[2] == {"type": "song", "id": f"jf:{'3' * 32}"}
    await until(hass, lambda: echo.sounding == "Evening Tide", "the song asked for", seconds=5)
    assert await echo.ask("spiel das Lied Evening Tide in der Garage") == "Das finde ich in Songsta nicht."
    ar.async_get(hass).async_create("Garage")
    assert await echo.ask("spiel das Lied Evening Tide in der Garage") == "Dort hat Songsta keinen Lautsprecher."
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_a_stop_means_only_what_one_hears_there(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """"Stopp" ends the Echo's own long answer: the music in the kitchen plays on. "Pause" means music."""
    entry, echo, _room_id = await with_echo(hass, bridge)
    fakes = await speakers(hass)
    await entry.runtime_data.async_hello()
    kitchen = await given(hass, bridge, entry, KITCHEN)
    await plays(hass, kitchen)
    assert await echo.ask("Stopp") == ""
    await settled(0.5)
    assert hass.states.get(kitchen).state == "playing" and ("pause",) not in fakes[KITCHEN].calls
    assert await echo.ask("Pause") == "Okay."
    await until(hass, lambda: hass.states.get(kitchen).state == "paused", "the kitchen paused", seconds=5)
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_a_radio_in_the_room_is_steered_by_home_assistant(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """Songsta's sentences don't take from Home Assistant what it did before: what plays in the room isn't Songsta's."""
    entry, echo, _room_id = await with_echo(hass, bridge)
    fakes = await speakers(hass)
    kitchen = ar.async_get(hass).async_get_area_by_name("Küche").id
    dr.async_get(hass).async_update_device(er.async_get(hass).async_get(ECHO).device_id, area_id=kitchen)
    await hass.services.async_call(
        "media_player",
        "play_media",
        {"entity_id": KITCHEN, "media_content_id": "http://radio.local/live", "media_content_type": "music"},
        blocking=True,
    )
    # (An automation that has the same words doesn't keep it from that.)
    get_agent_manager(hass).register_trigger(["(lauter|musik weiter)"], AsyncMock(return_value=None))
    level = fakes[KITCHEN].volume_level
    assert await echo.ask("Lauter") == "Okay."
    assert fakes[KITCHEN].calls[-1][0] == "volume" and fakes[KITCHEN].volume_level > level
    assert await echo.ask("Pause") == "Okay."
    assert fakes[KITCHEN].calls[-1] == ("pause",)
    assert await echo.ask("Musik weiter") == "Okay."
    assert fakes[KITCHEN].calls[-1] == ("play",)
    assert await echo.ask("nächstes Lied") == "Gerade läuft nichts von Songsta."
    assert await hass.config_entries.async_unload(entry.entry_id)


# ---------------------------------------------------------------------- other firmware, other people


@pytest.mark.enable_socket
@pytest.mark.parametrize("by_itself", [True, False])
async def test_a_speaker_that_holds_its_music_during_a_talk(hass: HomeAssistant, bridge: Bridge, by_itself: bool) -> None:  # noqa: F811
    """The song goes on where it's held, by the speaker itself or on Songsta's word, and isn't begun anew."""
    entry, echo, room_id = await with_echo(hass, bridge, FakeMuse())
    await plays(hass, room_id)
    await settled()
    seen = await states_of(hass, room_id)
    assert await echo.ask("was läuft gerade") == "Das ist Evening Tide von QA Artist."
    if by_itself:
        await asyncio.sleep(0.1)
        echo.go_on()
    await until(hass, lambda: echo.sounding == "Evening Tide", "the music going on", seconds=5)
    await settled(1)
    now = await room(hass, bridge)
    assert now["playing"] and now["state"] == "playing" and hass.states.get(room_id).state == "playing"
    assert echo.songs == ["Evening Tide"] and echo.calls.count(("play",)) == (0 if by_itself else 1)
    assert "paused" not in seen and "idle" not in seen, seen
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_a_speaker_that_only_turns_its_music_down_takes_a_song_at_once(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    entry, echo, room_id = await with_echo(hass, bridge, FakeMuse(holds=False))
    await plays(hass, room_id)
    await settled()
    await echo.wake()
    await press(hass, "media_next_track", room_id)
    await until(hass, lambda: "QA song 1" in echo.songs, "the next song while somebody talks", seconds=3)
    assert echo.dropped == []
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_a_talk_right_after_the_song_began(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """Interrupted before Songsta heard that it plays: it still goes on."""
    entry, echo, room_id = await with_echo(hass, bridge)
    await hass.services.async_call("songsta", "play", {"entity_id": room_id, "what": "Lange Abende"}, blocking=True)
    await until(hass, lambda: echo.sounding, "the song begun", seconds=5)
    await echo.ask("wie spät ist es")
    await until(hass, lambda: echo.sounding == "Evening Tide", "the music going on", seconds=5)
    await settled(1)
    assert (await room(hass, bridge))["playing"] and echo.dropped == []
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_somebody_elses_word_keeps_the_music_off(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """An automation stops the speaker during a talk, or puts a radio on: Songsta's music doesn't come back over it."""
    entry, echo, room_id = await with_echo(hass, bridge)
    await plays(hass, room_id)
    await settled()
    await echo.wake()
    await asyncio.sleep(0.5)
    await hass.services.async_call("media_player", "media_stop", {"entity_id": [ECHO]}, blocking=True)
    echo.satellite("idle")
    await settled()
    assert echo.sounding is None and echo.songs == ["Evening Tide"]

    await press(hass, "media_play", room_id)
    await until(hass, lambda: echo.sounding == "Evening Tide", "the music on demand", seconds=5)
    await settled()
    await echo.wake()
    await asyncio.sleep(2.2)
    await hass.services.async_call(
        "media_player",
        "play_media",
        {"entity_id": ECHO, "media_content_id": "http://radio.local/live", "media_content_type": "music"},
        blocking=True,
    )
    assert echo.sounding == "http://radio.local/live"
    await until(hass, lambda: hass.states.get(room_id).state == "idle", "Songsta's room given up", seconds=8)
    assert echo.sounding == "http://radio.local/live", "the radio was stopped"
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_a_button_pressed_during_a_talk_plays_once(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """The apps show the music as paused while somebody talks: "play" pressed there, it begins once, after the talk."""
    entry, echo, room_id = await with_echo(hass, bridge)
    await plays(hass, room_id)
    await settled()
    await echo.wake()
    await asyncio.sleep(0.6)
    await press(hass, "media_play", room_id)
    await asyncio.sleep(0.4)
    assert echo.broken_off == 0 and echo.sounding is None
    echo.satellite("idle")
    await until(hass, lambda: echo.sounding == "Evening Tide", "the music after the talk", seconds=5)
    await settled()
    assert echo.songs == ["Evening Tide", "Evening Tide"] and echo.dropped == []
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_unlinked_while_a_song_waits(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    entry, echo, room_id = await with_echo(hass, bridge)
    await plays(hass, room_id)
    await settled()
    await echo.wake()
    await asyncio.sleep(0.4)
    await press(hass, "media_next_track", room_id)
    await asyncio.sleep(0.2)
    assert await hass.config_entries.async_unload(entry.entry_id)
    echo.satellite("idle")
    await settled(1)
    assert echo.songs == ["Evening Tide"] and echo.sounding is None


@pytest.mark.enable_socket
async def test_one_speaker_holds_up_no_other(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """The kitchen's speaker takes ages for its song: the Echo gets its own meanwhile."""
    entry, echo, room_id = await with_echo(hass, bridge)
    fakes = await speakers(hass)
    await entry.runtime_data.async_hello()
    kitchen = await given(hass, bridge, entry, KITCHEN)
    asleep = asyncio.Event()

    async def slow(*_args: Any, **_kwargs: Any) -> None:
        await asleep.wait()

    with patch.object(fakes[KITCHEN], "async_play_media", slow):
        await hass.services.async_call("songsta", "play", {"entity_id": kitchen, "what": "Lange Abende"}, blocking=True)
        await asyncio.sleep(0.3)
        await hass.services.async_call("songsta", "play", {"entity_id": room_id, "what": "Lange Abende"}, blocking=True)
        for _ in range(60):
            if echo.sounding:
                break
            await asyncio.sleep(0.05)
        assert echo.sounding == "Evening Tide"
        asleep.set()
        await hass.async_block_till_done()
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_the_next_song_follows_without_waiting(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """That a song is over is said almost at once: the silence between two songs is only as long as it has to be."""
    entry, echo, room_id = await with_echo(hass, bridge)
    await plays(hass, room_id)
    await hass.services.async_call("media_player", "media_seek", {"entity_id": room_id, "seek_position": 175}, blocking=True)
    await until(hass, lambda: len(echo.songs) == 2 and echo.sounding, "the song near its end", seconds=5)
    await settled()
    seen = await states_of(hass, room_id)
    with patch.object(songsta_link, "async_call_later", side_effect=songsta_link.async_call_later) as later:
        echo.silent()
        assert [call.args[1] for call in later.call_args_list if call.args[2] == entry.runtime_data._flush_soon] == [
            songsta_link.OVER_SECONDS
        ]
    await until(hass, lambda: echo.sounding == "QA song 1", "the next song", seconds=5)
    await settled()
    assert "paused" not in seen and "idle" not in seen, seen
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_paused_and_told_to_go_on_before_the_speaker_got_the_song(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """What it holds is an older song: going on means the one it never got."""
    entry, echo, room_id = await with_echo(hass, bridge, FakeMuse())
    await plays(hass, room_id)
    await settled()
    await press(hass, "media_pause", room_id)
    await until(hass, lambda: echo.held == "Evening Tide", "the song held", seconds=5)
    await echo.wake()
    word = {"entity": ECHO, "url": f"{bridge.url}/v1/ha/stream/{'t' * 32}", "title": "A newer song", "positionMs": 0}
    entry.runtime_data._hand_over([{"n": 10**15, "type": "play", **word}])
    await asyncio.sleep(0.1)
    entry.runtime_data._hand_over([{"n": 10**15 + i, "type": kind, "entity": ECHO} for i, kind in ((1, "pause"), (2, "resume"))])
    await asyncio.sleep(0.3)
    assert echo.songs == ["Evening Tide"] and echo.sounding is None
    echo.satellite("idle")
    await until(hass, lambda: echo.sounding == "A newer song", "the newer song", seconds=5)
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_songstas_player_goes_where_its_speaker_is_put(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """An Echo given an area later: Home Assistant's own voice ("spiel Paper Boats") looks for a player there."""
    entry, _echo, room_id = await with_echo(hass, bridge)
    areas, devices, entities = ar.async_get(hass), dr.async_get(hass), er.async_get(hass)
    songsta = entry.runtime_data
    assert songsta.area_id_of(room_id) is None
    kitchen, bath = areas.async_create("Küche").id, areas.async_create("Bad").id
    devices.async_update_device(entities.async_get(ECHO).device_id, area_id=kitchen)
    await songsta.async_hello()
    assert songsta.area_id_of(room_id) == kitchen
    # Put elsewhere by hand, it stays there.
    devices.async_update_device(entities.async_get(room_id).device_id, area_id=bath)
    await songsta.async_hello()
    assert songsta.area_id_of(room_id) == bath
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_music_that_never_went_on_isnt_shown_as_playing(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    entry, _echo, _room_id = await with_echo(hass, bridge)
    talks = entry.runtime_data.talks
    talk = talks._talks[ECHO]
    talk.cut, talk.calm_at = True, time.monotonic() - 1
    assert talks.interrupted(ECHO)
    talk.calm_at = time.monotonic() - GOING_SECONDS
    assert not talks.interrupted(ECHO)
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_a_new_list_by_voice_is_as_loud_as_the_music_was(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """The start volume is for a silent room. This one is only silent while somebody asks for something else."""
    entry, echo, room_id = await with_echo(hass, bridge)
    await plays(hass, room_id)
    assert [c for c in echo.calls if c[0] == "volume"] == [("volume", 0.2)]
    await hass.services.async_call("media_player", "volume_set", {"entity_id": room_id, "volume_level": 0.9}, blocking=True)
    await settled()
    assert await echo.ask("spiel den Morgen-Mix") == "Hier kommt Morgen-Mix."
    await until(hass, lambda: echo.sounding == "QA song 1", "the mix", seconds=5)
    assert [c for c in echo.calls if c[0] == "volume"] == [("volume", 0.2), ("volume", 0.45)]
    # Silent for good, the next start is as quiet as it was set up.
    assert await echo.ask("Musik aus") == ""
    await settled()
    await plays(hass, room_id)
    assert echo.calls[-2] == ("volume", 0.2)
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_a_volume_still_being_turned(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """A slider says many volumes: the speaker isn't taken through all of them, and the next song needn't wait."""
    entry, echo, _room_id = await with_echo(hass, bridge)
    levels = [round(0.1 + n / 100, 2) for n in range(20)]
    entry.runtime_data._hand_over([{"n": 10**15 + n, "type": "volume", "entity": ECHO, "level": v} for n, v in enumerate(levels)])
    await until(hass, lambda: echo.calls, "the volume", seconds=3)
    await asyncio.sleep(0.2)
    assert echo.calls == [("volume", levels[-1])]
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_a_song_dropped_without_a_word_is_given_again(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """The end of the Echo's own words, which its player doesn't show: what comes then is lost."""
    entry, echo, room_id = await with_echo(hass, bridge)
    with patch.object(songsta_link, "BEGIN_SECONDS", 0.5):
        echo.busy = True
        await hass.services.async_call("songsta", "play", {"entity_id": room_id, "what": "Lange Abende"}, blocking=True)
        await until(hass, lambda: echo.dropped == ["Evening Tide"], "the song dropped", seconds=3)
        echo.busy = False
        await until(hass, lambda: echo.sounding == "Evening Tide", "the song given again", seconds=3)
        await settled(1)
        assert echo.songs == ["Evening Tide", "Evening Tide"] and hass.states.get(room_id).state == "playing"

        # It never takes it: not tried for ever, and not once the music was stopped.
        await press(hass, "media_pause", room_id)
        await until(hass, lambda: echo.sounding is None, "the speaker silent", seconds=5)
        echo.busy, echo.calls = True, []
        await press(hass, "media_play", room_id)
        await settled(2.5)
        assert len(echo.songs) == songsta_link.TRIES
        echo.calls = []
        await press(hass, "media_next_track", room_id)
        await until(hass, lambda: len(echo.songs) == 1, "the next song", seconds=3)
        await press(hass, "media_pause", room_id)
        await settled(1)
        assert len(echo.songs) == 1
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_the_wake_word_again_right_after_a_talk(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """The end of a talk is noticed a moment later. Just then the next wake word has ended the music, and the satellite
    hasn't said yet that it listens."""
    entry, echo, room_id = await with_echo(hass, bridge)
    await plays(hass, room_id)
    await settled()
    echo.satellite("listening")
    await asyncio.sleep(0.1)
    echo.satellite("idle")
    await asyncio.sleep(CALM_SECONDS - 0.1)
    echo.silent()
    await asyncio.sleep(0.2)
    echo.satellite("listening")
    await asyncio.sleep(0.2)
    assert hass.states.get(room_id).state == "playing"
    echo.satellite("idle")
    await until(hass, lambda: echo.sounding == "Evening Tide", "the music going on", seconds=5)
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_a_moment_of_silence_is_no_pause(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """What follows Songsta's player (a light that comes on with a pause) doesn't see one at every wake word."""
    entry, echo, room_id = await with_echo(hass, bridge)
    await plays(hass, room_id)
    await settled()
    seen = await states_of(hass, room_id)
    # The service hears of the silence before the satellite says that it listens.
    echo.silent()
    await asyncio.sleep(0.3)
    echo.satellite("listening")
    await asyncio.sleep(0.2)
    echo.satellite("idle")
    await until(hass, lambda: echo.sounding == "Evening Tide", "the music going on", seconds=5)
    await settled()
    assert seen and set(seen) <= {"playing", "buffering"}, seen
    # Nor does it from news of the service that a newer word has overtaken.
    entry.runtime_data.rooms[ECHO]["playing"] = False
    entry.runtime_data._notify()
    assert hass.states.get(room_id).state == "playing"
    # Silent for good, by its own button: that's one, and soon.
    echo.silent()
    await until(hass, lambda: hass.states.get(room_id).state == "paused", "the pause", seconds=2)
    assert await hass.config_entries.async_unload(entry.entry_id)
