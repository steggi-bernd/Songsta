"""Actions for automations and voices: "Songsta: Play" (by name) and "Songsta: Start a mix"."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant, ServiceCall, ServiceResponse, SupportsResponse
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import config_validation as cv, entity_registry as er

from .api import SongstaError
from .const import ATTR_MIX, ATTR_SHUFFLE, ATTR_WHAT, DOMAIN, SERVICE_PLAY, SERVICE_PLAY_MIX
from .link import SongstaLink
from .names import is_moment

_TARGET = {
    vol.Optional("entity_id"): cv.comp_entity_ids,
    vol.Optional("device_id"): vol.All(cv.ensure_list, [cv.string]),
    vol.Optional("area_id"): vol.All(cv.ensure_list, [cv.string]),
}
PLAY_SCHEMA = vol.Schema({**_TARGET, vol.Required(ATTR_WHAT): cv.string, vol.Optional(ATTR_SHUFFLE): cv.boolean})
PLAY_MIX_SCHEMA = vol.Schema({**_TARGET, vol.Optional(ATTR_MIX): cv.string, vol.Optional(ATTR_SHUFFLE): cv.boolean})


def _link(hass: HomeAssistant) -> SongstaLink:
    for entry in hass.config_entries.async_entries(DOMAIN):
        if entry.state is ConfigEntryState.LOADED:
            return entry.runtime_data
    raise ServiceValidationError("Songsta isn't set up")


def _room(hass: HomeAssistant, link: SongstaLink, call: ServiceCall) -> str | None:
    """The speaker asked for: a Songsta player, the speaker itself, its device or its area; without one, Songsta's
    only room (the service says "Which room?" when there are several)."""
    entities = set(call.data.get("entity_id") or [])
    devices = set(call.data.get("device_id") or [])
    areas = set(call.data.get("area_id") or [])
    if not (entities or devices or areas):
        return None
    registry = er.async_get(hass)
    for speaker in link.rooms:
        songsta = registry.async_get_entity_id("media_player", DOMAIN, f"{link.entry.entry_id}-{speaker}")
        own = registry.async_get(songsta) if songsta else None
        area = (link.area_id_of(songsta) if songsta else None) or link.area_id_of(speaker)
        if (
            speaker in entities
            or (songsta and songsta in entities)
            or (own is not None and own.device_id in devices)
            or (area and area in areas)
        ):
            return speaker
    raise ServiceValidationError("None of those speakers is given to Songsta")


async def _play(hass: HomeAssistant, call: ServiceCall, what: Any) -> ServiceResponse:
    link = _link(hass)
    room = _room(hass, link, call)
    try:
        result = await link.api.play(
            room or "", what, shuffle=call.data.get(ATTR_SHUFFLE), via=link.via_of(call.context)
        )
    except SongstaError as err:
        raise HomeAssistantError(f"Songsta: {err}") from err
    return {
        "room": result.get("room"),
        "what": result.get("what"),
        "kind": result.get("kind"),
        "songs": result.get("songs"),
    }


def async_setup_services(hass: HomeAssistant) -> None:
    """Registered once, for whichever Songsta is linked."""

    async def play(call: ServiceCall) -> ServiceResponse:
        return await _play(hass, call, call.data[ATTR_WHAT].strip())

    async def play_mix(call: ServiceCall) -> ServiceResponse:
        name = (call.data.get(ATTR_MIX) or "").strip()
        if name and not is_moment(name):
            return await _play(hass, call, name)
        link = _link(hass)
        if not any(isinstance(m, dict) and m.get("id") == "moment" for m in link.lists.get("mixes") or []):
            await link.async_refresh_lists()
        if not any(isinstance(m, dict) and m.get("id") == "moment" for m in link.lists.get("mixes") or []):
            raise ServiceValidationError("Songsta has no mix of the moment yet: open Songsta on your computer once")
        return await _play(hass, call, {"type": "mix", "id": "moment"})

    hass.services.async_register(DOMAIN, SERVICE_PLAY, play, schema=PLAY_SCHEMA, supports_response=SupportsResponse.OPTIONAL)
    hass.services.async_register(
        DOMAIN, SERVICE_PLAY_MIX, play_mix, schema=PLAY_MIX_SCHEMA, supports_response=SupportsResponse.OPTIONAL
    )
