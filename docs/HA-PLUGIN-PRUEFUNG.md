# Home Assistant und Plugin-Grundlage: Prüfung vom 6. Dezember 2026

**Historischer Zwischenstand:** Seit dieser Runde sind die native HA-Komponente, die Desktop-Oberfläche und die weiteren Adapter-Schnittstellen hinzugekommen. Die aktuelle Prüfung mit echter HA-Laufzeit und zusätzlichen Korrekturen steht in [SMART-HOME-TESTS.md](SMART-HOME-TESTS.md). Die damaligen Aussagen über fehlende Komponenten beschreiben ausschließlich den früheren Stand.

## Tatsächlich vorhandener Umfang

Geprüft wurde der lokale Arbeitsstand im Arbeitsordner, einschließlich noch nicht committeter Dateien. Es gibt nur einen registrierten Git-Worktree. Die vorhandene Erweiterungsgrundlage besteht aus der neuen HA-Bridge im dedizierten Sync-Dienst, den Raum-/Gerätetypen, der Darstellung und Steuerung von Räumen auf Desktop und Handy sowie der Bereitstellung von Desktop-Mixen für die Bridge.

Eine allgemeine Plugin-API mit Manifesten, Registrierung, Laden, Berechtigungen oder einer Plugin-Seite ist im Arbeitsstand nicht nachweisbar. Installierte Plugins werden entsprechend der Klarstellung des Nutzers nicht erwartet. Auch die vom Bridge-Kommentar erwähnte externe HA-Integration `custom_components/songsta` liegt hier nicht vor. Es wird deshalb keine abgeschlossene Abnahme einer allgemeinen Plugin-Verwaltung oder einer realen Home-Assistant-Installation behauptet.

## Gezielte automatisierte Tests

| Datei | Fälle | Schwerpunkt |
|---|---:|---|
| [ha-bridge.test.mjs](../tests/ha-bridge.test.mjs) | 11 | Heimnetz, Dienstvarianten, Admin-Kopplung, Lautsprecherfreigabe, Listen, Ende/Play-Gutschrift, Steuerung, Suche/Mixe/Stream, Übergabe, Neustart, Entkoppeln |
| [ha-adversarial.test.mjs](../tests/ha-adversarial.test.mjs) | 17 | Ungültige Adressen, Forwarded-Header, Seek/Buffering/Pause, verspäteter Start/Ende, kurze Clips, Offline-Lücke, Ticketwiderruf und konkurrierende Entkopplung |
| [ha-replay.test.mjs](../tests/ha-replay.test.mjs) | 13 | Gleichheit mit Client-Buckets, Stunden-/Monatsgrenzen, 100 gleichzeitige Beiträge, Revisionskonflikte, Schreibfehler, Altbestand, Wiederholung, Löschung, Cover, ungültige Daten |
| [ha-mix-share.test.mjs](../tests/ha-mix-share.test.mjs) | 6 | Leere Mixe, Metadatenkorrektur, Wiederholung nach Fehler, Ziel-/Anmeldewechsel, unveränderte Daten und widerrufener alter Auftrag |
| [ha-package.test.mjs](../tests/ha-package.test.mjs) | 2 | Vollständiger Importbaum im Container und Release-ZIP; Initialisierung aus isolierter Kopie |
| **HA gesamt** | **49 bestanden** | Echte lokale HTTP-Dienste mit synthetischen Konten; keine persönlichen Musikdaten |

Zusammen mit den zwölf bestehenden Sprachtests bestehen **61 gezielte Fälle**. Die acht zuerst hinzugefügten Fehlertests schlugen vor den Korrekturen sämtlich fehl. Weitere Vorher-Läufe belegen vier Mix-Fehler und zwei Rennen beim Entziehen der Verbindung. Diese Fehlerläufe bleiben als Nachweise erhalten; wiederholte Läufe zählen nicht als zusätzliche unterschiedliche Tests.

## Reproduzierte Befunde und Korrekturen

| Befund | Korrektur / Nachweis |
|---|---|
| Ein Sprung auf eine hohe Songposition konnte sofort einen Play verdienen. Die Bridge schrieb keine gemessenen Replay-Beiträge. | Hörzeit wird aus bestätigten Playing-Abschnitten getrennt von der Songposition erfasst. Kurze Abschnitte zählen Zeit, auch ohne Play. Seek, Warten, Buffering, Pause und getrennte Verbindung verdienen keine zusätzliche Zeit. |
| Späte Endmeldungen konnten Zeit über das Songende hinaus verdienen; kurze Clips konnten bereits kurz nach dem Start als beendet gelten. | Die Zeit wird am verbleibenden Song begrenzt; die Endtoleranz ist für kurze Titel kleiner. Position und Endüberwachung laufen bei Buffering nicht weiter. |
| Gleichzeitige Räume bzw. PC-/Handy-Veröffentlichungen könnten sich gegenseitig überschreiben. | HA-Beiträge werden pro Benutzer serialisiert, Revisionskonflikte erneut zusammengeführt; fremde Gerätesnapshots bleiben erhalten. 100 gleichzeitige Beiträge sowie konkurrierende Revisionen sind geprüft. |
| Bisherige HA-Journale beruhen auf vollen Songlängen. | Vorhandene Schätzungen werden beim ersten gemessenen Snapshot einmal erhalten und als geschätzt gekennzeichnet. Die neue Messung wird anschließend ergänzt. Löschmarkierungen verhindern das Wiederbeleben gelöschter alter Beiträge. |
| Ein erneut zugestellter Play oder ein unterbrochener Speicherschritt könnte doppelte Play-Zahlen erzeugen. | Die Play-Zahlen werden mit dem deduplizierten dauerhaften Journal abgeglichen. Fehler blockieren spätere Speicheraufträge nicht dauerhaft. Beschädigte gespeicherte Zähler werden normalisiert. |
| Nach einem Besitzerwechsel funktionierten alte Streamtickets weiter. Bereits authentifizierte Anfragen konnten nach einer Entkopplung noch Daten erhalten oder einen neuen Raum starten. | Besitzerwechsel widerruft Tickets und alte Raumzustände. Alte Long Polls werden beendet; vor weiteren Schritten nach einer Wartephase wird die unveränderte Verbindung geprüft. Suche, Sprachstart und App-Bibliotheksauflösung sind mit gezielt angehaltenen Antworten geprüft. |
| Die Anwesenheitszeit wurde vor der Wiederverbindungsprüfung aktualisiert; die geplante Vorab-Lektüre des Katalogs lief nicht. | Der vorherige Zustand wird vor der Aktualisierung erfasst. Ein Test prüft den tatsächlichen Katalogaufruf. |
| Ungültige private IP-Schreibweisen wurden akzeptiert; der standardisierte Forwarded-Header blieb unbeachtet. | Adressen werden syntaktisch validiert und die übermittelten Adressketten einschließlich Forwarded geprüft. |
| Leere Mix-Listen entfernten alte Servermixe nicht; Titelkorrekturen wurden wegen unveränderter IDs übergangen. | Auch leere Dokumente werden übertragen. Der Änderungsvergleich umfasst die übertragenen Metadaten. |
| Ein fehlgeschlagener Mix-Upload wurde erst nach einer weiteren Änderung erneut versucht; die Merkliste bereits gesendeter Inhalte galt über Anmeldungen hinweg. | Fehler werden erneut versucht; die Merkliste gilt pro Server-/Geräteanmeldung. Ein vor dem Anmeldewechsel vorgemerkter Auftrag wird verworfen. |
| Das neue HA-Modul fehlte im Lieferumfang des Sync-Containers bzw. Release-Archivs. | Dockerfile und Release-Workflow liefern `server.mjs`, `ha.mjs` und `ha-replay.mjs` gemeinsam. Die Tests initialisieren den Dienst aus den jeweils tatsächlich aufgeführten Dateien. |

Die Hörzeit beschreibt den von der Integration bestätigten Wiedergabezustand. Die Bridge kann keine akustische Ausgabe am Lautsprecher messen. Unterbrechungen zwischen zwei Zustandsmeldungen bleiben entsprechend von deren Genauigkeit abhängig. Stunden und Tage verwenden die Zeitzone des Node-Prozesses im Sync-Dienst; das muss bei der späteren HA-Einrichtung berücksichtigt werden.

## Raspberry Pi: tatsächlicher Linux-/ARM64-Lauf

[qa-ha-pi.mjs](../scripts/qa-ha-pi.mjs) kopierte ausschließlich den aktuellen Dienstcode und die HTTP-Tests in ein eigens erzeugtes Testverzeichnis. Ein vorhandenes Containerimage lieferte Node. Der Container hatte keine Netzfreigaben, keine produktiven Daten-Mounts, ein schreibgeschütztes Dateisystem und ein eigenes temporäres Dateisystem. Die HTTP-Prüfungen liefen innerhalb dieses Containers gegen localhost.

**28 von 28 Fällen bestanden**: die elf grundlegenden und 17 zusätzlichen HTTP-Integrationstests. Das ist eine Ausführung auf dem echten Pi, keine Simulation seines Betriebssystems; es ist keine Wiedergabe über echte HA-Lautsprecher. Die übrigen 21 HA-Fälle liefen auf Windows.

Der letzte Pi-Bericht liegt unter `.test-build/qa-ha-pi/1796543678057-7ae940b5/report.json`, das vollständige Protokoll daneben unter `tests.tap`. Er hält Quellprüfsummen, Image-ID, Plattform, Dienststatus vorher/nachher und die erfolgreiche Entfernung des Testcontainers und der Testdateien fest. Der produktive Dienst wurde nur über `/health` gelesen und blieb unverändert. Dort fehlen weiterhin `replay`, `dna`, `mixes` und die HA-Funktion.

## Gesamtabnahme und auffälliger Stream-Test

Der erste vollständige Lauf bestand 1.719 von 1.720 Fällen. Die einzige Zeitüberschreitung betraf `jf stream priority: playback and seeking stay responsive while analysis is paced`. Der letzte Teil einer Analyseantwort fehlte beim Ablauf der 25-Sekunden-Grenze; die Range-Anfrage der Wiedergabe war bereits vollständig beantwortet. Der Befund belegt keinen Ausfall aller Wiedergabeanfragen, ist aber ein offener sporadischer Analyse-Stillstand.

Der gesonderte Prioritätslauf bestand alle zwölf Fälle; drei weitere parallele Wiederholungen mit den vier Stream-Lebenszyklusfällen bestanden jeweils 16/16. Der abschließende vollständige Lauf bestand **1.720/1.720 Fälle in 195 Dateien**, ohne Quelländerungen während des Laufs (645 geprüfte Dateihashes). Die Diagnose im Test hält nun zusätzlich fest, ob ein Stillstand beim Lesen, Drosseln oder Schreiben auftritt. Der erste Fehler wird ausdrücklich nicht durch die Wiederholungen als behoben erklärt. Das Gesamtergebnis und frühere Geräteabnahmen stehen in [TESTDOKUMENTATION.md](TESTDOKUMENTATION.md).

Nachweise: `.test-build/qa-plugins-first-full-results.json`, `qa-plugins-full-tests.log`, `qa-stream-stall-jf.json`, `qa-plugins-priority-isolated.log` und `qa-plugins-priority-stress-{1,2,3}.log`.

## Übersetzungen

Der AST-Audit erfasst 2.372 direkt nachgewiesene UI-Schlüssel. Nach Ausschluss von Markennamen, Dateinamen und technischen Einheiten fehlen **46 Schlüssel in jeweils sieben Sprachen**, insgesamt 322 Einträge. Deutsch hat bei diesen statisch erfassten Pflichttexten keine Lücke; Englisch verwendet den Quelltext als Fallback. Es gibt keine abweichenden Platzhalter. 24 dynamische Aufrufe und sechs rohe JSX-/Attribut-Kandidaten sind zur manuellen Einordnung ausgewiesen.

Die vier neuen Raumtexte `From Home Assistant`, `by voice`, `Choose music` und `Rooms` fehlen in es/fr/it/ja/pt-BR/ru/zh-Hans. Die vollständige Liste mit Fundstellen steht in [FEHLENDE-UEBERSETZUNGEN.md](FEHLENDE-UEBERSETZUNGEN.md). Es wurden keine unbestätigten automatischen Übersetzungen eingefügt.

## Reproduzieren

```powershell
node --test tests/ha-*.test.mjs tests/i18n.test.mjs
node scripts/qa-i18n-audit.mjs
node scripts/qa-ha-pi.mjs --target <user>@<pi>
npm run test:report
npm run build
```

Für die Handy-Typprüfung: im Ordner `mobile` `npx tsc --noEmit` ausführen. Die Pi-Hilfe setzt einen bereits vertrauten SSH-Zugang, Docker und das bereits vorhandene Sync-Image voraus. Sie aktualisiert den produktiven Dienst nicht.

## Noch offene Abnahme

- Herkunft und tatsächlicher Umfang einer allgemeinen Plugin-Grundlage klären; aktuell liegt nur die beschriebene HA-Erweiterungsgrundlage vor.
- Die externe HA-Integration bereitstellen und deren Konfiguration, Zustandszuordnung, Befehlsbestätigung und eigene Übersetzungen prüfen.
- Echte HA-Lautsprecher prüfen: Zugriff auf Stream und Cover, Range-/Formatverhalten, Weiterlauf ohne App, Lautstärkegrenzen, Buffering, Ende, Neustart und Verbindungsabbruch.
- Den sporadischen Analyse-Stillstand weiter eingrenzen; eine bestandene Wiederholung ist kein belegter Fix.
- Den produktiven Sync-Dienst gesondert aktualisieren und anschließend die persönliche PC-/Handy-Gegenprüfung vornehmen.

Die Bridge ist damit auf Protokoll- und Speicherebene vertieft geprüft. Eine Freigabe als vollständig nutzbare allgemeine Plugin-Funktion oder fertige Home-Assistant-Integration lässt sich aus diesem Stand nicht ableiten.
