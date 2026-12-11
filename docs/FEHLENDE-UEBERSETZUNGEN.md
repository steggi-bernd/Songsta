# Fehlende Übersetzungen

Stand: 2026-12-11T19:51:56.385Z. Automatisch aus dem aktuellen Desktop- und Handy-Quelltext sowie allen neun Wörterbüchern ermittelt.

Englisch ist die Quellsprache. Ein fehlender englischer Wörterbucheintrag verwendet den vorhandenen englischen Quelltext und zählt hier nicht als fehlende Übersetzung. Markennamen und absichtlich unveränderte Fachbegriffe brauchen eine redaktionelle Einordnung. Gleichlautende gültige Übersetzungen werden nicht pauschal als Fehler behandelt.

## Umfang

- 2488 direkt nachgewiesene Texte aus T-Aufrufen, einschließlich einfacher Anführungszeichen, mehrzeiliger Aufrufe, statischer Templates und bedingter Zweige.
- 0 zusätzliche bekannte Beschriftungskandidaten aus indirekt übersetzten Datenstrukturen.
- 0 unterschiedliche Schlüssel mit mindestens einem fehlenden Spracheintrag.
- 0 Wörterbucheinträge mit abweichenden Platzhaltern.

| Sprache | Fehlende direkte Texte | Fehlende indirekte Kandidaten |
|---|---:|---:|
| de | 0 | 0 |
| es | 0 | 0 |
| fr | 0 | 0 |
| it | 0 | 0 |
| ja | 0 | 0 |
| pt-BR | 0 | 0 |
| ru | 0 | 0 |
| zh-Hans | 0 | 0 |

## Vollständige Liste fehlender Einträge

„Neu“ bezeichnet einen direkten T-Schlüssel, der in der erfassten T-Inventur des Tags v2.0.0 noch nicht vorkam. Es ist keine Aussage darüber, wann die Funktion insgesamt eingeführt wurde. Die Zeilen verweisen auf den geprüften lokalen Stand.

| Quelltext / Schlüssel | Fehlende Sprachen | Art / neu seit 2.0 | Fundstellen |
|---|---|---|---|

## Texte außerhalb von T – manuell prüfen

Dies sind Kandidaten aus sichtbaren JSX-Texten und Beschriftungsattributen. Symbole, Namen, Abkürzungen und rein technische Texte können absichtlich unverändert bleiben. Variablen aus Musiktags werden nicht übersetzt.

| Text | Art | Fundstelle |
|---|---|---|
| Songsta | JSX | src/components/SetupPages.tsx:283 |
| Jellyfin | JSX | src/views/HomeAssistantView.tsx:994 |
| Home Assistant | JSX | src/views/HomeAssistantView.tsx:1036 |
| Home Assistant | title | src/views/HomeAssistantView.tsx:1079 |
| http://192.168.1.20:8096 | placeholder | src/views/JellyfinView.tsx:69 |
| http://192.168.1.20:4533 | placeholder | src/views/SubsonicView.tsx:63 |
| http://your-server:8096 | placeholder | mobile/src/screens/ConnectScreen.tsx:72 |
| http://your-server:8096 | placeholder | mobile/src/screens/SetupScreen.tsx:80 |
| Songsta | JSX | mobile/src/screens/SetupScreen.tsx:217 |

## Absichtlich unveränderte Begriffe

Aus den Pflichtlücken ausgeschlossen: `+{range} dB`, `AAC {kbps} kbps`, `Automix`, `Automix: {reason}`, `Discord`, `Esc`, `Exportify`, `FFmpeg`, `Genius`, `HI-RES`, `Hz`, `Jellyfin`, `Jellyfin{reach}`, `MP3 192 kbps`, `Navidrome`, `Navidrome{reach}`, `Playlist1.json`, `Replay`, `Songsta`, `Songsta {APP_VERSION}`, `Spotify`, `Wikipedia`, `YourLibrary.json`, `dB`, `exportify.net`, `{bandLabel} Hz`, `−{range} dB`. Deutsch verwendet außerdem etablierte Begriffe wie „Equalizer“ unverändert. „Equalizer“ bleibt für andere Sprachen als fehlender Eintrag gelistet; die Sprachredaktion kann das im Einzelfall bestätigen.

## Eingebaute HA-Seite und native HA-Integration

Die neue Seite unter Einstellungen → Erweiterungen → Home Assistant ist in der obigen App-Inventur enthalten. `custom_components/songsta` liegt inzwischen vor. Die eigene HA-Oberfläche hat getrennte Wörterbücher; ihre derzeit gelieferten Sprachen sind Englisch und Deutsch.
Die 30 Einträge von strings.json sind in beiden HA-Wörterbüchern geprüft: 0 fehlende Einträge und 0 Platzhalterabweichungen. Für es/fr/it/ja/pt-BR/ru/zh-Hans gibt es dort noch keine eigenen Sprachdateien. Die folgende Liste zeigt den Umfang einer späteren Erweiterung auf diese Sprachen; diese Einträge sind nicht in den App-Zahlen oben enthalten.

| HA-Schlüssel | Englischer Text | Noch ohne eigene HA-Sprachdatei |
|---|---|---|
| config.step.user.title | Find Songsta's sync service | es, fr, it, ja, pt-BR, ru, zh-Hans |
| config.step.user.description | Songsta's sync service runs next to your Jellyfin server. It wasn't found by itself: give its address. | es, fr, it, ja, pt-BR, ru, zh-Hans |
| config.step.user.data.url | Address of the sync service | es, fr, it, ja, pt-BR, ru, zh-Hans |
| config.step.user.data_description.url | For example http://192.168.1.10:8196 | es, fr, it, ja, pt-BR, ru, zh-Hans |
| config.step.code.title | Link Songsta | es, fr, it, ja, pt-BR, ru, zh-Hans |
| config.step.code.description | Found Songsta's sync service at {url}.  In Songsta on your computer, open Settings → Extensions → Home Assistant → Connect, and enter the six-digit code shown there. | es, fr, it, ja, pt-BR, ru, zh-Hans |
| config.step.code.data.code | Code from Songsta | es, fr, it, ja, pt-BR, ru, zh-Hans |
| config.step.reauth_confirm.title | Link Songsta again | es, fr, it, ja, pt-BR, ru, zh-Hans |
| config.step.reauth_confirm.description | Songsta at {url} no longer takes this Home Assistant's key: it was disconnected there, or another Home Assistant was linked.  Get a new code in Songsta (Settings → Extensions → Home Assistant) and enter it here. | es, fr, it, ja, pt-BR, ru, zh-Hans |
| config.step.reauth_confirm.data.code | Code from Songsta | es, fr, it, ja, pt-BR, ru, zh-Hans |
| config.error.invalid_url | That isn't an address. | es, fr, it, ja, pt-BR, ru, zh-Hans |
| config.error.cannot_connect | Nothing answers there. | es, fr, it, ja, pt-BR, ru, zh-Hans |
| config.error.no_home_assistant | This sync service has no Home Assistant link yet: update it. | es, fr, it, ja, pt-BR, ru, zh-Hans |
| config.error.invalid_code | That code doesn't fit. Codes hold for ten minutes and work once. | es, fr, it, ja, pt-BR, ru, zh-Hans |
| config.error.too_many_tries | Too many wrong codes: try again in a few minutes. | es, fr, it, ja, pt-BR, ru, zh-Hans |
| config.abort.already_configured | Songsta is already set up. | es, fr, it, ja, pt-BR, ru, zh-Hans |
| config.abort.reauth_successful | Linked again. | es, fr, it, ja, pt-BR, ru, zh-Hans |
| entity.sensor.now_playing.name | Now playing | es, fr, it, ja, pt-BR, ru, zh-Hans |
| services.play.name | Play | es, fr, it, ja, pt-BR, ru, zh-Hans |
| services.play.description | Plays a mix, a playlist, your liked songs, an album, an artist or a song from Songsta, by name. | es, fr, it, ja, pt-BR, ru, zh-Hans |
| services.play.fields.what.name | What | es, fr, it, ja, pt-BR, ru, zh-Hans |
| services.play.fields.what.description | A name as you'd say it: "Morgen-Mix", "Lange Abende", "Lieblingssongs", an album, an artist or a song. | es, fr, it, ja, pt-BR, ru, zh-Hans |
| services.play.fields.shuffle.name | Shuffle | es, fr, it, ja, pt-BR, ru, zh-Hans |
| services.play.fields.shuffle.description | Shuffled. Without it, liked songs and artists are shuffled, everything else plays in order. | es, fr, it, ja, pt-BR, ru, zh-Hans |
| services.play_mix.name | Start a mix | es, fr, it, ja, pt-BR, ru, zh-Hans |
| services.play_mix.description | Starts one of Songsta's mixes; without a name, the mix of the moment: what you usually play around now. | es, fr, it, ja, pt-BR, ru, zh-Hans |
| services.play_mix.fields.mix.name | Mix | es, fr, it, ja, pt-BR, ru, zh-Hans |
| services.play_mix.fields.mix.description | The mix's name. Empty for the mix of the moment. | es, fr, it, ja, pt-BR, ru, zh-Hans |
| services.play_mix.fields.shuffle.name | Shuffle | es, fr, it, ja, pt-BR, ru, zh-Hans |
| services.play_mix.fields.shuffle.description | Shuffled. | es, fr, it, ja, pt-BR, ru, zh-Hans |

Backend-Protokollfehler und einige dynamische Sprach-Antworten sind eine zusätzliche Übersetzungsgrenze. MQTT und Music Assistant sind im aktuellen Quellstand konfigurierbare Adapter-Schnittstellen; eine beliebige Plugin-Installation wird dadurch nicht bereitgestellt.

## Grenzen

Dynamische T-Ausdrücke (z. B. T(label)) lassen sich ohne Laufzeitdaten nicht vollständig auflösen. Bekannte Titel-/Label-Werte werden als indirekte Kandidaten separat mitgeführt. Native Betriebssystemdialoge, Backend-Protokollfehler und physische Geräteabläufe werden durch diesen Audit nicht vollständig erfasst. Die maschinenlesbare Datei enthält zusätzlich alle dynamischen Aufrufe, Platzhalterbefunde und die eigene HA-Inventur.

Reproduzieren: `node scripts/qa-i18n-audit.mjs`. Rohdaten: `.test-build/qa-i18n-audit.json`.
