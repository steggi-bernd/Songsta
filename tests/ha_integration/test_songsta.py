"""custom_components/songsta end to end: a real Home Assistant, the real sync service (bridge.mjs), stand-in speakers."""

from __future__ import annotations

import asyncio
from collections.abc import Callable
import json
import pathlib
import subprocess
from typing import Any
from unittest.mock import patch

import pytest

from homeassistant.components.media_player import MediaPlayerEntity, MediaPlayerEntityFeature, MediaPlayerState
from homeassistant.config_entries import SOURCE_USER, ConfigFlow
from homeassistant.core import Context, HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import area_registry as ar, entity_registry as er, intent
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry,
    MockModule,
    MockPlatform,
    mock_config_flow,
    mock_integration,
    mock_platform,
)

ROOT = pathlib.Path(__file__).resolve().parents[2]
KITCHEN = "media_player.kitchen_echo"
BEDROOM = "media_player.bedroom_denon"


class Bridge:
    """The sync service in a Node process, steered line by line."""

    def __init__(self) -> None:
        self.proc = subprocess.Popen(
            ["node", str(ROOT / "tests" / "ha_integration" / "bridge.mjs")],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            cwd=ROOT,
        )
        first = json.loads(self.proc.stdout.readline())
        self.url: str = first["url"]
        self.code: str = first["code"]

    def say(self, line: str) -> dict[str, Any]:
        self.proc.stdin.write(line + "\n")
        self.proc.stdin.flush()
        return json.loads(self.proc.stdout.readline())

    def close(self) -> None:
        try:
            self.proc.stdin.write("exit\n")
            self.proc.stdin.flush()
            self.proc.wait(timeout=10)
        except Exception:  # noqa: BLE001
            self.proc.kill()


class FakeSpeaker(MediaPlayerEntity):
    """A speaker that plays whatever address it's given, and remembers it."""

    _attr_should_poll = False
    _attr_supported_features = (
        MediaPlayerEntityFeature.PLAY_MEDIA
        | MediaPlayerEntityFeature.PLAY
        | MediaPlayerEntityFeature.PAUSE
        | MediaPlayerEntityFeature.STOP
        | MediaPlayerEntityFeature.VOLUME_SET
        | MediaPlayerEntityFeature.TURN_ON
    )

    def __init__(self, unique_id: str, name: str, *, off: bool = False) -> None:
        self._attr_unique_id = unique_id
        self._attr_name = name
        self._attr_state = MediaPlayerState.OFF if off else MediaPlayerState.IDLE
        self._attr_volume_level = 0.3
        self.calls: list[tuple[Any, ...]] = []

    async def async_play_media(self, media_type: str, media_id: str, **kwargs: Any) -> None:
        self.calls.append(("play_media", media_type, media_id, kwargs.get("extra")))
        self._attr_media_content_id = media_id
        self._attr_state = MediaPlayerState.PLAYING
        self._attr_media_position = 0
        self._attr_media_position_updated_at = dt_util.utcnow()
        self.async_write_ha_state()

    async def async_media_pause(self) -> None:
        self.calls.append(("pause",))
        self._attr_state = MediaPlayerState.PAUSED
        self.async_write_ha_state()

    async def async_media_play(self) -> None:
        self.calls.append(("play",))
        self._attr_state = MediaPlayerState.PLAYING
        self.async_write_ha_state()

    async def async_media_stop(self) -> None:
        self.calls.append(("stop",))
        self._attr_state = MediaPlayerState.IDLE
        self.async_write_ha_state()

    async def async_set_volume_level(self, volume: float) -> None:
        self.calls.append(("volume", volume))
        self._attr_volume_level = volume
        self.async_write_ha_state()

    async def async_turn_on(self) -> None:
        self.calls.append(("turn_on",))
        self._attr_state = MediaPlayerState.IDLE
        self.async_write_ha_state()


class FakeSpeakerFlow(ConfigFlow):
    """The stand-in speakers' integration needs a flow handler to be set up from an entry."""

    VERSION = 1


@pytest.fixture(autouse=True)
def fake_flow():
    with mock_config_flow("fakespeaker", FakeSpeakerFlow):
        yield


@pytest.fixture
def bridge():
    b = Bridge()
    yield b
    b.close()


async def until(hass: HomeAssistant, check: Callable[[], Any], what: str, seconds: float = 15) -> Any:
    for _ in range(int(seconds / 0.05)):
        await hass.async_block_till_done()
        if result := check():
            return result
        await asyncio.sleep(0.05)
    raise AssertionError(f"Waited in vain for: {what}")


async def speakers(hass: HomeAssistant) -> dict[str, FakeSpeaker]:
    kitchen = FakeSpeaker("kitchen", "Kitchen Echo")
    bedroom = FakeSpeaker("bedroom", "Bedroom Denon", off=True)

    async def setup_platform(hass: HomeAssistant, entry: Any, add: Any) -> None:
        add([kitchen, bedroom])

    async def setup_entry(hass: HomeAssistant, entry: Any) -> bool:
        await hass.config_entries.async_forward_entry_setups(entry, ["media_player"])
        return True

    async def unload_entry(hass: HomeAssistant, entry: Any) -> bool:
        return await hass.config_entries.async_unload_platforms(entry, ["media_player"])

    mock_integration(
        hass,
        MockModule("fakespeaker", async_setup_entry=setup_entry, async_unload_entry=unload_entry),
        built_in=False,
    )
    mock_platform(hass, "fakespeaker.media_player", MockPlatform(async_setup_entry=setup_platform))
    mock_platform(hass, "fakespeaker.config_flow")
    entry = MockConfigEntry(domain="fakespeaker")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    areas = ar.async_get(hass)
    entities = er.async_get(hass)
    entities.async_update_entity(KITCHEN, area_id=areas.async_create("Küche").id)
    entities.async_update_entity(BEDROOM, area_id=areas.async_create("Schlafzimmer").id)
    areas.async_create("Wohnzimmer")
    return {KITCHEN: kitchen, BEDROOM: bedroom}


def home_base(_hass: HomeAssistant, url: str) -> str:
    """The address speakers fetch songs at: the service refuses this machine's own (127.0.0.1) for that."""
    return url.replace("127.0.0.1", "songsta-test.local")


async def link(hass: HomeAssistant, bridge: Bridge) -> Any:
    """Found by itself (here: the only place looked at), linked with the code."""
    async def candidates(_self: Any) -> list[str]:
        return [bridge.url]

    with patch("custom_components.songsta.config_flow.SongstaConfigFlow._candidates", candidates), patch(
        "custom_components.songsta.async_home_base", side_effect=home_base
    ):
        result = await hass.config_entries.flow.async_init("songsta", context={"source": SOURCE_USER})
        assert result["type"] is FlowResultType.FORM and result["step_id"] == "code"
        wrong = await hass.config_entries.flow.async_configure(result["flow_id"], {"code": "000000" if bridge.code != "000000" else "111111"})
        assert wrong["errors"] == {"code": "invalid_code"}
        done = await hass.config_entries.flow.async_configure(result["flow_id"], {"code": bridge.code})
        assert done["type"] is FlowResultType.CREATE_ENTRY, done
        await hass.async_block_till_done()
    return done["result"]


@pytest.mark.enable_socket
async def test_songsta_end_to_end(hass: HomeAssistant, bridge: Bridge) -> None:
    for component in ("homeassistant", "intent", "conversation", "media_player"):
        assert await async_setup_component(hass, component, {})
    fakes = await speakers(hass)
    entry = await link(hass, bridge)

    # The speakers and the rooms reached the service: nothing is given to Songsta yet.
    status = await hass.async_add_executor_job(bridge.say, "status")
    assert status["linked"] and status["version"] == "1.0.0" and status["haVersion"]
    assert set(status["areas"]) >= {"Küche", "Schlafzimmer", "Wohnzimmer"}
    assert {p["entity"]: p["area"] for p in status["players"]} == {KITCHEN: "Küche", BEDROOM: "Schlafzimmer"}
    assert not any(p["on"] for p in status["players"])
    registry = er.async_get(hass)
    assert not [e for e in er.async_entries_for_config_entry(registry, entry.entry_id) if e.domain == "media_player"]

    # Given to Songsta in its page: a Songsta player appears in that speaker's area.
    await hass.async_add_executor_job(bridge.say, f"release {KITCHEN}")
    room_id = await until(
        hass, lambda: registry.async_get_entity_id("media_player", "songsta", f"{entry.entry_id}-{KITCHEN}"), "the Songsta player"
    )
    room = await until(hass, lambda: hass.states.get(room_id), "the Songsta player's state")
    assert room.state == "idle" and room.attributes["friendly_name"] == "Songsta Kitchen Echo"
    assert entry.runtime_data.area_id_of(room_id) == ar.async_get(hass).async_get_area_by_name("Küche").id

    # "Songsta: Start a mix" in the kitchen: the mix of the moment, whatever part of the day it's named after.
    response = await hass.services.async_call(
        "songsta", "play_mix", {"area_id": ar.async_get(hass).async_get_area_by_name("Küche").id, "mix": "Morgen-Mix"},
        blocking=True, return_response=True,
    )
    assert response["what"] == "Samstag Abend" and response["kind"] == "mix"
    played = await until(hass, lambda: [c for c in fakes[KITCHEN].calls if c[0] == "play_media"], "a song on the kitchen speaker")
    _, media_type, url, extra = played[-1]
    assert media_type == "music" and "/v1/ha/stream/" in url and extra["title"] == "QA song 1"
    await until(hass, lambda: (s := hass.states.get(room_id)) and s.state == "playing", "the room playing")
    room = hass.states.get(room_id)
    assert room.attributes["media_title"] == "QA song 1" and room.attributes["media_playlist"] == "Samstag Abend"
    sensor = await until(hass, lambda: (s := hass.states.get("sensor.songsta_now_playing")) and s.state == "QA song 1" and s, "the sensor")
    assert sensor.attributes["room"] == "Küche"
    # Started from Home Assistant: in Songsta's "Recently from Home Assistant".
    status = await hass.async_add_executor_job(bridge.say, "status")
    assert status["recent"][0]["what"] == "Samstag Abend" and status["recent"][0]["via"]["kind"] in ("dashboard", "other")

    # Search: the playlist by its name comes first, then the server's songs.
    found = await hass.services.async_call(
        "media_player", "search_media", {"entity_id": room_id, "search_query": "Lange Abende"},
        blocking=True, return_response=True,
    )
    first = found[room_id].result[0]  # in Home Assistant itself the answer stays a SearchMedia
    assert first.title == "Lange Abende" and first.media_content_id == "songsta://playlist/pl-long"
    assert any(item.title == "Evening Tide" for item in found[room_id].result) is False  # only what matches

    # Home Assistant's own voice intent: search, then play the first find, in the area asked for.
    await intent.async_handle(
        hass, "test", "HassMediaSearchAndPlay",
        {"search_query": {"value": "Evening Tide"}, "area": {"value": "Küche"}},
        context=Context(),
    )
    await until(
        hass, lambda: hass.states.get(room_id).attributes.get("media_title") == "Evening Tide",
        "Evening Tide in the kitchen",
    )
    status = await hass.async_add_executor_job(bridge.say, "status")
    assert status["recent"][0]["via"] == {"kind": "voice", "said": "Evening Tide"}

    # A fixed sentence for Home Assistant's own voice.
    from homeassistant.components import conversation  # noqa: PLC0415

    heard = await conversation.async_converse(hass, "spiel den Morgen-Mix in der Küche", None, Context(), language="de")
    assert heard.response.speech["plain"]["speech"] == "Morgen-Mix läuft in der Küche."
    await until(
        hass, lambda: hass.states.get(room_id).attributes.get("media_playlist") == "Samstag Abend",
        "the morning mix again",
    )
    now = await conversation.async_converse(hass, "was läuft gerade", None, Context(), language="de")
    assert now.response.speech["plain"]["speech"].startswith("Küche: QA song")
    status = await hass.async_add_executor_job(bridge.say, "status")
    assert status["recent"][0]["via"]["kind"] == "voice" and status["recent"][0]["via"]["said"] == "spiel den Morgen-Mix in der Küche"

    # Steering the Songsta player steers the speaker.
    await hass.services.async_call("media_player", "media_pause", {"entity_id": room_id}, blocking=True)
    await until(hass, lambda: fakes[KITCHEN].calls[-1] == ("pause",), "the speaker paused")
    await until(hass, lambda: hass.states.get(room_id).state == "paused", "the room paused")

    # Disconnected in Songsta: Home Assistant asks for a new code.
    await hass.async_add_executor_job(bridge.say, "unlink")
    await until(
        hass,
        lambda: any(f["context"]["source"] == "reauth" for f in hass.config_entries.flow.async_progress_by_handler("songsta")),
        "a new code asked for",
    )
    flow = next(f for f in hass.config_entries.flow.async_progress_by_handler("songsta") if f["context"]["source"] == "reauth")
    code = (await hass.async_add_executor_job(bridge.say, "pair"))["code"]
    with patch("custom_components.songsta.async_home_base", side_effect=home_base):
        done = await hass.config_entries.flow.async_configure(flow["flow_id"], {"code": code})
        assert done["type"] is FlowResultType.ABORT and done["reason"] == "reauth_successful"
        await hass.async_block_till_done()
    status = await hass.async_add_executor_job(bridge.say, "status")
    assert status["linked"]

    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
