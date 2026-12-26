"""Focused failure/lifecycle checks in real Home Assistant; speakers remain local fixtures."""
import asyncio
from datetime import timedelta
import inspect
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from homeassistant.core import State
from homeassistant.exceptions import HomeAssistantError
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.songsta.config_flow import _normalize
from custom_components.songsta.link import SongstaLink, async_home_base
from custom_components.songsta.names import asked, fit, plain
from custom_components.songsta.voice import SongstaVoice
from custom_components.songsta.api import SongstaApi, SongstaError
from custom_components.songsta.media_player import SongstaRoom
from homeassistant.components.media_player import MediaPlayerState
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers import area_registry as ar, entity_registry as er
from homeassistant.util import dt as dt_util


@pytest.mark.parametrize("value", ["http://server.local:bad", "http://server.local:70000", "http://[broken", "http://user:secret@server.local", "ftp://server.local", ""])
def test_invalid_setup_addresses_return_validation_error(value):
    assert _normalize(value) is None


@pytest.mark.parametrize("value,expected", [
    ("server.local", "http://server.local:8196"),
    ("http://192.168.1.2:8196/", "http://192.168.1.2:8196"),
    ("https://server.local/songsta-sync/", "https://server.local/songsta-sync"),
    ("http://[fd12::1]:8196", "http://[fd12::1]:8196"),
])
def test_setup_addresses_preserve_the_service_path(value, expected):
    assert _normalize(value) == expected


async def test_stopped_link_does_not_execute_a_pending_speaker_command(hass):
    link = SongstaLink(hass, MockConfigEntry(domain="songsta"), AsyncMock(), "http://server.local:8196")
    entity = "media_player.qa_speaker"
    link.rooms[entity] = {"playing": False}
    hass.states.async_set(entity, "idle", {"supported_features": 0})
    link.async_stop()
    with patch.object(link, "_call", new_callable=AsyncMock) as call:
        with pytest.raises(HomeAssistantError):
            await link._execute({"entity": entity, "type": "pause"})
        call.assert_not_awaited()


async def test_loopback_service_base_preserves_path_and_brackets_the_lan_ipv6(hass):
    with patch("homeassistant.components.network.async_get_source_ip", new_callable=AsyncMock, return_value="fd12::5"):
        assert await async_home_base(hass, "http://[::1]:8196/songsta-sync") == "http://[fd12::5]:8196/songsta-sync"


@pytest.mark.parametrize("bad", [float("nan"), float("inf"), float("-inf")])
def test_invalid_speaker_numbers_cannot_crash_state_reporting(hass, bad):
    link = SongstaLink(hass, MockConfigEntry(domain="songsta"), AsyncMock(), "http://server.local:8196")
    entity = "media_player.qa_speaker"
    link._ours[entity] = {"sent": 0.0, "content": "qa"}
    report = link._report(State(entity, "playing", {"media_content_id": "qa", "volume_level": bad, "media_position": bad}))
    assert "volume" not in report
    assert "positionMs" not in report


def test_malformed_position_timestamp_is_ignored(hass):
    link = SongstaLink(hass, MockConfigEntry(domain="songsta"), AsyncMock(), "http://server.local:8196")
    entity = "media_player.qa_speaker"
    link._ours[entity] = {"sent": 0.0, "content": "qa"}
    report = link._report(State(entity, "playing", {"media_content_id": "qa", "media_position": 4, "media_position_updated_at": "invalid"}))
    assert 4000 <= report["positionMs"] < 4500


def test_a_position_without_a_time_runs_on_from_when_it_was_said(hass):
    """A later word about the volume doesn't take the song back to where the speaker said it was minutes ago."""
    link = SongstaLink(hass, MockConfigEntry(domain="songsta"), AsyncMock(), "http://server.local:8196")
    entity = "media_player.qa_speaker"
    link._ours[entity] = {"sent": 0.0, "content": "qa"}
    began = dt_util.utcnow() - timedelta(seconds=90)
    song = {"media_content_id": "qa", "media_position": 4}
    assert 94000 <= link._report(State(entity, "playing", {**song, "volume_level": 0.2}, last_updated=began))["positionMs"] < 94500
    assert 94000 <= link._report(State(entity, "playing", {**song, "volume_level": 0.3}))["positionMs"] < 94500
    assert link._report(State(entity, "paused", {**song, "media_position": 95}))["positionMs"] == 95000
    assert 95000 <= link._report(State(entity, "playing", {**song, "media_position": 95}))["positionMs"] < 95500


def test_voice_name_reused_for_another_playlist_updates_its_target(hass):
    link = SongstaLink(hass, MockConfigEntry(domain="songsta"), AsyncMock(), "http://server.local:8196")
    link.lists = {"playlists": [{"id": "old-id", "name": "Evening"}], "mixes": [], "liked": 0}
    voice = SongstaVoice(hass, link)
    voice.async_update()
    link.lists["playlists"][0]["id"] = "new-id"
    voice.async_update()
    assert voice._names["evening"][0]["id"] == "new-id"


@pytest.mark.parametrize(("name", "said"), [("Мурзилка", "мурзилка"), ("Θάλασσα", "θαλασσα"), ("夜の傘", "夜の傘"), ("Ночной-Mix", "den ночнои mix")])
def test_a_list_in_any_script_can_be_asked_for(hass, name, said):
    link = SongstaLink(hass, MockConfigEntry(domain="songsta"), AsyncMock(), "http://server.local:8196")
    link.lists = {"playlists": [{"id": "it", "name": name}, {"id": "other", "name": "Кино"}], "mixes": [], "liked": 0}
    voice = SongstaVoice(hass, link)
    voice.async_update()
    assert voice._names[plain(name)][0]["id"] == "it"
    assert fit(name, asked(said)) == 3
    assert fit("Кино", asked(said)) == 0


def test_voice_standard_commands_survive_a_large_playlist_library(hass):
    link = SongstaLink(hass, MockConfigEntry(domain="songsta"), AsyncMock(), "http://server.local:8196")
    link.lists = {"playlists": [{"id": str(n), "name": "Playlist "+str(n)} for n in range(100)], "mixes": [{"id": "moment", "name": "Sunday Morning"}], "liked": 5}
    names, _ = SongstaVoice(hass, link)._collect(("de", "en"))
    assert any(target == {"type": "mix", "id": "moment"} for target, label in names.values())
    assert any(target == {"type": "liked"} for target, label in names.values())


@pytest.mark.parametrize("body", ["not json", "[1]", "true", "null"])
async def test_invalid_success_response_is_a_recoverable_api_error(hass, aioclient_mock, body):
    aioclient_mock.get("http://server.local:8196/v1/ha/now", text=body)
    api = SongstaApi(async_get_clientsession(hass), "http://server.local:8196", "qa")
    with pytest.raises(SongstaError):
        await api.now()


@pytest.mark.parametrize("mime", ["audio/mpeg", "audio/aac", "audio/mp4", "audio/flac"])
async def test_cast_uses_the_original_streams_real_mime_type(hass, aioclient_mock, mime):
    entity = er.async_get(hass).async_get_or_create("media_player", "cast", "qa-mime").entity_id
    url = "http://server.local:8196/v1/ha/stream/" + "q" * 32
    aioclient_mock.head(url, headers={"Content-Type": mime})
    api = SongstaApi(async_get_clientsession(hass), "http://server.local:8196", "qa")
    link = SongstaLink(hass, MockConfigEntry(domain="songsta"), api, "http://server.local:8196")
    result = link._content_type(entity, {"contentType": "music", "url": url})
    if inspect.isawaitable(result):
        result = await result
    assert result == mime


@pytest.mark.parametrize("physical,expected", [("idle", MediaPlayerState.PAUSED), ("buffering", MediaPlayerState.BUFFERING), ("playing", MediaPlayerState.PLAYING)])
def test_virtual_player_distinguishes_planned_from_real_playback(hass, physical, expected):
    link = SongstaLink(hass, MockConfigEntry(domain="songsta"), AsyncMock(), "http://server.local:8196")
    entity = "media_player.qa_speaker"
    link.rooms[entity] = {"playing": True, "state": physical, "track": {"id": "jf:qa"}}
    assert SongstaRoom(link, entity).state == expected


def test_unavailable_physical_speaker_is_unavailable_in_ha(hass):
    link = SongstaLink(hass, MockConfigEntry(domain="songsta"), AsyncMock(), "http://server.local:8196")
    link.connected = True
    entity = "media_player.qa_speaker"
    link.rooms[entity] = {"playing": False, "state": "unavailable"}
    assert not SongstaRoom(link, entity).available


async def test_a_voice_doesnt_take_a_speaker_that_cant_be_reached(hass):
    """Two in the kitchen, and the television is unplugged; then only that one."""
    link = SongstaLink(hass, MockConfigEntry(domain="songsta"), AsyncMock(), "http://server.local:8196")
    link.api.play.return_value = {"what": "Jazz"}
    kitchen, registry = ar.async_get(hass).async_create("Küche"), er.async_get(hass)
    for name, state in (("television", "unavailable"), ("radio", "idle")):
        entity = registry.async_get_or_create("media_player", "qa", name, suggested_object_id=name).entity_id
        registry.async_update_entity(entity, area_id=kitchen.id)
        hass.states.async_set(entity, state)
        link.rooms[entity] = {"area": "Küche", "player": name, "playing": False}
    voice = SongstaVoice(hass, link)
    heard = SimpleNamespace(text="Spiel Jazz in der Küche", language="de", device_id=None, satellite_id=None, context=None)
    assert await voice._play(heard, heard.text, "Jazz", None, kitchen.id, "in der Küche") == "Jazz läuft in der Küche."
    assert link.api.play.await_args.args[0] == "media_player.radio"
    link.api.play.reset_mock()
    del link.rooms["media_player.radio"]
    asleep = "Der Lautsprecher dort ist gerade nicht erreichbar."
    assert await voice._play(heard, heard.text, "Jazz", None, kitchen.id, "in der Küche") == asleep
    assert await voice.go_on(heard, "Musik in die Küche", kitchen.id, "in die Küche") == asleep
    link.api.play.assert_not_awaited()
    link.api.command.assert_not_awaited()


async def test_a_stop_isnt_said_done_at_a_speaker_that_cant_be_reached(hass):
    """Home Assistant passes over it without a word; Songsta says it again once it's back."""
    link = SongstaLink(hass, MockConfigEntry(domain="songsta"), AsyncMock(), "http://server.local:8196")
    entity = "media_player.qa_speaker"
    link.rooms[entity] = {"playing": True}
    with patch.object(link, "_call", new_callable=AsyncMock) as call:
        for state, said in (("unavailable", "failed"), ("playing", "succeeded")):
            hass.states.async_set(entity, state, {"supported_features": 4096})
            for kind in ("pause", "stop"):
                assert (await link._carry_out({"n": 1, "entity": entity, "type": kind}))["state"] == said
        assert call.await_count == 2


@pytest.mark.parametrize("change", ["stop", "withdraw"])
async def test_play_rechecks_authorization_after_waking_the_speaker(hass, change):
    link = SongstaLink(hass, MockConfigEntry(domain="songsta"), AsyncMock(), "http://server.local:8196")
    entity = "media_player.qa_speaker"
    link.rooms[entity] = {"playing": False}
    hass.states.async_set(entity, "idle", {"supported_features": 0})
    entered, release = asyncio.Event(), asyncio.Event()
    async def wake(_entity):
        entered.set()
        await release.wait()
    with patch.object(link, "_wake", side_effect=wake), patch.object(link, "_call", new_callable=AsyncMock) as call:
        pending = asyncio.create_task(link._execute({"entity": entity, "type": "play", "url": "http://server.local/stream/test"}))
        await entered.wait()
        if change == "stop":
            link.async_stop()
        else:
            link.rooms.clear()
            link.players.clear()
        release.set()
        with pytest.raises(HomeAssistantError):
            await pending
        call.assert_not_awaited()
