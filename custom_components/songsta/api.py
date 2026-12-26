"""Songsta's sync service, as this integration talks to it (sync-server/ha.mjs and playback.mjs in Songsta's repository)."""

from __future__ import annotations

import asyncio
import json
import re
from typing import Any
from urllib.parse import urlsplit
from uuid import uuid4

import aiohttp

from .const import API_ROOT


class SongstaError(Exception):
    """The service answered with an error, or not at all."""

    def __init__(self, message: str, status: int | None = None) -> None:
        super().__init__(message)
        self.status = status


class SongstaAuthError(SongstaError):
    """The key doesn't work any more: Songsta unlinked Home Assistant, or another one linked."""


class SongstaCodeError(SongstaError):
    """The pairing code doesn't fit."""

    def __init__(self, message: str, tries: int | None = None) -> None:
        super().__init__(message, 403)
        self.tries = tries


class SongstaBusyError(SongstaError):
    """Too many wrong codes: the service waits a few minutes."""


async def _read(res: aiohttp.ClientResponse) -> Any:
    text = await res.text()
    if not text:
        return None
    try:
        return json.loads(text)
    except ValueError:
        return None


def _message(body: Any, status: int) -> str:
    if isinstance(body, dict) and isinstance(body.get("error"), str):
        return body["error"][:200]
    return f"HTTP {status}"


async def probe(session: aiohttp.ClientSession, url: str) -> dict[str, Any] | None:
    """What answers at url: Songsta's sync service (its /health), or nothing."""
    try:
        async with session.get(f"{url}/health", timeout=aiohttp.ClientTimeout(total=4)) as res:
            if res.status != 200:
                return None
            body = await _read(res)
    except (aiohttp.ClientError, TimeoutError, asyncio.TimeoutError, ValueError):
        return None
    if not isinstance(body, dict) or body.get("service") != "songsta-sync":
        return None
    return body


async def link(session: aiohttp.ClientSession, url: str, code: str, name: str) -> str:
    """The code Songsta shows, traded for this integration's own key (shown once; the service keeps only its hash)."""
    try:
        async with session.post(
            f"{url}{API_ROOT}/link",
            json={"code": code, "name": name},
            timeout=aiohttp.ClientTimeout(total=15),
        ) as res:
            body = await _read(res)
            if res.status == 200 and isinstance(body, dict) and isinstance(body.get("key"), str):
                return body["key"]
            if res.status == 403:
                tries = body.get("tries") if isinstance(body, dict) else None
                raise SongstaCodeError(_message(body, 403), tries if isinstance(tries, int) else None)
            if res.status == 429:
                raise SongstaBusyError(_message(body, 429), 429)
            raise SongstaError(_message(body, res.status), res.status)
    except (aiohttp.ClientError, TimeoutError, asyncio.TimeoutError) as err:
        raise SongstaError(f"No answer from {url}: {err}") from err


class SongstaApi:
    """The integration's calls, with its key."""

    def __init__(self, session: aiohttp.ClientSession, url: str, key: str) -> None:
        self._session = session
        self.url = url.rstrip("/")
        self._key = key

    async def _call(
        self,
        method: str,
        path: str,
        *,
        body: Any = None,
        params: dict[str, Any] | None = None,
        timeout: float = 15,
        again: bool = True,
    ) -> Any:
        headers = {"Authorization": f"Bearer {self._key}", "Accept": "application/json"}
        try:
            async with self._session.request(
                method,
                f"{self.url}{API_ROOT}{path}",
                json=body,
                params=params,
                headers=headers,
                timeout=aiohttp.ClientTimeout(total=timeout),
            ) as res:
                read = await _read(res)
                if res.status == 401:
                    raise SongstaAuthError(_message(read, 401), 401)
                if res.status >= 400:
                    raise SongstaError(_message(read, res.status), res.status)
                if not isinstance(read, dict):
                    raise SongstaError("Invalid response from Songsta", res.status)
                return read
        except (aiohttp.ClientError, TimeoutError, asyncio.TimeoutError) as err:
            hung_up = isinstance(err, (aiohttp.ServerDisconnectedError, aiohttp.ClientOSError, ConnectionResetError))
            if not again or not hung_up or isinstance(err, aiohttp.ClientConnectorError):
                raise SongstaError(f"No answer from Songsta: {err}") from err
        # The service closed a quiet line just as this went out on it, and never read it: once more, on a new one.
        return await self._call(method, path, body=body, params=params, timeout=timeout, again=False)

    # The line itself: what the speakers do, and what to do on them.
    async def stream_content_type(self, address: str) -> str:
        """Inspect this service's ticket without downloading audio or forwarding a key."""
        try:
            path = urlsplit(address).path
        except ValueError as err:
            raise SongstaError("Invalid song address") from err
        route = re.search(r"/v1/ha/stream/[A-Za-z0-9_-]{16,64}(?:\.[a-z0-9]{2,5})?$", path)
        if route is None:
            raise SongstaError("Invalid song address")
        try:
            async with self._session.head(
                self.url + route.group(), allow_redirects=False,
                timeout=aiohttp.ClientTimeout(total=10),
            ) as res:
                if not 200 <= res.status < 300:
                    raise SongstaError("Song headers unavailable", res.status)
                mime = res.headers.get("Content-Type", "").split(";", 1)[0].strip().lower()
        except (aiohttp.ClientError, TimeoutError, asyncio.TimeoutError) as err:
            raise SongstaError(f"Song headers unavailable: {err}") from err
        mime = {"audio/x-flac": "audio/flac", "audio/x-wav": "audio/wav", "audio/mp3": "audio/mpeg", "application/ogg": "audio/ogg"}.get(mime, mime)
        if re.fullmatch(r"audio/[a-z0-9.+-]+", mime) is None:
            raise SongstaError("Unknown song format: select MP3 for this speaker in Songsta")
        return mime

    async def hello(self, payload: dict[str, Any]) -> dict[str, Any]:
        return await self._call("POST", "/link/hello", body=payload) or {}

    async def states(self, players: list[dict[str, Any]]) -> None:
        await self._call("POST", "/link/states", body={"players": players})

    async def commands(self, since: int, wait: int) -> dict[str, Any]:
        return await self._call(
            "GET", "/link/commands", params={"since": since, "wait": wait}, timeout=wait + 20
        ) or {}

    async def results(self, results: list[dict[str, Any]]) -> None:
        await self._call("POST", "/link/results", body={"results": results})

    # What the rooms do, and what one can ask for.
    async def events(self, since: str | None, wait: int) -> dict[str, Any]:
        params: dict[str, Any] = {"wait": wait}
        if since:
            params["since"] = since
        return await self._call("GET", "/events", params=params, timeout=wait + 20) or {}

    async def now(self) -> dict[str, Any]:
        return await self._call("GET", "/now") or {}

    async def lists(self) -> dict[str, Any]:
        return await self._call("GET", "/lists", timeout=60) or {}

    async def search(self, query: str) -> dict[str, Any]:
        return await self._call("GET", "/search", params={"q": query}, timeout=30) or {}

    async def queue(self, room: str) -> dict[str, Any]:
        return await self._call("GET", "/queue", params={"room": room}) or {}

    # Playing.
    async def play(
        self, room: str, what: Any, *, shuffle: bool | None = None, via: dict[str, Any] | None = None, alone: bool = False
    ) -> dict[str, Any]:
        body: dict[str, Any] = {"room": room, "what": what}
        if shuffle is not None:
            body["shuffle"] = shuffle
        if alone:
            # Only there: the speakers playing along with it stop.
            body["alone"] = True
        if via:
            body["via"] = via
        return await self._call("POST", "/play", body=body, timeout=60) or {}

    async def command(
        self, room: str, command: dict[str, Any], via: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        # (By its id a word that comes twice is done once.)
        body: dict[str, Any] = {"id": uuid4().hex, "room": room, "command": command}
        if via:
            body["via"] = via
        return await self._call("POST", "/commands", body=body, timeout=60) or {}
