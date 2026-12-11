# Lokalisierung im lokalen Build

Stand: 27. November 2026.

Die neun Wörterbücher aus [localization/intl-first-pass-2026-11-23](https://github.com/steggi-bernd/Songsta/tree/localization/intl-first-pass-2026-11-23/localization-drafts) sind in Desktop und dem gemeinsamen Sprachmodul der Handy-App eingebunden: Deutsch, Englisch, Spanisch, Französisch, Italienisch, Japanisch, Portugiesisch (Brasilien), Russisch und Chinesisch (vereinfacht).

## Verhalten

- Einstellungen → Anzeige → Sprache bietet alle neun Sprachen an. Ein Wechsel lädt die Oberfläche neu; auf dem Handy gilt der vorhandene App-Neustart.
- Die Auswahl wird gespeichert. Automatisch folgt der Systemsprache. Nicht unterstützte Sprachen verwenden Englisch.
- `pt-BR` bezeichnet ausdrücklich die brasilianische Variante. Ein unspezifisches `pt` verwendet diese; `pt-PT` verwendet automatisch Englisch. Brasilianisches Portugiesisch bleibt manuell wählbar.
- `zh-Hans`, `zh-CN` und `zh-SG` werden als vereinfachtes Chinesisch erkannt. Traditionelles Chinesisch (`zh-Hant`, Taiwan, Hongkong) und ein unbestimmtes `zh` erhalten automatisch Englisch. Vereinfachtes Chinesisch bleibt manuell wählbar.
- Datums- und Zahlenformate folgen der gewählten Oberflächensprache. Eine passende Systemregion wird beibehalten. Das HTML-Sprachattribut wird ebenfalls gesetzt.
- Die Electron-Sprachpakete für diese Sprachen sind im Build registriert. Native Dialoge und Menütexte außerhalb der Wörterbücher sowie der Windows-Installer sind damit nicht vollständig redaktionell übersetzt.

## Übernommene Texte und lokale Ergänzungen

Jedes importierte Wörterbuch enthält die 2.045 Schlüssel des Fork-Snapshots. Deutsch enthält zusätzlich die 84 neueren lokalen Schlüssel, unter anderem für Song DNA, Passagensuche und Genre-Bearbeitung. Diese Ergänzungen wurden beim Import erhalten. In den anderen Sprachpaketen fehlen sie derzeit; dort erscheint der englische Quelltext. Die Angabe „2.045 Schlüssel“ bedeutet deshalb keine vollständige Übersetzung aller aktuellen Funktionen.

Nachtrag 6. Dezember 2026: Die sieben übersetzten Sprachen haben 368 neuere Texte bekommen, unter anderem für Profile, Koppeln, Song DNA, Genres und die Playlist-Bearbeitung. Grundlage war ein geprüfter und überarbeiteter Übersetzungsentwurf. Die Texte stehen jeweils am Ende der Sprachdatei. Ohne Übersetzung bleiben die rund 40 Texte des Spotify-Imports und alles, was nach dem 5. Dezember dazugekommen ist. Diese Texte erscheinen weiterhin englisch. Deutsche Altschlüssel, die der Code nicht mehr verwendet, wurden nicht übersetzt.

Englisch verwendet nun ebenfalls das vollständige Wörterbuch: redaktionelle Verbesserungen werden als Werte angezeigt, ohne die bisherigen englischen Lookup-Schlüssel zu verändern. Fünf im englischen Draft nicht aufgelöste `swipe.*`-Werte wurden durch die bisherigen lesbaren Beschriftungen ersetzt.

Die Sprachdateien bleiben ein redaktioneller Erststand. Eine Prüfung durch Muttersprachler und die Sichtprüfung auf den jeweiligen Mobilgeräten stehen aus.

## Anpassungen für die Integration

`src/lib/i18n.ts` registriert die Sprachen, prüft gespeicherte Werte und löst fehlende Übersetzungen zuerst über das englische Wörterbuch auf. Desktop und Handy verwenden dasselbe Modul.

`src/lib/counts.ts` stellt `countText(n, noun)` für stabile Mengentexte bereit. `Intl.PluralRules` entscheidet über die Form; Russisch hat eigene Formen für one/few/many/other, Japanisch und Chinesisch verwenden passende Zählkonstruktionen. Bestehende Aufrufe von `plural(n, T(one), T(many))` werden über eine Übergangsschicht unterstützt. Neue Meldungen sollten vollständige Sätze mit eigenen Pluralformen verwenden, weil auch das Verb oder die Deklination von der Zahl abhängen können.

Die acht bisherigen `song{s}`/`song{value}`-Aufrufe in Suche, lokalen Dateien, Downloads und Archivimport verwenden keine englischen Plural-Endungen mehr. Weitere dynamisch zusammengesetzte Texte außerhalb von Replay sind nicht vollständig migriert.

Replay verwendet auf beiden Plattformen vollständige Überschriften aus `src/locales/replay.ts` und `src/lib/replayCopy.ts`. Es setzt beispielsweise „Five you“ und „couldn't stop.“ nicht mehr zusammen. Die neue-Musik-Karte beschreibt die erste Erfassung im gespeicherten Verlauf, ohne eine lebenslange Neuentdeckung zu behaupten. Die Texte sind für Monat, Jahr und Gesamtzeitraum geeignet; Monatsformulierungen des Drafts werden nicht für andere Zeiträume verwendet.

## Nachvollziehbarkeit

Die Sprachdateien wurden über die GitHub-Verbindung aus dem verlinkten Branch gelesen. Der Import enthält keine Branch-Zusammenführung und keine Änderungen am Fork. Die Dateinamen und Exporte entsprechen dem Draft; nur der Laufzeitcode verwendet die eindeutige Sprach-ID `zh-Hans` für `zh.ts`.

Tutorial-Entwürfe und die 110 Varianten aus dem Replay-Design werden nicht pauschal aktiviert. Neue Geräteanleitungen müssen zu den tatsächlich unterstützten Plattformen und Verbindungswegen passen. Der konkrete Replay-Vorschlag steht in [REPLAY-KONZEPT.md](REPLAY-KONZEPT.md).

## Prüfung

Nachtrag vom 11. Dezember: Die 162 Texte, die seit der Dezember-Durchsicht dazugekommen waren (die Home-Assistant-Seite, mehrere Spotify-Playlists auf einmal und „Alles mischen“), sind in allen sieben Sprachen übersetzt, mit der Anrede, den Anführungszeichen und den festen Begriffen der Durchsicht. Dazu kommt die Sortierrichtung im Tooltip von Entdecken („aufsteigend“, „absteigend“), die bisher englisch im Code stand. Der Audit (`node scripts/qa-i18n-audit.mjs`) meldet 2.488 Texte, 0 fehlende und 0 Platzhalterfehler; `tests/i18n.test.mjs` besteht. Die 30 Texte der Home-Assistant-Integration selbst gibt es weiter nur auf Englisch und Deutsch; Home Assistant zeigt in den anderen Sprachen Englisch.

Smart-Home-Nachtrag vom 6. Dezember: Der Audit erfasste damals 2.481 direkte App-Schlüssel und 155 fehlende Schlüssel in jeweils sieben Sprachen (1.085 Einträge), einschließlich der neuen HA-Seite. Deutsch bleibt bei den statisch erfassten Pflichttexten vollständig; Platzhalterfehler wurden keine gefunden. Die inzwischen vorhandene native HA-Komponente hat eine separate Inventur: 30/30 englische/deutsche Einträge sind vollständig, eigene Dateien für die sieben anderen App-Sprachen fehlen dort noch. Die vollständigen Listen stehen in [FEHLENDE-UEBERSETZUNGEN.md](FEHLENDE-UEBERSETZUNGEN.md); die aktuelle Testabnahme in [SMART-HOME-TESTS.md](SMART-HOME-TESTS.md). Die nachstehenden früheren Zahlen dokumentieren ältere Zwischenstände.

Vorheriger Nachtrag vom 6. Dezember: Der frühere Audit erfasste 2.372 direkte Schlüssel mit 46 fehlenden Schlüsseln in jeweils sieben Sprachen (322 Einträge). Sein Gesamtlauf bestand 1.720/1.720 Fälle. Dieser Stand und die unten genannten Importläufe bleiben historische Nachweise; die verlinkte Lückenliste enthält inzwischen die oben beschriebene neue HA-Inventur.

`tests/i18n.test.mjs` prüft alle neun Wörterbücher auf Schlüsselabdeckung, doppelte oder leere Einträge und exakt gleiche Platzhalter. Neuere Schlüssel darf jede Sprache haben, aber nur solche, die es auch im deutschen Wörterbuch gibt. Hinzu kommen Sprachwahl, Persistenz, regionale Varianten, russische Pluralformen, CJK-Zähltexte und die vollständigen Replay-Meldungen. Desktop und Handy haben eigene TypeScript-Prüfungen.

Bei der Integration geprüft: Produktionsbuild, beide TypeScript-Prüfungen, 17 gezielte Lokalisierungs-/Replay-Tests und ein Electron-Starttest. In einem isolierten Profil wurden alle neun Sprachen über den tatsächlichen Sprachwahlschalter der gebauten Desktop-Oberfläche aktiviert, einschließlich übersetzter Einstellungen und ohne horizontalen Seitenüberlauf. Das ersetzt keine Sichtprüfung aller Ansichten oder eine Prüfung auf echten Handys.

Der Gesamttest außerhalb der Sandbox ergab 1.176 erfolgreiche Tests von 1.177. Der verbleibende Fehler betrifft `tests/linux-package.test.mjs`: Das verfügbare Bash kann den übergebenen Windows-Temp-Pfad nicht öffnen (`/bin/bash: C:Users…: No such file or directory`). Der Test und die Linux-Installationsskripte wurden für diese Integration nicht verändert. Der erste Sandbox-Lauf wurde nach nachgewiesenen `EACCES`-Sperren für lokale HTTP-Testserver abgebrochen; der erneute Lauf beseitigte diese Netzwerkfehler.
