# Songsta – Testdokumentation

Stand: 6. Dezember 2026. Diese Dokumentation bündelt die Replay-/Song-DNA-Fehlersuche, die Geräteprüfungen und die anschließende Prüfung der eingebauten Home-Assistant-Anbindung und Smart-Home-Schnittstellen. Sie bezieht sich auf den lokalen Arbeitsstand einschließlich der noch nicht committeten Korrekturen.

## Ergebnis und Nachweise

Der aktuelle abschließende Prüfstand umfasst **1.750 von 1.750 bestandene Node-Tests in 200 Testdateien**: null fehlgeschlagen, übersprungen, abgebrochen oder als TODO markiert. Der vollständige Lauf dauerte rund 212 Sekunden. Keine der 674 erfassten Quell-/Testdateien änderte sich während des Laufs; die Prüfsummen umfassen jetzt auch die Python-HA-Komponente und wurden anschließend nochmals mit dem Arbeitsstand verglichen. Jeder Testname, die Quelldatei und das Ergebnis stehen in [TESTKATALOG.md](TESTKATALOG.md).

Die neue Runde prüft die inzwischen vorhandene eingebaute HA-Seite, die native HA-Komponente und die generischen Adapter-Schnittstellen. **33 Python-Tests in echtem HA 2026.9.1 auf dem Pi**, 16 gezielte native HA-Oberflächenprüfungen und 23 Prüfungen der gebauten App bestehen. Details, reproduzierte Korrekturen und Grenzen stehen in [SMART-HOME-TESTS.md](SMART-HOME-TESTS.md). MQTT-/Music-Assistant-Slots stellen derzeit die Schnittstelle, nicht die eigentliche Transportimplementierung bereit.

**Ein früherer sporadischer Befund bleibt offen:** In der vorherigen Runde hing eine gedrosselte Jellyfin-Analyseantwort bis zur Zeitgrenze. Gezielte Wiederholungen und die späteren Gesamtläufe bestanden; die Ursache ist damit nicht bewiesen behoben. Der historische [HA-/Plugin-Bericht](HA-PLUGIN-PRUEFUNG.md) bleibt als Fehlernachweis erhalten.

| Prüfung dieses Arbeitsstands | Ergebnis |
|---|---|
| Vollständiger Node-Testlauf | 1.750 bestanden; frühere Läufe und ihr Fehlernachweis bleiben gesondert erhalten |
| HA-/Smart-Home-Prüfung | 79 Fälle in zehn Node-Testdateien; im Gesamtlauf enthalten |
| Echte HA-Laufzeit auf dem Raspberry Pi | 33 Python-Fälle bestanden; synthetische Lautsprecher, keine produktiven HA-Konfigurationsdaten |
| Zusätzlicher Node-Lauf auf Linux/ARM64 | 51 HA-/Adapterfälle erneut bestanden; im Windows-Gesamtlauf bereits enthalten, nicht doppelt gezählt |
| Native HA-Oberfläche und gebaute App | 16 gezielte React-/Chromium-Fälle und 23 App-Prüfschritte bestanden |
| Übersetzungsaudit | 2.481 direkte Texte; 155 fehlende App-Schlüssel in je sieben Sprachen, keine deutschen Pflichtlücken oder Platzhalterfehler. Eigene HA-Wörterbücher: 30/30 englische/deutsche Einträge; übrige Sprachdateien separat ausgewiesen |
| Frühere native Audio-/DNA-Abnahme | 46 Prüfschritte in der vorherigen Runde bestanden; neue HA-/App-Prüfung gesondert oben |
| Physisches Android-Handy, vorherige Abnahme vom 5. Dezember | 33 Prüfschritte: zehn Wiedergabe-/Lautstärke-/Speicherfälle, elf Hintergrund-/Restore-/Abbruchfälle und zwölf Handy–Pi-Schritte; in der HA-Runde keine neue Handyinstallation |
| Windows ↔ Raspberry Pi, vorherige Abnahme vom 5. Dezember | 32 Prüfschritte einschließlich 30 Minuten Dauerlauf; synthetische Nutzer und Test-Wiedergabezustände; Container/Tunnel/Testdaten entfernt |
| Lokale Bibliotheksintegration, vorherige Abnahme | 42 Prüfschritte bestanden |
| Windows-Installation und echter Updater, vorherige Abnahme | Sieben Prüfschritte bestanden; eigene Test-App-ID, Prüfsummenfehler, erneuter Download, Update beim Beenden, Migration, Deinstallation |
| FFmpeg-/SQLite-Audioreferenzen, vorherige Abnahme | 24 Tonarten in sechs Formaten, Tempo-/Energievergleich, Stille/Rauschen, defekte Dateien und knapp 20 Minuten lange Aufnahme; gesonderter Bericht |
| DNA-Skalierung, vorherige Abnahme | 100, 1.000 und 5.000 synthetische Deskriptoren; alle Kandidaten verglichen |
| Desktop-Build einschließlich Typprüfung | Bestanden |
| Separate Handy-Typprüfung | Bestanden |
| Isolierter nativer Android-Build, vorherige Abnahme | ARM64-APK mit Metro/Hermes gebaut, installiert und am echten Handy geprüft |
| Quellstand und Dokumentlinks | 674 aktuelle Quell-/Testdatei-Hashes des Hauptlaufs, einschließlich Python; frühere Android-/APK-Nachweise gesondert erhalten |

Maschinenlesbarer aktueller Prüfstand: `.test-build/qa-smarthome-final-results.json`, eine unveränderte Kopie von `.test-build/qa-test-results.json`; Zusammenfassung: `.test-build/qa-smarthome-summary.json`; Hauptlauf: `.test-build/qa-smarthome-full-tests.log`. Build, Handy-Typprüfung, die neue native HA-Prüfung und die gebaute App wurden erneut geprüft; ihre `qa-smarthome-`-Protokolle und der echte HA-Lauf sind im neuen Bericht verlinkt. Frühere Bibliotheks-, Audio- und Geräteabnahmen sind historische Nachweise.

Die vorherige HA-Abnahme bleibt unter `.test-build/qa-plugins-final-results.json` (1.720/1.720) und `qa-plugins-summary.json` erhalten; ihr erster Fehlerlauf steht unter `qa-plugins-first-full-results.json` und `qa-plugins-full-tests.log`.

Die vorherige Abnahme bleibt unter `.test-build/qa-android-results.json` (1.659/1.659), `qa-android-summary.json` und `qa-android-full-tests-final.log` erhalten. Die echten Android-/APK-Nachweise liegen unter `qa-android/`. Ältere Windows-/Audio-/PC–Pi-Abnahmen bleiben ebenfalls erhalten: `qa-acceptance-results.json`, `qa-acceptance-summary.json`, `qa-windows-install/report.json`, `qa-audio-reference/report.json`, `qa-dna-scale.json` und die 30-Minuten-PC–Pi-Berichte. Frühere Läufe und Wiederholungen werden nicht als neue unterschiedliche Tests gezählt.

Es gibt zwei Ebenen:

- Diese Datei erklärt Prüfziel, Methode, Fehlerbefunde, Korrekturen und verbleibende Grenzen.
- [TESTKATALOG.md](TESTKATALOG.md) enthält sämtliche im letzten Berichtslauf tatsächlich ausgeführten automatisierten Tests, nach Bereichen und Dateien gegliedert. Ein grüner Testeintrag kann mehrere Referenzen, Datenkombinationen oder Assertions enthalten.

Die Anzahl bestandener Tests ist keine Prozentangabe zur Codeabdeckung und kein Nachweis vollständiger Fehlerfreiheit. Wiederholte Läufe desselben Tests werden nicht als zusätzliche unterschiedliche Tests gezählt.

## Reihenfolge und Testumgebung

Die Priorität folgt dem Auftrag: Replay und Song DNA, danach Profile, anschließend übrige Funktionen. Die Audioanalyse und Wiedergabe wurden wegen der konkreten Beobachtungen vertieft.

Getestet wird auf Windows x64 mit Node.js v24.11.1, der im Projekt installierten Electron-/Chromium-Version und echtem FFmpeg. Bibliotheken, Sync-Dienste und Caches der Integrationsprüfungen verwenden eigene Testverzeichnisse bzw. Testprofile. Lokale HTTP-/TLS-Dienste verwenden isolierte Testdaten und freie Ports. Die nativen Audio-Prüfungen laufen unsichtbar und stummgeschaltet.

| Methode | Was tatsächlich geprüft wird | Aussagegrenze |
|---|---|---|
| Reine Funktions- und Datentests | Auswertung, Zusammenführung, Migration, Eingabeprüfung und bekannte Referenzwerte | Keine reale Oberfläche oder Hardware |
| Echte Stores/Engine mit kontrollierter Uhr und Transportgrenzen | Verzögerte Antworten, Reihenfolge, Wiederholung, Pause, Abbruch, Speicherfehler und Zustandswechsel | Medien- und Netzwerkgrenzen werden teilweise simuliert |
| HTTP-/TLS-Integration | Echte lokale Dienste, Requests, Dateipersistenz, Neustart und Zugriffsregeln | Keine echte externe Jellyfin-/Navidrome-Installation |
| Windows ↔ Raspberry Pi | Echte gemeinsame Engine auf zwei Betriebssystemen, HTTP über SSH-Tunnel, isolierter ARM64-Testdienst, Persistenz über echten Container-Neustart | Synthetische Nutzer/Bibliotheken; kein physisches Android-Gerät und kein produktiver WLAN-Audiolasttest |
| Native Electron-Prüfung | Echte React-Komponenten, Chromium-Audioelemente, Worker, SQLite, Preload und IPC, je nach Prüfszenario | Einzelne Bibliotheks-/Einstellungsgrenzen sind mit Testdaten belegt |
| Bibliotheksintegration | Echte erzeugte Musikdateien und Ordner, Scan, Umbenennen, Entfernen und erneutes Laden | Synthetische Bibliothek |
| Build und Typprüfung | Desktop-Paketquellen und separat die Mobile-TypeScript-Quellen | Kein Android-Geräte- oder Store-Release-Test |

## Replay und Hörhistorie

Die vereinbarte Berechnungsgrundlage ist die **tatsächlich gehörte Zeit**. Die Prüfungen vergleichen Desktop- und Handy-Auswertungen anhand derselben Ereignisse und prüfen getrennt Zeit, Plays, Songs, Alben, Künstler, Tages- und Stundenverteilung.

| Prüffeld | Konkrete Fälle | Testquellen |
|---|---|---|
| Gemessene Hörzeit | Teilwiedergabe, Pause, Seek, Zeitgrenzen, ungültige Deltas und Schutz vor Doppelzählung | `replay-measured`, `phone-replay-measured`, `phone-replay-clock`, `phone-listens`, `listens` |
| Unabhängige Gegenrechnung | 12.000 deterministisch erzeugte Ereignisse mit separater Kalender-/Album-/Stundenberechnung | `replay-adversarial` |
| Abgleich und Wiederholung | Alle 120 Zustellreihenfolgen mehrerer Snapshot-Versionen, erneute Zustellung, Epochen und entfernte Geräte | `replay-adversarial`, `replay-measured`, `listen-sync` |
| Erhaltung der Summen | 500 Aufteilen-/Zusammenführen-/Subtrahieren-Versuche | `replay-adversarial` |
| Fehlerhafte Daten | 2.000 ungültige JSON-Kombinationen, extreme Werte, besondere Wörterbuchschlüssel | `replay-adversarial` |
| Kalendergrenzen | Monats-/Jahreswechsel, Zeiträume und Aufteilung über Grenzen | `replay-adversarial`, `replay-measured`, `replay-lines`, `replay-stories` |
| Dauerhaftigkeit | Schreibfehler, erneuter Versuch, Neustart, überholte Speicherantwort nach Dienstwechsel und paralleler Import | `replay-adversarial`, `listens-durable`, `sync-listens-durable`, `persist-ordering` |
| Cover | Fehlgeschlagene URL, nächste vorhandene Quelle, Platzhalter und Wechsel zu anderem Song | `replay-artwork`, `replay-measured`, `discord-cover` |

Die in der ursprünglichen Fehlersuche korrigierte Cover-Behandlung verwendet weitere verfügbare Bildquellen, bevor sie auf den Platzhalter fällt. Neu gemessene Zeiten und vorhandene Altdaten werden getrennt geprüft; fehlende historische Messungen lassen sich nicht nachträglich exakt rekonstruieren.

## Song DNA und gemeinsame Audioanalyse

### Verfügbarkeit und Lebenszyklus

Der frühere DNA-Aufruf wartete bis zu einer Wiedergabeposition von mindestens acht Sekunden. Die korrigierte Logik fordert die DNA bei der Songauswahl an und bereitet den nächsten Song vor.

Geprüft sind Position null, schneller Songwechsel, verworfene überholte Vorladeaufträge, wiederholte identische Aufrufe, Abschluss eines Indexlaufs während einer laufenden Anfrage, noch nicht geladener Katalog, neue Metadaten ohne erneuten Audiovergleich sowie Entfernen der Watcher. Quelle: `dna-loading.test.mjs` und der native DNA-Ladetest.

Ein noch nicht analysierter Song kann weiterhin erst nach Abschluss seiner Analyse ein Ergebnis haben. Der Test belegt den sofortigen Abruf vorhandener Ergebnisse und das Vorladen; er verspricht kein bereits berechnetes Ergebnis für einen unbekannten Song.

### Gemeinsamer Durchlauf und Cache

DNA sowie Tempo, Tonart, Energie, Pegel und Songenden verwenden denselben vollständigen FFmpeg-Stream. Geprüft sind:

- Gleichzeitiger Start beider Verbraucher, nur ein Scanauftrag und genau ein echter Decoderstart pro WAV-/FLAC-Testdatei.
- Warteschlange verschiedener Quellen, gemeinsame Promises bei doppeltem Start, Abbruch einer wartenden Quelle und Reset vor der Worker-Erzeugung.
- Zusammengehörige Speicherung von DNA und vollständigen Klangdaten in SQLite.
- Wiederaufbau des kompatiblen JSON-Klangcaches aus SQLite ohne erneutes Dekodieren.
- Weiterverwendung alter DNA während der Cache-Migration und anschließende einmalige Ergänzung der neuen Klangdaten.
- Reparatur beschädigter Deskriptoren und Klangdaten sowie erneute Analyse nur der Datei mit geänderter Signatur.
- Fehler, Zeitüberschreitung und Abbruch ohne Veröffentlichung halbfertiger Ergebnisse.
- Keine Übernahme eines Ergebnisses aus einer überholten Server-Anmeldung.
- Vollständige Ergebnisse ersetzen Ausschnitte; verspätete Ausschnitte und ältere synchronisierte Werte überschreiben sie nicht.
- Ein synchronisierter Ausschnitt bleibt auch mit neuer Analyseversion ein Ausschnitt und verhindert die vollständige lokale Analyse nicht.
- Fehlgeschlagene oder leere Server-Scans lösen keine Endlosschleife aus.
- Globale Pause hält auch automatische DNA-Scans an; Fortsetzen plant fehlende Arbeit neu ein.

Quellen: `unified-analysis`, `unified-coordinator`, `analysis-races`, `passage-index-integrity`, `server-analysis-lifecycle`, `sound-adopt`, `sound-skip`, `sound-share`, `sound-share-sync` und `dna-loading`.

### Tonart, Tempo und Audio-Randfälle

| Referenz | Erwartung |
|---|---|
| Alle zwölf Dur- und zwölf Moll-Tonarten, kurze und längere bekannte Akkordfolgen | Bekannte Tonart und Tongeschlecht werden erkannt |
| Führende Stille und sehr leise tonale Abschnitte | Die hörbare Musik bestimmt die Tonart; Stille verschiebt die Beobachtungsabschnitte nicht |
| Tonale Abschnitte außerhalb des früheren Zweiminutenausschnitts | Diese Abschnitte tragen zum Gesamtergebnis bei |
| Klar unterschiedliche, gleich lange Tonartbereiche | Ergebnis bleibt unsicher/wechselnd |
| Breitbandiges Rauschen und reine Stille | Keine behauptete Tonart |
| 90, 120, 128 und 150 BPM über mehrere Verarbeitungsfenster | Tempo bleibt nahe der bekannten Referenz |
| Unterschiedliche PCM-/Byte-Grenzen, lange Pausen und tatsächliches Dateiende | Gleichbleibende Ergebnisse und korrekte Enden |
| Leere Daten, NaN und Infinity | Keine ungültigen Klangdaten gelangen in den Cache |

Die Referenzen sind synthetische Signale mit bekannter Antwort. Daraus wird keine Erkennungsquote für kommerzielle Musik abgeleitet. Mehr Information kann die Erkennung verbessern; mehrdeutige Musik, Modulation und schwache tonale Evidenz können weiterhin ohne eindeutige Tonart bleiben.

### Vorschauwiedergabe und Lautstärke

Die DNA-Vorschau wird mit dem Spieler-Lautstärkeregler, Stummschaltung, ReplayGain und Ausgabewechsel geprüft. Der native Vergleichstest durchläuft alle 101 Reglerpositionen, prüft den Pegel bereits beim Start, A/B-Wechsel bei aktivem Mute und das Schleifen innerhalb des gewählten Abschnitts. Zusätzliche Lebenszyklustests prüfen verspätete Quellen-/Geräteantworten und das Freigeben der Vorschau.

Quellen: `audio-volume`, `dna-preview-lifecycle`, `preview-output-races` sowie `scripts/qa-song-dna-native.mjs`.

## Weitere Wiedergabeprüfung: neu reproduzierte und korrigierte Fälle

Die Fehlerfälle wurden zunächst mit fehlschlagenden Regressionstests reproduziert. Weitere Fälle sichern die Korrekturen ab. Die Testdatei läuft anschließend gemeinsam mit den bisherigen Automix-, Gapless- und Repeat-Tests.

| Befund | Korrektur | Nachweis |
|---|---|---|
| Pause während der URL-Auflösung konnte bei späterer Antwort trotzdem Audio starten | Nach dem asynchronen Laden entscheidet der aktuelle Spielzustand | `audio-lifecycle-races`: Pause während Quellenauflösung |
| Geänderter nächster Song konnte eine überholte Vorbereitung behalten; alte Erfolgs-/Fehlerantworten konnten eine neuere Vorbereitung löschen | Vorbereitungen bei Änderung/Seek/Repeat invalidieren; alte Fortsetzungen dürfen den aktuellen Auftrag nicht verändern | Drei Antwortvarianten: aufgelöst, nicht verfügbar, Fehler |
| Nach Abschalten von „Stille überspringen“ konnte ein verspätetes Ergebnis nach vorne springen | Einstellung beim Anwenden erneut prüfen; Ergebnis darf nur noch als Cache dienen | Spätes Analyseergebnis nach Abschalten |
| Bereits gestartete Endüberwachung übersprang trotz Abschalten weiter das Songende | Überwachung beim Abschalten entfernen und beim Ausführen die Einstellung beachten | Song spielt nach Abschalten bis zum ursprünglichen Ende |
| Früher gespeicherter Intro-Trim blieb nach Abschalten aktiv | Beim Laden nur bei aktuell aktivierter Funktion anwenden | Neuer Aufruf desselben Songs beginnt ohne alten Trim |
| Ein vorbereiteter nächster Song verlor während des Wartens die Auftragszuordnung; im kontrollierten Zehnsekunden-Test erfolgten 199 Quellenauflösungen statt einer | Auftragszuordnung bis zum Beginn der Überblendung behalten | Genau eine Auflösung beim Vorladen und Warten |
| Zurückspulen während des Vorladens ließ den alten Überblendungszeitpunkt weiterlaufen | Auch die vorbereitete, noch nicht hörbare Überblendung invalidieren und freigeben | Kein verfrühter zweiter Song nach dem Zurückspulen |

Zusätzlich sind Pause/Fortsetzen während des Vorladens sowie Überblendungen bei 0,75- und 1,5-facher Geschwindigkeit geprüft. Die Planung berücksichtigt die aktuelle Abspielgeschwindigkeit; eine Geschwindigkeitsänderung verwirft die überholte Vorbereitung.

Datei: [audio-lifecycle-races.test.mjs](../tests/audio-lifecycle-races.test.mjs), elf Prüffälle. Die Engine selbst ist echt; Mediengrenze und Uhr sind kontrolliert. Es handelt sich nicht um einen Hörtest mit physischem Audioausgang.

## Profile und Zugriffsschutz

Die bestehenden Integrationstests prüfen getrennte private Dokumente, Replay, Lesesperren, Passwortfreigaben, Geräte-/Sitzungsbindung, parallele Freigaben und Widerrufe, Neustart des Dienstes, falsche Passwörter und die Abgrenzung fremder Haushalte. Profilbilder, Namen und Farben werden beim Einlesen geprüft. Quellen: `profiles-home`, `profiles-lib`, `profiles-adversarial` und die allgemeinen Zugriffstests.

Zusätzlich wurden dieselben sechs Lebenszyklusfälle auf den **echten Desktop- und Handy-Stores** ausgeführt, insgesamt zwölf neue Tests:

| Ablauf | Erwartung nach Korrektur |
|---|---|
| Eine Lesesperre wird aktiv, während private Listen noch geladen werden | Die alte erfolgreiche Antwort füllt den privaten Cache nicht wieder |
| Verbindung wird während des Ladens getrennt | Alte Antworten stellen die entfernten Profildaten nicht wieder her |
| Profil-Watcher wird während eines Home-Abrufs entfernt | Die späte Antwort ersetzt den aktuellen Home-Stand nicht; Timer und Abonnement sind entfernt |
| Profil B lädt langsam, danach wird C geöffnet | B übernimmt später weder Gastzustand noch Desktop-Navigation |
| Ein Profilbesuch wird noch während des Ladens verlassen | Der Besuch öffnet sich nach der Antwort nicht erneut |
| Eine Schutzantwort trifft nach der Trennung ein | Sie stellt keine alten Freigabeinformationen wieder her |

Die Korrektur verwirft Antworten überholter Sitzungen und ordnet Profilbesuche einem aktuellen Aufruf zu. Quelle: [profiles-lifecycle.test.mjs](../tests/profiles-lifecycle.test.mjs). Netzwerk und UI-Rand werden dabei kontrolliert; dies ersetzt keinen End-to-End-Test auf einem Android-Gerät.

## Weitere vertiefte Fortsetzung: Störungen, kurze Hörzeit und Start-Rennen

Diese Runde ergänzt 26 fachliche Prüffälle: neun für die Audio-Störungsbehandlung, sieben für die Desktop-Replay-Meldungen, fünf für Handy-Historie/Start und fünf weitere Profilfälle. Die folgenden Fehler wurden gezielt nachgestellt und korrigiert; zusätzliche erfolgreiche Referenzfälle sichern die Änderung ab.

| Bereich und Ablauf | Erwartung nach Korrektur | Testquelle |
|---|---|---|
| Der ausgehende Stream bleibt nach dem Vorladen stehen | Der nächste Song startet nicht allein durch verstrichene Wandzeit; der Übergang wartet auf tatsächlichen Medienfortschritt | `audio-resilience` |
| Überblendung wird vor ihrem Beginn ausgeschaltet oder von 0,6 auf zwei Sekunden geändert | Die noch nicht hörbare Vorbereitung wird verworfen und mit der aktuellen Einstellung geplant | `audio-resilience` |
| Vorladequelle fehlt oder die Anfrage scheitert | Ein Versuch statt 205 im kontrollierten Testfenster; am natürlichen Ende bleibt eine frische normale Quellenauflösung möglich | `audio-resilience` |
| Standby-Wiedergabe wird abgelehnt oder meldet einen Medienfehler | Ausgehendes Deck bleibt nutzbar; kein stummes defektes Deck wird übernommen | `audio-resilience` |
| Fehler eines noch offenen `play()` trifft nach Deck-Übernahme ein | Der jetzt aktive Song kann über den normalen Fehlerpfad erneut geladen werden; ein inzwischen gewählter anderer Song bleibt unberührt | `audio-resilience` |
| Desktop hört nur 300 ms und pausiert | Die gemessene Zeit wird trotz Unterschreiten der früheren 500-ms-Grenze gemeldet | `replay-audio-clock` |
| Warteschlange wird nach 1,2 Sekunden ersetzt oder geleert | Der ausgehende Song bleibt bis zur letzten Zeitmeldung bekannt; sein noch nicht gemeldeter Anteil geht nicht verloren | `replay-audio-clock` |
| Vier Geschwindigkeiten, wiederholte kleine Seeks und doppelte Pause | Tatsächlich verstrichene Hörzeit, keine Seek-Zeit und keine doppelte Meldung | `replay-audio-clock` |
| Replay-Aufnahme wird aus- und später wieder eingeschaltet | Ausgeschaltete Hörzeit gelangt nicht in das nächste öffentliche Zeitpaket; zuvor aufgezeichnete Zeit bleibt erhalten | `replay-audio-clock` |
| Zwei Profiländerungen in derselben Millisekunde oder zurückgestellte Uhr | Änderungsstand wächst auf Desktop und Handy weiter und verliert die Reihenfolge nicht | `profiles-lifecycle` |
| Gespeichertes Handy-Profil lädt nach einer neuen lokalen Bearbeitung | Das ältere gespeicherte Profil überschreibt die neue Bearbeitung nicht | `profiles-lifecycle` |
| Mehrere gleichzeitige Handy-Startabrufe | Eine gemeinsame Ladeoperation, gespeicherte Historie wird einmal übernommen | `phone-history-hydration` |
| Historie wird während des Starts gelöscht | Überholte Dateiergebnisse stellen gelöschte eigene oder fremde Einträge nicht wieder her | `phone-history-hydration` |
| Sync-Dienst wechselt während des Starts | Eigene Historie bleibt, alte fremde Historie und alter Lesestand kehren nicht zurück | `phone-history-hydration` |
| Neuer Play wird vor Ladeabschluss notiert | Reihenfolge bleibt erhalten und der neue Play wird nach dem Laden dauerhaft geschrieben | `phone-history-hydration` |
| „Nur hier behalten“ wird vor Ladeabschluss gewählt | Gespeicherte und bis dahin neu gehörte Anteile bleiben privat; danach gehörte Anteile bleiben synchronisierbar | `phone-history-hydration` |

Quellen: [audio-resilience.test.mjs](../tests/audio-resilience.test.mjs), [replay-audio-clock.test.mjs](../tests/replay-audio-clock.test.mjs), [profiles-lifecycle.test.mjs](../tests/profiles-lifecycle.test.mjs) und [phone-history-hydration.test.mjs](../tests/phone-history-hydration.test.mjs).

Der zusätzliche native Engine-Test verwendet die echte Wiedergabe-Engine, echte Stores und Chromium-Audioelemente mit synthetischen WAV-Daten. Er prüft fünf Abläufe: Pause während der URL-Auflösung, Meldung kurzer Hörzeit, Meldung beim Ersetzen der Queue, die Aufnahme-Grenze zwischen privater und öffentlicher Hörzeit und einen tatsächlich nicht dekodierbaren Standby-Stream mit anschließend gültiger normaler Quelle. Nur die URL-/Speichergrenzen sind mit Testdaten belegt; die Ausgabe ist stummgeschaltet.

Die Aufnahme-Grenze wird im Player getrennt geführt: physische Wiedergabe darf weiter Fortschrittsmeldungen mit `deltaMs: 0` senden, die ausgeschaltete Zeit wird dadurch aber nicht später als Replay-Zeit nachgereicht. Die Tests prüfen sowohl private Zeit vor dem ersten öffentlichen Abschnitt als auch öffentliche Zeit vor und nach einer privaten Phase.

Bei der Nachprüfung der parallel zusammengeführten Analyseansichten fiel außerdem ein verbliebener Import der entfernten eigenständigen `SongDnaView` auf. Die alte Route verwendet jetzt dieselbe `SoundsLikeView` wie der neue Einstieg. Build und native Prüfungen wurden auf der aktuellen Ansicht wiederholt. Der Oberflächentest folgt nun dem gemeinsamen Einstieg; der DNA-Ladetest prüft die sichtbar gerenderten Passagen bei Position null anstelle des entfernten separaten Buttons.

Der parallel ergänzte DNA-Abgleich wird ebenfalls in den bestehenden Integrationsprüfungen berücksichtigt: Der Home-Sync-Test stellt die nun benötigte Wiedergabeposition an seiner Audio-Grenze bereit; die Simulation alter Dienste unterstützt ausdrücklich kein `dna`-Dokument. Die aktuelle Dokumentliste und die Zugriffstrennung des DNA-Dokuments zwischen Profilen sind mitgeprüft. Ein gezielter Lauf dieser Home-/Bibliotheks-/Profilintegration umfasst 49 erfolgreiche Tests.

## Fortsetzung: Replay-Sitzungen und verspätete Profilantworten

Diese Runde ergänzt **16 fachliche Regressionstests** in den bestehenden Dateien `privacy-ipc.test.mjs` und `profiles-lifecycle.test.mjs`. Der gemeinsame gezielte Lauf enthält 35 bestandene Tests. Die beiden neuen Replay-Fälle und acht neue Profil-Fälle schlugen vor der Korrektur reproduzierbar fehl; sechs zusätzliche Profil-Kontrollfälle prüfen gültige spätere Antworten und Fehlerbehandlung.

| Ablauf | Reproduzierter Fehler und Korrektur | Nachweis |
|---|---|---|
| Derselbe Song wird privat neu gestartet, anschließend wird Aufzeichnung aktiviert | Ein bereits früher gezählter Durchlauf unterdrückte den neuen Play. Der Start löscht nun auch bei ausgeschalteter Aufzeichnung ausschließlich den flüchtigen Zählzustand. Private Hörzeit wird weiterhin nicht gespeichert. | Echter Main-IPC-Handler mit echter Statistiklogik, kontrollierter Persistenzgrenze |
| Ein früherer Durchlauf blieb knapp unter der Play-Grenze; nach privatem Neustart wird kurz öffentlich weitergehört | Teilzeiten verschiedener Durchläufe wurden zur Play-Grenze addiert. Der neue Start trennt diese Sitzungen; sämtliche tatsächlich aufgezeichnete Zeit bleibt erhalten. | Gleicher Testpfad, unabhängiger Grenzfall |
| Schutz-Abfrage kommt nach bestätigter Änderung der Lesesperre oder des Passworts zurück | Die alte Antwort bzw. ein verspäteter Abruffehler setzte die Anzeige zurück. Bestätigte Änderungen machen bereits laufende ältere Abfragen ungültig. | Jeweils PC und Handy |
| Gerätezugriff wird entzogen, eine ältere Schutz-Abfrage zeigt das Gerät noch an | Die Anzeige stellte den bereits entfernten Eintrag wieder her. Auch diese Änderung verwirft die überholte Antwort; die serverseitige Berechtigung war von diesem Anzeigefehler nicht betroffen. | Jeweils PC und Handy |
| Zwei Schutz-Abfragen schließen in umgekehrter Reihenfolge ab | Nur die zuletzt begonnene Abfrage darf ihren Stand übernehmen. | Jeweils PC und Handy |
| Änderung schlägt fehl, spätere Abfrage folgt einer Änderung oder Abfrage beginnt während einer Änderung | Ein gültiger Dienststand bleibt ladbar; spätere echte Änderungen anderer Geräte werden übernommen; eine überholte Antwort überschreibt keine zwischenzeitlich bestätigte Änderung. | Sechs Kontrollfälle für PC und Handy |

Vorher-Protokolle: `.test-build/qa-independent-privacy-before.log` und `.test-build/qa-independent-profiles-before.log`. Gezielter Nachtest: `.test-build/qa-independent-targeted.log`. Quellen: [privacy-ipc.test.mjs](../tests/privacy-ipc.test.mjs) und [profiles-lifecycle.test.mjs](../tests/profiles-lifecycle.test.mjs).

### Nachprüfung der inzwischen eingebauten Analyseänderungen

Die zuvor vorgemerkten Änderungen sind inzwischen eingebaut. Die nächste Runde prüft die tatsächliche HTTP-Drosselung und die gemeinsamen PC-/Handy-Einstiege der Song-Erkennung. Native DNA-/Vorschau-/Engine-Prüfungen wurden wiederholt. Die unten beschriebene Pi-Prüfung ergänzt die Synchronisierung unter realem Windows-/Linux-Transport; sie ist kein Dauerlasttest des produktiven WLAN-Musikstreams und keine manuelle Android-Oberflächenabnahme.

## Geräteübergreifende Fortsetzung: Raspberry Pi, Ausfälle und Sync-Abbruch

Diese Runde ergänzt **28 eigene Tests**: 16 zu Sync-Abbruch, Dienstwechsel und Wiederaufnahme; acht zum echten HTTP-Stream-Proxy; vier zur gemeinsamen PC-/Handy-Song-Erkennung. Dazu kommen die inzwischen parallel ergänzten acht Tests in `other-versions.test.mjs` und `server-line.test.mjs`. Wiederholte Läufe werden nicht zur Zahl unterschiedlicher Tests addiert.

### Raspberry Pi: tatsächlicher Transport zwischen zwei Rechnern

Der Pi wurde mit dem vom Nutzer genannten SSH-Benutzer erreicht. Der aktuelle Service-Code und ein Client der echten gemeinsamen Sync-Engine liefen in einem getrennten Linux/ARM64-Container auf dem Pi; eine zweite Instanz der Sync-Engine lief unter Windows. Beide verwendeten synthetische Bibliotheken und getrennte lokale Zustände. Die Verbindung ging über einen ausschließlich an Loopback gebundenen SSH-Tunnel zum Pi. Die Anmeldung im Testdienst verwendet ausdrücklich Testidentitäten, keine produktiven Jellyfin-Zugangsdaten.

Der Container verwendete das bereits vorhandene ARM64-Image als Node-Laufzeit, **ohne Image-Pull**; der zu prüfende lokale Quellstand wurde separat schreibgeschützt eingebunden. Grenzen: 0,5 CPU, 192 MiB Arbeitsspeicher, 64 Prozesse; eigenes temporäres Datenverzeichnis, keine produktiven Volumes. Der ursprüngliche Basisprüfstand umfasst **24 erfolgreiche Prüfschritte**; die folgende vertiefte Übergabeprüfung erweitert ihn auf aktuell 31:

| Bereich | Tatsächlich geprüfte Abläufe |
|---|---|
| Umgebung und Zugriff | Linux/ARM64-Laufzeit auf dem Pi; neue Replay-/DNA-Dokumente im Testdienst; fehlende oder unbekannte Anmeldung wird abgewiesen |
| Zwei Geräte | Beide Rechner bringen eigene Playlists mit; Zusammenführung auf beiden; gegenseitige Gerätepräsenz; je eine Steueranweisung in beide Richtungen wird einmal ausgeführt |
| Replay | 120.456 ms vom PC und 80.123 ms vom Pi ergeben auf beiden exakt 200.579 ms; Journalwerte von je 200.000 ms ersetzen die Messwerte nicht; wiederholter Abruf verdoppelt keine Plays |
| Dienst nicht erreichbar | HTTP-503-Ausfall des Testdienstes; lokale Playlists bleiben erhalten; beide Clients ändern offline eigene Playlists und Hörzeit; nach Rückkehr stehen beide Ergänzungen auf beiden Geräten und insgesamt 204.158 ms im Replay |
| Gerät fehlt oder kommt zurück | Angehaltenen Pi-Client als offline erkennen; alte gemeinsame Dokumente bleiben erhalten; Anweisung für ein fehlendes Gerät verfällt; wiederkehrender Pi erscheint online |
| Ohne Sync | Client ausdrücklich stoppen; danach lokale Playlist ändern und Sync-/Steuerfunktionen aufrufen; das Dienst-Dokument bleibt unverändert und die lokale Änderung erhalten |
| Profile | Eigene Dokumente je Person; Lesesperre; Passwort-Freigabe; andere Anmeldung darf dieselbe Geräte-ID nicht als Freigabe benutzen; Replay bleibt auch für freigeschaltete Gäste privat; entzogene Freigabe wird sofort abgewiesen |
| Neustart | Tatsächlicher Neustart ausschließlich des Testcontainers; Replay-Dokument, vier Journal-Einträge und Schutz-Einstellungen/Freigabeentzug bleiben erhalten |
| Ohne Musikserver oder eigenen Sync-Dienst | Echter eingebetteter Home-Link-Dienst mit Kopplungscode; falscher Code abgewiesen; beide Clients koppeln und teilen Playlists sowie gemessenen Replay-Stand; getrennt vom ersten Dienst-Datenbereich; entkoppeltes Gerät erhält 401 und behält seinen lokalen Zustand |
| Abschluss | Öffentliche Statusantwort des produktiven Dienstes vorher/nachher gleich; Testcontainer, Tunnel und temporäre Pi-Daten vollständig entfernt |

Gerätealter und Ablaufzeit von Anweisungen wurden durch eine **ausschließlich im Testprozess verschobene Uhr** beschleunigt. Die Pi-Systemzeit wurde nicht verändert. Der Netzwerkfehler ist eine kontrollierte HTTP-503-Antwort; das WLAN und produktive Dienste wurden nicht abgeschaltet. Die Aufrufe prüfen echte Sync-Engine-/Service-Logik und Persistenz über zwei Betriebssysteme, keine echte Android-Audiowiedergabe.

Nachweise: `.test-build/qa-network-pi-latest.json` verweist auf den unveränderten Bericht des letzten, inzwischen erweiterten Laufs, einschließlich Prüfschritten, Quell-Hashes und Aufräumnachweisen. Der frühere 24er-Lauf bleibt über `.test-build/qa-devices-summary.json` und sein Protokoll `.test-build/qa-devices-pi-verified.log` auffindbar. Wiederholen: `node scripts/qa-network-pi.mjs --target <user>@<pi>`. Einstieg und Testdienst: [qa-network-pi.mjs](../scripts/qa-network-pi.mjs), [qa-network-fixture.mjs](../scripts/qa-network-fixture.mjs).

Zwei frühere Einrichtungsläufe sind mit ihren Fehlern erhalten: Beim ersten startete der CLI-Einstieg des in die Testumgebung gebündelten Dienstes zusätzlich; beim zweiten wechselte der von Docker dynamisch vergebene Test-Port nach dem Container-Neustart. Der Testaufbau wurde korrigiert: Der importierte CLI-Einstieg bleibt inaktiv, und der Tunnel folgt nach einem Neustart dem neu vergebenen Test-Port. Beide Male wurden Container und Testdaten entfernt. Diese Einrichtungsfehler werden nicht als Songsta-Produktfehler gezählt.

### Konkreter Befund am produktiven Pi-Dienst

Die öffentliche `/health`-Antwort des laufenden Pi-Dienstes meldet **2.0.0**, listet aber **weder `replay` noch `dna`**. Die Versionszahl allein belegt deshalb nicht, dass die hier geprüften neueren Funktionen dort vorhanden sind. Dieser Stand kann gemessene Replay-Snapshots und DNA-Dokumente nicht zwischen Geräten übertragen. Der aktuelle lokale Service-Code unterstützt beides; der getrennte Pi-Test weist den funktionierenden Abgleich nach.

**Offen bleibt die Bereitstellung des neuen Codes im produktiven Sync-Dienst.** Im Rahmen dieser Tests wurden weder dieser Container noch seine Daten geändert, aktualisiert oder neu gestartet. Ein bloßes erneutes Ziehen desselben alten Images wäre kein Nachweis der Aktualisierung; nach einer späteren Bereitstellung müssen die beiden Dokumente in `/health` vorhanden sein. Die persönliche Handy-/PC-Historie wurde nicht mit produktiven Zugangsdaten abgerufen oder verändert.

### Sync-Abbruch und Dienstwechsel: reproduzierte Korrekturen

| Fehlerpfad | Korrektur und Test |
|---|---|
| GET-Antwort kommt nach dem Abschalten von Sync | Alte Antworten dürfen Playlists, Likes, ausgeblendete Songs, Bibliotheksordnung, Geräte, Hörhistorie und Wiedergabe nicht mehr übernehmen. Eine eigene Verbindungsgeneration verwirft diese Antworten. |
| Lokale Historie lädt oder Bibliotheksanwendung wartet noch | Nach Stoppen keine anschließenden Uploads, Bestätigungen oder weiteren Abrufe aus dieser alten Operation. |
| Gerätebefehle warten auf Protokoll-Erkennung oder in der lokalen Sendereihenfolge | Stoppen verwirft wartende Aktionen; alte Befehle gehen nicht an den danach gewählten Dienst. Auch Wiederholungen einer bereits empfangenen Übergabe werden an die alte Verbindung gebunden. |
| Eine Anfrage an den alten Dienst antwortet noch immer nicht | Die Sendereihenfolge der neuen Verbindung ist unabhängig. Neue Gerätebefehle warten nicht bis zum Timeout der alten Anfrage; deren späterer Abschluss verändert die neue Reihenfolge nicht. |
| API wird nach ausdrücklichem Stoppen erneut angesprochen | Steueranweisung und Wiedergabe-Flush senden nichts. Eine reine Hintergrundpause des Pollings lässt einen beabsichtigten lokalen Flush dagegen weiterhin zu. |
| Anderer Dienst hat zufällig dieselben Revisionsnummern | Erneuter Verbindungsaufbau setzt sämtliche gelesenen Revisionen und fehlenden Dokumente zurück; späte Antworten des vorherigen Dienstes bleiben ausgeschlossen. |
| Replay-Dokument war zuvor nicht unterstützt | Neustart des Abgleichs prüft es erneut; ein inzwischen aktualisierter Dienst wird nicht dauerhaft durch den alten 404-Merker ausgeschlossen. |

Die ersten elf neuen Fälle wurden auch gegen das vor der Korrektur erhaltene echte Engine-Bundle ausgeführt und schlugen alle fehl. Zusätzliche Vorher-Protokolle belegen den Dienstwechsel, Aufrufe nach Stoppen, die verspätete Befehlswiederholung und die blockierte neue Sendereihenfolge. Danach bestehen die 16 Fälle einschließlich der Hintergrundpause als Kontrollfall. Nachweise: `qa-devices-session-before.log`, `qa-devices-switch-before.log`, `qa-devices-stop-followup-before.log`, `qa-devices-command-retry-before.log`, `qa-devices-queue-isolation-before.log`, `qa-devices-session-final.log`; alle unter `.test-build`. Quelle: [sync-session-lifecycle.test.mjs](../tests/sync-session-lifecycle.test.mjs).

### Stream-Priorität und gemeinsame Song-Erkennung

Die acht neuen HTTP-Prüfungen verwenden den **echten lokalen Stream-Proxy und die echten Jellyfin-/Subsonic-Streamfunktionen**. Nur gespeicherte Anmeldedaten und die Upstream-Musikdateien sind mit Testdaten belegt. Für beide Serverarten wird geprüft: Eine Analyse markiert sich nicht selbst als Hören; innerhalb des Hörfensters wird die vollständige Analyseübertragung tatsächlich gedrosselt; normale Wiedergabe und Range-Seek bleiben ungedrosselt; Abbruch der Analyse beendet auch die laufende Upstream-Verbindung; eine veraltete Anmeldesituation wird vor dem Audioabruf mit 409 verworfen. Das prüft die Weiterleitungslogik, nicht eine allgemeine WLAN-Latenzgarantie oder Priorität zwischen unabhängigen App-Prozessen.

Die vier PC-/Handy-Prüfungen importieren die Funktionen über die jeweiligen tatsächlichen öffentlichen Einstiege. Eine Matrix aus 42 Titeln/Künstlerkombinationen und vier DNA-Verwandtschaftsangaben umfasst 7.056 Vergleiche. Ergänzend: Remaster gegenüber Live-Aufnahme und Cover; eigenständige Untertitel; die Acht-Sekunden-Grenze der Laufzeit; unbekannte Dauer; identische Kopien; Beschriftung von Originalen, Fassungen und anderen Veröffentlichungen. Dies belegt die gemeinsame Logik, keine visuelle Handy-Abnahme.

Quellen: [server-priority.test.mjs](../tests/server-priority.test.mjs), [other-versions-parity.test.mjs](../tests/other-versions-parity.test.mjs). Protokolle: `.test-build/qa-devices-priority.log` und `.test-build/qa-devices-version-parity.log`.

## Vertiefte Übergabeprüfung und Verbindungsdaten

Diese Fortsetzung ergänzt **20 Tests** in [sync-handover-adversarial.test.mjs](../tests/sync-handover-adversarial.test.mjs). Zehn davon schlugen vor der Korrektur reproduzierbar fehl; zehn weitere prüfen gültige Ergebnisse, ältere Protokolle, Speicherfehler und die reine Hintergrundpause. Gezielter Nachtest einschließlich der bisherigen Abbruch-/Befehlsreihenfolge-Tests: 38 bestanden. Die bestehende HTTP-Integration zu Übergaben, Fortsetzung, Wiederverbindung und Hörhistorie wurde separat mit 117 erfolgreichen Tests nachgeprüft.

### Bestätigte Fehler und Korrekturen

| Ablauf | Vorher | Jetzt geprüft |
|---|---|---|
| Ziel quittiert die Übernahme ausdrücklich mit `failed`, `missing`, `unsent`, einem unerwarteten Wert oder leerem Ergebnis | Die Quelle erhielt trotzdem Erfolg und konnte ihre Wiedergabe beenden. | Bei vorhandener endgültiger Quittung gilt ausschließlich `done` als Erfolg. `declined` und `unknown` bleiben ebenfalls Ablehnungen. |
| Anderer Sync-Dienst, unveränderte lokale Queue und Position | Die vorherige Queue-ID und der Zeitstempel unterdrückten den nötigen Upload auf den neuen Dienst. | Verbindungsende verwirft den Versandstand; Queue und Position werden dort erneut veröffentlicht. |
| Übergabe direkt nach dem Wechsel | Der Befehl konnte ohne die zugehörige Queue auf dem neuen Dienst eintreffen. | Die benötigte Queue geht vor dem Übergabebefehl auf den neuen Dienst. |
| Erster routinemäßiger Fortschritt nach dem Wechsel | Der Zeitbegrenzer des alten Dienstes hielt die erste Meldung zurück. | Der erste Fortschritt kann sofort an den neuen Dienst gehen. |
| Gleich benanntes, auf dem neuen Dienst noch unbekanntes Gerät | Fähigkeiten aus der vorherigen Verbindung konnten den kompatiblen Queue-Fallback unterdrücken. | Gerätefähigkeiten sind an die Verbindung gebunden und werden neu ermittelt. |
| Auf dem alten Dienst wurde auf eine passende Queue gewartet | Der alte Wartemarker konnte auf dem neuen Dienst ein unpassendes Paar aus Position und Queue als fortsetzbar behandeln. | Der neue Dienst bekommt seinen eigenen Wartezustand. |

Die Gegenprüfungen bestätigen: Eine reine Polling-Hintergrundpause derselben Verbindung behält einen erfolgreich gesendeten Wiedergabestand; ein fehlgeschlagener Queue-/Positions-Upload hinterlässt keinen Übergabebefehl. Ältere Dienste ohne Ergebnisprotokoll und ältere Ziele behalten ihren bisherigen kompatiblen Sendeweg.

**Grenze des bestehenden Protokolls:** Fehlt eine Ergebnisantwort wegen Timeout oder verlorenem Rückweg ganz, behält die API die bisherige Bedeutung „Befehl gesendet“. Das ist keine bestätigte hörbare Wiedergabe am Ziel. Die neue Korrektur betrifft endgültige, ausdrücklich fehlerhafte Quittungen; sie führt weder eine transaktionale Übergabe noch eine neue Abbruch-/Quittierungsversion für ältere Geräte ein. Diese Unterscheidung wird ausdrücklich mitgetestet.

Vorher-Nachweis: `.test-build/qa-handover-before.log` mit zehn fehlgeschlagenen und zehn bestandenen neuen Fällen. Nachtest: `.test-build/qa-handover-targeted.log`. Bestehende Integration: `.test-build/qa-handover-integration.log`.

### Zusätzliche Pi-Prüfschritte für Übergaben

Der Pi-Lauf ist von 24 auf **31 erfolgreiche Prüfschritte** erweitert. Sieben neue Abläufe ergänzen den vorher beschriebenen Testdienst:

| Neuer Ablauf | Geprüftes Ergebnis |
|---|---|
| Windows → Pi | Derselbe Song, 42 Sekunden Position und eine Queue aus zwei Songs werden übernommen; das Ziel meldet Übernahme und die Quelle beendet ihren Test-Wiedergabezustand. |
| Befehlsantwort geht nach dem Speichern verloren | Wiederholung mit derselben Befehls-ID; Ziel verarbeitet die Übergabe genau einmal. |
| Ziel wirft beim Start einen Fehler | Der echte Dienst liefert die negative Quittung; die Windows-Quelle bleibt im Zustand „spielt“. |
| Pi lehnt die Übernahme ab | Die Windows-Quelle bleibt ebenfalls aktiv. |
| Pi → Windows | Queue und Position von 63 Sekunden kommen vollständig an; bestätigte Übernahme beendet den Quellzustand. |
| Windows lehnt ab | Der Pi bleibt als Quelle aktiv. |
| Queue fehlt nach Wiederverbindung auf dem Testdienst | Die unveränderte lokale Queue wird erneut veröffentlicht, bevor sie für Fortsetzung/Übergabe gebraucht wird. |

Die realen Rechner verwenden weiterhin die echten Sync-Engines, den echten Dienst und echten HTTP-Transport. Die Wiedergabegrenze ist dabei ein **kontrollierter Testzustand**, der eine Annahme oder Ablehnung meldet. Es wird keine Musik auf dem Pi abgespielt und keine physische Ausgabe-/Bluetooth-Latenz gemessen. Der native Audio-Pfad wird separat stummgeschaltet geprüft. Die 31 Schritte ersetzen den vorherigen 24er-Pi-Prüfstand; beide werden nicht addiert.

Pi-Protokoll der Übergaberunde: `.test-build/qa-handover-pi-first.log`; der damalige Bericht ist über `.test-build/qa-handover-summary.json` auffindbar. Die 31 Schritte wurden in der Speicher-/Wiederherstellungsrunde erneut ausgeführt (`.test-build/qa-durability-pi.log`, aktueller Bericht über `.test-build/qa-network-pi-latest.json`). Quell-Hashes, unveränderter produktiver Status sowie das Entfernen von Testcontainer, Tunnel und temporären Daten sind mit dokumentiert.

## Speicherung, Wiederherstellung und teilweise eingetroffene Profilantworten

Diese Runde ergänzt **38 Tests**: neun kontrollierte Desktop-Fälle zur dauerhaften Replay-Datenbasis, drei Tests mit echten Dateien und getrennten Betriebssystemprozessen, 14 Handy-Wiederherstellungsfälle und zwölf zusätzliche Profilfälle für PC und Handy. In den getrennten Vorher-Protokollen sind 25 unterschiedliche fehlgeschlagene Regressionen nachgewiesen; die weiteren Fälle prüfen gültige Daten, Prozessneustarts und unverändert gewünschte Abläufe. Die Testzahlen zählen keine Wiederholungen hinzu.

### Desktop: veröffentlichte Hörzeit benötigt eine gespeicherte Datenbasis

Vor der Korrektur konnte `replay-state` bereits den neuen öffentlichen Stand enthalten, während `listening-history` noch auf seinen Fünf-Sekunden-Flushtimer wartete. Nach einem Prozessabbruch las der nächste Start die ältere lokale Historie und veröffentlichte einen kleineren Stand derselben Geräte-Epoche. Die bereits empfangenen Daten anderer Geräte konnten dadurch zurückgehen.

Die Veröffentlichung speichert jetzt **zuerst das Journal und eine zum Snapshot passende lokale Historie**. Beide werden vor dem abgeleiteten Replay-Zustand geschrieben. Eine zwischenzeitlich eingehende neue Hörzeit gehört erst zur nächsten Veröffentlichung. Schreibfehler lassen die Veröffentlichung fehlschlagen und halten den vorherigen Stand unverändert; die nächste erfolgreiche Wiederholung übernimmt die vollständigen Daten. Ein währenddessen ausgelöster Reset verhindert die spätere Veröffentlichung des alten Standes. Dieselbe Speichergrenze gilt für „nur hier behalten“, damit auch eine alleinige Privat-Aktion die zugrunde liegende lokale Hörzeit erhält.

| Desktop-Prüfung | Nachgewiesenes Ergebnis |
|---|---|
| Veröffentlichung, danach Neustart ohne regulären Flush | Gemessene Hörzeit bleibt erhalten und wird nicht als kleinerer Snapshot erneut veröffentlicht. |
| Quellhistorie kann nicht geschrieben werden | Kein neuer abgeleiteter Replay-Stand; erfolgreiche Wiederholung speichert den kompletten Stand einmal. |
| Weitere Hörzeit während einer verzögerten Speicherung | Erster Snapshot und seine gespeicherte Datenbasis stimmen überein; spätere Zeit geht in den nächsten Snapshot. |
| Private Baseline und spätere öffentliche Zeit | Nach Neustart ist die gesamte eigene Zeit lokal erhalten; nur der öffentliche Anteil wird geteilt. |
| Reset während der Speicherung | Der veraltete Auftrag darf anschließend keinen Replay-Zustand veröffentlichen. |
| Mehrere Plays und Kalendereinträge | Zeit, Play-Zahl, Stunden und Tage bleiben nach Neustart gleich. |
| „Nur hier behalten“ ohne vorherige Veröffentlichung | Lokale Hörzeit wird vor der Privat-Baseline gespeichert; ein Speicherfehler bestätigt die Aktion nicht. Eine während des Schreibens neu hinzugekommene Zeit wird nicht rückwirkend privat. |

Die drei Dateitests starten jeweils ein eigenes Node-Programm mit den echten Statistik-, Journal- und Persistenzmodulen. Nur die Electron-Grenze für den Pfad zum temporären Testprofil ist ersetzt. Das Programm endet unmittelbar mit `process.exit`, ohne Shutdown-Hook oder Flushtimer. Ein zweiter Prozess liest die echten Dateien neu. Geprüft werden gemessene Zeit, das Journal samt Play-Credit sowie importierte fremde Journalwerte, die nach Neustart nicht als eigene Zeit weitergeschickt werden dürfen. Ein harter Stromausfall des Rechners wird dadurch nicht simuliert.

Quellen: [replay-publication-durability.test.mjs](../tests/replay-publication-durability.test.mjs), [replay-publication-files.test.mjs](../tests/replay-publication-files.test.mjs). Vorher: `.test-build/qa-durability-replay-before.log`, `.test-build/qa-durability-private-commit-before.log`. Nachtest: `.test-build/qa-durability-publication-final.log`.

### Handy: beschädigte lokale Replay-Daten

Der bisherige Dateilader vertraute den gelesenen Strukturen und konnte etwa bei einem Objekt anstelle einer Monatsliste, ungültigen Zeilen oder unlesbaren Zeitmarkern abbrechen bzw. nicht endliche Veröffentlichungszeiten erzeugen. Eigene Monatsdaten und private Baselines werden nun geprüft. Verwendbare Einträge bleiben erhalten; ein unbrauchbarer Hauptcontainer kann auf die vorhandene ältere Hörhistorie zurückgreifen. Diese alten Songlängen bleiben ausdrücklich Schätzwerte.

- Ungültige Zeilen werden übersprungen; gültige Hörzeit und spätere Aufzeichnungen bleiben nutzbar.
- Eine beschädigte Privat-Baseline bedeutet vorsichtshalber **nicht** „nichts war privat“: vorhandene eigene Zeit bleibt lokal, neu aufgezeichnete Zeit kann nach den aktuellen Einstellungen wieder geteilt werden.
- Dafür beginnt eine neue Veröffentlichungs-Epoche. Bereits geteilte Zeit bleibt beim Zusammenführen einmal erhalten; eine ältere Entfernung blockiert neu aufgezeichnete Zeit nicht.
- Defekte ältere Journalzeilen verschieben die ursprüngliche Grenze privater Einträge nicht.
- Lokale Cover-Adressen bleiben in den eigenen Daten erhalten. Der Leser für synchronisierte Dokumente entfernt weiterhin lokale Pfade.
- Gültige private Baselines, gültige Metadaten und der bereits robuste Umgang mit unbrauchbaren Archiven werden als Kontrollfälle geprüft.

Die automatische Startoperation wird im Test lediglich als beobachtbare Promise verfügbar gemacht; die echte Lade-, Migrations-, Aufzeichnungs- und Merge-Logik läuft unverändert. Speicherzugriff und Einstellungen sind an der Grenze mit Testdaten belegt. Dies ist kein Android-Dateisystem- oder Hardwaretest.

Quelle: [phone-replay-recovery.test.mjs](../tests/phone-replay-recovery.test.mjs). Vorher: `.test-build/qa-durability-phone-before.log`, `.test-build/qa-durability-private-before.log`, `.test-build/qa-durability-recovery-epoch-before.log`. Nachtest: `.test-build/qa-durability-recovery-final.log`.

### Profile: Sitzungswechsel zwischen Teilantworten und entzogene Rechte

Ein Profilabruf besteht aus mehreren parallelen Antworten. Eine Antwort konnte vor dem Trennen eintreffen und nach Abschluss der übrigen Anfragen den bereits geleerten privaten Cache erneut füllen. Jetzt ist der **gesamte Antwortsatz** an seine Sitzung und den jüngsten Abruf dieser Person gebunden. Gleichzeitige Abrufe verschiedener Personen bleiben unabhängig.

Ein ausdrücklich mit 403 verweigerter Leseabruf entfernt außerdem die zuvor geladenen privaten Inhalte und markiert das Profil als gesperrt. Die besuchte Seite kann den Passwortzugang anzeigen. Eine verspätete ältere Verweigerung darf einen inzwischen erfolgreichen Abruf nach Freischaltung nicht zurücknehmen; ein alter erfolgreicher Abruf darf nach einer neueren Sperre nichts wiederherstellen. Ein vorübergehender 503-Fehler behält dagegen den zuvor autorisierten Cache und wird nicht als Entzug ausgelegt.

Die sechs Szenarien werden jeweils mit dem echten Desktop- und Handy-Profilstore ausgeführt. Sechs neue Fälle scheiterten vor der Korrektur; sechs neue Gegenprüfungen bestätigen gültige Antwortreihenfolgen und den Fehlerfall ohne Berechtigungsentzug. Quelle: [profiles-lifecycle.test.mjs](../tests/profiles-lifecycle.test.mjs). Vorher: `.test-build/qa-durability-profiles-before.log`; gezielter Nachtest einschließlich Profil-Hilfslogik und UI-Regeln: `.test-build/qa-durability-profiles-targeted.log` mit 60 bestandenen Tests.

## Übrige Bereiche

Der vollständige Lauf nimmt alle `tests/*.test.mjs` mit. Die vollständige Zuordnung steht im Testkatalog. Dazu gehören:

| Bereich | Beispiele der vorhandenen Prüfungen |
|---|---|
| Bibliothek und Suche | Mehrere Quellen/Kopien, Zusammenführen, Sortierung, Quellenfilter, Songersatz, lokale Scans, Alben, Künstler, Genres und Metadaten |
| Warteschlange und Wiedergabe | Queue-Verzweigung, Shuffle, Repeat, Seek, Automix, Gapless, unterbrochene Übergänge, Handy-Wiedergabe und Speichern der Position |
| Synchronisierung | Playlists, Likes, Reihenfolge, Löschungen, Outbox, Wiederholung, Versionskonflikte, HTTP und dauerhafte Hörhistorie |
| Geräte und Fernwiedergabe | Cast, Gerätehub, Gruppenabgleich, Aufwachverhalten, Vor-/Nachlaufkorrektur, TV-Fernsteuerung und Befehlsreihenfolge |
| Speicherung und Wiederherstellung | Pufferung, Schreibreihenfolge, Shutdown, Backup-Rundlauf, Import/Export, Reset und Wiederherstellung |
| Sicherheit | IPC-Eingaben, ungültige IDs/Pfade, Zugriffstrennung, Netzwerkfreigaben und Datenschutzschalter |
| Oberfläche und Plattformen | Hook-Reihenfolge, Lokalisierung, Navigation, Layoutlogik, Updates, Fensterpositionen und Paketregeln |

Vorhandene Prüfungen sind nicht automatisch neue manuelle Prüfungen dieser Fortsetzung. Der Katalog weist die tatsächlich erneut ausgeführten Tests aus. Paketregeln unter Windows belegen beispielsweise keinen erfolgreichen nativen Linux-/macOS-Installerlauf.

## Native und zusätzliche Integrationsläufe

| Kommando | Prüfungen | Inhalt |
|---|---:|---|
| `node scripts/qa-app-native.mjs` | 21 | Gebaute App, echte Preload-/IPC-Verbindung und Oberfläche, isoliertes Testprofil |
| `node scripts/qa-dna-loading-native.mjs` | 7 | Echte React-DNA-Anzeige, Position null, nächster Song, SQLite und native Vergleichsworker |
| `node scripts/qa-song-dna-native.mjs` | 6 | Echte Chromium-Audioelemente, Lautstärke, Mute, A/B, Abschnittsschleife und Lebenszyklus |
| `node scripts/qa-unified-analysis-native.mjs` | 7 | FFmpeg, WAV/FLAC, Decoderzählung, gemeinsame SQLite-Ergebnisse, Cache-Reparatur und Dateisignatur |
| `node scripts/qa-audio-engine-native.mjs` | 5 | Echte Engine/Chromium-Audioelemente: Pause, kurze Hörzeit, Queue-Wechsel, Aufnahme-Grenze und beschädigter Standby-Stream |
| `npm run qa:local` | eigener Bibliothekslauf | Echte Testdateien, Scannen, Umbenennen/Verschieben, Sammlungen entfernen und erhaltene Audiodateien |
| `node scripts/qa-network-pi.mjs --target <user>@<pi>` | 31 | Windows-/Linux-Clients, isolierter Pi-Dienst, Offline-Nachholen, Geräteausfall, Profile, Neustart, Home-Link-Kopplung sowie Übergaben in beide Richtungen mit Fehler- und Verlustfällen |

Die 46 Electron-Prüfungen werden getrennt von der Node-Testzahl ausgewiesen. Nicht jeder native Lauf testet die gesamte App: insbesondere setzen die DNA-/Decoder-Szenarien die Bibliotheksdaten gezielt an der Grenze ein.

Auch die 31 Pi-Prüfschritte sind separat ausgewiesen. Ihr Bericht enthält Quell-Hashes und Aufräumnachweise; die gesamte Abnahme verwendet ausschließlich Testdaten. Die bekannte fehlende Replay-/DNA-Unterstützung des produktiven Pi-Dienstes ist im eigenen Abschnitt dokumentiert.

Die lokale Bibliotheksintegration enthält 42 erfolgreiche Prüfschritte. Der Android-Export mit Metro/Hermes prüft zusätzlich, dass die aktuellen Handyquellen zu einem Android-JavaScript-Bundle zusammengebaut werden können. Ein erfolgreiches Bundle ist noch kein erfolgreicher nativer Android-Build oder Hardwaretest.

### Frühere Prüfstände dieser Fehlersuche

| Prüfstand | Ergebnis des damaligen Gesamtlaufs | Ergänzende Nachweise |
|---|---:|---|
| Replay-, Cover-, Vorschau- und Profilrunde | 1.321 bestanden | 14 Bilder in nativer Cover-Prüfung geladen, Fallback geprüft; 42 Bibliotheksprüfschritte; Android-Hermes-Bundle |
| Vertiefte Audioanalyse-/DNA-Lebenszyklusprüfung | 1.378 bestanden | 54 damalige Analyse-Regressionstests; native DNA-Anzeige am Songanfang; Format- und Skalierungsprüfung |
| Zusammenführung von DNA und Klangdaten | 1.413 bestanden | 41 native Electron-Prüfungen; danach ein zusätzlicher Cache-Upgrade-Fall im gezielten Zehnerlauf |
| Erster Berichtslauf dieser Fortsetzung | 1.436 bestanden | Vollständiger Testkatalog; zusätzliche Übergangsprüfung anschließend fortgesetzt |
| Abschließender Berichtslauf dieser Fortsetzung | 1.440 bestanden | 166 Dateien, 41 Electron- und 42 Bibliotheksprüfschritte; Build, Handy-Typprüfung und Hermes-Export erfolgreich |
| Vertiefte Störungs-, Replay- und Startprüfung | 1.472 bestanden, Hauptlauf plus ergänzte Testdatei | 170 Dateien, 46 Electron- und 42 Bibliotheksprüfschritte; 26 eigene neue Regressionstests sowie sechs parallel ergänzte DNA-Sync-Tests; Build, Handy-Typprüfung und Hermes-Export erfolgreich |
| Replay-Sitzungen und verspätete Profilantworten | 1.488 bestanden, ein vollständiger Lauf ohne Quelländerung | 16 neue Regressionstests; 46 Electron- und 42 Bibliotheksprüfschritte erneut ausgeführt; Desktop-Build, Handy-Typprüfung und Android-Hermes-Export bestanden |
| Pi, Sync-Abbruch und neue Analyseänderungen | 1.524 bestanden, ein vollständiger Endlauf ohne Quelländerung | 28 eigene neue Tests sowie acht inzwischen parallel ergänzte Tests; 24 echte Windows-/Pi-Prüfschritte, 46 Electron- und 42 Bibliotheksprüfschritte; Desktop-Build, Handy-Typprüfung und Android-Hermes-Export bestanden |
| Übergabequittungen und Verbindungsdaten | 1.544 bestanden, ein vollständiger Lauf ohne Quelländerung | 20 neue Tests; Pi-Lauf um sieben auf 31 Prüfschritte erweitert; 46 Electron- und 42 Bibliotheksprüfschritte sowie Build, Handy-Typprüfung und Android-Hermes-Export erneut bestanden |
| Dauerhafte Replay-Daten, Wiederherstellung und Profil-Teilantworten | 1.582 bestanden, ein vollständiger Endlauf ohne Quelländerung | 38 neue Tests; echte Dateien und getrennte Prozesse; 31 Pi-, 46 Electron- und 42 Bibliotheksprüfschritte sowie Desktop-Build, Handy-Typprüfung und Android-Hermes-Export bestanden |

Die Prüfstände stammen vom selben Tag und werden nicht addiert. Die jeweils aktuellen Tests und Dateiquellen stehen im abschließenden Testkatalog. Historische Nachweise liegen lokal in `.test-build/qa-summary.json`, `qa-analysis-summary.json`, `qa-unified-summary.json` und den darin genannten Logs. Historische Ergebnisse sind nicht automatisch ein erneuter Lauf auf dem neuesten Stand.

### Leistungsmessungen

Frühere Messung dieses Arbeitsstands: Eine synthetische dreiminütige Stereoaufnahme wurde als WAV, FLAC und MP3 vollständig analysiert. Gemessen wurden 612/598/655 ms und maximal 78.344 KiB Prozess-RSS auf einem Intel Core i7-14700KF. Das sind Laborwerte dieser Aufnahme und dieser Maschine, keine allgemeine Laufzeitgarantie.

Eine separate frühere DNA-Skalierungsprüfung verglich 100, 1.000 und 5.000 synthetische Indexeinträge. Bei 5.000 Einträgen wurden 4.999 Kandidaten in 585 ms verglichen, maximal 138 MiB Prozess-RSS. Sie misst den Vergleich bereits vorbereiteter Deskriptoren, nicht das vollständige Einlesen einer realen Musikbibliothek.

## Wiederholen und Dokumentation aktualisieren

Voraussetzung sind die installierten Root-Abhängigkeiten; für die Handy-Typprüfung zusätzlich die Mobile-Abhängigkeiten. FFmpeg wird für Decoder-/Formatprüfungen benötigt.

```powershell
npm run test:report
npm run build
Push-Location mobile
npx tsc --noEmit
Pop-Location
node scripts/qa-app-native.mjs
node scripts/qa-dna-loading-native.mjs
node scripts/qa-song-dna-native.mjs
node scripts/qa-unified-analysis-native.mjs
node scripts/qa-audio-engine-native.mjs
npm run qa:local
```

`test:report` übernimmt die Fixture-Vorbereitung aus dem bestehenden `npm test`-Kommando. Es ergänzt den normalen Test-Runner um einen strukturierten Reporter und erzeugt danach `docs/TESTKATALOG.md`. Fehler des Testprozesses bleiben Fehler; ein fehlender Bericht wird nicht als Erfolg behandelt. Der Reporter speichert Hashes der geprüften Quellen und meldet Änderungen während des Laufs. Bei solchen Änderungen muss der betroffene Stand erneut geprüft werden.

Artefakte unter `.test-build` sind lokale, gewöhnlich nicht eingecheckte Nachweise. Der Testkatalog bleibt als lesbarer Ergebnisstand im Repository. Für eine neue Fortsetzung nach einem vollständigen Lauf die neuen Befunde, nativen Läufe und Einschränkungen in dieser Datei ergänzen.

## Abnahme ohne Handy: Sicherung, Windows-Update, Audioreferenzen und PC–Pi-Dauerlauf (5. Dezember)

### PC-Sicherung und Wiederherstellung

17 zusätzliche Node-Tests in [backup-acceptance.test.mjs](../tests/backup-acceptance.test.mjs) und [backup-interruption.test.mjs](../tests/backup-interruption.test.mjs) verwenden echte Dateien, die tatsächlichen Backup-/Statistik-/Persistenzmodule und bei den Abbruchprüfungen getrennte Node-Prozesse. Nur Electron-Pfade und Dateiauswahldialoge zeigen auf Testordner. Die fünf ursprünglichen Fehler sind in `.test-build/qa-acceptance-backup-before.log` dokumentiert; zwei weitere Herkunftsfehler in `qa-acceptance-backup-provenance-before.log`.

Gefunden und korrigiert:

- Die PC-Sicherung enthielt Monatswerte, aber weder das einzelne Hörprotokoll noch die Herkunft gemessener fremder Zeiten. Nach einem Restore fehlten damit Zeilen oder gemessene Zeiten fielen auf volle Songlängen zurück. Format 2 sichert jetzt Journal und Replay-Herkunft sowie das eigene Profil, Albumkorrekturen, Bibliotheksordnung, Smart-Playlists, ausgeblendete Songs, Tonart-/Genrekorrekturen, Skip- und Listendaten. Zugangsdaten, Kopplungstoken und fremde Profil-Caches reisen nicht mit.
- Wiederhergestellte historische Zeit bleibt lokal und wird nicht erneut unter einer neuen Gerätekennung veröffentlicht. Neu gehörte Zeit kann wie zuvor geteilt werden. Bekannte ursprüngliche Gerätebeiträge werden beim Zurückkehren mit der gesicherten Herkunft abgeglichen; derselbe öffentliche Anteil wird nur einmal gezählt. Auch einzelne vom Originalgerät zurückgesendete Journalzeilen erscheinen nur einmal. Das gilt ebenfalls nach einem zwischenzeitlichen Wechsel auf privat und nach erneutem Sichern/Wiederherstellen.
- Die alte Wiederherstellung schrieb mehrere Dateien nacheinander. Ein voller Datenträger konnte die Einstellungen bereits ersetzen und dann bei der Bibliothek scheitern. Jetzt werden alle Abschnitte zuerst vorbereitet und durch eine gemeinsame Wiederherstellungstransaktion ersetzt. Bei einem Fehler bleiben die bisherigen Daten erhalten; ein vor dem Commit hinterlegtes Rücksetzprotokoll stellt nach einem Prozessabbruch vor dem ersten Lesen sämtliche alten Dateien wieder her.
- Drei Tests beenden den tatsächlich schreibenden Prozess unmittelbar nach dem Austausch der ersten, zweiten bzw. Journal-Datei. Ein neuer Prozess prüft die vollständige Rückkehr zum vorherigen Stand einschließlich der Entfernung einer neu entstandenen Datei. Das ist ein Prozessabbruchtest, keine Behauptung über physische Stromausfallsicherheit oder `fsync`.
- Ein weiterer Fall betraf eine auf dem Ziel noch vorhandene ältere Privatgrenze aus dem Hörprotokoll. Sie konnte neu gehörte Zeit nach dem Restore erneut auf privat setzen. Die neue importierte Basis hat jetzt Vorrang vor dieser alten Migrationsregel; neue Hörzeit bleibt nach dem Restore wieder teilbar. Vorher-Nachweis: `.test-build/qa-acceptance-old-cursor-before.log`.

Alte Sicherungen im Format 1 bleiben lesbar. Was sie nie enthielten, kann nicht rückwirkend rekonstruiert werden. Ein bereits vorhandenes Journal wird bei einem alten Restore lokal behalten, ohne seine alten Zeilen erneut hochzuladen oder in unzugehörige importierte Monatswerte einzurechnen. Ungültige Bibliotheks-/Journalabschnitte werden vor dem ersten Dateiaustausch abgewiesen. Lokale Musikpfade brauchen auf einem anderen Computer weiterhin passende Dateien bzw. erneutes Einlesen.

### Echte Windows-Pakete und Update-Kette

[qa-windows-install.mjs](../scripts/qa-windows-install.mjs) baut zwei vollständige NSIS-Pakete mit eigener, pro Lauf eindeutiger App-ID und testet die installierte Anwendung unsichtbar und stumm. Version 2.0.0 liest ein ausschließlich im Testprofil angelegtes altes `ByTune Local`-Verzeichnis ein. Ein lokaler Update-Feed liefert Version 2.0.1 zunächst mit absichtlich verfälschten Installerbytes: der echte `electron-updater` weist die falsche Prüfsumme ab. Der erneute, korrekte Download erreicht „bereit“, während noch Version 2.0.0 läuft. Erst das normale Beenden installiert tatsächlich das neue Paket. Danach startet die echte installierte Version 2.0.1 und prüft Replay und eigenes Profil erneut. Die Deinstallation entfernt das Programm und erhält die Test-Nutzerdaten. Der produktive Songsta-Autostart-Eintrag wird vor/nach dem Test per Hash verglichen.

Sieben Prüfschritte bestanden. Frühere Anläufe scheiterten an der Paket-Testeinbindung bzw. einem nicht als Renderer legitimierten Test-IPC-Aufruf; die Testhilfen wurden korrigiert, der fehlgeschlagene QA-Installer entfernt und der vollständige Ablauf erneut erfolgreich ausgeführt. Diese Anläufe werden nicht als zusätzliche bestandene Produktprüfungen gezählt. Es gab keine Veröffentlichung und keine Installation in der produktiven Songsta-Instanz.

### Audioanalyse und Skalierung

[qa-audio-reference.mjs](../scripts/qa-audio-reference.mjs) erzeugt bekannte musikalische Referenzen und lässt sie mit echtem FFmpeg durch den tatsächlichen gemeinsamen Worker und SQLite-Index laufen. Je zwölf Dur- und Molltonarten werden als WAV, FLAC (96 kHz/Stereo), MP3, Vorbis, Opus und AAC geprüft. Zusätzlich laufen vier bekannte Tempi in allen sechs Formaten, Stille, deterministisches Rauschen, leere/defekte/abgeschnittene Dateien, eine fehlende Datei und eine 1.184 Sekunden lange Aufnahme. Vollständige Resultate müssen gemeinsam in SQLite liegen; Decoderfehler dürfen spätere Titel nicht blockieren. DNA muss die entsprechenden verlustbehafteten Kopien wiederfinden. Die Zeitwerte beziehen sich auf echte Enden, keine Ausschnitte. Der Bericht hält pro Referenz Erwartung und tatsächliche Fakten fest; die Aussage betrifft kontrollierte synthetische Signale, keine Erkennungsquote für kommerzielle Musik.

Alle zehn Prüfschritte bestanden: 145/145 Tonart-Referenzen einschließlich der langen Aufnahme und 24/24 Tempo-/Formatkombinationen (größter Tempofehler 0.60 BPM). Lautheit und Energie bleiben bei den kodierten Tempo-Referenzen innerhalb der festgelegten Toleranzen. Stille und Rauschen bekommen keine erfundene Tonart; alle fünf defekten/fehlenden Eingaben scheitern erwartungsgemäß. Insgesamt 176 Eingaben, davon 171 vollständig indizierte Resultate; rund 60 Sekunden einschließlich Erzeugung/Kodierung, maximal rund 297 MiB Prozess-RSS. Die vollständigen Referenzen werden tatsächlich decodiert, nicht durch vorgegebene Analysefakten ersetzt.

[bench-dna-library.mjs](../scripts/bench-dna-library.mjs) prüfte denselben aktuellen Worker zusätzlich mit 100, 1.000 und 5.000 vorbereiteten synthetischen Aufnahmen. Bei 5.000 wurden alle 4.999 Kandidaten in 955 ms verglichen; 34.993 passende Abschnitte, maximal 108 MiB Prozess-RSS. Das misst den Indexvergleich, nicht das vollständige Decodieren von 5.000 Musikdateien.

### Parallel eingetroffene Analyse-Fortschrittsanzeige

Während der Endprüfung kamen die neue globale Fortschrittsanzeige sowie Anpassungen an der serverseitigen Analyse-Drosselung hinzu. Ein zwischenzeitlich fehlender Import in `main.ts` war im parallelen Stand bereits ergänzt; anschließend wurden Build, Hauptsuite, native Prüfungen, Audioreferenzen und Windows-Paketabnahme mit dem gemeinsamen Stand wiederholt. Der zwischenzeitliche Lauf mit 1.599 bestandenen Fällen enthält ausdrücklich die erkannten Quelländerungen und ist nur als `.test-build/qa-acceptance-parallel-results.json` archiviert. Er gilt nicht als unveränderter Endlauf.

Die Logik der neuen Fortschrittsanzeige wurde zusätzlich mit acht Tests in [passage-progress.test.mjs](../tests/passage-progress.test.mjs) geprüft. Fünf Fälle scheiterten zunächst reproduzierbar: Eine verspätete Startabfrage konnte eine schon beendete Analyse wieder als laufend anzeigen, den alten Ursprung neben einer inzwischen gestarteten anderen Bibliothek hinzufügen oder nach dem Abmelden eines Beobachters noch den Zustand ändern. Ein leeres Startresultat entfernte außerdem einen alten zwischengespeicherten Lauf nicht. Die Abfrage initialisiert den Zustand jetzt nur, solange der Beobachter aktiv ist und noch kein neueres Live-Ereignis kam. Das Abmelden ist einmalig und verwirft auch bereits anstehende Rückrufe. Kontrollfälle halten neue Live-Fortschritte trotz alter oder fehlgeschlagener Startabfragen fest. Vorher-/Nachher-Protokolle: `.test-build/qa-acceptance-progress-before.log` und `qa-acceptance-progress-final.log`.

Die parallel ergänzten Tests zur Drosselung und zu leisen Songenden werden im vollständigen Endlauf mit ausgeführt; sämtliche Namen und Ergebnisse stehen im Testkatalog. Gestaltung und zusätzliche Funktionen der parallelen Änderung wurden dabei erhalten.

### PC–Pi-Dauerlauf

Der isolierte ARM64-Testdienst auf dem echten Pi und die Engine auf Windows laufen 30 Minuten mit ihrer realen Uhr. Regelmäßig entstehen auf beiden Seiten neue, exakt bekannte Hörzeitdeltas und einzelne Play-Zeilen. Wiederholte HTTP-503-Ausfälle und explizite Stop-/Start-Verbindungen müssen jedes Mal zu identischen gemessenen Summen, unveränderten Playlists und exakt der erwarteten Journalgröße zurückfinden. Speicherwerte werden regelmäßig auf beiden Hosts erfasst und gegen feste Budgets sowie Wachstum nach dem Anlauf geprüft. Der übrige Geräte-/Profil-Test einschließlich echtem Container-Neustart, Privatgrenzen, fehlenden Geräten und direkter Kopplung folgt im selben Lauf.

Aufruf: `node scripts/qa-network-pi.mjs --target <user>@<pi> --soak-minutes 30`. Die Ausfälle betreffen nur den Testdienst; es wird weder WLAN noch Systemzeit oder der produktive Dienst verändert. Der produktive Status muss vorher/nachher gleich sein. Container, Tunnel und Remote-Testdaten werden entfernt. Ergebnis: 213 Runden, 19 kontrollierte Ausfälle und 23 Neuverbindungen. Auf beiden Hosts abschließend exakt 280.838 ms und 46 Journalzeilen. Windows-RSS: 63–73 MiB, Pi-RSS: 77–87 MiB; im späteren Verlauf weitgehend stabil. Sämtliche Speicher-Samples und Schlusswerte stehen im Pi-Bericht und der Abnahme-Zusammenfassung. Die Wiedergabezustände auf dem Pi sind synthetisch; dieser Lauf ist kein Nachweis hörbarer Geräteübergaben oder produktiver WLAN-Audiobandbreite.

Zusätzlich zum oben dokumentierten Standardaufruf sind die Referenzprüfungen nach `npm run build` wiederholbar:

```powershell
node scripts/qa-audio-reference.mjs
node scripts/bench-dna-library.mjs
node scripts/qa-windows-install.mjs
node scripts/qa-network-pi.mjs --target <user>@<pi> --soak-minutes 30
```

Der Windows-Test installiert ausschließlich seine eigene QA-App-ID; der Pi-Test benötigt den bereits freigegebenen SSH-Zugang und ein vorhandenes Container-Image. Für alle vier Tests werden synthetische Daten verwendet.

### Streaming-Antworten und tatsächlicher Verbindungsabbruch

Die langsamere Analyse-Drosselung machte in einem Zwischenlauf eine hängende Subsonic-Antwort sichtbar. Der vollständige Fehlerbericht ist als `.test-build/qa-acceptance-integration-before-results.json` erhalten: acht weitere Fehler dieses Zwischenlaufs betrafen noch nicht aktualisierte IPC-Testdoubles für den parallel neu hinzugekommenen Fortschrittslistener. Diese Testgrenzen wurden im parallelen Arbeitsstand ergänzt und separat erfolgreich geprüft. Ein anschließender vollständiger Lauf mit 1.615 grünen Fällen wird wegen späterer Quelländerungen ebenfalls nur als Zwischenstand aufbewahrt (`qa-acceptance-proxy-pre-fix-results.json`).

Die vertiefte Proxy-Prüfung wies unabhängig vom zufälligen Timing einen echten Fehler nach. Der Proxy hörte auf das `close`-Ereignis der **eingehenden Anfrage**. Dieses Ereignis kann bereits auftreten, sobald die Anfrage vollständig gelesen ist, obwohl die **ausgehende Audioantwort** noch läuft. Dadurch konnten Serverdaten vorzeitig abgebrochen oder lokale Dateien mitten in der Übertragung geschlossen werden. Der Proxy beendet seine Datei-/Upstream-Leser jetzt beim Schließen der Antwortverbindung. Das gilt für normale Wiedergabe, gedrosselte Analyse, Range-Antworten und dieselbe Relay-Funktion für verknüpfte Geräte.

[server-priority.test.mjs](../tests/server-priority.test.mjs) enthält jetzt zwölf Fälle: die bisherigen acht Prüfungen zu Jellyfin/Subsonic-Priorität, Range, Abbruch und alten Konten sowie vier neue Regressionen. Bei beiden Servertypen wird die Anfrage tatsächlich mit `resume()` fertig gelesen, während eine langsame bzw. gedrosselte Audioantwort noch offen ist. Trotzdem müssen sämtliche angekündigten Bytes ankommen. Beide gedrosselten und beide normalen Wiedergaben scheiterten vor der Korrektur reproduzierbar am begrenzten Testtimeout. Die Nachweise stehen in `.test-build/qa-acceptance-proxy-request-before.log` und `qa-acceptance-proxy-playback-before.log`.

[stream-response-lifecycle.test.mjs](../tests/stream-response-lifecycle.test.mjs) prüft denselben Ablauf mit einer echten acht MiB großen lokalen Datei und langsam lesendem HTTP-Client. Vorher blieb die Antwort hängen; nachher kommt die Datei vollständig an. Der Kontrollfall beendet die tatsächliche Clientverbindung und verlangt die prompte Freigabe des echten Dateistreams. Vorher-Nachweis: `.test-build/qa-acceptance-proxy-local-before.log`. Zusammen bestehen alle 14 gezielten Stream-Prüfungen (`qa-acceptance-proxy-final.log`); danach wurden Hauptsuite, Build, native App-/Audio-Prüfungen, lokale Bibliotheksintegration und die echte Windows-Update-Kette mit dem korrigierten Proxy erneut ausgeführt.

Die Testsender für Abbruchszenarien liefern lange genug weiter, und zusätzliche Abbruchgrenzen verhindern, dass ein fehlerhafter Testclient bis zum standardmäßigen HTTP-Bodytimeout liegen bleibt. Diese Absicherung ersetzt die beschriebenen Produktkorrekturen nicht. Der Test greift ausschließlich auf eigene Dateien und synthetische HTTP-Server zu.

## Zusätzliche Stream-Abschlussprüfung während der Android-Runde

Zwei vollständige Zwischenläufe blieben beim gleichzeitigen Jellyfin-Analysestream und einer Range-Sprungabfrage hängen und endeten erst nach dem HTTP-Body-Timeout. Vier getrennte Wiederholungen mit je zwölf Streaming-Prüfungen bestanden zunächst; die Gesamtlaufstörung wurde deshalb weiter untersucht. Die Testantworten erhielten eine begrenzte Wartezeit und Zustandsdiagnose. Es wird kein 300-Sekunden-Hänger als erfolgreicher Test gewertet.

Ein gezielt reproduzierter Ablauf in [stream-response-lifecycle.test.mjs](../tests/stream-response-lifecycle.test.mjs) zeigte eine unsichere Abschlussstelle: Liefert ein Transport bereits geschriebene Bytes aus und meldet das Entlastungsereignis, bevor der Proxy seinen `drain`-Wartenden anmeldet, kommen alle Bytes beim Client an, aber die HTTP-Antwort endet nicht. Ein zweiter Fall mit einem zusammengefassten 512-KiB-Leseblock zeigte, dass die Drosselung erst nach der Auslieferung stattfand. Dadurch konnten die letzten angekündigten Bytes bereits beim Client liegen, während die Antwort noch auf eine Wartephase wartete. Beide Fälle scheitern gegen die gesicherte vorherige Proxy-Kopie.

Der Proxy wartet jetzt auf die Bestätigung des konkreten Schreibvorgangs und beobachtet einen Abbruch bereits davor. Analysebytes werden vor ihrer Auslieferung gedrosselt; große zusammengefasste Leseblöcke werden dabei in höchstens 64 KiB große Teile geteilt. Dadurch erzeugt ein großer Block keine lange stille Wartephase, und nach dem letzten angekündigten Byte bleibt keine zusätzliche Drosselwartezeit offen. Normale Wiedergabe erhält keine Analysedrosselung. Die Nachprüfung umfasst echte HTTP-Antworten, Range, Clientabbruch, lokale Dateien, die frühe Entlastungsmeldung und den zusammengefassten Analyseblock: 16 Fälle bestanden. Nachweise: `.test-build/qa-android-stream-drain-before.log` und `qa-android-stream-drain-fixed.log`. Der vollständige Endlauf prüft diese Fälle zusätzlich ohne den zuvor zu Diagnosezwecken angemeldeten `drain`-Beobachter.

## Android-Prüfung am echten Handy (5. Dezember)

### Trennung von Test-App und persönlichen Daten

Getestet wird auf dem Samsung SM-S918B mit Android 17 über WLAN-ADB. Die zusätzliche App **Songsta Test** hat die eigene Paketkennung `com.bytune.mobile.qa`, einen eigenen Android-UID und den privaten Datenordner `/data/user/0/com.bytune.mobile.qa`. Die reguläre App `com.bytune.mobile` wird weder gestartet, aktualisiert, zurückgesetzt noch deinstalliert. Paketkennung, UID, Codepfad, Version und letzter Updatezeitpunkt der regulären App werden vor/nach Installationen und zum Abschluss verglichen; ihre privaten Konfigurationsdateien werden nicht gelesen. Sämtliche Paketoperationen richten sich ausdrücklich an Android-Nutzer 0. Der geschützte andere Nutzerbereich wird nicht verwendet.

[qa-android-build.mjs](../scripts/qa-android-build.mjs) baut aus einer separaten physischen Kopie unter `C:\sqt` eine ARM64-APK mit gebündeltem Release-JavaScript/Hermes. Nur diese Kopie erhält QA-Paketkennung, synthetische Ersteinrichtung, Diagnoseempfänger und Prozessabbruchpunkt. Die reguläre App-Konfiguration und der reguläre Einstiegspunkt erhalten diese Testhilfen nicht. Der Diagnoseempfänger verlangt die Android-Berechtigung `DUMP`; die Steuerung verwendet zusätzlich ausschließlich die feste QA-Paketkennung. Die APK ist für `run-as` debuggbar und zur Testinstallation bestimmt. Dateihashes, tatsächlich gebündelte Quellen, APK-Prüfsumme und Installationsnachweis stehen unter `.test-build/qa-android/`. Reine Desktop-Dateien, die im Android-Bundle nicht vorkommen, werden bei der Prüfung paralleler Änderungen gesondert ausgewiesen.

Die drei Testtitel sind lautlose, private PCM-WAV-Dateien von jeweils 50 Sekunden. Tonart-, Tempo- und DNA-Daten für die Handyoberfläche sind ausdrücklich vorgegebene Testdaten. Sie prüfen Übernahme, Filter und Anzeige; die Erkennungsqualität des Analyseworkers wird durch die oben beschriebenen tatsächlich decodierten FFmpeg-/SQLite-Referenzen geprüft. Die Handy-App berechnet diese Vollsonganalyse nicht selbst.

### Sicherung und dauerhafte Daten

Die Android-Vorbereitung deckte weitere reale Lücken auf und behebt sie im Projekt:

- Die Handy-Sicherung enthielt weder gemessene Replay-Zeit noch Hörprotokoll, Versandgrenzen und eigenes Profil. Format 2 nimmt diese Abschnitte mit; Zugangsdaten und Kopplungstoken bleiben aus. Format 1 bleibt lesbar und löscht keine heute vorhandene Historie, die es selbst nicht enthielt.
- Wiederhergestellte historische Zeit bleibt lokal. Sie wird beim nächsten Verbinden nicht unter einer zweiten Gerätekennung erneut veröffentlicht. Ursprüngliche Journalzeilen erscheinen beim Zurückkommen des Originalgeräts einmal; erst neue Hörzeit und neue Plays dürfen erneut geteilt werden.
- Die Herkunft öffentlicher Replay-Zeit wird je Freigabeabschnitt gespeichert. Ein Abschnitt vor einem Wechsel auf privat darf spätere öffentliche Zeit nicht aufzehren. Ein zusätzlicher Test verwendet 10.000 ms öffentlich, 90.000 ms privat und später 5.000 ms öffentlich; nach weiteren 100.000 ms des Originalgeräts müssen nach Restore 205.000 ms erscheinen. Die vorherige pauschale Überschneidungsberechnung lieferte 195.000 ms. Die Korrektur gilt für PC und Handy.
- Eine fehlgeschlagene Handy-Dateischreibung konnte die einzige vollständige Wiederherstellungskopie zerstören. `storage.ts` verwendet jetzt einen zusätzlichen Ausweichslot, serialisiert vor dem ersten Austausch und meldet Fehlschläge an kritische Aufrufer. Eine Replay-Veröffentlichung oder neue Privatgrenze wird bei fehlgeschlagenem Speichern nicht bestätigt.
- Ein Restore bereitet alle Dateien vor und legt vor dem ersten Austausch ein Rücksetzprotokoll an. Scheitert ein Austausch oder stirbt der Prozess, stellt der nächste Lesezugriff alle vorherigen Dateien wieder her. Nach erfolgreichem Restore werden weitere Schreibversuche bis zum Neustart abgehalten.

Die sieben Fälle in [phone-storage-durability.test.mjs](../tests/phone-storage-durability.test.mjs) scheiterten gegen das ursprüngliche Speichermodul und bestehen nach der Änderung. Elf zusätzliche Fälle in [phone-backup-replay.test.mjs](../tests/phone-backup-replay.test.mjs) prüfen Sicherungsinhalt, private Historie, erneutes Verbinden, Herkunftsabschnitte, verspätete Originalgeräte und abgewiesene Schreibvorgänge. Der zusätzliche PC-Fall steht in [backup-acceptance.test.mjs](../tests/backup-acceptance.test.mjs). Vorher-/Nachher-Nachweise: `.test-build/qa-android-storage-before.log`, `qa-android-backup-epochs-before.log`, `qa-android-backup-epochs-fixed.log` und `qa-android-backup-replay-targeted.log`.

### Echte Wiedergabe, Lautstärke und Prozessabbrüche

[qa-android-playback.mjs](../scripts/qa-android-playback.mjs) prüft den tatsächlichen Media3-Player mit nativen Positionsmeldungen und den echten Handy-Stores. Zehn Prüfungen bestehen: gemessene Hörzeit, kein voller Play bei kurzem Hören, Stillstand während Pause, kein Zeitzuschlag durch einen pausierten Sprung auf Sekunde 35, Wiederaufnahme, doppelte Geschwindigkeit, Titelwechsel im pausierten Zustand, Zeitzuordnung nach Wiederaufnahme, native Lautstärkeregelung und Erhalt einer vollständigen Wiederherstellungskopie trotz absichtlich angeschnittener Expo-Dateischreibung. Der erste vollständige Queue-Durchlauf ergab für drei 50-Sekunden-Dateien insgesamt 149.927 ms und genau drei Plays.

Die System-Musiklautstärke wird mit 0, 25, 50, 75 und 100 Prozent geprüft, einschließlich der gerätebedingten Stufenrundung. Zusätzlich werden 0, −6, −20 und −80 dB am echten Player gemessen; die nativen Amplituden entsprechen `10^(dB/20)`. Die vorherige Systemlautstärke wird in `finally` wiederhergestellt und nachgeprüft. Hier lag sie bei 4/15. Die Testdateien enthalten keine hörbaren Signale.

[qa-android-durability.mjs](../scripts/qa-android-durability.mjs) besteht elf weitere Prüfungen. Nach dem Wechsel zur Android-Startoberfläche spielt die native Sitzung weiter; ein ausdrücklich an die QA-Sitzung gerichteter Befehl pausiert sie. Replay liegt innerhalb von 1.200 ms an der tatsächlichen Position und enthält genau einen Play. Sicherung, Änderung der Testhistorie, Restore und echter Prozessneustart stellen die exakte Zeit sowie Profil und Journal wieder her. Ein weiterer Test tötet den wirklich schreibenden QA-Prozess nach dem ersten Dateiaustausch. Vor dem Neustart wird der bereits ersetzte erste Dateiinhalt nachgewiesen; danach müssen beide alten Inhalte zurückkehren. Ein automatisch von Android neu gestarteter Hintergrunddienst gilt dabei nicht als überlebender alter Schreibprozess: geprüft wird die tatsächliche Prozesskennung vor/nach dem Abbruch.

Das ist ein Test von Android-Dateien und Prozessabbrüchen, kein Nachweis physischer Stromausfallsicherheit. Die Dateiauswahl über Androids systemeigene Dokumentdialoge ist damit noch nicht mitgeprüft. Vollständige Ereignisfolgen und Messwerte: `.test-build/qa-android/playback-results.json` und `durability-results.json`.

### Geräteanzeige nach dem Trennen

Die echte Handyprüfung zeigte in einem Zustand mit abgeschalteter Synchronisierung weiterhin den zuletzt gehörten Pi mit eingefrorenem Alter als verfügbares Gerät. Da keine neuen Präsenzdaten mehr kamen, konnte diese Anzeige unbegrenzt stehen bleiben; auch ein noch gefolgter fremder Player wurde nicht verlassen. `linkDevices(null)` verwirft nun die alte Geräteliste und beendet das Folgen. Eigene laufende Musik, Queue und Position bleiben erhalten.

Zwei neue Fälle in [phone-player.test.mjs](../tests/phone-player.test.mjs) reproduzieren den Fehler vor der Korrektur. Der anschließende Lauf einschließlich Hörzeit- und Sync-Sitzungsprüfungen besteht mit 95 Fällen. Vorher: `.test-build/qa-android-unlink-before.log`; nachher: `qa-android-unlink-fixed.log`. Die unabhängige Android-/Pi-Prüfung kontrolliert diesen Übergang zusätzlich am Gerät.

### Echte Handy–Pi-Verbindung, Profile und Ausfälle

[qa-android-pi.mjs](../scripts/qa-android-pi.mjs) startet auf dem echten ARM64-Pi einen zusätzlichen, begrenzten Docker-Testdienst aus dem bereits vorhandenen Image und dem aktuellen Service-Code. Nur ein zufällig gewählter Testport an der Pi-LAN-Adresse wird verwendet; der produktive Dienst und Jellyfin bleiben unberührt. Die echte Handy-App koppelt sich über WLAN mit diesem Dienst und verwendet ihren regulären Home-Link-, Sync-, Replay-, Profil- und Media3-Code. Der zweite Sync-Teilnehmer auf dem Pi verwendet eine echte Engine mit kontrollierten Daten; seine eigene Audioausgabe wird damit nicht nachgewiesen.

Zwölf Prüfschritte bestanden. Das Handy übernimmt zunächst exakt 80.123 ms gemessene Pi-Zeit statt der 200.000 ms im zugehörigen Play-Journal. Nach echter Handywiedergabe zeigen beide 85.178 ms. Ein Pausenbefehl des Pi stoppt den tatsächlichen Handyplayer. Profilname und Farbe reisen in beide Richtungen. Ein neu gekoppeltes zweites Profil hält seine eigene Playlist getrennt; Lesesperre, falsches/richtiges Passwort und zurückgegebener Zugriff werden mit dem tatsächlichen Handy-Profilstore geprüft.

Ein kontrollierter HTTP-503-Ausfall betrifft ausschließlich den Testdienst. Die Handywiedergabe erhöht die lokale Zeit währenddessen von 86.019 auf 90.395 ms; nach der Wiederverbindung stehen auf Handy und Pi exakt 90.395 ms. Ab- und erneutes Ankoppeln ändern die Summe nicht. Mit abgeschalteter Aufzeichnung kommen weder Zeit noch Journalzeilen hinzu. Beim endgültigen Trennen verschwindet das zuvor verfügbare Pi-Gerät sofort aus der Handy-Liste. Die Paketdaten der normalen Handy-App und die öffentliche Statusantwort des produktiven Pi sind vor/nach dem Test identisch. Container, Remote-Testdaten und Handy-Testkopplung werden entfernt.

Nachweis: `.test-build/qa-android/pi-results.json`, Konsolenprotokoll `qa-android-pi.log`. Der Container war zum Abschluss gesund und nicht durch Speichermangel beendet. Frühere Anläufe der Testhilfe sind gesondert abgelegt: Ein neuer Playliststand benötigt die aktuelle Revision, die QA-Befehlskennung durfte die Profilkennung nicht überschreiben, und der selten verwendete Steuerkanal des Testhosts nutzt nach einem Verbindungsfehler einzelne HTTP-Verbindungen statt einer alten Poolverbindung. Diese Korrekturen verändern nicht den realen Handy-Netzwerkpfad.

Die echte Oberfläche wurde zusätzlich mit frischen UI-Aufnahmen geprüft: leeres Replay für Monat, Vormonat, Jahr und Gesamtzeit; anschließend gefülltes Replay und seine Musikquellen. Bei 80.123 ms Pi-/Jellyfin-Zeit und 10.272 ms eigener Dateien zeigte es passend gerundet 89/11 Prozent. Die Klingt-wie-Seite übernahm die vorgegebenen 120 BPM und C-Dur/8B, fand zwei Tonart-/Tempotreffer und zeigte den vorbereiteten gemeinsamen 12-Sekunden-Abschnitt. Der Aufruf des verwandten Titels wechselte im echten Player zu Referenz B; Systemlautstärke 4/15 und Audioverwendung `MEDIA` blieben erhalten. Diese Prüfung belegt den Handy-Aufruf eines verwandten Songs, keinen separaten A/B-Schnipselplayer und keine neue Analyse aus den lautlosen Dateien. UI-Nachweise: `.test-build/qa-android/ui-sounds-like*.xml`, `dna-play-state.json`, `final-replay-state.json` und `screen-replay-populated.png`. Die Animation der gefüllten Replay-Story verhindert teilweise einen ruhenden Android-UI-Dump; in diesem Fall wird ausschließlich die aktuelle Aufnahme bewertet und kein alter XML-Baum wiederverwendet.

### Grenzen der Testhilfen und früherer Anläufe

Die QA-Hilfen wurden während ihrer ersten Geräteanbindung ebenfalls korrigiert: Der zusätzliche native Empfänger benötigt den Anwendungskontext statt eines eingeschränkten Receiver-Kontexts; ein nicht laufender Prozess darf bei `pidof` den erwarteten Exitcode 1 liefern; ein automatisch neu gestarteter Dienst erfordert den Vergleich der Prozesskennungen; Befehls- und Profilkennung müssen getrennt bleiben. Die UI-Hilfe verwirft alte XML-Dateien und akzeptiert ausschließlich einen bestätigten frischen Dump, bevor sie ein Steuerelement verwendet. Diese Fehler der Testeinrichtung werden nicht als zusätzliche Songsta-Fehler gezählt.

Ein erster Gesamtlauf war durch die Netzwerkbeschränkung der Ausführungsumgebung unbrauchbar: Bereits ein isolierter lokaler HTTP-Aufruf scheiterte mit `EACCES`. Er wurde beendet und mit erlaubten lokalen Testverbindungen neu ausgeführt. Zwischenstände mit während des Laufs eingetroffenen Änderungen bleiben gesondert archiviert und gelten nicht als unveränderter Endlauf. Die Play-Protect-Prüfung der Testinstallation wurde am Handy bestätigt; es wurden keine Android-Schutzfunktionen ausgeschaltet.

Ein vorhandener Like-Integrationstest zeigte außerdem einen Fehler seines PC-Testmodells: Es meldete den übernommenen gemeinsamen Favoritenstand zurück, las bei der nächsten Synchronisierung aber weiterhin nur seine unveränderte Anfangsliste. Damit erfand es eine sofortige Entfernung des Handy-Titels auf dem PC. Das Modell behält nun die übernommene Reihenfolge und bestätigt Beiträge wie der echte Handy-Adapter erst nach erfolgreichem Schreiben. Der Test wartet auf die bestätigte Rücknahme und kontrolliert zusätzlich den tatsächlichen Serverinhalt. Der gesonderte Zweigeräte-/Konfliktlauf besteht; dieser Befund wird als Testkorrektur und nicht als zusätzlicher Produktfehler gezählt.

## Grenzen und offene Geräteprüfungen

- Die native Handyprüfung gilt für das SM-S918B mit Android 17. Bluetooth-Empfänger, externer DAC, Telefonunterbrechungen und die gesperrte Android-Oberfläche sind weiterhin nicht als Hardwarefälle abgenommen.
- Keine manuelle Gegenprüfung sämtlicher Cover und Statistiken in der persönlichen produktiven Bibliothek. Der produktive Pi wurde ausschließlich über seinen öffentlichen Status geprüft; geräteübergreifende Schreib-/Lesetests verwenden einen isolierten Dienst mit synthetischen Daten.
- Keine Tonart-Erkennungsquote für reale kommerzielle Musik; bekannte synthetische Referenzen und gezielte Unsicherheitsfälle sind geprüft.
- Keine vollständige visuelle Designabnahme der parallel geänderten Analyse-/Profiloberfläche. Logik und die beschriebenen nativen Abläufe sind der Schwerpunkt.
- Kein Nachweis einer allgemeinen WLAN-Latenz oder priorisierter Audioströme zwischen unabhängig laufenden App-Prozessen. HTTP-Priorität ist am echten lokalen Proxy geprüft; die Pi-Tests betreffen Sync und Profile.
- Der produktive Pi-Dienst unterstützt noch kein `replay`-/`dna`-Dokument. Ein Update mit dem geprüften Service-Code sowie eine spätere persönliche Handy-/PC-Gegenprüfung bleiben offen.
- Kein nativer Installer-/Release-Abnahmelauf auf Linux oder macOS. Unter Windows wurden zwei getrennte QA-Pakete tatsächlich installiert, aktualisiert und deinstalliert. Die produktive Installation und der produktive Autostart-Eintrag wurden nicht geändert; nichts wurde veröffentlicht.
- Der 30-Minuten-PC–Pi-Lauf belegt wiederholte Zustandswechsel in diesem Zeitfenster; er ersetzt keinen mehrtägigen Betrieb oder einen Stromausfalltest am Datenträger.
- Die Handy-Sicherungslücke ist im Projekt korrigiert und mit echten Android-Dateien sowie Prozessneustarts geprüft. Der SAF-Dateiauswahldialog, eine vollständige Neuinstallation auf einem zweiten Handy und verschiedene Android-Hersteller bleiben gesonderte Abnahmefälle.

Diese Punkte sind als offen ausgewiesen und werden nicht aus grünen Unit- oder Typprüfungen abgeleitet.
