"""What one can say to Songsta through Home Assistant's voice, in German and in English.

Templates as Home Assistant's sentence triggers take them: (one|of|these), [left out or not]. {listed} is one of
Songsta's own names: a mix, a playlist, the liked songs. {where} is where a place fits ("in der Küche"): it's filled
with the areas of Songsta's speakers, or goes; where something begins, "hier", "nur im Schlafzimmer", "in der Küche und im
Schlafzimmer" and "überall" fit, too. {to} is where the music goes ("in die Küche"), {in} a room that must be named ("in
der Küche"), {area} one by its name ("die Küche"): without areas, a sentence with one of these isn't there. {everywhere}
is every room ("überall"). Nothing here is a word one says to a language model too in the middle of a talk ("weiter",
"nochmal"): a sentence that Songsta takes never reaches it.

Two kinds of voice hear them. One writes down whatever is said (Whisper). The other learns fixed sentences
(Speech-to-Phrase) and takes all it hears for the nearest of them: the more it knows, the more often "Danke" is "das
vorige Lied". That one learns only SHORT; the many ways in FREELY are kept from it.
"""

from __future__ import annotations

import re

PREPOSITIONS_DE = ("in der", "im", "in", "auf dem", "auf der", "auf")
# Where the music goes: "in die Küche", "ins Bad", "nach oben".
TOWARDS_DE = ("in die", "ins", "in den", "nach", "auf die", "aufs")
# Every room Songsta has a speaker in: they all play along with the one where the music begins.
EVERYWHERE = {
    "de": ("überall", "im ganzen haus", "in der ganzen wohnung", "in allen räumen"),
    "en": ("everywhere", "in every room", "in all rooms", "all over the house"),
}

# What is asked for; where a sentence fits more than one, the first of them: one of Songsta's names, what's playing,
# the music steered, and at last any song, album or artist of the library, said to be one.
# ("stop" alone may mean the speaker's own words as well: only what one hears there ends.)
KINDS = (
    "list", "along", "apart", "songsta", "now", "wherever", "next", "previous", "again", "stop", "pause", "play", "louder", "quieter",
    "music", "song", "album", "artist", "genre",
)
# Where these begin something, "only there", "here and there" and "everywhere" fit as well.
BEGINNING = ("list", "songsta", "music", "song", "album", "artist", "genre")
# Where these end the music, "hier" and "überall" fit, too: "hier" ends it only there where other rooms play along.
ENDING = ("pause",)

SHORT: dict[str, dict[str, list[str]]] = {
    "de": {
        "list": [
            "(spiel|spiele) [den|die|das|meine|meinen|playlist|die playlist] {listed} [bitte]{where}",
            "mach [den|die|das|meine|meinen] {listed}{where} an",
        ],
        # The music that plays, here or in the room named too: the same song, along with it.
        "along": [
            "(spiel|spiele) [das|es|die musik|songsta] (hier auch|auch hier|auch {in}) [ab]",
            "(musik|songsta) (hier auch|auch hier|auch {in})",
            "nimm {area} dazu",
        ],
        # Not here any more (or there): the other rooms go on.
        "apart": [
            "(spiel|spiele) [die musik|songsta] (hier|{in}) nicht mehr",
            "[musik] (hier|{in}) nicht mehr",
            "keine musik mehr (hier|{in})",
            "hier keine musik mehr",
        ],
        # Songsta's music as it was: where it plays now (the computer), or where it stopped last.
        "songsta": [
            "(spiel|spiele) songsta [weiter] [bitte]{where}",
            "songsta{where} (an|weiter)",
            "mach songsta{where} an",
            "(hol|bring) die musik (hierher|hier her)",
            "(bring|hol) (die musik|songsta){to}",
            "(musik|songsta){to}",
            "(spiel|spiele) [songsta|die musik] (hier|{in}) weiter",
            "(spiel|spiele) [songsta|die musik] nur [noch] (hier|{in}) [weiter]",
            "nur noch (hier|{in}) [weiter]",
            "(spiel|spiele) [die musik] {everywhere} [weiter]",
            "(musik|songsta) {everywhere}",
        ],
        "now": [
            "was läuft [gerade|hier]{where}",
            "(welches lied|welcher song) (ist das|läuft gerade)",
            "was ist das für (ein lied|ein song|musik)",
            "wie heißt (das lied|dieses lied|der song|dieser song)",
            "wer singt das",
        ],
        "wherever": ["wo (läuft|spielt) [gerade] (songsta|die musik|musik)"],
        "next": [
            "(nächstes lied|nächster song|nächster titel) [bitte]{where}",
            "(spiel|spiele) (das nächste lied|den nächsten song|den nächsten titel) [bitte]{where}",
            "(überspringen|lied überspringen|song überspringen|dieses lied überspringen|diesen song überspringen)",
            "überspring (das lied|dieses lied|den song|diesen song)",
        ],
        "previous": [
            "(vorheriges lied|vorheriger song|vorheriger titel|letztes lied|letzter song|letzter titel) [bitte]{where}",
            "(spiel|spiele) (das vorherige lied|den vorherigen song|das letzte lied|den letzten song) [bitte]{where}",
            "(ein lied|einen song) zurück",
        ],
        "again": [
            "(spiel|spiele) (das lied|dieses lied|den song|diesen song) (nochmal|noch einmal|von vorne) [bitte]{where}",
            "(lied|song) wiederholen",
        ],
        "stop": ["(stopp|stop)"],
        "pause": [
            "pause{where}",
            "musik{where} (aus|stopp|pause|anhalten)",
            "musik aus{where}",
            "(mach|schalt|schalte) die musik{where} aus",
            "mach die musik aus{where}",
            "mach{where} die musik aus",
            "halt die musik{where} an",
        ],
        "play": [
            "(spiel|spiele) weiter",
            "musik{where} (weiter|fortsetzen)",
            "(spiel die musik|mach die musik){where} weiter",
        ],
        "louder": [
            "[etwas|musik] lauter [bitte]{where}",
            "mach [mal|etwas|die musik|die musik etwas] lauter{where}",
            "mach die musik{where} lauter",
        ],
        "quieter": [
            "[etwas|musik] leiser [bitte]{where}",
            "mach [mal|etwas|die musik|die musik etwas] leiser{where}",
            "mach die musik{where} leiser",
        ],
        "music": [
            "musik{where} an",
            "musik an{where}",
            "mach [die|etwas] musik{where} an",
            "mach{where} musik an",
            "(spiel|spiele) [etwas] musik [bitte]{where}",
        ],
    },
    "en": {
        "list": ["play [the|my|the playlist|my playlist] {listed} [please]{where}"],
        "songsta": [
            "(play|resume) songsta [please]{where}",
            "songsta on{where}",
            "(move|bring) the music (here|over here)",
            "(move|bring) (the music|songsta){to}",
            "(continue|keep playing) [songsta|the music] (here|{in})",
            "play [songsta|the music] only (here|{in})",
            "play [songsta|the music] {everywhere}",
            "(songsta|music) {everywhere}",
        ],
        "along": ["play [it|the music|songsta] (here|{in}) (too|as well)", "also play [it|the music|songsta] (here|{in})", "add {area}"],
        "apart": ["stop playing (here|{in})", "no more music (here|{in})"],
        "now": ["(what's|what is) playing{where}", "what song is this", "who sings this"],
        "wherever": ["where is (songsta|the music|music) playing"],
        "next": [
            "next (song|track) [please]{where}",
            "play the next (song|track) [please]{where}",
            "(skip|skip this song|skip this track)",
        ],
        "previous": [
            "(previous|last) (song|track) [please]{where}",
            "play the (previous|last) (song|track) [please]{where}",
            "go back one (song|track)",
        ],
        "again": ["play this (song|track) again", "repeat this (song|track)"],
        "stop": ["stop"],
        "pause": [
            "pause{where}",
            "(pause|stop) the music{where}",
            "turn off the music{where}",
            "turn the music off{where}",
            "music off{where}",
        ],
        "play": ["resume", "(resume|continue) the music{where}", "(resume|continue) playing{where}"],
        "louder": ["louder [please]{where}", "turn (it|the music) up{where}", "turn up the (music|volume){where}"],
        "quieter": ["quieter [please]{where}", "turn (it|the music) down{where}", "turn down the (music|volume){where}"],
        "music": ["play [some] music [please]{where}", "turn on the music{where}", "music on{where}"],
    },
}

_BIT_DE = "[etwas|was|ein bisschen|ein wenig|noch|noch etwas|noch ein bisschen|viel]"
_MAL = "[bitte|mal|doch|jetzt|bitte mal|mal bitte|doch mal|doch bitte|doch mal bitte|doch bitte mal]"
_MAKE_DE = "(mach|mache|schalt|schalte|stell|stelle|dreh|drehe)"
_PLAY_DE = "(spiel|spiele)"
_FOR_ME_DE = f"{_MAL} [(mir|uns) {_MAL}]"
_COULD_DE = "(kannst|könntest) du"
_WOULD_DE = "ich (möchte|will|würde gerne|würde gern) [jetzt]"
_GO_DE = f"[(spiel|spiele|mach|mache|spring|springe|spul|spule|geh|gehe|wechsel|wechsle|{_COULD_DE}|ich möchte|ich will) {_MAL}]"
_GOING_DE = "[(an|ab|spielen|abspielen|anmachen|hören|springen|wechseln){where}]"
_PLAYING_DE = "(spielen|abspielen|anmachen|starten)"
_OFF_DE = "(ausmachen|ausschalten|anhalten|stoppen|pausieren|beenden|abstellen)"
_ON_DE = "(weiter|fortsetzen|weiterspielen|weiter spielen|wieder an|wieder anmachen|wieder einschalten)"
_AGAIN_DE = "(nochmal|noch mal|noch einmal|von vorne|von vorn|von anfang an)"
_SONG_DE = "(lied|song|titel|track|stück)"
_THIS_DE = "(das|den|dieses|diesen)"
_SOME_DE = "[die|etwas|ein bisschen|ein wenig|irgendeine] musik"
_MY_DE = "[den|die|das|meine|meinen|unsere|unseren] [playlist|liste]"
_NEXT_DE = "(nächste|nächsten|nächster|nächstes)"
_LAST_DE = "(vorherige|vorherigen|vorheriger|vorheriges|vorige|vorigen|voriger|voriges|letzte|letzten|letzter|letztes)"
_PLEASE_DE = "[bitte{where}]"
_END_DE = f"{{where}} {_PLEASE_DE}"

_COULD_EN = "[can you|could you]"
_TURN_EN = "(turn|switch|shut)"
_BIT_EN = "[a bit|a little]"
_END_EN = "{where} [please{where}]"


def _volume_de(word: str, ways: str, change: str, changing: str, too: str) -> list[str]:
    what = "[(die musik|musik|das lied|den song|es|das|sie){where}]"
    return [
        f"[bitte] {_MAKE_DE} {_MAL}{{where}} {what} {_BIT_DE} {word}{_END_DE}",
        f"[bitte] {_COULD_DE} {_MAL}{{where}} {what} {_BIT_DE} {word} (machen|stellen|drehen){_END_DE}",
        f"[bitte] [die] musik{{where}} {_BIT_DE} {word} [machen|stellen|drehen]{_END_DE}",
        f"{_MAL} {_BIT_DE} {word}{_END_DE}",
        f"[bitte] {_MAKE_DE} {_MAL}{{where}} die (musik|lautstärke){{where}} {_BIT_DE} {ways}{_END_DE}",
        f"[bitte] [die] lautstärke{{where}} {_BIT_DE} ({ways}|{changing}){_END_DE}",
        f"[bitte] {change} {_MAL}{{where}} die lautstärke{_END_DE}",
        f"[die] musik ist {_BIT_DE} zu {too}{{where}}",
    ]


def _volume_en(words: str, way: str, change: str) -> list[str]:
    return [
        f"[please] {_COULD_EN} (turn|make) (it|the music|the song|the volume){{where}} {words} {_BIT_EN}{_END_EN}",
        f"[please] {_BIT_EN} {words}{_END_EN}",
        f"[please] {_COULD_EN} turn (it|this|the music|the song|the volume){{where}} {way} {_BIT_EN}{_END_EN}",
        f"[please] {_COULD_EN} turn {way} the (music|song|volume) {_BIT_EN}{_END_EN}",
        f"[please] {_COULD_EN} {change} the volume {_BIT_EN}{_END_EN}",
        f"volume {way}{_END_EN}",
    ]


# The same and more, said as one likes. (A template gives a sentence one way to fit, not two: see voice.py.)
FREELY: dict[str, dict[str, list[str]]] = {
    "de": {
        "list": [
            f"[bitte] (spiel|spiele|starte|mach|mache) {_FOR_ME_DE}{{where}} {_MY_DE} {{listed}}{{where}} [(an|ab){{where}}] {_PLEASE_DE}",
            f"[bitte] {_COULD_DE} {_FOR_ME_DE}{{where}} {_MY_DE} {{listed}}{{where}} {_PLAYING_DE}{_END_DE}",
            f"{_WOULD_DE} {_MY_DE} {{listed}} hören{_END_DE}",
        ],
        "songsta": [
            f"[bitte] (spiel|spiele|starte|mach|mache) {_MAL}{{where}} songsta{{where}} [(an|weiter){{where}}] {_PLEASE_DE}",
            f"[bitte] {_COULD_DE} {_MAL}{{where}} songsta{{where}} (spielen|anmachen|starten|weiterspielen|weiter spielen){_END_DE}",
            f"{_WOULD_DE} songsta hören{_END_DE}",
            f"{_MAL} songsta{{where}} (an|weiter|fortsetzen){_END_DE}",
            f"[bitte] (hol|hole|bring|bringe) {_MAL} (die musik|songsta) (hierher|hier her|zu mir|her){_END_DE}",
            f"[bitte] (hol|hole|bring|bringe|schick|schicke) {_MAL} (die musik|songsta){{to}} {_PLEASE_DE}",
            f"[bitte] (die musik|musik|songsta){{to}} {_PLEASE_DE}",
            f"[bitte] {_COULD_DE} {_MAL} (die musik|songsta) (hierher|hier her|zu mir) (holen|bringen){_END_DE}",
            f"[bitte] {_COULD_DE} {_MAL} (die musik|songsta){{to}} (holen|bringen|schicken) [bitte]",
            # As a small Whisper runs "spiel Songsta" together.
            "[bitte] (spielsongsta|spielsongster|spielsongstern|spiesongsta|spielsongs da|spielsongs dann) [weiter]{where} [bitte]",
            # Here (or there) and nowhere else, or everywhere.
            f"[bitte] (spiel|spiele|mach|mache) {_MAL} [songsta|die musik|musik] (hier|{{in}}) weiter [bitte]",
            f"[bitte] (spiel|spiele) {_MAL} [songsta|die musik|musik] nur [noch] (hier|{{in}}) [weiter|ab] [bitte]",
            "[bitte] nur noch (hier|{in}) [musik|spielen|weiter] [bitte]",
            f"[bitte] (spiel|spiele|mach|mache) {_MAL} [songsta|die musik|musik] {{everywhere}} [an|weiter|ab] [bitte]",
            "[bitte] (die musik|musik|songsta) {everywhere} [an] [bitte]",
            f"[bitte] {_COULD_DE} {_MAL} [songsta|die musik|musik] {{everywhere}} (spielen|anmachen|laufen lassen) [bitte]",
        ],
        "along": [
            f"[bitte] (spiel|spiele|mach|mache) {_MAL} [das|es|die musik|musik|songsta|das gleiche|dasselbe] (hier auch|auch hier|auch {{in}}|hier mit|{{in}} mit) [ab|an|weiter] [bitte]",
            f"[bitte] {_COULD_DE} {_MAL} [das|es|die musik|musik|songsta] (hier auch|auch hier|auch {{in}}) (spielen|abspielen|laufen lassen|anmachen) [bitte]",
            "[bitte] (die musik|musik|songsta) (hier auch|auch hier|auch {in}) [bitte]",
            f"[bitte] (nimm|hol|hole) {_MAL} {{area}} (dazu|mit dazu|mit rein|auch dazu) [bitte]",
            f"{_WOULD_DE} (das|die musik|songsta) (hier auch|auch hier|auch {{in}}) hören",
            "[bitte] (das gleiche|dasselbe|das selbe) (hier|auch hier|hier auch|auch {in}|{in}) [bitte]",
        ],
        "apart": [
            f"[bitte] (spiel|spiele) {_MAL} [die musik|musik|songsta] (hier|{{in}}) nicht mehr [ab|weiter] [bitte]",
            "[bitte] (hier|{in}) [bitte] keine musik mehr [bitte]",
            "[bitte] keine musik mehr (hier|{in}) [bitte]",
            f"[bitte] (nimm|lass) {_MAL} {{area}} (raus|weg) [bitte]",
            f"[bitte] (spiel|spiele) {_MAL} ohne {{area}} weiter [bitte]",
        ],
        "now": [
            "was läuft (da|denn|denn da|denn hier|denn gerade|da gerade|hier gerade|gerade da|gerade hier|jetzt|jetzt gerade|grade|im moment|für musik|für eine musik|für ein lied|für ein song){where}",
            "was (spielt|spielst du) (da|hier|gerade|grade|jetzt|denn da|denn gerade|da gerade|hier gerade){where}",
            "was (höre|hör) ich (da|hier|gerade|da gerade|gerade da|hier gerade){where}",
            "was ist das für (ein|eine) (lied|song|titel|track|stück|musik) [da|hier|gerade]",
            "(welches|welcher|welche) (lied|song|titel|track|stück|musik) (ist das|läuft|läuft da|läuft hier|läuft denn|läuft gerade|läuft da gerade|läuft denn gerade|spielt|spielt da|spielt gerade){where}",
            "was für (ein|eine) (lied|song|titel|track|stück|musik) (ist das|läuft|läuft da|läuft hier|läuft gerade|läuft da gerade){where}",
            "wie heißt (das|dieses) (lied|stück) [da|hier|gerade]",
            "wie heißt (der|dieser) (song|titel|track) [da|hier|gerade]",
            "von wem ist (das|dieses) (lied|stück)",
            "von wem ist (der|dieser) (song|titel|track)",
            "wer singt (da|hier|gerade|da gerade|hier gerade|das da|das lied|dieses lied|den song|diesen song)",
        ],
        "wherever": [
            "[und] wo (läuft|spielt|ist) [denn] [gerade|jetzt] (songsta|die musik|musik) [gerade|jetzt]",
            "(in welchen räumen|in welchem raum|wo überall) (läuft|spielt) [denn] [gerade|jetzt] (songsta|die musik|musik) [gerade|jetzt]",
        ],
        "next": [
            f"[bitte] {_GO_DE}{{where}} [das|den|zum|ein|einen] {_NEXT_DE} {_SONG_DE}{{where}} {_GOING_DE} {_PLEASE_DE}",
            f"[bitte] (überspring|überspringe|überspringen) [mal|doch mal|{_MAL} {_THIS_DE}|{_MAL} [{_THIS_DE}] {_SONG_DE}]{_END_DE}",
            f"[bitte] (skip|skippe) {_MAL} {_THIS_DE} {_SONG_DE}{_END_DE}",
            f"[bitte] [{_COULD_DE} {_MAL}] [{_THIS_DE}] {_SONG_DE}{{where}} (überspringen|skippen){_END_DE}",
            f"[bitte] {_GO_DE}{{where}} (ein|einen) (lied|song|titel|track){{where}} (weiter|vor){_END_DE}",
            f"[bitte] [ich mag] {_THIS_DE} {_SONG_DE} nicht{_END_DE}",
            f"[bitte] nicht (dieses|diesen) {_SONG_DE} [bitte]",
            f"[bitte] {_GO_DE}{{where}} (ein anderes|einen anderen) {_SONG_DE}{{where}} {_GOING_DE} {_PLEASE_DE}",
            f"[bitte] {_PLAY_DE} {_MAL}{{where}} (was|etwas) anderes{_END_DE}",
        ],
        "previous": [
            f"[bitte] {_GO_DE} [nochmal|noch mal|noch einmal]{{where}} [das|den|zum|zurück zum] {_LAST_DE} {_SONG_DE}{{where}} [(nochmal|noch mal|noch einmal){{where}}] {_GOING_DE} {_PLEASE_DE}",
            f"[bitte] {_GO_DE}{{where}} (ein|einen) (lied|song|titel|track){{where}} (zurück|zurückspringen|zurückspulen|zurückgehen){_END_DE}",
        ],
        "again": [
            f"[bitte] (spiel|spiele|mach|mache) {_MAL}{{where}} {_THIS_DE} {_SONG_DE}{{where}} {_AGAIN_DE}{{where}} [(an|ab){{where}}] {_PLEASE_DE}",
            f"[bitte] [{_COULD_DE} {_MAL}] {_THIS_DE} {_SONG_DE}{{where}} {_AGAIN_DE} [spielen|abspielen|anmachen|hören]{_END_DE}",
            f"[bitte] {_PLAY_DE} {_MAL}{{where}} (nochmal|noch mal|noch einmal) {_THIS_DE} {_SONG_DE}{_END_DE}",
            f"[bitte] (wiederhol|wiederhole) {_MAL}{{where}} {_THIS_DE} {_SONG_DE}{_END_DE}",
            f"[bitte] [{_COULD_DE} {_MAL}] {_THIS_DE} {_SONG_DE}{{where}} wiederholen{_END_DE}",
        ],
        "pause": [
            f"[bitte] {_MAKE_DE} {_MAL}{{where}} [die] (musik|wiedergabe){{where}} (aus|ab){_END_DE}",
            f"[bitte] (halt|halte) {_MAL}{{where}} die (musik|wiedergabe){{where}} an{_END_DE}",
            f"[bitte] (pausier|pausiere|stopp|stoppe|stop|beende|unterbrich) {_MAL}{{where}} [die|das|den] (musik|wiedergabe|lied|song){_END_DE}",
            f"[bitte] [die] (musik|wiedergabe){{where}} (aus|stopp|stop|pause|{_OFF_DE}){_END_DE}",
            f"[bitte] {_COULD_DE} {_MAL}{{where}} [die] (musik|wiedergabe){{where}} {_OFF_DE}{_END_DE}",
            f"[bitte] (hör|höre) {_MAL} auf [musik] zu spielen{_END_DE}",
            f"[bitte] (mach|mache) {_MAL}{{where}} pause{_END_DE}",
            "[bitte] (musikaus|musikauss) [bitte]",
        ],
        "play": [
            f"[bitte] {_PLAY_DE} {_MAL}{{where}} [(die musik|musik|das lied|den song){{where}}] weiter{_END_DE}",
            f"[bitte] {_MAKE_DE} {_MAL}{{where}} [die] musik{{where}} (weiter|wieder an){_END_DE}",
            f"[bitte] [die] (musik|wiedergabe){{where}} {_ON_DE}{_END_DE}",
            f"[bitte] {_COULD_DE} {_MAL}{{where}} [die] (musik|wiedergabe){{where}} {_ON_DE}{_END_DE}",
            f"[bitte] (setz|setze) {_MAL}{{where}} die (musik|wiedergabe){{where}} fort{_END_DE}",
            f"[bitte] (weiterspielen|weiter spielen|weiter mit der musik){_END_DE}",
            f"[bitte] lass {_MAL} die musik{{where}} (weiterlaufen|weiter laufen|weiterspielen|weiter spielen){_END_DE}",
        ],
        "louder": _volume_de("lauter", "(hoch|höher|rauf)", "(erhöh|erhöhe)", "erhöhen", "leise"),
        "quieter": _volume_de(
            "leiser", "(runter|niedriger)", "(senk|senke|verringer|verringere|reduzier|reduziere)", "senken|verringern|reduzieren", "laut"
        ),
        "music": [
            f"[bitte] (mach|mache|schalt|schalte) {_MAL}{{where}} {_SOME_DE}{{where}} an{_END_DE}",
            f"[bitte] (spiel|spiele|starte) {_FOR_ME_DE}{{where}} {_SOME_DE}{{where}} [ab{{where}}] {_PLEASE_DE}",
            f"[bitte] {_COULD_DE} {_FOR_ME_DE}{{where}} {_SOME_DE}{{where}} {_PLAYING_DE}{_END_DE}",
            f"[bitte] musik{{where}} {_PLAYING_DE}{_END_DE}",
            f"{_WOULD_DE} {_SOME_DE} hören{_END_DE}",
            "[bitte] spielmusik{where} [bitte]",
        ],
        "song": [
            f"[bitte] {_PLAY_DE} {_FOR_ME_DE}{{where}} (das lied|den song|den titel|den track|das stück) {{songsta_name}}",
            f"[bitte] {_COULD_DE} {_FOR_ME_DE}{{where}} (das lied|den song|den titel|den track|das stück) {{songsta_name}} {_PLAYING_DE} [bitte]",
        ],
        "album": [
            f"[bitte] {_PLAY_DE} {_FOR_ME_DE}{{where}} (das album|die platte) {{songsta_name}}",
            f"[bitte] {_COULD_DE} {_FOR_ME_DE}{{where}} (das album|die platte) {{songsta_name}} {_PLAYING_DE} [bitte]",
        ],
        "artist": [
            f"[bitte] {_PLAY_DE} {_FOR_ME_DE}{{where}} [etwas|was|musik|die musik|lieder|songs] (von|vom) {{songsta_name}}",
            f"[bitte] {_COULD_DE} {_FOR_ME_DE}{{where}} (etwas|was|musik|lieder|songs) (von|vom) {{songsta_name}} {_PLAYING_DE} [bitte]",
        ],
        # "Spiel etwas Jazz": a genre, or else whatever Songsta finds by that name.
        "genre": [
            f"[bitte] {_PLAY_DE} {_FOR_ME_DE}{{where}} [etwas|was|musik] (aus dem genre|vom genre|das genre|genre) {{songsta_name}}",
            f"[bitte] {_PLAY_DE} {_FOR_ME_DE}{{where}} (etwas|was|ein bisschen|ein wenig) {{songsta_name}}",
        ],
    },
    "en": {
        "list": [
            f"[please] {_COULD_EN} (play|start|put on) [the|my|our] [playlist] {{listed}}{_END_EN}",
            "i (want|would like) to (hear|listen to) [the|my|our] [playlist] {listed}{where}",
        ],
        "songsta": [
            f"[please] {_COULD_EN} (play|resume|continue|start|put on|turn on) songsta{_END_EN}",
            f"[please] {_COULD_EN} (move|bring|send|take) (the music|songsta) (here|over here|to me){_END_EN}",
            f"[please] {_COULD_EN} (move|bring|send|take) (the music|songsta){{to}} [please]",
            f"[please] {_COULD_EN} (continue|keep playing) [songsta|the music] (here|{{in}}) [please]",
            f"[please] {_COULD_EN} play [songsta|the music] only (here|{{in}}) [please]",
            f"[please] {_COULD_EN} (play|put on) [songsta|the music|music] {{everywhere}} [please]",
        ],
        "along": [
            f"[please] {_COULD_EN} [also] play (it|this|the music|songsta) (here|{{in}}) (too|as well) [please]",
            f"[please] {_COULD_EN} also play (it|this|the music|songsta) (here|{{in}}) [please]",
            f"[please] {_COULD_EN} add {{area}} [to the music] [please]",
        ],
        "apart": [
            f"[please] {_COULD_EN} stop playing (here|{{in}}) [please]",
            f"[please] {_COULD_EN} (drop|leave out) {{area}} [please]",
            f"[please] {_COULD_EN} keep playing without {{area}} [please]",
        ],
        "now": [
            "(what's|what is) playing (now|right now|here|at the moment){where}",
            "(what|which) song is (this|that|playing|playing now|playing right now|on){where}",
            "(what's|what is) this song [called]",
            "(what's|what is) the name of this song",
            "who (sings|is singing) [this|that|this song|that song]",
            "who is this song by",
        ],
        "wherever": ["where is (songsta|the music|music) playing [now|right now]", "(which rooms is|in which rooms is) (songsta|the music) playing [in]"],
        "next": [
            f"[please] {_COULD_EN} (play|start|skip to|jump to|move to) [the] next (song|track|one){_END_EN}",
            f"[please] [go to] the next (song|track){_END_EN}",
            f"[please] {_COULD_EN} skip (this|that|the) (song|track){_END_EN}",
            f"[please] {_COULD_EN} play (another|a different) (song|track|one){_END_EN}",
            f"[please] play something else{_END_EN}",
            "i don't like this (song|track)",
        ],
        "previous": [
            f"[please] {_COULD_EN} (play|start) [the] (previous|last) (song|track|one) [again]{_END_EN}",
            f"[please] [go back to|go to|back to] the (previous|last) (song|track){_END_EN}",
            f"[please] go back (one|a) (song|track){_END_EN}",
        ],
        "again": [
            f"[please] {_COULD_EN} (play|start) (this|that|the) (song|track) (again|over|once more|from the start|from the beginning){_END_EN}",
            f"[please] {_COULD_EN} (repeat|restart|replay) (this|that|the) (song|track){_END_EN}",
        ],
        "pause": [
            f"[please] {_COULD_EN} (pause|stop|end) [the|this] (music|song|track|playback){_END_EN}",
            f"[please] {_COULD_EN} {_TURN_EN} off the music{_END_EN}",
            f"[please] {_COULD_EN} {_TURN_EN} the music{{where}} off{_END_EN}",
            f"[please] {_COULD_EN} stop playing [music|the music]{_END_EN}",
        ],
        "play": [
            f"[please] {_COULD_EN} (resume|continue|unpause|keep) (playing|the music|music|the song|playback){_END_EN}",
            f"[please] {_COULD_EN} (turn|switch|put) the music{{where}} back on{_END_EN}",
        ],
        "louder": _volume_en("louder", "up", "(raise|increase)"),
        "quieter": _volume_en("(quieter|softer)", "down", "(lower|decrease|reduce)"),
        "music": [
            f"[please] {_COULD_EN} (play|start|put on|turn on|switch on) [me|us] [some|the] music{_END_EN}",
            f"[please] {_COULD_EN} (turn|switch|put) the music{{where}} on{_END_EN}",
            "i (want|would like) to (hear|listen to) [some] music{where}",
        ],
        "song": [f"[please] {_COULD_EN} play the (song|track) {{songsta_name}}"],
        "album": [f"[please] {_COULD_EN} play the album {{songsta_name}}"],
        "artist": [f"[please] {_COULD_EN} play [me|us] (something|some|music|some music|songs|some songs) (by|from) {{songsta_name}}"],
        "genre": [f"[please] {_COULD_EN} play [me|us] (some|the genre|some music from the genre) {{songsta_name}}"],
    },
}

# How a small Whisper writes some of these words down: "nächstes Lead", "vorherriges Lied", "macht die Musik aus". In
# the sentences above nobody would mean anything else by them.
MISHEARD: dict[str, dict[str, tuple[str, ...]]] = {
    "de": {
        "lied": ("lead", "leid", "lieb", "liegt", "sleet", "sliet"),
        "song": ("sohn", "zone"),
        "vorherige": ("vorherrige",),
        "vorherigen": ("vorherrigen",),
        "vorheriger": ("vorherriger",),
        "vorheriges": ("vorherriges", "vorherreges"),
        "spiel": ("spielt", "spielet", "spill", "spie", "spiege", "spiel in"),
        "spiele": ("spielen",),
        "mach": ("macht",),
        "leiser": ("leise",),
        "songsta": ("songster", "songstar", "songstern", "songs da", "sonst da"),
    },
}

# Begins every one of them. To Home Assistant it's two ways to begin, and the first is nothing at all. A voice that learns
# sentences leaves both out, the blank and the placeholder that it has no words for, and with them what follows.
UNLEARNED = "(  |qq{songsta_unlearned})"


def freely(language: str, template: str) -> str:
    """A template of FREELY as Home Assistant gets it: with the misheard words, and nothing of it to be learned."""
    # ("Das liegt nicht" is a sentence of its own.)
    misheard = {} if " nicht" in template else MISHEARD.get(language, {})

    def ways(word: re.Match[str]) -> str:
        return f"({'|'.join((word[0], *misheard[word[0]]))})" if word[0] in misheard else word[0]

    return UNLEARNED + re.sub(r"\w+", ways, template)
