# Replay: persönlicher, abwechslungsreicher, nachvollziehbar

Vorschlag vom 27. November 2026. Die Lokalisierungsgrundlage und vollständige Überschriften sind bereits integriert. Die hier beschriebenen neuen Szenarien und die Varianten-Auswahl sind ein Umsetzungsvorschlag.

Grundlagen: [Replay-Design mit 110 Varianten in 17 Kategorien](https://github.com/steggi-bernd/Songsta/blob/design/replay-personality-genre-graph-v1/design/replay-copy-v2.en-de.json), [Voice Guide](https://github.com/steggi-bernd/Songsta/blob/design/replay-personality-genre-graph-v1/design/songsta-voice-guide.md), [Genre-Plan](https://github.com/steggi-bernd/Songsta/blob/design/replay-personality-genre-graph-v1/design/genre-enrichment-plan.md) und der aktuelle lokale Code.

## Meine Empfehlung

Replay sollte pro Zeitraum die interessantesten belegbaren Geschichten auswählen. Sechs bis neun gut gewählte Karten wirken persönlicher als eine unveränderliche Folge aller Statistikarten. Die Personalisierung ergibt sich aus den tatsächlich gehörten Songs und deren Verlauf. Aus Musik lassen sich weder Stimmung noch Charakter oder Lebensereignisse zuverlässig ablesen.

Die vorhandenen starken Farbflächen auf dem Handy, großen Cover und das Ticket am Ende passen dazu. Auf dem Desktop bleiben die Karten bildschirmfüllend und nutzen den zusätzlichen Platz für Cover und Diagramme. Für längere Übersetzungen darf die Schrift kleiner werden und die Zeile natürlich umbrechen; feste Satzhälften und erzwungene englische Zeilenumbrüche entfallen.

Ein visueller Entwurf mit ausdrücklich erfundenen Beispieldaten liegt in [replay-storyboard.svg](replay-storyboard.svg). Er zeigt mögliche neue Karten, keine bereits implementierte Oberfläche.

## Beispiel: eine Monatsgeschichte

| Karte | Textbeispiel | Darstellung und Aktion |
| --- | --- | --- |
| Einstieg | „Deine Musik. Deine Geschichte.“ | Monatsname, drei Cover, Hörzeit und Zahl verschiedener Songs. Der aktuelle Monat heißt sichtbar „bis heute“. |
| Favorit | „Der lief öfter.“ | Ein großes Cover, Titel und echte Wiedergabezahl. Kleine Top-5-Reihe darunter; direkt abspielbar. Bei nur einem Song wird keine Top 5 versprochen. |
| Entdeckung | „Zum ersten Mal hier gehört.“ | Drei bis sechs erstmals im gespeicherten Verlauf erfasste Songs. „Erstmals im Songsta-Verlauf“ erklärt die Datenbasis. Als Playlist speicherbar. |
| Wiederentdeckung | „Lange nicht gehört, wieder dabei.“ | Ein Song vor und nach einer belegten Pause, verbunden durch eine kleine Zeitlinie. Keine Behauptung, er sei vergessen gewesen. |
| Rhythmus | „Abends lief besonders viel Musik.“ | Tagesabschnitte oder die vorhandene Uhr, mit Minuten statt vermuteter Alltagsroutine. Bei nahezu gleichem Verlauf eine neutrale Überschrift. |
| Genres | „Zwischen Jazz und Hip-Hop.“ | Zwei tatsächlich gehörte Genres mit ihren Anteilen; darunter die belegten Songs. Eine optionale Entdecken-Aktion führt zu passenden vorhandenen Bibliothekstiteln. |
| Abschluss | „Die Zugabe gehört dir.“ | Das bestehende Ticket, Top-Songs abspielen, Playlist behalten und optional Verlauf öffnen. |

Nicht jede Beispielkarte gehört in jeden Monat. Bei wenig Verlauf reichen Einstieg, gehörte Songs und Abschluss. Eine leere Periode bleibt freundlich und ohne Statistikkarten. Tonalität: locker, musikalisch und klar; keine Bewertung der Hörmenge.

## Welche Szenarien lohnen sich zuerst?

Die Zahlen sind konservative Startwerte zur Prüfung an Testverläufen, keine bereits validierten Produktregeln. Jeder Anteil braucht einen expliziten Nenner; absolute Hörzeit und Mindestzahl zählen gemeinsam.

| Szenario | Voraussetzung für einen Kandidaten | Inhalt |
| --- | --- | --- |
| Klare Favoriten | Mindestens 20 gezählte Wiedergaben, Top-Song mindestens 8-mal und mindestens 15 % der Wiedergaben | Ein bestimmter Song steht im Mittelpunkt. Kein „Du hörst immer dasselbe“. |
| Viel erstmals erfasste Musik | Mindestens 20 erstmals erfasste Songs und mindestens 35 % der Hörzeit auf diesen Songs; ausreichender Vorverlauf | Entdeckungs-Karte. Bei fehlendem Vorverlauf ausschließlich „erstmals hier erfasst“, ohne Entdecker-Persönlichkeit oder Vergleich. |
| Wiederentdeckung | Mindestens 90 Tage nachvollziehbarer Vorverlauf, belegte frühere Wiedergabe, anschließend mindestens 90 Tage ohne Erfassung vor der Rückkehr | Zeitlinie und Song. Eine Aufbewahrungslücke ist kein belegter Zeitraum ohne Hören. |
| Neues Gesicht | Stabile Künstlerzuordnung, Künstler erstmals in diesem Zeitraum im erhaltenen Verlauf | Künstlerkarte; besonders interessant bei gleichzeitigem Einstieg in die Top 5. |
| Ein Album am Stück | Verlässliche Album- und Track-Zuordnung sowie genügend tatsächlich gehörte Titel; Zusammenstellungen gesondert behandeln | Albumcover plus Fortschrittsring für gehörte Titel. Nicht allein aus hoher Summenzeit auf vollständiges Albumhören schließen. |
| Durch die Jahrzehnte | Verlässliches ursprüngliches Erscheinungsjahr für mindestens 70 % der Hörzeit; mindestens drei vertretene Jahrzehnte | Kleine Zeitreise mit Coverstreifen. Remaster-Jahr nicht ungeprüft als ursprüngliches Veröffentlichungsjahr verwenden. |
| Wochenrhythmus | Mindestens 8 aktive Tage; Minuten pro im Zeitraum verfügbarem Werk-/Wochenendtag vergleichen | Kein Vergleich von bloß zwei Wochenendtagen mit fünf Werktagen. Bei unvollständigen Zeiträumen nur bisher verfügbare Tage verwenden. |
| Genre-Schwerpunkt | Mindestens 50 % der gesamten Hörzeit mit glaubwürdigen Genres belegt; sichtbare Abdeckung und genug unterschiedliche Songs | Genau den führenden bekannten Stil nennen. „Überwiegend Jazz“ nur, wenn dessen Anteil an der gesamten Hörzeit tatsächlich über 50 % liegt. |
| Was sich verändert hat | Zwei abgeschlossene vergleichbare Monate mit derselben Datenbasis | Ehrlicher Vergleich der Hörzeit oder Genres. Keinen vollen Vormonat gegen den laufenden Monat stellen. |

Format- und Quellenkarten bleiben optionale Details. „FLAC“ in Metadaten beweist keine verlustfreie Ausgabe am Endgerät. Ohne protokollierten Wiedergabepfad heißt die Karte deshalb „Dateiformate deiner Musik“, nicht „So verlustfrei hast du gehört“.

## Varianten so auswählen, dass sie sich gut anfühlen

1. Ein gemeinsamer, reiner `buildReplayFacts`-Baustein berechnet Fakten, Zeitraumgrenzen und Datenabdeckung. Desktop und Handy erhalten dieselben Fakten und Kandidaten.
2. Jede Variante hat eine stabile ID, Kategorie, Mindestdaten, erlaubte Zeiträume, benötigte Platzhalter und eine ausführbare Bedingung. Die englischen `when`-Texte des JSON-Drafts werden manuell in geprüfte Funktionen übertragen; niemals als Code ausgewertet.
3. Zuerst werden alle belegbaren Kandidaten ermittelt. Konkrete Geschichten bekommen Vorrang vor generischen. Ein Favoriten-Intro und eine gleichlautende Favoriten-Karte dürfen nicht denselben Gedanken zweimal erzählen.
4. Je Kategorie stehen zunächst drei bis fünf vollständig übersetzte Varianten zur Verfügung. Ein stabiler Seed aus lokalem Bibliotheksbezug, echtem Kalenderzeitraum und Kategorie entscheidet bei gleichwertigen Kandidaten. „month“ allein ist keine Perioden-ID: benötigt wird etwa `2026-11`.
5. Die gewählten IDs werden mit Facts-Version und Zeitraum gespeichert. Das verhindert Wechsel beim erneuten Öffnen. Die letzten zwei bis drei abgeschlossenen Zeiträume werden pro Kategorie lokal berücksichtigt, damit nicht jeden Monat derselbe Text erscheint. Keine Hörhistorie muss dafür an einen Textdienst gesendet werden.
6. Im laufenden Monat wird die Geschichte erst bei einem relevanten Faktenwechsel neu bewertet, beispielsweise beim Erreichen einer Mindestmenge oder einem neuen Spitzenreiter. Übersetzungswechsel ändern die Text-ID nicht.
7. Spezifische, aber unzutreffende Varianten sind nie ein Mittel gegen Wiederholung. Wenn nichts Besonderes belegt ist, passt eine gute neutrale Karte.

Die ID-Auswahl muss unabhängig von der UI-Sprache sein. Jede aktivierte ID benötigt vollständige Meldungen in allen neun Sprachen; andernfalls bleibt sie im Entwurf. Sprachwechsel darf keine halbe deutsche und halbe japanische Geschichte erzeugen. Zahlenabhängige Sätze bekommen alle notwendigen Pluralformen, keine eingesetzten Endungen.

## Anschluss an den vorhandenen Code

Der lokale Stand ist dem Design-Snapshot bereits teilweise voraus: Der Genre-Graph, Herkunftsbelege, anteilige Genre-Hörzeit und eine Mindestabdeckung sind vorhanden. Diese Grundlagen weiterverwenden und keine zweite Genre-Logik daneben bauen. Verwandtschaft im Graphen hilft bei einer anschließenden Musikauswahl; sie ist kein Beweis, dass ein Song einem weiteren Genre angehört.

Aktuelle Einstiegspunkte sind `src/views/ReplayView.tsx`, `mobile/src/screens/ReplayScreen.tsx`, `mobile/src/replayStory.ts`, `electron/stats.ts` und `src/lib/genreProfile.ts`. Die neue gemeinsame Copy-Schicht ist `src/lib/replayCopy.ts`. Desktop fasst teilweise Monats-Buckets zusammen, das Handy einzelne Hörereignisse. Gleiche Ergebnisse brauchen deshalb zunächst klare Regeln für Rundung, erste Erfassung, mehrere Geräte und den Aufbewahrungszeitraum.

## Umsetzung in drei Schritten

**1. Gemeinsame Grundlage und Textvariation:** Vollständige Meldungen sind jetzt integriert. Als Nächstes kommen ein gemeinsames Faktenmodell, neutrale Einstiege für Monat/Jahr/Gesamtzeitraum, zwei bis drei Varianten der vorhandenen Karten und die stabile Auswahl. Tests decken leere und kurze Verläufe, Singular/Plural, echte Kalendergrenzen, Gleichstände und wiederholtes Öffnen ab.

**2. Neue Geschichten:** Wiederentdeckungen und neue Künstler zuerst; beide sind aus verlässlichem Verlauf ableitbar. Danach Album-Durchläufe und normalisierte Wochenrhythmen. Jede Karte erscheint nur bei erfüllten Mindestdaten. Zeit- und Genrevergleiche folgen erst bei verlässlicher Abdeckung.

**3. Feinschliff und Teilen:** Muttersprachliche Prüfung der neun Sprachen, Prüfung kleiner Handys und großer Schrift, weniger Bewegung bei entsprechender Systemeinstellung, anschließend optional ein lokal erzeugtes Bild des Tickets. Persönliche Details bleiben in einer Vorschau auswählbar; Teilen bleibt eine ausdrückliche Aktion.

Tutorials sind ein eigenes Vorhaben: kurze Schritte unmittelbar an der passenden Stelle, etwa beim ersten Öffnen der Geräteauswahl. Bluetooth gehört zu den Systemeinstellungen; Cast/DLNA zur Suche im lokalen Netz. Die Entwürfe erst nach Abgleich mit dem tatsächlichen Gerät und der Plattform anzeigen.
