"""Home Assistant starting and speakers switched off: the rooms given to Songsta stay, and what plays goes on.

A real Home Assistant and the real sync service (bridge.mjs), stand-in speakers.
"""

from __future__ import annotations

from typing import Any
from unittest.mock import patch

import pytest

from homeassistant.components.media_player import MediaPlayerEntityFeature
from homeassistant.const import EVENT_HOMEASSISTANT_START, EVENT_HOMEASSISTANT_STARTED
from homeassistant.core import CoreState, HomeAssistant
from homeassistant.helpers import entity_registry as er
from homeassistant.setup import async_setup_component

from test_songsta import KITCHEN, Bridge, bridge, fake_flow, home_base, link, speakers, until  # noqa: F401


async def playing_in_the_kitchen(hass: HomeAssistant, bridge: Bridge) -> tuple[Any, dict[str, Any], str]:  # noqa: F811
    for component in ("homeassistant", "intent", "conversation", "media_player"):
        assert await async_setup_component(hass, component, {})
    fakes = await speakers(hass)
    entry = await link(hass, bridge)
    registry = er.async_get(hass)
    await hass.async_add_executor_job(bridge.say, f"release {KITCHEN}")
    room_id = await until(
        hass, lambda: registry.async_get_entity_id("media_player", "songsta", f"{entry.entry_id}-{KITCHEN}"), "the Songsta player"
    )
    await hass.services.async_call("songsta", "play", {"entity_id": room_id, "what": "Lange Abende"}, blocking=True)
    await until(hass, lambda: (s := hass.states.get(room_id)) and s.state == "playing", "the room playing")
    return entry, fakes, room_id


async def room_of(hass: HomeAssistant, bridge: Bridge) -> dict[str, Any] | None:  # noqa: F811
    """The kitchen as Songsta's apps see it; None once it's gone."""
    status = await hass.async_add_executor_job(bridge.say, "status")
    return next((p for p in status["players"] if p["entity"] == KITCHEN), None)


@pytest.mark.enable_socket
async def test_a_restart_keeps_the_rooms_until_the_speakers_are_back(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """Songsta is often set up before the speakers' own integrations: that isn't "the speaker is gone"."""
    entry, fakes, room_id = await playing_in_the_kitchen(hass, bridge)
    registry = er.async_get(hass)
    registry.async_update_entity(room_id, name="Musik in der Küche")

    # Home Assistant goes down with the speaker playing on, and comes up again: Songsta first, the speakers later.
    assert await hass.config_entries.async_unload(entry.entry_id)
    speaker_state = hass.states.get(KITCHEN)
    hass.states.async_remove(KITCHEN)
    hass.states.async_remove(room_id)
    hass.set_state(CoreState.starting)
    calls = len(fakes[KITCHEN].calls)
    with patch("custom_components.songsta.async_home_base", side_effect=home_base):
        assert await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()

    kitchen = await room_of(hass, bridge)
    assert kitchen is not None and kitchen["on"], "Songsta lost the room while Home Assistant was starting"
    assert kitchen["playing"], "the music was stopped because Home Assistant was starting"

    # The speaker's own integration comes, then Home Assistant has started.
    hass.states.async_set(KITCHEN, speaker_state.state, speaker_state.attributes)
    hass.bus.async_fire_internal(EVENT_HOMEASSISTANT_START)
    hass.set_state(CoreState.running)
    hass.bus.async_fire_internal(EVENT_HOMEASSISTANT_STARTED)
    await until(hass, lambda: (s := hass.states.get(room_id)) and s.state == "playing", "the room playing on after the restart")
    assert registry.async_get(room_id).name == "Musik in der Küche"
    assert [c[0] for c in fakes[KITCHEN].calls[calls:]] == [], "the speaker was touched by the restart"
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.enable_socket
async def test_a_speaker_switched_off_keeps_its_room(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    """A DLNA speaker that's off says it can do nothing at all: its room is unavailable, not deleted."""
    entry, fakes, room_id = await playing_in_the_kitchen(hass, bridge)
    registry = er.async_get(hass)
    before = registry.async_get(room_id).id
    removed: list[str] = []
    hass.bus.async_listen(
        er.EVENT_ENTITY_REGISTRY_UPDATED,
        lambda event: removed.append(event.data["entity_id"]) if event.data["action"] == "remove" else None,
    )

    could = fakes[KITCHEN].supported_features
    fakes[KITCHEN]._attr_available = False
    fakes[KITCHEN]._attr_supported_features = MediaPlayerEntityFeature(0)
    fakes[KITCHEN].async_write_ha_state()
    await entry.runtime_data.async_hello()
    await until(hass, lambda: (s := hass.states.get(room_id)) and s.state == "unavailable", "the room unavailable")
    kitchen = await room_of(hass, bridge)
    assert kitchen is not None and kitchen["on"] and kitchen["state"] == "unavailable"
    assert not removed and registry.async_get(room_id).id == before

    fakes[KITCHEN]._attr_available = True
    fakes[KITCHEN]._attr_supported_features = could
    fakes[KITCHEN].async_write_ha_state()
    await entry.runtime_data.async_hello()
    await until(hass, lambda: (s := hass.states.get(room_id)) and s.state != "unavailable", "the room back")
    assert not removed
    assert await hass.config_entries.async_unload(entry.entry_id)
