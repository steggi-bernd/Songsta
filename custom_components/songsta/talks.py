"""Speakers one can talk to: what a voice satellite on the same device means for Songsta's music there.

An Echo, a Voice PE and their like are a speaker and a satellite in one. The wake word ends the music on some of them
(others only turn it down), their answers come out of the same player and look like a song, and a song sent while
somebody talks to one breaks the talk off. So a song waits for the end of a talk, music that a talk interrupted goes on
by itself afterwards, and what such a speaker says itself is never taken for Songsta's song.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable
from dataclasses import dataclass
import math
import time
from typing import Any

from homeassistant.core import Event, HomeAssistant, State, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.event import async_call_later, async_track_state_change_event

AWAY = ("unavailable", "unknown")
# Nobody talks to a satellite that says this.
QUIET = ("idle", *AWAY)
SOUNDING = ("playing", "buffering")
# A talk is over once its satellite has been idle this long: some listen on right after an answer.
CALM_SECONDS = 0.5
# The wake word ends the music a moment before the satellite says that it listens.
CUT_SECONDS = 2.0
# What still sounds this long after a talk isn't its answer any more (a radio somebody asked for)...
ANSWER_SECONDS = 3.0
# ...and what begins unasked is the speaker's own (an announcement) for this long.
OWN_SECONDS = 10.0
# Music that a talk interrupted and that still hasn't gone on this long after it doesn't any more.
GOING_SECONDS = 15.0
# A satellite that has said the same this long hangs, or tells a very long story: it no longer holds up the music.
SILENT_SECONDS = 90.0
STORY_SECONDS = 600.0


@dataclass
class _Talk:
    """What goes on at one speaker's satellite."""

    satellite: str
    # What it does, and since when; and when somebody last stopped talking to it.
    doing: str = "idle"
    since: float = -math.inf
    calm_at: float = -math.inf
    # When Songsta's music last fell silent there without being told to.
    silent_at: float = -math.inf
    # Somebody talking to it interrupted Songsta's music: it goes on afterwards.
    cut: bool = False
    # The speaker says something itself: what it did before, and how long that can last once nobody talks to it.
    beneath: str | None = None
    words_until: float = -math.inf
    look: Callable[[], None] | None = None

    @property
    def until(self) -> float:
        """When a talk in which nothing new happens counts as hanging."""
        return self.since + (STORY_SECONDS if self.beneath is not None else SILENT_SECONDS)

    @property
    def busy(self) -> bool:
        """Somebody talks to it."""
        return self.doing not in QUIET and time.monotonic() < self.until


class Talks:
    """The satellites on the devices of Songsta's speakers, and what their talks do to the music."""

    def __init__(
        self, hass: HomeAssistant, over: Callable[[str, bool], None], news: Callable[[str], None]
    ) -> None:
        """`over`: nobody talks to this speaker any more; True: that had interrupted Songsta's music. `news`: something
        changed there that a waiting song, or what the speaker seems to do, depends on."""
        self.hass = hass
        self._over = over
        self._news = news
        self._talks: dict[str, _Talk] = {}
        self._speakers: dict[str, list[str]] = {}
        self._unsub: Callable[[], None] | None = None

    @callback
    def async_follow(self, speakers: Iterable[str]) -> None:
        """The satellites that belong to these speakers (again)."""
        registry = er.async_get(self.hass)
        found: dict[str, str] = {}
        for speaker in speakers:
            entry = registry.async_get(speaker)
            if entry is None or entry.device_id is None:
                continue
            for other in er.async_entries_for_device(registry, entry.device_id):
                if other.domain == "assist_satellite":
                    found[speaker] = other.entity_id
                    break
        if found == {speaker: talk.satellite for speaker, talk in self._talks.items()}:
            return
        for speaker, talk in list(self._talks.items()):
            if found.get(speaker) != talk.satellite:
                self._unlook(talk)
                self._talks.pop(speaker)
        self._speakers = {}
        for speaker, satellite in found.items():
            self._speakers.setdefault(satellite, []).append(speaker)
            if speaker not in self._talks:
                state = self.hass.states.get(satellite)
                talk = self._talks[speaker] = _Talk(satellite, state.state if state else "unknown", time.monotonic())
                if talk.busy:
                    self._look_in(speaker, talk, SILENT_SECONDS)
        if self._unsub:
            self._unsub()
        self._unsub = (
            async_track_state_change_event(self.hass, list(self._speakers), self._satellite_changed)
            if self._speakers
            else None
        )

    @callback
    def async_stop(self) -> None:
        if self._unsub:
            self._unsub()
            self._unsub = None
        for talk in self._talks.values():
            self._unlook(talk)
        self._talks.clear()
        self._speakers.clear()

    # ------------------------------------------------------------------ what one can ask

    def knows(self, speaker: str) -> bool:
        """One can talk to this speaker."""
        return speaker in self._talks

    def beneath(self, speaker: str) -> str | None:
        """What a speaker does beneath its own words, while it says something itself; None: it doesn't."""
        talk = self._talks.get(speaker)
        return talk.beneath if talk else None

    def interrupted(self, speaker: str) -> bool:
        """Songsta's music is only silent there because somebody talks to the speaker: it goes on afterwards."""
        talk = self._talks.get(speaker)
        if talk is None or not talk.cut:
            return False
        return talk.busy or talk.beneath is not None or time.monotonic() - talk.calm_at < GOING_SECONDS

    def wait(self, speaker: str) -> float:
        """How many seconds a song for this speaker still waits, at most: something may change there before."""
        talk = self._talks.get(speaker)
        if talk is None:
            return 0.0
        until = talk.calm_at + CALM_SECONDS
        if talk.busy:
            until = talk.until
        elif talk.beneath is not None:
            until = max(until, talk.words_until)
        return max(0.0, until - time.monotonic())

    # ------------------------------------------------------------------ what happens

    @callback
    def hush(self, speaker: str) -> None:
        """Somebody decided what becomes of the music there: it doesn't go on by itself."""
        if talk := self._talks.get(speaker):
            talk.silent_at = -math.inf
            if talk.cut:
                talk.cut = False
                self._news(speaker)

    @callback
    def speaker_changed(self, old: State | None, new: State, *, ours: bool, given: bool) -> None:
        """What a speaker does now. `ours`: Songsta's song played there until now, and nobody told it to stop.
        `given`: it was just given a song of Songsta's, so what begins is that."""
        speaker = new.entity_id
        talk = self._talks.get(speaker)
        if talk is None:
            return
        sounded, sounds = old is not None and old.state in SOUNDING, new.state in SOUNDING
        if sounds and not sounded:
            if given or old is None or old.state in AWAY:
                return
            if talk.busy:
                talk.beneath = old.state
            elif old.state != "paused":
                # (A held song was rather told to go on: by hand, or by the speaker itself after a talk.)
                talk.beneath, talk.words_until = old.state, time.monotonic() + OWN_SECONDS
                self._look_in(speaker, talk, OWN_SECONDS)
        elif sounded and not sounds:
            if talk.beneath is not None:
                talk.beneath = None
                if not talk.busy:
                    self._look_in(speaker, talk, CALM_SECONDS)
                self._news(speaker)
            elif ours and talk.busy:
                talk.cut = True
                self._news(speaker)
            elif ours:
                talk.silent_at = time.monotonic()

    @callback
    def _satellite_changed(self, event: Event[Any]) -> None:
        state: State | None = event.data.get("new_state")
        doing = state.state if state is not None else "unavailable"
        now = time.monotonic()
        for speaker in self._speakers.get(event.data["entity_id"], ()):
            talk = self._talks[speaker]
            if doing == talk.doing:
                continue
            was, talk.doing, talk.since = talk.doing, doing, now
            if was in QUIET and doing not in QUIET:
                if now - talk.silent_at <= CUT_SECONDS:
                    talk.cut, talk.silent_at = True, -math.inf
                self._look_in(speaker, talk, SILENT_SECONDS)
            elif was not in QUIET and doing in QUIET:
                talk.calm_at, talk.words_until = now, now + ANSWER_SECONDS
                self._look_in(speaker, talk, CALM_SECONDS)
            self._news(speaker)

    @callback
    def _look_in(self, speaker: str, talk: _Talk, seconds: float) -> None:
        """Once nobody talks to it any more, the music may go on: is it so?"""
        self._unlook(talk)

        @callback
        def look(_now: Any) -> None:
            talk.look = None
            now = time.monotonic()
            state = self.hass.states.get(speaker)
            sounds = state is not None and state.state in SOUNDING
            if talk.busy:
                self._look_in(speaker, talk, max(CALM_SECONDS, talk.until - now))
                return
            if sounds and talk.beneath is not None and talk.words_until > now:
                # Still its own words.
                self._look_in(speaker, talk, talk.words_until - now)
                return
            talk.beneath = None
            self._news(speaker)
            self._over(speaker, talk.cut)

        talk.look = async_call_later(self.hass, seconds, look)

    @staticmethod
    def _unlook(talk: _Talk) -> None:
        if talk.look:
            talk.look()
            talk.look = None
