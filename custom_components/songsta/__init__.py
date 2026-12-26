"""Songsta for Home Assistant: Songsta plays in your rooms, and your voice and automations start it.

The music comes from Songsta's sync service next to Jellyfin (sync-server/ha.mjs in Songsta's repository). This
integration keeps a line open to it, says what the speakers Songsta may use are doing, and plays on them the song
the service gives it. It never sees a Jellyfin login, and Songsta never gets a Home Assistant token: a six-digit
code from Songsta links the two, and "Disconnect" in Songsta ends it.
"""

from __future__ import annotations

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed, ConfigEntryNotReady
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.typing import ConfigType

from .api import SongstaApi, SongstaAuthError, SongstaError
from .const import CONF_KEY, CONF_URL, DOMAIN
from .link import SongstaLink, async_home_base
from .services import async_setup_services
from .voice import SongstaVoice

PLATFORMS = [Platform.MEDIA_PLAYER, Platform.SENSOR]
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    async_setup_services(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    api = SongstaApi(async_get_clientsession(hass), entry.data[CONF_URL], entry.data[CONF_KEY])
    link = SongstaLink(hass, entry, api, await async_home_base(hass, entry.data[CONF_URL]))
    try:
        await link.async_hello()
    except SongstaAuthError as err:
        raise ConfigEntryAuthFailed("Songsta doesn't take this key any more: link it again with a code") from err
    except SongstaError as err:
        raise ConfigEntryNotReady(f"Songsta's sync service isn't reachable: {err}") from err
    await link.async_first_rooms()
    entry.runtime_data = link
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    link.async_start()

    voice = SongstaVoice(hass, link)
    # (Its tools for language models find it here: llm.py.)
    link.voice = voice
    voice.async_update()
    entry.async_on_unload(link.async_add_list_listener(voice.async_update))
    entry.async_on_unload(link.async_add_listener(voice.async_update))
    entry.async_on_unload(voice.async_unload)
    entry.async_on_unload(link.async_stop)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
