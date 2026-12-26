"""Speakers as they behave at home: a radio was on, they take a moment, they're taken back while they play.

A real Home Assistant and the real sync service (bridge.mjs), stand-in speakers.
"""

from __future__ import annotations

import asyncio
from typing import Any

import pytest

from homeassistant.components.media_player import MediaPlayerEntityFeature, MediaPlayerState
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.setup import async_setup_component

from test_songsta import BEDROOM, KITCHEN, Bridge, FakeSpeaker, bridge, fake_flow, link, speakers, until  # noqa: F401

RADIO = "http://radio.example/stream.mp3"


async def linked(hass: HomeAssistant, bridge: Bridge) -> tuple[Any, FakeSpeaker, str]:  # noqa: F811
    """Linked, with the kitchen given to Songsta: the entry, the speaker and Songsta's player for it."""
    for component in ("homeassistant", "intent", "conversation", "media_player"):
        assert await async_setup_component(hass, component, {})
    fakes = await speakers(hass)
    entry = await link(hass, bridge)
    registry = er.async_get(hass)
    await hass.async_add_executor_job(bridge.say, f"release {KITCHEN}")
    room_id = await until(
        hass, lambda: registry.async_get_entity_id("media_player", "songsta", f"{entry.entry_id}-{KITCHEN}"), "the Songsta player"
    )
    return entry, fakes[KITCHEN], room_id


async def room_of(hass: HomeAssistant, bridge: Bridge) -> dict[str, Any] | None:  # noqa: F811
    status = await hass.async_add_executor_job(bridge.say, "status")
    return next((p for p in status["players"] if p["entity"] == KITCHEN), None)


def takes_a_moment(speaker: FakeSpeaker, seconds: float) -> None:
    """Like a Chromecast: the new song plays only a moment after it was asked for."""
    at_once = speaker.async_play_media

    async def later(media_type: str, media_id: str, **kwargs: Any) -> None:
        await asyncio.sleep(seconds)
        await at_once(media_type, media_id, **kwargs)

    speaker.async_play_media = later


def songs(speaker: FakeSpeaker) -> list[str]:
    """The songs it was given, in order."""
    return [c[3]["title"] for c in speaker.calls if c[0] == "play_media"]


@pytest.mark.enable_socket
async def test_songsta_takes_over_from_a_radio(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """The radio's last words (its volume turned to Songsta's start volume) aren't taken for Songsta's song."""
    entry, speaker, room_id = await linked(hass, bridge)
    speaker._attr_state = MediaPlayerState.PLAYING
    speaker._attr_media_content_id = RADIO
    speaker._attr_media_position = 4000
    speaker.async_write_ha_state()
    await asyncio.sleep(0.5)
    takes_a_moment(speaker, 1.0)

    await hass.services.async_call("songsta", "play", {"entity_id": room_id, "what": "Lange Abende"}, blocking=True)
    await until(hass, lambda: speaker._attr_media_content_id != RADIO, "the song on the speaker")
    await asyncio.sleep(1)
    await hass.async_block_till_done()
    kitchen = await room_of(hass, bridge)
    assert kitchen["playing"] and not kitchen["foreign"], "Songsta thinks the radio still plays"
    assert hass.states.get(room_id).state == "playing"
    assert songs(speaker) == ["Evening Tide"], "a stale position of the radio moved the queue on"

    # A radio started from Home Assistant now does take the speaker from Songsta.
    speaker._attr_media_content_id = RADIO
    speaker.async_write_ha_state()
    await until(hass, lambda: hass.states.get(room_id).state == "idle", "the room given up to the radio")
    assert ("stop",) not in speaker.calls
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_the_next_song_isnt_mistaken_for_something_else(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """"Next" right after the volume: what the speaker still says of the song before doesn't end the room."""
    entry, speaker, room_id = await linked(hass, bridge)
    await hass.services.async_call("songsta", "play", {"entity_id": room_id, "what": "Lange Abende"}, blocking=True)
    await until(hass, lambda: hass.states.get(room_id).state == "playing", "the room playing")
    takes_a_moment(speaker, 1.0)
    await hass.services.async_call("media_player", "volume_set", {"entity_id": KITCHEN, "volume_level": 0.31}, blocking=True)
    await hass.services.async_call("media_player", "media_next_track", {"entity_id": room_id}, blocking=True)
    await until(hass, lambda: len(songs(speaker)) == 2, "the next song on the speaker")
    await asyncio.sleep(1)
    await hass.async_block_till_done()
    kitchen = await room_of(hass, bridge)
    assert kitchen["playing"] and not kitchen["foreign"] and kitchen["track"]["title"] == "QA song 1"
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_a_speaker_taken_back_stops(hass: HomeAssistant, bridge: Bridge, caplog: pytest.LogCaptureFixture) -> None:  # noqa: F811
    """Taken back in Songsta while it plays: the speaker stops, its Songsta player goes, and the line stays up."""
    entry, speaker, room_id = await linked(hass, bridge)
    registry, devices = er.async_get(hass), dr.async_get(hass)
    device_id = registry.async_get(room_id).device_id
    await hass.services.async_call("songsta", "play", {"entity_id": room_id, "what": "Lange Abende"}, blocking=True)
    await until(hass, lambda: hass.states.get(room_id).state == "playing", "the room playing")

    await hass.async_add_executor_job(bridge.say, f"withdraw {KITCHEN}")
    await until(hass, lambda: speaker.calls[-2:] == [("stop",), ("volume", 0.3)], "the speaker stopped, as loud as it was before")
    await until(hass, lambda: registry.async_get(room_id) is None and devices.async_get(device_id) is None, "the Songsta player gone")

    # Given again: it's back without a restart.
    await hass.async_add_executor_job(bridge.say, f"release {KITCHEN}")
    await until(hass, lambda: (s := hass.states.get(room_id)) and s.state != "unavailable", "the Songsta player back")
    assert "Error doing job" not in caplog.text and "Task exception" not in caplog.text
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_paused_before_the_receiver_is_up(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """A receiver that was off takes a while to come up. Paused meanwhile, the song doesn't begin; played after all, it does."""
    for component in ("homeassistant", "intent", "conversation", "media_player"):
        assert await async_setup_component(hass, component, {})
    denon = (await speakers(hass))[BEDROOM]
    entry = await link(hass, bridge)
    await hass.async_add_executor_job(bridge.say, f"release {BEDROOM}")
    room_id = await until(
        hass,
        lambda: er.async_get(hass).async_get_entity_id("media_player", "songsta", f"{entry.entry_id}-{BEDROOM}"),
        "the Songsta player",
    )

    async def comes_up() -> None:
        denon.calls.append(("turn_on",))

    denon.async_turn_on = comes_up
    await hass.services.async_call("songsta", "play", {"entity_id": room_id, "what": "Lange Abende"}, blocking=True)
    await until(hass, lambda: ("turn_on",) in denon.calls, "the receiver switched on")
    await hass.services.async_call("media_player", "media_pause", {"entity_id": room_id}, blocking=True)
    await asyncio.sleep(0.2)
    denon._attr_state = MediaPlayerState.IDLE
    denon.async_write_ha_state()
    await asyncio.sleep(1.5)
    assert songs(denon) == [] and hass.states.get(room_id).state == "paused"
    await hass.services.async_call("media_player", "media_play", {"entity_id": room_id}, blocking=True)
    await until(hass, lambda: hass.states.get(room_id).state == "playing", "the room playing")
    assert songs(denon) == ["Evening Tide"]
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_disconnecting_stops_songstas_music_only(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """"Disconnect" in Songsta: its song stops on the speaker, whatever else plays there doesn't."""
    _entry, speaker, room_id = await linked(hass, bridge)
    await hass.services.async_call("songsta", "play", {"entity_id": room_id, "what": "Lange Abende"}, blocking=True)
    await until(hass, lambda: hass.states.get(room_id).state == "playing", "the room playing")
    await hass.async_add_executor_job(bridge.say, "unlink")
    await until(hass, lambda: speaker.calls[-1] == ("stop",), "the speaker stopped")


@pytest.mark.enable_socket
async def test_disconnecting_leaves_a_radio_alone(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    _entry, speaker, room_id = await linked(hass, bridge)
    await hass.services.async_call("songsta", "play", {"entity_id": room_id, "what": "Lange Abende"}, blocking=True)
    await until(hass, lambda: hass.states.get(room_id).state == "playing", "the room playing")
    speaker._attr_media_content_id = RADIO
    speaker.async_write_ha_state()
    await until(hass, lambda: hass.states.get(room_id).state == "idle", "the room given up to the radio")
    await hass.async_add_executor_job(bridge.say, "unlink")
    await until(
        hass,
        lambda: any(f["context"]["source"] == "reauth" for f in hass.config_entries.flow.async_progress_by_handler("songsta")),
        "a new code asked for",
    )
    await asyncio.sleep(0.5)
    assert ("stop",) not in speaker.calls and speaker.state == MediaPlayerState.PLAYING


def names_songs_itself(speaker: FakeSpeaker, names: list[str | None]) -> None:
    """Like a HEOS receiver: it never shows Songsta's address, and the new song's own name comes after the state."""
    at_once = speaker.async_play_media

    async def own_name(media_type: str, media_id: str, **kwargs: Any) -> None:
        before = speaker._attr_media_content_id
        await at_once(media_type, media_id, **kwargs)
        speaker._attr_media_content_id = before
        speaker.async_write_ha_state()

        async def named() -> None:
            await asyncio.sleep(0.6)
            speaker._attr_media_content_id = names.pop(0)
            speaker.async_write_ha_state()

        speaker.hass.async_create_task(named())

    speaker.async_play_media = own_name


@pytest.mark.enable_socket
@pytest.mark.parametrize("names", [["1", "2"], ["Url Stream", "Url Stream"], [None, None]])
async def test_a_speaker_with_names_of_its_own(hass: HomeAssistant, bridge: Bridge, names: list[str | None]) -> None:  # noqa: F811
    """Songs it numbers itself, one name for every address, or none at all: each is Songsta's song."""
    entry, speaker, room_id = await linked(hass, bridge)
    names_songs_itself(speaker, list(names))
    await hass.services.async_call("songsta", "play", {"entity_id": room_id, "what": "Lange Abende"}, blocking=True)
    await until(hass, lambda: hass.states.get(room_id).state == "playing", "the first song playing")
    await asyncio.sleep(1.2)
    await hass.services.async_call("media_player", "media_next_track", {"entity_id": room_id}, blocking=True)
    await until(hass, lambda: len(songs(speaker)) == 2, "the next song on the speaker")
    await asyncio.sleep(1.5)
    await hass.async_block_till_done()
    kitchen = await room_of(hass, bridge)
    assert kitchen["playing"] and not kitchen["foreign"] and kitchen["track"]["title"] == "QA song 1"
    assert hass.states.get(room_id).state == "playing"
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_a_speaker_that_refuses_a_song(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """Its error reaches Songsta, the room doesn't count as playing, and the radio it plays stays the radio's."""
    entry, speaker, room_id = await linked(hass, bridge)
    speaker._attr_state = MediaPlayerState.PLAYING
    speaker._attr_media_content_id = RADIO
    speaker.async_write_ha_state()

    async def refuse(media_type: str, media_id: str, **kwargs: Any) -> None:
        raise HomeAssistantError("The receiver doesn't answer")

    speaker.async_play_media = refuse
    await hass.services.async_call("songsta", "play", {"entity_id": room_id, "what": "Lange Abende"}, blocking=True)
    for _ in range(60):
        if not (kitchen := await room_of(hass, bridge))["playing"]:
            break
        await asyncio.sleep(0.1)
    assert not kitchen["playing"] and kitchen["error"] == "The receiver doesn't answer"
    assert ("stop",) not in speaker.calls
    assert entry.runtime_data._whose(hass.states.get(KITCHEN)) == "other"
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_one_players_trouble_doesnt_end_the_line(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """Something in Home Assistant fails on a change: the next changes still come."""
    entry, _speaker, room_id = await linked(hass, bridge)

    def fails() -> None:
        raise RuntimeError("made up")

    entry.runtime_data.async_add_listener(fails)
    await hass.services.async_call("songsta", "play", {"entity_id": room_id, "what": "Lange Abende"}, blocking=True)
    await until(hass, lambda: hass.states.get(room_id).state == "playing", "the room playing")
    await hass.services.async_call("media_player", "media_next_track", {"entity_id": room_id}, blocking=True)
    await until(hass, lambda: hass.states.get(room_id).attributes.get("media_title") == "QA song 1", "the next song")
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_a_speaker_that_cant_pause(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """A receiver that can only stop: "pause" ends the music there, and "play" gives it the song again."""
    entry, speaker, room_id = await linked(hass, bridge)
    await hass.services.async_call("songsta", "play", {"entity_id": room_id, "what": "Lange Abende"}, blocking=True)
    await until(hass, lambda: hass.states.get(room_id).state == "playing", "the room playing")
    speaker._attr_supported_features = speaker.supported_features & ~MediaPlayerEntityFeature.PAUSE
    speaker.async_write_ha_state()
    await hass.services.async_call("media_player", "media_pause", {"entity_id": room_id}, blocking=True)
    await until(hass, lambda: speaker._attr_state == MediaPlayerState.IDLE, "the music ended on the speaker")
    await until(hass, lambda: hass.states.get(room_id).state == "paused", "the room held")
    await hass.services.async_call("media_player", "media_play", {"entity_id": room_id}, blocking=True)
    await until(hass, lambda: songs(speaker) == ["Evening Tide"] * 2, "the same song again")
    await until(hass, lambda: hass.states.get(room_id).state == "playing", "the room playing again")
    assert await hass.config_entries.async_unload(entry.entry_id)
