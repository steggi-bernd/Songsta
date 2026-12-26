"""Rooms together: "spiel hier auch", "überall", "hier nicht mehr", "nur noch hier", "wo läuft Songsta?", and Home
Assistant's own grouping of players. A real Home Assistant and the real sync service (bridge.mjs); the Echo stands in no
area, the kitchen speaker in the kitchen.
"""

from __future__ import annotations

import pytest

from homeassistant.core import HomeAssistant

from test_go_on import title, with_kitchen
from test_satellites import ECHO, FakeEcho, esphome_flow, plays, press  # noqa: F401
from test_songsta import KITCHEN, Bridge, bridge, fake_flow, until  # noqa: F401


def playing(hass: HomeAssistant, room_id: str) -> bool:
    return hass.states.get(room_id).state == "playing"


@pytest.mark.enable_socket
async def test_here_too_and_not_here_any_more(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    echo, echo_room, kitchen_room = await with_kitchen(hass, bridge)
    await plays(hass, kitchen_room)
    assert await echo.ask("Spiel hier auch") == ""
    await until(hass, lambda: playing(hass, echo_room) and title(hass, echo_room) == "Evening Tide", "the Echo along")
    assert playing(hass, kitchen_room)
    members = hass.states.get(kitchen_room).attributes["group_members"]
    assert members == [kitchen_room, echo_room]
    assert await echo.ask("Wo läuft Songsta?") == "Songsta spielt gerade: Küche und Echo Dot."

    # Skipped where it plays along: both go on with the next song.
    await press(hass, "media_next_track", echo_room)
    await until(hass, lambda: title(hass, kitchen_room) == "QA song 1" and title(hass, echo_room) == "QA song 1", "the next song in both")

    assert await echo.ask("Hier nicht mehr") == ""
    await until(hass, lambda: not playing(hass, echo_room), "the Echo silent")
    assert playing(hass, kitchen_room)
    assert hass.states.get(kitchen_room).attributes["group_members"] == []


@pytest.mark.enable_socket
async def test_too_in_the_room_named_and_then_only_here(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    echo, echo_room, kitchen_room = await with_kitchen(hass, bridge)
    await plays(hass, echo_room)
    assert await echo.ask("Musik auch in der Küche") == "Die Musik läuft jetzt auch in der Küche."
    await until(hass, lambda: playing(hass, kitchen_room) and title(hass, kitchen_room) == "Evening Tide", "the kitchen along")
    assert await echo.ask("Nur noch hier") == ""
    await until(hass, lambda: not playing(hass, kitchen_room), "the kitchen silent")
    assert playing(hass, echo_room)


@pytest.mark.enable_socket
async def test_everywhere(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    echo, echo_room, kitchen_room = await with_kitchen(hass, bridge)
    # What the computer plays, on every speaker: the computer stops (one stream).
    await hass.async_add_executor_job(bridge.say, "computer")
    assert await echo.ask("Spiel Songsta überall") == "Songsta spielt jetzt überall."
    await until(hass, lambda: title(hass, echo_room) == "QA song 2" and title(hass, kitchen_room) == "QA song 2", "the song everywhere")
    await until(hass, lambda: playing(hass, echo_room) and playing(hass, kitchen_room), "both playing")

    # Something new where it plays along: all of them play it.
    assert await echo.ask("Spiel Lange Abende") == "Hier kommt Lange Abende."
    await until(hass, lambda: title(hass, echo_room) == "Evening Tide" and title(hass, kitchen_room) == "Evening Tide", "the new list everywhere")

    # "Musik hier aus" where the others play along: only here.
    assert await echo.ask("Musik hier aus") == ""
    await until(hass, lambda: not playing(hass, echo_room), "the Echo silent")
    assert playing(hass, kitchen_room)
    assert await echo.ask("Musik überall aus") == "Okay."
    await until(hass, lambda: not playing(hass, kitchen_room), "the kitchen silent")


@pytest.mark.enable_socket
async def test_a_list_and_a_song_in_two_rooms_at_once(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    echo, echo_room, kitchen_room = await with_kitchen(hass, bridge)
    assert await echo.ask("Spiel Lange Abende überall") == "Lange Abende läuft überall."
    await until(hass, lambda: playing(hass, echo_room) and playing(hass, kitchen_room), "the list everywhere")
    assert await echo.ask("Spiel nur hier das Lied QA song 2") == "Hier kommt QA song 2."
    await until(hass, lambda: title(hass, echo_room) == "QA song 2" and not playing(hass, kitchen_room), "the song only here")
    assert await echo.ask("Spiel das Lied QA song 1 hier und in der Küche") == "QA song 1 läuft hier und in der Küche."
    await until(hass, lambda: title(hass, echo_room) == "QA song 1" and title(hass, kitchen_room) == "QA song 1", "the song in both")


@pytest.mark.enable_socket
async def test_go_on_here_and_nothing_to_play_along_with(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    echo, echo_room, kitchen_room = await with_kitchen(hass, bridge)
    await hass.async_add_executor_job(bridge.say, "computer")
    # A computer's music can't be played along with.
    assert (await echo.ask("Spiel hier auch")).startswith("Die Musik läuft gerade auf einem Computer")
    assert not playing(hass, echo_room)
    assert await echo.ask("Spiel hier weiter") == ""
    await until(hass, lambda: playing(hass, echo_room) and title(hass, echo_room) == "QA song 2", "the computer's song here")
    assert await echo.ask("Spiel in der Küche weiter") == "Songsta spielt jetzt in der Küche."
    await until(hass, lambda: playing(hass, kitchen_room) and not playing(hass, echo_room), "the music in the kitchen")


@pytest.mark.enable_socket
async def test_home_assistant_groups_songsta_players(hass: HomeAssistant, bridge: Bridge) -> None:  # noqa: F811
    _echo, echo_room, kitchen_room = await with_kitchen(hass, bridge)
    await plays(hass, kitchen_room)
    await hass.services.async_call("media_player", "join", {"entity_id": kitchen_room, "group_members": [echo_room]}, blocking=True)
    await until(hass, lambda: hass.states.get(echo_room).attributes.get("group_members") == [kitchen_room, echo_room], "the Echo in the group")
    await until(hass, lambda: playing(hass, echo_room), "the Echo playing along")
    await hass.services.async_call("media_player", "unjoin", {"entity_id": echo_room}, blocking=True)
    await until(hass, lambda: not playing(hass, echo_room), "the Echo apart")
    assert playing(hass, kitchen_room)
    # Only Songsta's own rooms play along.
    with pytest.raises(Exception):  # noqa: B017 - ServiceValidationError
        await hass.services.async_call("media_player", "join", {"entity_id": kitchen_room, "group_members": ["media_player.bedroom_denon"]}, blocking=True)
