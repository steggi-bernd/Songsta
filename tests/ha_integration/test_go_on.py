"""Songsta's music brought here ("Spiel Songsta", "Musik in die Küche"), a room said before the title, genres, and the
tools a language model calls. A real Home Assistant and the real sync service (bridge.mjs); speakers as in
test_satellites.py.
"""

from __future__ import annotations

from typing import Any

import pytest

from homeassistant.core import Context, HomeAssistant
from homeassistant.helpers import entity_registry as er, llm
from homeassistant.setup import async_setup_component

from test_satellites import ECHO, SATELLITE, FakeEcho, esphome, esphome_flow, given, plays, press, with_echo  # noqa: F401
from test_songsta import KITCHEN, Bridge, bridge, fake_flow, link, speakers, until  # noqa: F401


def title(hass: HomeAssistant, room_id: str) -> str | None:
    return hass.states.get(room_id).attributes.get("media_title")


async def with_kitchen(hass: HomeAssistant, bridge: Bridge) -> tuple[FakeEcho, str, str]:  # noqa: F811
    """The Echo, in no area, and a speaker in the kitchen, both given to Songsta: the Echo and the two rooms."""
    for component in ("homeassistant", "intent", "conversation", "media_player"):
        assert await async_setup_component(hass, component, {})
    echo = FakeEcho()
    await esphome(hass, echo)
    await speakers(hass)
    entry = await link(hass, bridge)
    return echo, await given(hass, bridge, entry, ECHO), await given(hass, bridge, entry, KITCHEN)


@pytest.mark.enable_socket
async def test_play_songsta_takes_over_what_the_computer_plays(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    _entry, echo, room_id = await with_echo(hass, bridge)
    await hass.async_add_executor_job(bridge.say, "computer")
    assert await echo.ask("Spiel Songsta") == ""
    await until(hass, lambda: hass.states.get(room_id).state == "playing", "the Echo playing")
    # The computer's song, from where it was, and the rest of its queue behind it.
    assert title(hass, room_id) == "QA song 2"
    assert hass.states.get(room_id).attributes["media_position"] >= 59
    await press(hass, "media_next_track", room_id)
    await until(hass, lambda: title(hass, room_id) == "Evening Tide", "the computer's next song")


@pytest.mark.enable_socket
async def test_play_songsta_goes_on_where_it_stopped(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    _entry, echo, room_id = await with_echo(hass, bridge)
    await plays(hass, room_id)
    await press(hass, "media_pause", room_id)
    await until(hass, lambda: hass.states.get(room_id).state != "playing", "the music paused")
    assert await echo.ask("Songsta weiter") == ""
    await until(hass, lambda: hass.states.get(room_id).state == "playing", "the music again")
    assert title(hass, room_id) == "Evening Tide"


@pytest.mark.enable_socket
async def test_play_songsta_with_nothing_to_go_on_with(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    _entry, echo, room_id = await with_echo(hass, bridge)
    assert await echo.ask("Spiel Songsta") == "Hier kommt Samstag Abend."
    # The mix of the moment, as "Musik an" plays it.
    await until(hass, lambda: hass.states.get(room_id).state == "playing", "some music")
    assert title(hass, room_id) in ("QA song 1", "QA song 2")


@pytest.mark.enable_socket
async def test_the_music_goes_into_the_room_named(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    echo, echo_room, kitchen_room = await with_kitchen(hass, bridge)
    await plays(hass, echo_room)
    assert await echo.ask("Musik in die Küche") == "Die Musik geht in die Küche."
    await until(hass, lambda: hass.states.get(kitchen_room).state == "playing", "the kitchen playing")
    assert title(hass, kitchen_room) == "Evening Tide"
    # One stream: the Echo stops.
    await until(hass, lambda: hass.states.get(echo_room).state != "playing", "the Echo silent")
    # And back again, to the speaker one talks to.
    assert await echo.ask("Hol die Musik hierher") == ""
    await until(hass, lambda: hass.states.get(echo_room).state == "playing", "the Echo playing again")
    await until(hass, lambda: hass.states.get(kitchen_room).state != "playing", "the kitchen silent")


@pytest.mark.enable_socket
async def test_play_songsta_where_songsta_has_no_speaker(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    echo, echo_room, kitchen_room = await with_kitchen(hass, bridge)
    # Not one of Songsta's sentences, then: Home Assistant answers for its own.
    assert await echo.ask("Spiel Songsta im Wohnzimmer") not in ("", "Hier kommt Samstag Abend.")
    assert hass.states.get(echo_room).state != "playing"
    assert hass.states.get(kitchen_room).state != "playing"


@pytest.mark.enable_socket
async def test_a_room_said_before_the_title(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    echo, echo_room, kitchen_room = await with_kitchen(hass, bridge)
    await echo.ask("Spiel nur in der Küche das Lied QA song 2")
    await until(hass, lambda: title(hass, kitchen_room) == "QA song 2", "the song in the kitchen")
    assert hass.states.get(echo_room).state != "playing"


@pytest.mark.enable_socket
async def test_a_genre_by_voice(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    _entry, echo, room_id = await with_echo(hass, bridge)
    assert await echo.ask("Spiel etwas Jazz") == "Hier kommt Jazz."
    await until(hass, lambda: title(hass, room_id) == "Evening Tide", "the genre's song")
    assert await echo.ask("Spiel das Genre Rock") == "Hier kommt Rock."
    await until(hass, lambda: title(hass, room_id) in ("QA song 1", "QA song 2"), "the other genre's songs")


@pytest.mark.enable_socket
async def test_tools_for_a_language_model(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    _entry, _echo, room_id = await with_echo(hass, bridge)
    assert await async_setup_component(hass, "llm", {})
    from homeassistant.components.llm import async_get_tools  # noqa: PLC0415

    device = er.async_get(hass).async_get(SATELLITE).device_id
    context = llm.LLMContext(platform="test", context=Context(), language="de", assistant="conversation", device_id=device)
    offered = await async_get_tools(hass, context, llm.LLM_API_ASSIST)
    tools = {tool.name: tool for tool in offered.tools if tool.name.startswith("songsta__")}
    assert set(tools) == {"songsta__play", "songsta__go_on", "songsta__steer", "songsta__now", "songsta__rooms"}
    assert "Lange Abende" in offered.prompt and "songsta__play" in offered.prompt
    assert await async_get_tools(hass, context, "some_other_api") is not None

    async def call(name: str, **args: Any) -> dict[str, Any]:
        result = await tools[name].async_call(hass, llm.ToolInput(tool_name=name, tool_args=args), context)
        return getattr(result, "data", result)

    # A model sends what it leaves out as empty values.
    assert (await call("songsta__play", what="Lange Abende", kind="list", area=""))["success"]
    await until(hass, lambda: title(hass, room_id) == "Evening Tide", "the list from the model")
    assert (await call("songsta__steer", action="next"))["success"]
    await until(hass, lambda: title(hass, room_id) == "QA song 1", "the next song")
    assert "QA song 1" in (await call("songsta__now"))["speech"]
    assert (await call("songsta__play", what="Jazz", kind="genre"))["success"]
    await until(hass, lambda: title(hass, room_id) == "Evening Tide", "the genre from the model")
    refused = await call("songsta__play", what="Lange Abende", area="Atlantis")
    assert refused == {"success": False, "speech": "Songsta has no room called Atlantis."}
    with pytest.raises(Exception):  # noqa: B017 - the schema library's own error, which differs between versions
        await call("songsta__steer", action="dance")


@pytest.mark.enable_socket
async def test_the_tools_describe_themselves_as_a_model_reads_them(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    await with_echo(hass, bridge)
    assert await async_setup_component(hass, "llm", {})
    from homeassistant.components.llm import async_get_tools  # noqa: PLC0415

    context = llm.LLMContext(platform="test", context=None, language="en", assistant="conversation", device_id=None)
    offered = await async_get_tools(hass, context, llm.LLM_API_ASSIST)
    tools = [tool for tool in offered.tools if tool.name.startswith("songsta__")]
    try:
        import probatio  # noqa: PLC0415

        convert = probatio.to_openapi
    except ImportError:
        convert = pytest.importorskip("voluptuous_openapi").convert
    play = next(convert(t.parameters) for t in tools if t.name == "songsta__play")
    assert play["required"] == ["what"]
    assert play["properties"]["kind"]["enum"] == ["list", "song", "album", "artist", "genre"]
    assert all(t.description and t.integration == "songsta" for t in tools)
