"""Setting Songsta up: the sync service is found in the home network, then the code Songsta shows links the two."""

from __future__ import annotations

import asyncio
from collections.abc import Mapping
from typing import Any
from urllib.parse import urlsplit, urlunsplit

import voluptuous as vol

from homeassistant.config_entries import ConfigFlow, ConfigFlowResult
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import SongstaBusyError, SongstaCodeError, SongstaError, link, probe
from .const import CONF_CODE, CONF_KEY, CONF_URL, DEFAULT_PORT, DOMAIN


def _normalize(value: str) -> str | None:
    text = value.strip().rstrip("/")
    if not text:
        return None
    if "://" not in text:
        text = f"http://{text}"
    try:
        parts = urlsplit(text)
        host, port = parts.hostname, parts.port
    except ValueError:
        return None
    if (parts.scheme not in ("http", "https") or not host
        or parts.username is not None or parts.password is not None
        or parts.query or parts.fragment or "\\" in text
        or any(c.isspace() for c in host) or port == 0):
        return None
    port = port or (DEFAULT_PORT if parts.scheme == "http" else None)
    authority = f"[{host}]" if ":" in host else host
    netloc = f"{authority}:{port}" if port else authority
    return urlunsplit((parts.scheme, netloc, parts.path.rstrip("/"), "", ""))


class SongstaConfigFlow(ConfigFlow, domain=DOMAIN):
    """Found by itself, linked with a six-digit code: no token, no YAML."""

    VERSION = 1

    def __init__(self) -> None:
        self._url: str | None = None
        self._guess: str | None = None

    async def _candidates(self) -> list[str]:
        """Where the sync service usually is: next to Home Assistant on the same machine, or next to Jellyfin."""
        out: list[str] = []
        try:
            from homeassistant.components.network import async_get_source_ip  # noqa: PLC0415

            out.append(f"http://{await async_get_source_ip(self.hass)}:{DEFAULT_PORT}")
        except Exception:  # noqa: BLE001 - no network component: the other guesses still count
            pass
        out += [f"http://127.0.0.1:{DEFAULT_PORT}", f"http://homeassistant.local:{DEFAULT_PORT}"]
        for entry in self.hass.config_entries.async_entries("jellyfin"):
            host = urlsplit(str(entry.data.get("url") or "")).hostname
            if host:
                out.append(f"http://{host}:{DEFAULT_PORT}")
        return list(dict.fromkeys(out))

    async def _find(self) -> str | None:
        session = async_get_clientsession(self.hass)
        candidates = await self._candidates()
        self._guess = candidates[0] if candidates else None
        found = await asyncio.gather(*(probe(session, url) for url in candidates))
        for url, health in zip(candidates, found, strict=True):
            if health and "ha" in (health.get("features") or []):
                return url
        return None

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is None:
            if found := await self._find():
                self._url = found
                return await self.async_step_code()
        else:
            url = _normalize(user_input.get(CONF_URL, ""))
            if url is None:
                errors[CONF_URL] = "invalid_url"
            else:
                health = await probe(async_get_clientsession(self.hass), url)
                if health is None:
                    errors[CONF_URL] = "cannot_connect"
                elif "ha" not in (health.get("features") or []):
                    errors[CONF_URL] = "no_home_assistant"
                else:
                    self._url = url
                    return await self.async_step_code()
        return self.async_show_form(
            step_id="user",
            data_schema=vol.Schema(
                {vol.Required(CONF_URL, default=self._url or self._guess or f"http://homeassistant.local:{DEFAULT_PORT}"): str}
            ),
            errors=errors,
        )

    async def _link(self, code: str) -> tuple[str | None, dict[str, str]]:
        digits = "".join(c for c in code if c.isdigit())
        if len(digits) != 6:
            return None, {CONF_CODE: "invalid_code"}
        try:
            key = await link(async_get_clientsession(self.hass), self._url or "", digits, "Home Assistant")
        except SongstaCodeError:
            return None, {CONF_CODE: "invalid_code"}
        except SongstaBusyError:
            return None, {"base": "too_many_tries"}
        except SongstaError:
            return None, {"base": "cannot_connect"}
        return key, {}

    async def async_step_code(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            key, errors = await self._link(user_input.get(CONF_CODE, ""))
            if key:
                await self.async_set_unique_id(self._url)
                self._abort_if_unique_id_configured(updates={CONF_KEY: key})
                return self.async_create_entry(title="Songsta", data={CONF_URL: self._url, CONF_KEY: key})
        return self.async_show_form(
            step_id="code",
            data_schema=vol.Schema({vol.Required(CONF_CODE): str}),
            errors=errors,
            description_placeholders={"url": self._url or ""},
        )

    async def async_step_reauth(self, entry_data: Mapping[str, Any]) -> ConfigFlowResult:
        """Unlinked in Songsta, or linked anew there: a fresh code."""
        self._url = entry_data.get(CONF_URL)
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            key, errors = await self._link(user_input.get(CONF_CODE, ""))
            if key:
                return self.async_update_reload_and_abort(
                    self._get_reauth_entry(), data_updates={CONF_KEY: key}
                )
        return self.async_show_form(
            step_id="reauth_confirm",
            data_schema=vol.Schema({vol.Required(CONF_CODE): str}),
            errors=errors,
            description_placeholders={"url": self._url or ""},
        )
