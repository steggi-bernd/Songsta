"""Every sentence of Songsta's does what it says, and only that: matched as Home Assistant matches sentence triggers."""

from __future__ import annotations

import random
import re
import sys
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, patch

from hassil import Intents, recognize_all
from hassil.expression import Alternative, ListReference, Sequence, TextChunk
from hassil.parse_expression import parse_sentence
from home_assistant_intents import get_intents
import pytest

from custom_components.songsta.link import SongstaLink
from custom_components.songsta.sentences import EVERYWHERE, FREELY, KINDS, SHORT, UNLEARNED, freely
from custom_components.songsta.voice import SongstaVoice, _unplaced
from pytest_homeassistant_custom_component.common import MockConfigEntry

NAMES = ("Morgen-Mix", "Morgen Mix", "MorgenMix", "Lange Abende", "Favoriten")
AREAS = ["Küche", "Schlafzimmer"]
PLACES = {"de": "[ in der Küche]", "en": "[ in the Küche]"}

# What one says to an assistant that has nothing to do with Songsta, though much of it begins or ends like a command.
OTHERWISE = """
Nächsten Sonntag. Nächste Sitzung. Nächste Lieferung kommt bald. Wann ist das nächste Spiel? Spring zum nächsten Kapitel.
Letzten Sonntag war ich im Kino. Geh zurück zum letzten Punkt. Geh einen Schritt zurück. Mein nächster Sohn.
Hat der Supermarkt heute geöffnet? Hast du gut geschlafen heute Nacht? Hast du Musik an? Halt an. Halte den Timer an.
Was läuft heute Nacht? Was läuft heute im Fernsehen? Was läuft da schief? Was spielt das für eine Rolle?
Was ist das für ein Tier im Sessel? Wie heißt das Lied aus dem Film Titanic? Von wem ist das Lied Yesterday?
Wer singt das Lied Africa? Welches Lied passt zu einer Hochzeit? Kannst du mir ein Lied vorsingen? Das Licht im Bad nicht.
Das liegt nicht. Das liegt nochmal woanders. Das habe ich nicht verstanden, nochmal. Sag das nochmal. Weiter. Mach weiter.
Pausiere den Timer für die Suppe. Stoppe den Timer für die Nudeln. Beende das Gespräch. Passt auf die Mäuse.
Macht das Licht aus. Mach das Licht aus und die Musik auch. Mach das Licht an und die Musik aus. Mach nicht so laut.
Dreh die Heizung runter. Lauf mal ein bisschen schneller. Etwas kürzer bitte. Übersetze die Änderungen. Übersetze Ring.
Überspring die Einleitung. Wiederhole die Frage. Musikalische Begriffe, erklär mir das. Spiel ein Spiel mit mir.
Spiel Paper Boats. Spiel mit mir. Bring mir ein Glas Wasser. Hol mir die Zeitung. Bring das in die Küche. Songs von früher.
Ich möchte ein Rezept für Pfannkuchen. Wie wird das Wetter? Danke schön. Hallo.
Sprich bitte weiter. Sprich doch bitte lauter. Spul bitte weiter. Spring bitte zur nächsten Aufgabe weiter. Lies weiter.
Erzähl es mir ein bisschen lauter. Das war ein schönes Lied nochmal. Er sang ein Lied vor. Das kenne ich als Lied nicht.
Geh ein Stück zurück. Ein Stück weiter. Mach den Fernseher lauter. Mach nach dem Essen Pause. Stell den Wecker leiser.
Next Sunday. The next train. Last night I slept badly. Go back one step. Say that again. Continue the story. Skip the intro.
Stop the timer. Stop talking. Turn it off. Turn the lights off. Turn up the heat. Turn down the offer politely.
What's this sound I'm hearing? What song did Queen release in 1975? I don't like this. I would like to hear a story.
Play a game with me. Bring me some water. Move the meeting to Friday. Keep going. A bit more detail. Music theory, explain it. Who is this? The last one. The next one, please.
Please tell me something else. Start the story again. Switch the light back on. Turn the oven down a bit.
"""


def spoken(template: str, most: int = 200) -> list[str]:
    """Some of the (up to a million) ways a template allows, at random: half of them with little that can be left out."""
    chance = random.Random(7)

    def one(short: bool) -> str:
        said = template
        while group := re.search(r"([(\[])([^()\[\]]*)[)\]]", said):
            ways = group[2].split("|")
            if group[1] == "[" and chance.random() < (0.85 if short else 0.35):
                ways = [""]
            said = said[: group.start()] + chance.choice(ways) + said[group.end() :]
        return " ".join(said.split())

    return list(dict.fromkeys(one(n % 2 == 0) for n in range(most)))


TOWARDS = {"de": " (in die|ins) (Küche|Schlafzimmer)", "en": " to [the] (Küche|Schlafzimmer)"}
ROOM = {"de": "(in der Küche|im Schlafzimmer)", "en": "(in|on) [the] (Küche|Schlafzimmer)"}
AREA = {"de": "[die|das] (Küche|Schlafzimmer)", "en": "[the] (Küche|Schlafzimmer)"}


# Said of a room: "go on there" brings Songsta's music there, or goes on with what the room had; "stop playing there"
# ends it only there where other rooms play along, and pauses it where the room plays alone.
ALIKE = {"play": "songsta", "pause": "apart"}


def filled(language: str, template: str, areas: list[str] = AREAS) -> str | None:
    """A template as said, with these areas; None: it can't be said without any."""
    if not areas and (template := _unplaced(template)) is None:
        return None
    return (
        template.replace("{where}", PLACES[language] if areas else "")
        .replace("{to}", TOWARDS[language])
        .replace("{in}", ROOM[language])
        .replace("{area}", AREA[language])
        .replace("{everywhere}", f"({'|'.join(EVERYWHERE[language])})")
        .replace("{listed}", f"({'|'.join(NAMES)})")
    )


def matcher(registered: list) -> tuple[Intents, list[str]]:
    """As Home Assistant puts Songsta's sentences together: each is a trigger of its own, and any placeholder takes whatever
    is said there. And what kind each is."""
    every = [(kind, sentence) for kind, (sentences, _) in zip(KINDS, registered, strict=True) for sentence in sentences]
    intents = {
        "language": "qa",
        "intents": {str(rank): {"data": [{"sentences": [sentence]}]} for rank, (_, sentence) in enumerate(every)},
        "lists": {name: {"wildcard": True} for name in ("songsta_name", "songsta_unlearned")},
    }
    return Intents.from_dict(intents), [kind for kind, _ in every]


def heard(sentence: str, matching: tuple[Intents, list[str]]) -> list[str]:
    """The kinds a sentence fits; the first hears it. None of them twice: Home Assistant would look no further then, and
    an automation that has the same words would never be asked."""
    intents, kinds = matching
    ranks = [int(result.intent.name) for result in recognize_all(sentence, intents)]
    assert len(ranks) == len(set(ranks)), f"{sentence!r} fits one template in two ways"
    return [kinds[rank] for rank in sorted(ranks)]


def learned(said: Any) -> bool:
    """Whether a voice that learns sentences finds a way through this one (speech_to_phrase, hassil_fst.py): a placeholder
    it has no words for ends a way, and a blank one leads on only where all of them may be left out."""

    def blank(way: Any) -> bool:
        if isinstance(way, Sequence):
            return all(blank(part) for part in way.items)
        return isinstance(way, TextChunk) and way.original_text != " " and not way.original_text.strip()

    if isinstance(said, Alternative):
        return said.is_optional or any(learned(way) and not blank(way) for way in said.items)
    if isinstance(said, Sequence):
        return all(learned(part) for part in said.items)
    return not isinstance(said, ListReference)


@pytest.fixture
def voice(hass) -> SongstaVoice:
    link = SongstaLink(hass, MockConfigEntry(domain="songsta"), AsyncMock(), "http://server.local:8196")
    return SongstaVoice(hass, link)


@pytest.mark.parametrize("areas", [AREAS, []])
@pytest.mark.parametrize("language", ["de", "en"])
def test_a_sentence_does_what_it_says(voice, language: str, areas: list[str]) -> None:
    matching = matcher(voice._sentences({name: None for name in NAMES}, areas, ("de", "en")))
    wrong, tried = [], 0
    for kind in KINDS:
        free = [t for t in FREELY[language].get(kind, ()) if "{songsta_name}" not in t]
        # (As it's meant, and as a small Whisper may write it down.)
        for template in (*SHORT[language].get(kind, ()), *free, *(freely(language, t).removeprefix(UNLEARNED) for t in free)):
            if (said := filled(language, template, areas)) is None:
                continue
            for sentence in spoken(said):
                tried += 1
                if (kinds := heard(sentence, matching))[:1] == [kind]:
                    continue
                if kinds[:1] == [ALIKE.get(kind)] and kind in kinds and any(area in sentence for area in areas):
                    continue
                wrong.append((sentence, kind, kinds))
    assert tried > 500
    assert wrong == []


@pytest.mark.parametrize("language", ["de", "en"])
def test_only_the_short_ones_are_learned(language: str) -> None:
    """A voice that learns fixed sentences takes all it hears for one of them."""
    for kind in KINDS:
        for template in SHORT[language].get(kind, ()):
            assert learned(parse_sentence(filled(language, template)).expression), template
        for template in FREELY[language].get(kind, ()):
            assert learned(parse_sentence(filled(language, template)).expression) is ("{songsta_name}" not in template), template
            assert not learned(parse_sentence(filled(language, freely(language, template))).expression), template


def test_a_misheard_name_is_understood_but_not_learned(voice) -> None:
    registered = voice._sentences({"Lieblingssongs": None, "Liebling Songs": None}, AREAS, ("de",))
    for said in ("Spiel meine Liebling-Songs.", "Spiel meine Liebling Songs"):
        assert heard(said, matcher(registered)) == ["list"]
    named = [template for said, _ in registered for template in said if "Liebling Songs" in template]
    assert named and [template for template in named if not template.startswith(UNLEARNED)] == []


@pytest.mark.parametrize("language", ["de", "en"])
def test_home_assistants_own_sentences_stay_its_own(voice, language: str) -> None:
    """Lights, timers, covers: a sentence that Songsta takes never reaches them."""
    matching = matcher(voice._sentences({name: None for name in NAMES}, AREAS, ("de", "en")))
    own, taken, tried = get_intents(language), [], 0
    for name, intent in own["intents"].items():
        if name.startswith(("HassMedia", "HassSetVolume")):
            continue
        for data in intent["data"]:
            rules = {**own.get("expansion_rules", {}), **data.get("expansion_rules", {})}
            for template in data["sentences"]:
                while "<" in template:
                    template = re.sub(r"<(\w+)>", lambda rule: f"({rules[rule[1]]})", template)
                template = re.sub(r"\{(\w+)[^}]*\}", lambda slot: {"area": "Küche", "name": "Deckenlampe"}.get(slot[1], "fünf"), template)
                for sentence in spoken(template.replace(";", " "), 6):
                    tried += 1
                    taken += [sentence] if heard(sentence, matching) else []
    assert tried > 1000
    assert taken == []


def test_what_isnt_about_music_goes_on_to_the_assistant(voice) -> None:
    matching = matcher(voice._sentences({name: None for name in NAMES}, AREAS, ("de", "en")))
    assert [s for s in re.split(r"(?<=[.?])\s+", OTHERWISE.strip()) if heard(s, matching)] == []


@pytest.mark.parametrize(
    ("sentence", "kind"),
    [
        ("Nächstes Lied.", "next"),
        ("Spiel bitte das nächste Lied im Schlafzimmer", "next"),
        ("überspring das", "next"),
        ("überspring mal", "next"),
        ("spring zum nächsten Lied", "next"),
        ("Geh bitte ein Lied weiter", "next"),
        ("dieses Lied nicht", "next"),
        ("Vorheriges Lied", "previous"),
        ("spiel nochmal das letzte Lied", "previous"),
        ("geh ein Lied zurück", "previous"),
        ("wechsel zum vorherigen Song", "previous"),
        ("spiel das Lied nochmal", "again"),
        ("mach das Lied nochmal an", "again"),
        ("Stopp!", "stop"),
        ("Pause", "pause"),
        ("Pause in der Küche", "pause"),
        ("Musik in der Küche aus", "pause"),
        ("mach die Musik aus", "pause"),
        ("Kannst du bitte in der Küche die Musik ausmachen?", "pause"),
        ("hör auf zu spielen", "pause"),
        ("spiel das Lied weiter", "play"),
        ("Musik weiter", "play"),
        ("mach mal etwas lauter", "louder"),
        ("bitte lauter", "louder"),
        ("Mach doch bitte mal die Musik in der Küche lauter", "louder"),
        ("Dreh doch mal die Musik hoch", "louder"),
        ("die Musik ist zu laut", "quieter"),
        ("leiser", "quieter"),
        ("spiel Musik", "music"),
        ("mach in der Küche Musik an", "music"),
        ("mach Musik in der Küche an", "music"),
        ("ich möchte Musik hören", "music"),
        ("Was läuft hier?", "now"),
        ("Was läuft da gerade?", "now"),
        ("Wer singt das?", "now"),
        ("spiel den Morgen-Mix in der Küche", "list"),
        ("spiel in der Küche den Morgen-Mix", "list"),
        ("Könntest du den Morgen-Mix anmachen?", "list"),
        ("spiel das Lied Paper Boats", "song"),
        ("Kannst du das Lied Paper Boats in der Küche spielen?", "song"),
        ("spiel etwas von Velvet Harbor", "artist"),
        ("Spiel Musik von Linkin Park", "artist"),
        ("Spiel Songsta", "songsta"),
        ("Spiel Songsta weiter", "songsta"),
        ("Songsta weiter", "songsta"),
        ("Songsta an", "songsta"),
        ("Spiel Songsta in der Küche", "songsta"),
        ("Spiel Songsta nur im Schlafzimmer", "songsta"),
        ("Kannst du Songsta im Schlafzimmer spielen?", "songsta"),
        ("Hol die Musik hierher", "songsta"),
        ("Bring die Musik ins Schlafzimmer", "songsta"),
        ("Musik in die Küche", "songsta"),
        ("Ich möchte Songsta hören", "songsta"),
        ("Spiel nur in der Küche den Morgen-Mix", "list"),
        ("Spiel im Schlafzimmer das Album Prime Time", "album"),
        ("Spiel nur im Schlafzimmer das Album Prime Time", "album"),
        ("Spiel nur im Schlafzimmer etwas von Velvet Harbor", "artist"),
        ("Spiel nur in der Küche Musik", "music"),
        ("Spiel etwas Jazz", "genre"),
        ("Spiel mir was Jazz", "genre"),
        ("Spiel das Genre Rock im Schlafzimmer", "genre"),
        ("Spiel etwas Musik", "music"),
        ("Spiel was anderes", "next"),
        ("play songsta", "songsta"),
        ("play songsta only in the Küche", "songsta"),
        ("move the music to the Küche", "songsta"),
        ("bring the music here", "songsta"),
        ("play some jazz", "genre"),
        ("play the next song in the Küche", "next"),
        ("play this song again", "again"),
        ("Pause in the Küche", "pause"),
        ("could you turn the music down a bit", "quieter"),
        ("stop", "stop"),
        ("play something by Velvet Harbor", "artist"),
        # As a small Whisper writes it down.
        ("Nächstes Lead.", "next"),
        ("Nächstes liegt im Schlafzimmer.", "next"),
        ("Nächster Sohn.", "next"),
        ("Vorherriges Lied.", "previous"),
        ("Vorherriges liegt.", "previous"),
        ("Spielt das Lied noch mal?", "again"),
        ("Spill den Morgenmix.", "list"),
        ("Spiel das Lieb Paper Boats", "song"),
        ("Spiel, das liegt nochmal an.", "again"),
        ("Macht die Musik aus.", "pause"),
        ("Mach etwas leise.", "quieter"),
        ("Spielmusik.", "music"),
        ("Musikaus.", "pause"),
        ("Spielsongstern.", "songsta"),
        ("Spiege Songster.", "songsta"),
        ("Sonst da weiter.", "songsta"),
        ("Mach Songstar an.", "songsta"),
        ("Spielsongs da im Schlafzimmer.", "songsta"),
        ("Spielsongs dann nur im Schlafzimmer.", "songsta"),
        ("Songs da in die Küche.", "songsta"),
        ("Spiel etwas jaz.", "genre"),
    ],
)
def test_what_one_says(voice, sentence: str, kind: str) -> None:
    assert heard(sentence, matcher(voice._sentences({name: None for name in NAMES}, AREAS, ("de", "en"))))[0] == kind


async def test_a_sentence_that_fits_twice_is_heard_once(voice) -> None:
    """Home Assistant starts all that match at the same time."""
    heard: list[str] = []

    def hears(name: str):
        async def hear(_input, _result):
            heard.append(name)
            return name

        return hear

    first, second = voice._heard_once(3, hears("steering")), voice._heard_once(9, hears("title"))
    said = SimpleNamespace(text="spiel das Lied weiter")
    title, steering = second(said, None), first(said, None)
    assert (await title, await steering) == (None, "steering") and heard == ["steering"]
    # Said again, or something else: nothing is left of it.
    assert await second(said, None) == "title" and voice._fits == {}


def test_only_the_languages_one_talks_to_home_assistant_in(voice) -> None:
    def pipelines(*languages: str, deaf: tuple[str, ...] = ()):
        found = [
            SimpleNamespace(language=lang, conversation_language=lang, stt_language=f"{lang}-XX", stt_engine="stt.qa")
            for lang in languages
        ] + [SimpleNamespace(language=lang, conversation_language=lang, stt_language=None, stt_engine=None) for lang in deaf]
        module = SimpleNamespace(async_get_pipelines=lambda _hass: found)
        return patch.dict(sys.modules, {"homeassistant.components.assist_pipeline": module})

    with pipelines("de"):
        assert voice._languages() == ("de",)
    with pipelines("en", "fr"):
        assert voice._languages() == ("en",)
    with pipelines("fr"):
        assert voice._languages() == ("en",)
    # The assistant Home Assistant begins with hears nothing: its language isn't spoken.
    with pipelines("de", deaf=("en",)):
        assert voice._languages() == ("de",)
        voice.link.lists = {"mixes": [{"id": "moment", "name": "Samstag Abend"}], "playlists": [], "liked": 3}
        names, _areas = voice._collect(voice._languages())
        assert {"Abend-Mix", "Samstag Abend", "Favoriten"} <= set(names) and not {"evening mix", "favorites"} & set(names)
    with pipelines(deaf=("de", "en")):
        assert voice._languages() == ("de", "en")
    with patch.dict(sys.modules, {"homeassistant.components.assist_pipeline": None}):
        assert voice._languages() == ("de", "en")
