"""What Songsta plays now, in one sensor: for dashboards and automations ("when the morning mix ends…")."""

from __future__ import annotations

from typing import Any

from homeassistant.components.sensor import SensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo

from .const import DOMAIN
from .link import SongstaLink

try:
    from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
except ImportError:  # older Home Assistant
    from homeassistant.helpers.entity_platform import AddEntitiesCallback as AddConfigEntryEntitiesCallback


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    async_add_entities([SongstaNowPlaying(entry.runtime_data)])


class SongstaNowPlaying(SensorEntity):
    """The song Songsta plays (or paused last) in any room; its room and list as attributes."""

    _attr_has_entity_name = True
    _attr_translation_key = "now_playing"
    _attr_should_poll = False

    def __init__(self, link: SongstaLink) -> None:
        self.link = link
        self._attr_unique_id = f"{link.entry.entry_id}-now-playing"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, link.entry.entry_id)},
            name="Songsta",
            manufacturer="Songsta",
            model="Sync service",
            entry_type=DeviceEntryType.SERVICE,
        )

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(self.link.async_add_listener(self._changed))

    @callback
    def _changed(self) -> None:
        self.async_write_ha_state()

    @property
    def available(self) -> bool:
        return self.link.connected

    def _current(self) -> tuple[str, dict[str, Any]] | None:
        rooms = [(speaker, room) for speaker, room in self.link.rooms.items() if room.get("title")]
        playing = [pair for pair in rooms if pair[1].get("playing")]
        return (playing or rooms or [None])[0]

    @property
    def native_value(self) -> str | None:
        current = self._current()
        return str(current[1]["title"])[:255] if current else None

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        current = self._current()
        if not current:
            return {}
        speaker, room = current
        songsta = er.async_get(self.hass).async_get_entity_id(
            "media_player", DOMAIN, f"{self.link.entry.entry_id}-{speaker}"
        )
        return {
            "artist": room.get("artist"),
            "album": room.get("album"),
            "playing": room.get("playing") is True,
            "room": room.get("area") or room.get("player"),
            "list": room.get("list"),
            "speaker": speaker,
            "songsta_player": songsta,
        }
