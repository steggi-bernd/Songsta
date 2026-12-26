"""Songsta for an assistant that thinks for itself: tools a language model calls through Home Assistant's Assist API.

Home Assistant hands these to every conversation agent set up with "Assist" (Ollama, OpenAI, Google and the rest),
next to its own. The prompt says what Songsta has, its lists and rooms, so the model can make "mach was Ruhiges in
der Küche an" the playlist it means, and "bring die Musik rüber" Songsta's music in the room one talks in. Where an
agent hears Songsta's fixed sentences (voice.py), those still come first.
"""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

from homeassistant.components.llm import LLMTools
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import llm

from .const import DOMAIN

try:  # Home Assistant 2026.10 on
    import probatio as schema
    from homeassistant.helpers.llm import ToolResult
except ImportError:  # 2026.9
    import voluptuous as schema  # type: ignore[no-redef]

    ToolResult = None  # type: ignore[assignment,misc]

KINDS = ("list", "song", "album", "artist", "genre")
# The tool's words, and the voice's for the same.
STEERING = {
    "pause": "pause",
    "resume": "play",
    "next": "next",
    "previous": "previous",
    "again": "again",
    "louder": "louder",
    "quieter": "quieter",
}
# Rooms together: the tool's words.
ROOMS = ("also_here", "not_here", "only_here", "everywhere")
# A model has to be told what there is, but not the whole of a large library.
MAX_NAMES_TOLD = 40


def _voices(hass: HomeAssistant) -> list[Any]:
    return [
        voice
        for entry in hass.config_entries.async_entries(DOMAIN)
        if entry.state is ConfigEntryState.LOADED
        and (voice := getattr(getattr(entry, "runtime_data", None), "voice", None)) is not None
    ]


def _answer(said: str | None, language: str | None) -> dict[str, Any]:
    german = (language or "").startswith("de")
    if said is None:
        return {"success": False, "speech": "Da läuft nichts von Songsta." if german else "Nothing of Songsta's plays there."}
    # "": the music itself is the answer, where one is.
    return {"success": True, "speech": said or ("Erledigt." if german else "Done.")}


class SongstaTool(llm.Tool):
    """One of Songsta's tools: the arguments checked, and what the voice would say given back."""

    def __init__(self, voice: Any, name: str, description: str, parameters: dict[Any, Any]) -> None:
        self.voice = voice
        self.name = f"{DOMAIN}__{name}"
        self.description = description
        self.parameters = schema.Schema(parameters)
        self.integration = DOMAIN

    async def async_call(self, hass: HomeAssistant, tool_input: Any, llm_context: Any) -> Any:
        # Models often send empty values for what they leave out.
        args = self.parameters({k: v for k, v in (tool_input.tool_args or {}).items() if v not in (None, "", [])})
        heard = SimpleNamespace(
            text=" ".join([self.name.removeprefix(f"{DOMAIN}__"), *(str(v) for v in args.values())]),
            language=llm_context.language,
            device_id=llm_context.device_id,
            satellite_id=None,
            context=llm_context.context,
        )
        area = args.get("area")
        area_id = self.voice.area_named(area) if area else None
        if area and area_id is None:
            data = {"success": False, "speech": f"Songsta has no room called {area}."}
        else:
            data = _answer(await self.run(heard, args, area_id), llm_context.language)
        return ToolResult(data=data) if ToolResult is not None else data

    async def run(self, heard: Any, args: dict[str, Any], area_id: str | None) -> str | None:
        raise NotImplementedError


class PlayTool(SongstaTool):
    async def run(self, heard: Any, args: dict[str, Any], area_id: str | None) -> str | None:
        return await self.voice.play_named(heard, heard.text, args.get("kind"), str(args["what"]), area_id, None)


class GoOnTool(SongstaTool):
    async def run(self, heard: Any, args: dict[str, Any], area_id: str | None) -> str | None:
        return await self.voice.go_on(heard, heard.text, area_id, None)


class SteerTool(SongstaTool):
    async def run(self, heard: Any, args: dict[str, Any], area_id: str | None) -> str | None:
        return await self.voice._steer(heard, STEERING[args["action"]], (area_id, None))  # noqa: SLF001


class RoomsTool(SongstaTool):
    """The sentences' own ways: "spiel hier auch", "hier nicht mehr", "nur noch hier", "überall"."""

    async def run(self, heard: Any, args: dict[str, Any], area_id: str | None) -> str | None:
        from .voice import Places  # noqa: PLC0415

        voice, action = self.voice, args["action"]
        words = voice.area_words(area_id) if area_id else None
        areas = [(area_id, words)] if area_id else []
        if action == "also_here":
            return await voice.along(heard, Places(areas))
        if action == "not_here":
            return await voice.apart(heard, Places(areas))
        places = Places(areas, only=action == "only_here", everywhere=action == "everywhere")
        return await voice.go_on(heard, heard.text, area_id, words, places=places)


class NowTool(SongstaTool):
    async def run(self, heard: Any, args: dict[str, Any], area_id: str | None) -> str | None:
        return await self.voice._on_now(heard, None, area_id)  # noqa: SLF001


def _tools(voice: Any) -> list[llm.Tool]:
    area = {schema.Optional("area", description="Room (area) to play in; leave out for the room the user is in"): str}
    return [
        PlayTool(
            voice,
            "play",
            "Play music with Songsta, the user's own music library: one of Songsta's lists (a mix, a playlist, the liked "
            "songs) by its name, or a song, album, artist or genre from the library. Songsta plays in one room at a time.",
            {
                schema.Required("what", description="The name: of a list, a song, an album, an artist or a genre"): str,
                schema.Optional("kind", description="What the name is, when known"): schema.In(KINDS),
                **area,
            },
        ),
        GoOnTool(
            voice,
            "go_on",
            "Bring Songsta's music, as it plays now on another device (the computer, the phone, another room) or where it "
            "stopped last, into the room the user is in or the one named. Use for 'play Songsta' or 'bring the music here'.",
            dict(area),
        ),
        SteerTool(
            voice,
            "steer",
            "Steer Songsta's music: pause it, resume it, skip to the next song, go back to the previous one, play this "
            "song again, or turn it louder or quieter.",
            {schema.Required("action", description="What to do"): schema.In(tuple(STEERING)), **area},
        ),
        RoomsTool(
            voice,
            "rooms",
            "Play Songsta's music in more rooms at once, or in fewer: 'also_here' plays the song that plays now in this "
            "room (or the one named) too, 'not_here' stops it there while the other rooms go on, 'only_here' plays it "
            "there and nowhere else, 'everywhere' plays it in every room.",
            {schema.Required("action", description="What to do"): schema.In(ROOMS), **area},
        ),
        NowTool(voice, "now", "Say what Songsta is playing, in the room the user is in or the one named.", dict(area)),
    ]


@callback
def async_get_tools(hass: HomeAssistant, llm_context: Any, api_id: str) -> LLMTools | None:
    """Songsta's tools for an agent with the Assist API, while Songsta has a speaker to play on."""
    if api_id != llm.LLM_API_ASSIST:
        return None
    voice = next((v for v in _voices(hass) if v.link.rooms), None)
    if voice is None:
        return None
    names = voice.names[:MAX_NAMES_TOLD]
    areas = voice.areas
    prompt = (
        "Songsta plays the user's own music library on their speakers. "
        + (f"Songsta's lists: {', '.join(names)}. " if names else "")
        + (f"Rooms with Songsta speakers: {', '.join(areas)}. " if areas else "")
        + "For music, call the songsta tools: songsta__play to play something by name, songsta__go_on to bring Songsta's "
        "music here or to a room, songsta__rooms to play it in more rooms or fewer, songsta__steer for pause, skip and "
        "volume, songsta__now for what's playing."
    )
    return LLMTools(tools=_tools(voice), prompt=prompt)
