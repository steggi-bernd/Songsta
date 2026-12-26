"""The line between Home Assistant and the service: what gets lost on it, what needn't be said again, and what somebody
decides while something is still under way. A real Home Assistant; the service is a pretended one here.
"""

from __future__ import annotations

import asyncio
from datetime import timedelta
import json
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock

import pytest

from custom_components.songsta.api import SongstaApi, SongstaError
from custom_components.songsta.link import SongstaLink
from custom_components.songsta.media_player import SongstaRoom
from custom_components.songsta.voice import SongstaVoice

from homeassistant.components.media_player import MediaPlayerEntityFeature
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry, async_fire_time_changed

SPEAKER = "media_player.qa_speaker"
CAN = int(
    MediaPlayerEntityFeature.PLAY_MEDIA
    | MediaPlayerEntityFeature.PAUSE
    | MediaPlayerEntityFeature.PLAY
    | MediaPlayerEntityFeature.STOP
    | MediaPlayerEntityFeature.TURN_ON
    | MediaPlayerEntityFeature.VOLUME_SET
)
GONE = SongstaError("No answer from Songsta: Cannot connect to host 192.168.1.50:8196 ssl:default [Connect call failed]")


def says(hass: HomeAssistant, state: str, **attributes: Any) -> None:
    """What the speaker does; the song is Songsta's."""
    hass.states.async_set(SPEAKER, state, {"supported_features": CAN, "media_content_id": "qa", **attributes})


def linked(hass: HomeAssistant, **room: Any) -> tuple[SongstaLink, AsyncMock]:
    """A link whose only room plays, and the service it talks to."""
    api = AsyncMock()
    api.command.return_value = {"result": "done"}
    link = SongstaLink(hass, MockConfigEntry(domain="songsta"), api, "http://server.local:8196")
    link.connected, link._adopting = True, False
    link._ours[SPEAKER] = {"sent": 0.0, "content": "qa"}
    link._take_rooms([{"entity": SPEAKER, "playing": True, "track": {"id": "jf:qa"}, "title": "QA", **room}])
    says(hass, "playing")
    link._watch(frozenset([SPEAKER]))
    return link, api


async def later(hass: HomeAssistant, seconds: float) -> None:
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=seconds))
    await hass.async_block_till_done(wait_background_tasks=True)


def said(api: AsyncMock) -> list[str]:
    """What was said about the speaker, each time."""
    return [report["state"] for call in api.states.await_args_list for report in call.args[0]]


# ---------------------------------------------------------------------- what gets lost


async def test_what_a_speaker_did_is_said_again_when_it_didnt_arrive(hass: HomeAssistant) -> None:
    link, api = linked(hass)
    says(hass, "paused")
    await later(hass, 5)
    api.states.reset_mock()
    # Somebody plays on at the speaker, and just this word is lost.
    api.states.side_effect = GONE
    says(hass, "playing")
    await later(hass, 0.5)
    assert said(api) == ["playing"]
    api.states.side_effect = None
    await later(hass, 5)
    assert said(api) == ["playing", "playing"]
    await later(hass, 60)
    assert len(said(api)) == 2, "it's known now"

    # What it does meanwhile counts, not what was lost.
    api.states.side_effect = GONE
    says(hass, "playing", volume_level=0.2)
    await later(hass, 0.5)
    api.states.side_effect = None
    says(hass, "off")
    await later(hass, 5)
    assert said(api)[2:] == ["playing", "off"]
    link.async_stop()


async def test_news_about_a_speaker_never_overtake_each_other(hass: HomeAssistant) -> None:
    """The look at all of them every few minutes, and a song that ends just then."""
    link, api = linked(hass)
    api.hello.return_value = {"players": [{"entity": SPEAKER, "on": True}]}
    on_their_way: list[str] = []
    together: list[list[str]] = []

    async def states(reports: list[dict[str, Any]]) -> None:
        on_their_way.append(reports[0]["state"])
        together.append(list(on_their_way))
        await asyncio.sleep(0.02)
        on_their_way.pop()

    api.states.side_effect = states
    link._ready = True
    look = asyncio.create_task(link._safe_hello())
    while not on_their_way:
        await asyncio.sleep(0)
    says(hass, "idle")
    await later(hass, 0.5)
    await look
    assert together == [["playing"], ["idle"]]
    link.async_stop()


async def test_after_a_gap_in_the_line_the_players_are_back_at_once(hass: HomeAssistant) -> None:
    """Unavailable only as long as the service isn't there, not until something changes in its rooms."""
    link, api = linked(hass)
    api.events.return_value = {"revision": "qa:7", "rooms": [{"entity": SPEAKER, "playing": False}]}
    await link._next_rooms()
    api.events.side_effect = GONE
    with pytest.raises(SongstaError):
        await link._next_rooms()
    link._set_connected(False)
    api.events.side_effect = None
    await link._next_rooms()
    assert link.connected
    await link._next_rooms()
    asked = [(call.args[0], call.args[1] > 0) for call in api.events.await_args_list]
    assert asked == [(None, True), ("qa:7", True), ("qa:7", False), ("qa:7", True)]
    link.async_stop()


@pytest.mark.enable_socket
async def test_a_word_sent_as_the_service_hangs_up_is_sent_again(hass: HomeAssistant) -> None:
    """A service that closes quiet connections after five seconds: "next" on its way just then isn't lost, or done twice."""
    asked: list[tuple[str, dict[str, Any]]] = []
    hangs_up = 1

    async def serve(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        nonlocal hangs_up
        used = False
        try:
            while head := (await reader.readuntil(b"\r\n\r\n")).decode():
                length = next(int(h.split(":")[1]) for h in head.split("\r\n") if h.lower().startswith("content-length:"))
                asked.append((head.split(" ")[1], json.loads(await reader.readexactly(length))))
                if used and hangs_up:
                    hangs_up -= 1
                    break
                used = True
                writer.write(b'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 17\r\n\r\n{"result":"done"}')
        except asyncio.IncompleteReadError:
            pass
        writer.close()

    server = await asyncio.start_server(serve, "127.0.0.1", 0)
    url = f"http://127.0.0.1:{server.sockets[0].getsockname()[1]}"
    api = SongstaApi(async_get_clientsession(hass), url, "qa")
    await api.states([])
    assert (await api.command(SPEAKER, {"action": "next"}))["result"] == "done"
    words = [body for path, body in asked if path == "/v1/ha/commands"]
    assert len(words) == 2 and words[0] == words[1] and words[0]["id"], "the service knows it by its name"
    # Another "next" is another word.
    await api.command(SPEAKER, {"action": "next"})
    assert asked[-1][1]["id"] != words[0]["id"]

    # Nobody there any more: that's an error.
    hangs_up = 1
    server.close()
    with pytest.raises(SongstaError):
        await api.command(SPEAKER, {"action": "next"})


# ---------------------------------------------------------------------- what needn't be said


async def test_a_speaker_that_says_every_second_where_its_song_is(hass: HomeAssistant, freezer: Any) -> None:
    """As HEOS does it. The service's clock runs with the song: only what it can't know is told."""
    link, api = linked(hass)

    async def second(state: str = "playing", at: float = 0, **more: Any) -> None:
        freezer.tick(1)
        says(hass, state, media_position=at, media_position_updated_at=dt_util.utcnow(), **{"volume_level": 0.3, **more})
        async_fire_time_changed(hass)
        await hass.async_block_till_done(wait_background_tasks=True)
        freezer.tick(0.5)
        async_fire_time_changed(hass)
        await hass.async_block_till_done(wait_background_tasks=True)

    for n in range(40):
        await second(at=n * 1.5)
    assert 1 <= len(said(api)) <= 3, "a minute of music"
    api.states.reset_mock()

    # Put elsewhere in the song, at the speaker; turned; held.
    await second(at=150)
    assert 150_000 <= api.states.await_args.args[0][0]["positionMs"] <= 151_000
    await second(at=151.5, volume_level=0.4)
    assert api.states.await_args.args[0][0]["volume"] == 0.4
    await second("paused", at=152)
    assert said(api)[:3] == ["playing", "playing", "paused"]

    # A radio, and players that aren't Songsta's: that it's on.
    api.states.reset_mock()
    for n in range(40):
        await second(at=n * 1.5, media_content_id="radio")
    assert 1 <= len(said(api)) <= 3
    assert api.states.await_args.args[0][0]["foreign"]
    link.async_stop()


async def test_a_player_whose_music_just_runs_on_changes_nothing_in_home_assistant(hass: HomeAssistant, freezer: Any) -> None:
    """Each picture of the rooms has where their songs are by now. Home Assistant's history would get a line for every
    room each time anything happens in one of them."""
    link, _api = linked(hass, positionMs=0)
    player = SongstaRoom(link, SPEAKER)

    def shown(after: float, **room: Any) -> tuple[Any, ...]:
        freezer.tick(after)
        link._take_rooms([{"entity": SPEAKER, "playing": True, "track": {"id": "jf:qa"}, "title": "QA", **room}])
        return player.media_position, player.media_position_updated_at

    began = shown(1, positionMs=1000)
    assert shown(20, positionMs=21_050) == began
    assert shown(20, positionMs=40_900) == began
    # Put elsewhere, held, another song at the same place: said.
    jumped = shown(1, positionMs=90_000)
    assert jumped == (90, dt_util.utcnow())
    held = shown(1, positionMs=91_000, playing=False)
    assert held == (91, dt_util.utcnow())
    assert shown(600, positionMs=91_000, playing=False) == held, "a room that's been silent for long"
    assert shown(1, positionMs=91_000) == (91, dt_util.utcnow())
    assert shown(1, positionMs=92_000, track={"id": "jf:qa2"}) == (92, dt_util.utcnow())


# ---------------------------------------------------------------------- one after the other


async def test_louder_right_after_louder_is_another_step(hass: HomeAssistant, freezer: Any) -> None:
    """A knob, or a script that turns it up three times: before the rooms' news say so."""
    link, api = linked(hass, volumeLevel=0.3)
    player, voice = SongstaRoom(link, SPEAKER), SongstaVoice(hass, link)
    await player.async_volume_up()
    await player.async_volume_up()
    await voice._command(SPEAKER, "louder", {})
    await player.async_volume_down()
    assert [round(call.args[1]["level"], 3) for call in api.command.await_args_list] == [0.4, 0.5, 0.6, 0.5]
    # Turned elsewhere, a moment later.
    freezer.tick(5)
    link.rooms[SPEAKER]["volumeLevel"] = 0.1
    assert player.volume_level == 0.1
    # One that wasn't heard is no step.
    api.command.side_effect = GONE
    with pytest.raises(HomeAssistantError):
        await player.async_volume_up()
    api.command.side_effect = None
    await player.async_volume_up()
    assert api.command.await_args.args[1]["level"] == 0.2


async def test_paused_while_the_receiver_is_still_waking_up(hass: HomeAssistant) -> None:
    """Off when the song comes, it takes a while. What's decided meanwhile counts: the song doesn't begin after all."""
    link, api = linked(hass)
    hass.states.async_set(SPEAKER, "off", {"supported_features": CAN})
    done: list[str] = []

    async def does(call: ServiceCall) -> None:
        done.append(call.data.get("extra", {}).get("title") or call.service)

    for service in ("turn_on", "play_media", "media_pause", "media_stop", "media_play"):
        hass.services.async_register("media_player", service, does)
    song = {"type": "play", "entity": SPEAKER, "url": "http://songsta-test.local/v1/ha/stream/" + "q" * 32}

    link._hand_over([{**song, "n": 1, "title": "One"}])
    await asyncio.sleep(0.05)
    assert done == ["turn_on"]
    link._hand_over([{"type": "pause", "entity": SPEAKER, "n": 2}])
    await asyncio.sleep(0.05)
    hass.states.async_set(SPEAKER, "idle", {"supported_features": CAN})
    await hass.async_block_till_done(wait_background_tasks=True)
    assert "One" not in done, done
    assert [(r["n"], r["state"]) for call in api.results.await_args_list for r in call.args[0]] == [(1, "succeeded"), (2, "succeeded")]
    # Skipped three times meanwhile: the last one.
    hass.states.async_set(SPEAKER, "off", {"supported_features": CAN})
    done.clear()
    for n, title in ((3, "One"), (4, "Two"), (5, "Three")):
        link._hand_over([{**song, "n": n, "title": title}])
        await asyncio.sleep(0.05)
    hass.states.async_set(SPEAKER, "idle", {"supported_features": CAN})
    await hass.async_block_till_done(wait_background_tasks=True)
    assert done == ["turn_on", "Three"]
    link.async_stop()


async def test_a_voice_doesnt_read_out_a_network_error(hass: HomeAssistant) -> None:
    """The service is being updated, or its computer is off."""
    link, api = linked(hass)
    voice = SongstaVoice(hass, link)
    api.play.side_effect = api.command.side_effect = GONE

    def heard(language: str) -> Any:
        return SimpleNamespace(text="", language=language, device_id=None, satellite_id=None, context=None)

    assert await voice._play(heard("de"), "", {"type": "liked"}, None, None, None) == "Songsta antwortet gerade nicht."
    assert await voice._steer(heard("en"), "next") == "Songsta isn't answering right now."
