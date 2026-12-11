# Ausgeführter Testkatalog

Automatisch aus dem Node-Testlauf erzeugt. Fachliche Einordnung, native Prüfungen, Fehlerbefunde und Grenzen stehen in [TESTDOKUMENTATION.md](TESTDOKUMENTATION.md).

Lauf: 2026-12-06T14:45:30.520Z · v24.11.1 · win32/x64.

Ergebnis: **1750/1750 bestanden**, 0 fehlgeschlagen, 0 übersprungen, 0 abgebrochen, 0 TODO.

Testdateien: 200. Quelländerungen während des Laufs: 0.

Die Zählung stammt vom Test-Runner. Ein Test kann mehrere Referenzen, Datenkombinationen oder Assertions prüfen. Diese Zahlen sind keine Messung der Codeabdeckung. Die Bereiche dienen der Navigation; einzelne Tests können mehrere Bereiche prüfen.

## Bereiche

| Bereich | Tests | Bestanden | Fehlgeschlagen | Übersprungen/TODO |
|---|---:|---:|---:|---:|
| Bibliothek, Suche, Oberfläche und Metadaten | 519 | 519 | 0 | 0 |
| Song DNA und Audioanalyse | 171 | 171 | 0 | 0 |
| Start, Updates und Plattformen | 66 | 66 | 0 | 0 |
| Speicherung, Backup und Wiederherstellung | 82 | 82 | 0 | 0 |
| Wiedergabe und Audioausgabe | 191 | 191 | 0 | 0 |
| Geräte, Cast und gemeinsame Wiedergabe | 146 | 146 | 0 | 0 |
| Synchronisierung | 193 | 193 | 0 | 0 |
| Schnittstellen und Zugriffsschutz | 30 | 30 | 0 | 0 |
| Home Assistant und Smart-Home-Schnittstellen | 79 | 79 | 0 | 0 |
| Profile und Haushalt | 119 | 119 | 0 | 0 |
| Replay und Hörhistorie | 151 | 151 | 0 | 0 |
| Testwerkzeuge | 3 | 3 | 0 | 0 |

## Dateien

| Datei | Bereich | Tests | Ergebnis |
|---|---|---:|---|
| [tests/album-edits.test.mjs](../tests/album-edits.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 13 | Bestanden |
| [tests/album-genres.test.mjs](../tests/album-genres.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 5 | Bestanden |
| [tests/albums-seen.test.mjs](../tests/albums-seen.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 5 | Bestanden |
| [tests/analysis-loop.test.mjs](../tests/analysis-loop.test.mjs) | Song DNA und Audioanalyse | 3 | Bestanden |
| [tests/analysis-progress.test.mjs](../tests/analysis-progress.test.mjs) | Song DNA und Audioanalyse | 2 | Bestanden |
| [tests/analysis-races.test.mjs](../tests/analysis-races.test.mjs) | Song DNA und Audioanalyse | 17 | Bestanden |
| [tests/app-update-gate.test.mjs](../tests/app-update-gate.test.mjs) | Start, Updates und Plattformen | 3 | Bestanden |
| [tests/app-update.test.mjs](../tests/app-update.test.mjs) | Start, Updates und Plattformen | 11 | Bestanden |
| [tests/archive-import.test.mjs](../tests/archive-import.test.mjs) | Speicherung, Backup und Wiederherstellung | 7 | Bestanden |
| [tests/archive-targets.test.mjs](../tests/archive-targets.test.mjs) | Speicherung, Backup und Wiederherstellung | 3 | Bestanden |
| [tests/artist-banner.test.mjs](../tests/artist-banner.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 6 | Bestanden |
| [tests/artist-liked.test.mjs](../tests/artist-liked.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 3 | Bestanden |
| [tests/audio-lifecycle-races.test.mjs](../tests/audio-lifecycle-races.test.mjs) | Wiedergabe und Audioausgabe | 11 | Bestanden |
| [tests/audio-output.test.mjs](../tests/audio-output.test.mjs) | Wiedergabe und Audioausgabe | 23 | Bestanden |
| [tests/audio-resilience.test.mjs](../tests/audio-resilience.test.mjs) | Wiedergabe und Audioausgabe | 9 | Bestanden |
| [tests/audio-volume.test.mjs](../tests/audio-volume.test.mjs) | Wiedergabe und Audioausgabe | 5 | Bestanden |
| [tests/automix-interrupt.test.mjs](../tests/automix-interrupt.test.mjs) | Wiedergabe und Audioausgabe | 11 | Bestanden |
| [tests/automix-transition.test.mjs](../tests/automix-transition.test.mjs) | Wiedergabe und Audioausgabe | 4 | Bestanden |
| [tests/backup-acceptance.test.mjs](../tests/backup-acceptance.test.mjs) | Speicherung, Backup und Wiederherstellung | 15 | Bestanden |
| [tests/backup-interruption.test.mjs](../tests/backup-interruption.test.mjs) | Speicherung, Backup und Wiederherstellung | 3 | Bestanden |
| [tests/backup-roundtrip.test.mjs](../tests/backup-roundtrip.test.mjs) | Speicherung, Backup und Wiederherstellung | 7 | Bestanden |
| [tests/browser-analysis.test.mjs](../tests/browser-analysis.test.mjs) | Song DNA und Audioanalyse | 7 | Bestanden |
| [tests/camelot-wheel.test.mjs](../tests/camelot-wheel.test.mjs) | Song DNA und Audioanalyse | 5 | Bestanden |
| [tests/cast-engine.test.mjs](../tests/cast-engine.test.mjs) | Geräte, Cast und gemeinsame Wiedergabe | 6 | Bestanden |
| [tests/cast-follow.test.mjs](../tests/cast-follow.test.mjs) | Geräte, Cast und gemeinsame Wiedergabe | 17 | Bestanden |
| [tests/cast.test.mjs](../tests/cast.test.mjs) | Geräte, Cast und gemeinsame Wiedergabe | 15 | Bestanden |
| [tests/catalog-foreign-id.test.mjs](../tests/catalog-foreign-id.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 1 | Bestanden |
| [tests/command-order.test.mjs](../tests/command-order.test.mjs) | Synchronisierung | 2 | Bestanden |
| [tests/continuity.test.mjs](../tests/continuity.test.mjs) | Wiedergabe und Audioausgabe | 7 | Bestanden |
| [tests/data-folder.test.mjs](../tests/data-folder.test.mjs) | Speicherung, Backup und Wiederherstellung | 5 | Bestanden |
| [tests/data-place.test.mjs](../tests/data-place.test.mjs) | Speicherung, Backup und Wiederherstellung | 5 | Bestanden |
| [tests/deletion-stores.test.mjs](../tests/deletion-stores.test.mjs) | Synchronisierung | 14 | Bestanden |
| [tests/deletion-sync.test.mjs](../tests/deletion-sync.test.mjs) | Synchronisierung | 16 | Bestanden |
| [tests/device-hub.test.mjs](../tests/device-hub.test.mjs) | Geräte, Cast und gemeinsame Wiedergabe | 19 | Bestanden |
| [tests/device-power.test.mjs](../tests/device-power.test.mjs) | Geräte, Cast und gemeinsame Wiedergabe | 39 | Bestanden |
| [tests/device-start.test.mjs](../tests/device-start.test.mjs) | Geräte, Cast und gemeinsame Wiedergabe | 15 | Bestanden |
| [tests/discord-cover.test.mjs](../tests/discord-cover.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 5 | Bestanden |
| [tests/discord-own-app.test.mjs](../tests/discord-own-app.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 3 | Bestanden |
| [tests/discord-presence.test.mjs](../tests/discord-presence.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 11 | Bestanden |
| [tests/dna-loading.test.mjs](../tests/dna-loading.test.mjs) | Song DNA und Audioanalyse | 17 | Bestanden |
| [tests/dna-preview-lifecycle.test.mjs](../tests/dna-preview-lifecycle.test.mjs) | Song DNA und Audioanalyse | 12 | Bestanden |
| [tests/dna-share.test.mjs](../tests/dna-share.test.mjs) | Song DNA und Audioanalyse | 6 | Bestanden |
| [tests/download-reconcile.test.mjs](../tests/download-reconcile.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 4 | Bestanden |
| [tests/echo-mix.test.mjs](../tests/echo-mix.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 3 | Bestanden |
| [tests/explore-rows.test.mjs](../tests/explore-rows.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 2 | Bestanden |
| [tests/favorite-sync.test.mjs](../tests/favorite-sync.test.mjs) | Synchronisierung | 6 | Bestanden |
| [tests/file-title.test.mjs](../tests/file-title.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 3 | Bestanden |
| [tests/firewall.test.mjs](../tests/firewall.test.mjs) | Schnittstellen und Zugriffsschutz | 3 | Bestanden |
| [tests/flow-order.test.mjs](../tests/flow-order.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 4 | Bestanden |
| [tests/gapless.test.mjs](../tests/gapless.test.mjs) | Wiedergabe und Audioausgabe | 3 | Bestanden |
| [tests/genius-extract.test.mjs](../tests/genius-extract.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 7 | Bestanden |
| [tests/genre-graph-neighbours.test.mjs](../tests/genre-graph-neighbours.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 3 | Bestanden |
| [tests/genre-profile.test.mjs](../tests/genre-profile.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 5 | Bestanden |
| [tests/genres.test.mjs](../tests/genres.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 4 | Bestanden |
| [tests/group-sync.test.mjs](../tests/group-sync.test.mjs) | Geräte, Cast und gemeinsame Wiedergabe | 21 | Bestanden |
| [tests/ha-activity.test.mjs](../tests/ha-activity.test.mjs) | Home Assistant und Smart-Home-Schnittstellen | 5 | Bestanden |
| [tests/ha-adversarial.test.mjs](../tests/ha-adversarial.test.mjs) | Home Assistant und Smart-Home-Schnittstellen | 17 | Bestanden |
| [tests/ha-bridge.test.mjs](../tests/ha-bridge.test.mjs) | Home Assistant und Smart-Home-Schnittstellen | 11 | Bestanden |
| [tests/ha-desktop-session.test.mjs](../tests/ha-desktop-session.test.mjs) | Home Assistant und Smart-Home-Schnittstellen | 6 | Bestanden |
| [tests/ha-locales.test.mjs](../tests/ha-locales.test.mjs) | Home Assistant und Smart-Home-Schnittstellen | 1 | Bestanden |
| [tests/ha-mix-share.test.mjs](../tests/ha-mix-share.test.mjs) | Home Assistant und Smart-Home-Schnittstellen | 6 | Bestanden |
| [tests/ha-package.test.mjs](../tests/ha-package.test.mjs) | Home Assistant und Smart-Home-Schnittstellen | 2 | Bestanden |
| [tests/ha-replay.test.mjs](../tests/ha-replay.test.mjs) | Home Assistant und Smart-Home-Schnittstellen | 13 | Bestanden |
| [tests/ha-room-retirement.test.mjs](../tests/ha-room-retirement.test.mjs) | Home Assistant und Smart-Home-Schnittstellen | 6 | Bestanden |
| [tests/home-link.test.mjs](../tests/home-link.test.mjs) | Profile und Haushalt | 8 | Bestanden |
| [tests/home-sync-paths.test.mjs](../tests/home-sync-paths.test.mjs) | Profile und Haushalt | 3 | Bestanden |
| [tests/home-sync.test.mjs](../tests/home-sync.test.mjs) | Profile und Haushalt | 28 | Bestanden |
| [tests/hook-order.test.mjs](../tests/hook-order.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 2 | Bestanden |
| [tests/i18n.test.mjs](../tests/i18n.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 12 | Bestanden |
| [tests/integrations.test.mjs](../tests/integrations.test.mjs) | Home Assistant und Smart-Home-Schnittstellen | 12 | Bestanden |
| [tests/ipc-fuzz.test.mjs](../tests/ipc-fuzz.test.mjs) | Schnittstellen und Zugriffsschutz | 1 | Bestanden |
| [tests/ipc-security.test.mjs](../tests/ipc-security.test.mjs) | Schnittstellen und Zugriffsschutz | 3 | Bestanden |
| [tests/kept-lists.test.mjs](../tests/kept-lists.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 28 | Bestanden |
| [tests/library-check.test.mjs](../tests/library-check.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 7 | Bestanden |
| [tests/library-groups.test.mjs](../tests/library-groups.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 10 | Bestanden |
| [tests/library-merge.test.mjs](../tests/library-merge.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 34 | Bestanden |
| [tests/library-mixes.test.mjs](../tests/library-mixes.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 4 | Bestanden |
| [tests/library-order.test.mjs](../tests/library-order.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 5 | Bestanden |
| [tests/library-sync.test.mjs](../tests/library-sync.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 13 | Bestanden |
| [tests/linux-package.test.mjs](../tests/linux-package.test.mjs) | Start, Updates und Plattformen | 8 | Bestanden |
| [tests/list-hover.test.mjs](../tests/list-hover.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 2 | Bestanden |
| [tests/listen-sync.test.mjs](../tests/listen-sync.test.mjs) | Replay und Hörhistorie | 11 | Bestanden |
| [tests/listening-history-sync.test.mjs](../tests/listening-history-sync.test.mjs) | Replay und Hörhistorie | 8 | Bestanden |
| [tests/listens-durable.test.mjs](../tests/listens-durable.test.mjs) | Replay und Hörhistorie | 4 | Bestanden |
| [tests/listens.test.mjs](../tests/listens.test.mjs) | Replay und Hörhistorie | 10 | Bestanden |
| [tests/local-library-concurrency.test.mjs](../tests/local-library-concurrency.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 5 | Bestanden |
| [tests/local-paths.test.mjs](../tests/local-paths.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 13 | Bestanden |
| [tests/lrc.test.mjs](../tests/lrc.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 10 | Bestanden |
| [tests/lyrics-edition.test.mjs](../tests/lyrics-edition.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 3 | Bestanden |
| [tests/lyrics-index.test.mjs](../tests/lyrics-index.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 5 | Bestanden |
| [tests/lyrics-placeholder.test.mjs](../tests/lyrics-placeholder.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 4 | Bestanden |
| [tests/m3u.test.mjs](../tests/m3u.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 4 | Bestanden |
| [tests/mac-menu.test.mjs](../tests/mac-menu.test.mjs) | Start, Updates und Plattformen | 9 | Bestanden |
| [tests/media-key-tap.test.mjs](../tests/media-key-tap.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 12 | Bestanden |
| [tests/mix-variety.test.mjs](../tests/mix-variety.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 8 | Bestanden |
| [tests/moment-mix.test.mjs](../tests/moment-mix.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 5 | Bestanden |
| [tests/net-gate.test.mjs](../tests/net-gate.test.mjs) | Schnittstellen und Zugriffsschutz | 6 | Bestanden |
| [tests/net-services.test.mjs](../tests/net-services.test.mjs) | Schnittstellen und Zugriffsschutz | 7 | Bestanden |
| [tests/new-version.test.mjs](../tests/new-version.test.mjs) | Start, Updates und Plattformen | 12 | Bestanden |
| [tests/offline-download.test.mjs](../tests/offline-download.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 1 | Bestanden |
| [tests/other-versions-parity.test.mjs](../tests/other-versions-parity.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 4 | Bestanden |
| [tests/other-versions.test.mjs](../tests/other-versions.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 5 | Bestanden |
| [tests/passage-index-integrity.test.mjs](../tests/passage-index-integrity.test.mjs) | Song DNA und Audioanalyse | 9 | Bestanden |
| [tests/passage-progress.test.mjs](../tests/passage-progress.test.mjs) | Song DNA und Audioanalyse | 8 | Bestanden |
| [tests/passage-search.test.mjs](../tests/passage-search.test.mjs) | Song DNA und Audioanalyse | 7 | Bestanden |
| [tests/peer-songs.test.mjs](../tests/peer-songs.test.mjs) | Geräte, Cast und gemeinsame Wiedergabe | 3 | Bestanden |
| [tests/perf-regressions.test.mjs](../tests/perf-regressions.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 1 | Bestanden |
| [tests/persist-coalescing.test.mjs](../tests/persist-coalescing.test.mjs) | Speicherung, Backup und Wiederherstellung | 3 | Bestanden |
| [tests/persist-ordering.test.mjs](../tests/persist-ordering.test.mjs) | Speicherung, Backup und Wiederherstellung | 2 | Bestanden |
| [tests/phase9-scale.test.mjs](../tests/phase9-scale.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 1 | Bestanden |
| [tests/phone-addresses.test.mjs](../tests/phone-addresses.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 6 | Bestanden |
| [tests/phone-backup-replay.test.mjs](../tests/phone-backup-replay.test.mjs) | Speicherung, Backup und Wiederherstellung | 11 | Bestanden |
| [tests/phone-backup.test.mjs](../tests/phone-backup.test.mjs) | Speicherung, Backup und Wiederherstellung | 8 | Bestanden |
| [tests/phone-history-hydration.test.mjs](../tests/phone-history-hydration.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 5 | Bestanden |
| [tests/phone-library-outbox.test.mjs](../tests/phone-library-outbox.test.mjs) | Synchronisierung | 2 | Bestanden |
| [tests/phone-listens.test.mjs](../tests/phone-listens.test.mjs) | Replay und Hörhistorie | 9 | Bestanden |
| [tests/phone-local-scan.test.mjs](../tests/phone-local-scan.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 2 | Bestanden |
| [tests/phone-net-gate.test.mjs](../tests/phone-net-gate.test.mjs) | Synchronisierung | 3 | Bestanden |
| [tests/phone-outbox.test.mjs](../tests/phone-outbox.test.mjs) | Synchronisierung | 10 | Bestanden |
| [tests/phone-played.test.mjs](../tests/phone-played.test.mjs) | Replay und Hörhistorie | 7 | Bestanden |
| [tests/phone-player-save.test.mjs](../tests/phone-player-save.test.mjs) | Wiedergabe und Audioausgabe | 3 | Bestanden |
| [tests/phone-player.test.mjs](../tests/phone-player.test.mjs) | Wiedergabe und Audioausgabe | 74 | Bestanden |
| [tests/phone-playing-from.test.mjs](../tests/phone-playing-from.test.mjs) | Wiedergabe und Audioausgabe | 6 | Bestanden |
| [tests/phone-quality.test.mjs](../tests/phone-quality.test.mjs) | Wiedergabe und Audioausgabe | 18 | Bestanden |
| [tests/phone-replay-clock.test.mjs](../tests/phone-replay-clock.test.mjs) | Replay und Hörhistorie | 5 | Bestanden |
| [tests/phone-replay-measured.test.mjs](../tests/phone-replay-measured.test.mjs) | Replay und Hörhistorie | 4 | Bestanden |
| [tests/phone-replay-recovery.test.mjs](../tests/phone-replay-recovery.test.mjs) | Replay und Hörhistorie | 14 | Bestanden |
| [tests/phone-replay-story.test.mjs](../tests/phone-replay-story.test.mjs) | Replay und Hörhistorie | 7 | Bestanden |
| [tests/phone-storage-durability.test.mjs](../tests/phone-storage-durability.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 7 | Bestanden |
| [tests/player-queue.test.mjs](../tests/player-queue.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 34 | Bestanden |
| [tests/playlist-sync.test.mjs](../tests/playlist-sync.test.mjs) | Synchronisierung | 24 | Bestanden |
| [tests/preview-output-races.test.mjs](../tests/preview-output-races.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 3 | Bestanden |
| [tests/privacy-ipc.test.mjs](../tests/privacy-ipc.test.mjs) | Schnittstellen und Zugriffsschutz | 4 | Bestanden |
| [tests/profiles-adversarial.test.mjs](../tests/profiles-adversarial.test.mjs) | Profile und Haushalt | 8 | Bestanden |
| [tests/profiles-home.test.mjs](../tests/profiles-home.test.mjs) | Profile und Haushalt | 9 | Bestanden |
| [tests/profiles-lib.test.mjs](../tests/profiles-lib.test.mjs) | Profile und Haushalt | 17 | Bestanden |
| [tests/profiles-lifecycle.test.mjs](../tests/profiles-lifecycle.test.mjs) | Profile und Haushalt | 43 | Bestanden |
| [tests/queue-branch.test.mjs](../tests/queue-branch.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 6 | Bestanden |
| [tests/queue-core.test.mjs](../tests/queue-core.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 14 | Bestanden |
| [tests/queue-entries.test.mjs](../tests/queue-entries.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 11 | Bestanden |
| [tests/queue-sections.test.mjs](../tests/queue-sections.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 16 | Bestanden |
| [tests/quiet-tail-analysis.test.mjs](../tests/quiet-tail-analysis.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 5 | Bestanden |
| [tests/release-order.test.mjs](../tests/release-order.test.mjs) | Start, Updates und Plattformen | 6 | Bestanden |
| [tests/relink-songs.test.mjs](../tests/relink-songs.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 13 | Bestanden |
| [tests/renderer-stores.test.mjs](../tests/renderer-stores.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 1 | Bestanden |
| [tests/repeat-single.test.mjs](../tests/repeat-single.test.mjs) | Wiedergabe und Audioausgabe | 4 | Bestanden |
| [tests/replay-adversarial.test.mjs](../tests/replay-adversarial.test.mjs) | Replay und Hörhistorie | 17 | Bestanden |
| [tests/replay-artwork.test.mjs](../tests/replay-artwork.test.mjs) | Replay und Hörhistorie | 1 | Bestanden |
| [tests/replay-audio-clock.test.mjs](../tests/replay-audio-clock.test.mjs) | Replay und Hörhistorie | 7 | Bestanden |
| [tests/replay-lines.test.mjs](../tests/replay-lines.test.mjs) | Replay und Hörhistorie | 9 | Bestanden |
| [tests/replay-measured.test.mjs](../tests/replay-measured.test.mjs) | Replay und Hörhistorie | 9 | Bestanden |
| [tests/replay-publication-durability.test.mjs](../tests/replay-publication-durability.test.mjs) | Replay und Hörhistorie | 9 | Bestanden |
| [tests/replay-publication-files.test.mjs](../tests/replay-publication-files.test.mjs) | Replay und Hörhistorie | 3 | Bestanden |
| [tests/replay-stories.test.mjs](../tests/replay-stories.test.mjs) | Replay und Hörhistorie | 6 | Bestanden |
| [tests/reset-handler.test.mjs](../tests/reset-handler.test.mjs) | Speicherung, Backup und Wiederherstellung | 1 | Bestanden |
| [tests/reset-operations.test.mjs](../tests/reset-operations.test.mjs) | Speicherung, Backup und Wiederherstellung | 8 | Bestanden |
| [tests/restore-hydration.test.mjs](../tests/restore-hydration.test.mjs) | Speicherung, Backup und Wiederherstellung | 2 | Bestanden |
| [tests/search-scope.test.mjs](../tests/search-scope.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 2 | Bestanden |
| [tests/security-hardening.test.mjs](../tests/security-hardening.test.mjs) | Schnittstellen und Zugriffsschutz | 6 | Bestanden |
| [tests/seek-bar-pace.test.mjs](../tests/seek-bar-pace.test.mjs) | Wiedergabe und Audioausgabe | 8 | Bestanden |
| [tests/server-analysis-lifecycle.test.mjs](../tests/server-analysis-lifecycle.test.mjs) | Song DNA und Audioanalyse | 12 | Bestanden |
| [tests/server-away.test.mjs](../tests/server-away.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 8 | Bestanden |
| [tests/server-line.test.mjs](../tests/server-line.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 6 | Bestanden |
| [tests/server-priority.test.mjs](../tests/server-priority.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 12 | Bestanden |
| [tests/server-relist.test.mjs](../tests/server-relist.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 10 | Bestanden |
| [tests/server-sound.test.mjs](../tests/server-sound.test.mjs) | Song DNA und Audioanalyse | 3 | Bestanden |
| [tests/server-sync-http.test.mjs](../tests/server-sync-http.test.mjs) | Synchronisierung | 4 | Bestanden |
| [tests/share-switches.test.mjs](../tests/share-switches.test.mjs) | Profile und Haushalt | 3 | Bestanden |
| [tests/shutdown-drain.test.mjs](../tests/shutdown-drain.test.mjs) | Speicherung, Backup und Wiederherstellung | 2 | Bestanden |
| [tests/skips-watch.test.mjs](../tests/skips-watch.test.mjs) | Replay und Hörhistorie | 5 | Bestanden |
| [tests/slide-paging.test.mjs](../tests/slide-paging.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 7 | Bestanden |
| [tests/smart-sound.test.mjs](../tests/smart-sound.test.mjs) | Wiedergabe und Audioausgabe | 5 | Bestanden |
| [tests/song-dna-relatives.test.mjs](../tests/song-dna-relatives.test.mjs) | Song DNA und Audioanalyse | 10 | Bestanden |
| [tests/song-genres.test.mjs](../tests/song-genres.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 4 | Bestanden |
| [tests/song-info.test.mjs](../tests/song-info.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 5 | Bestanden |
| [tests/song-replacement.test.mjs](../tests/song-replacement.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 6 | Bestanden |
| [tests/sound-adopt.test.mjs](../tests/sound-adopt.test.mjs) | Song DNA und Audioanalyse | 1 | Bestanden |
| [tests/sound-analysis.test.mjs](../tests/sound-analysis.test.mjs) | Song DNA und Audioanalyse | 9 | Bestanden |
| [tests/sound-match.test.mjs](../tests/sound-match.test.mjs) | Song DNA und Audioanalyse | 7 | Bestanden |
| [tests/sound-share-sync.test.mjs](../tests/sound-share-sync.test.mjs) | Song DNA und Audioanalyse | 2 | Bestanden |
| [tests/sound-share.test.mjs](../tests/sound-share.test.mjs) | Song DNA und Audioanalyse | 10 | Bestanden |
| [tests/sound-skip.test.mjs](../tests/sound-skip.test.mjs) | Song DNA und Audioanalyse | 1 | Bestanden |
| [tests/spotify-import.test.mjs](../tests/spotify-import.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 30 | Bestanden |
| [tests/startup.test.mjs](../tests/startup.test.mjs) | Start, Updates und Plattformen | 9 | Bestanden |
| [tests/stats-reset.test.mjs](../tests/stats-reset.test.mjs) | Replay und Hörhistorie | 2 | Bestanden |
| [tests/store-links.test.mjs](../tests/store-links.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 3 | Bestanden |
| [tests/stream-response-lifecycle.test.mjs](../tests/stream-response-lifecycle.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 4 | Bestanden |
| [tests/sync-handover-adversarial.test.mjs](../tests/sync-handover-adversarial.test.mjs) | Synchronisierung | 20 | Bestanden |
| [tests/sync-listens-durable.test.mjs](../tests/sync-listens-durable.test.mjs) | Replay und Hörhistorie | 4 | Bestanden |
| [tests/sync-search.test.mjs](../tests/sync-search.test.mjs) | Synchronisierung | 4 | Bestanden |
| [tests/sync-service-version.test.mjs](../tests/sync-service-version.test.mjs) | Synchronisierung | 5 | Bestanden |
| [tests/sync-service.test.mjs](../tests/sync-service.test.mjs) | Synchronisierung | 67 | Bestanden |
| [tests/sync-session-lifecycle.test.mjs](../tests/sync-session-lifecycle.test.mjs) | Synchronisierung | 16 | Bestanden |
| [tests/test-reporting.test.mjs](../tests/test-reporting.test.mjs) | Testwerkzeuge | 3 | Bestanden |
| [tests/track-columns.test.mjs](../tests/track-columns.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 10 | Bestanden |
| [tests/transliterate.test.mjs](../tests/transliterate.test.mjs) | Bibliothek, Suche, Oberfläche und Metadaten | 4 | Bestanden |
| [tests/tv-remote.test.mjs](../tests/tv-remote.test.mjs) | Geräte, Cast und gemeinsame Wiedergabe | 11 | Bestanden |
| [tests/unified-analysis.test.mjs](../tests/unified-analysis.test.mjs) | Song DNA und Audioanalyse | 15 | Bestanden |
| [tests/unified-coordinator.test.mjs](../tests/unified-coordinator.test.mjs) | Song DNA und Audioanalyse | 8 | Bestanden |
| [tests/window-place.test.mjs](../tests/window-place.test.mjs) | Start, Updates und Plattformen | 8 | Bestanden |

## tests/album-edits.test.mjs

[Testquelle](../tests/album-edits.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 23 | merges chain and never loop |
| OK | 29 | merging an album that has parts takes its parts along; separating undoes one step |
| OK | 37 | songs of a merged album link to the album they're shown in |
| OK | 44 | a merged album is one album: its own songs first, then the merged disc in order |
| OK | 56 | an edited artist line owns the album for every artist in it |
| OK | 67 | a song whose tags name no album is loose; one with an album isn't |
| OK | 73 | loose songs put on an album by hand are that album, in their order, with its artist where they had none |
| OK | 88 | an edit kept under another copy's id holds when that copy no longer leads; no edits, the same list |
| OK | 98 | loose songs put on an album you have join it |
| OK | 106 | a name given to an album shows on its songs, and the album stays the one it was |
| OK | 121 | a merged part keeps its place in a renamed album |
| OK | 130 | a picture chosen for an album shows on all its songs and on the album |
| OK | 140 | without any such edit the songs stay the very same list |

## tests/album-genres.test.mjs

[Testquelle](../tests/album-genres.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 15 | nothing from the databases: the tags stand |
| OK | 20 | tags on every song and MusicBrainz's votes agree: one genre, however each spells it |
| OK | 26 | an album tagged with a catch-all gets what the databases agree on |
| OK | 33 | an untagged album takes the databases' genres, at most three |
| OK | 70 | an album's genres: its MusicBrainz group by name and artist, the group's votes, Wikidata's statements by its link |

## tests/albums-seen.test.mjs

[Testquelle](../tests/albums-seen.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 17 | the first look is the baseline: those albums keep their own dates |
| OK | 24 | an album that turns up later gets that moment, and keeps it |
| OK | 31 | many at once are a source joining: they keep their own dates |
| OK | 40 | odd keys can't touch the object itself |
| OK | 47 | an album page sorts by the later date: its songs' own, or when it turned up |

## tests/analysis-loop.test.mjs

[Testquelle](../tests/analysis-loop.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 32 | a library whose only gaps are songs that failed asks for no further pass, however often the catalogue changes |
| OK | 60 | while a scan runs, the next look waits for its end instead of asking every second and a half |
| OK | 118 | songs the server no longer has, still in the history and Liked Songs, don't start one scan after another |

## tests/analysis-progress.test.mjs

[Testquelle](../tests/analysis-progress.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 43 | songs that can't be measured count as looked at: the progress gets to its end, and says how many |
| OK | 64 | a short server song is measured from what it has; a long one needs ten seconds of its stretch |

## tests/analysis-races.test.mjs

[Testquelle](../tests/analysis-races.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 18 | sound results: an old load cannot overwrite a newer completed request |
| OK | 24 | sound results: a measurement arriving during initial loading must not disappear |
| OK | 29 | sound results: a newly measured song is removed from skipped songs and reasons |
| OK | 33 | sound results: late skip information cannot override a measurement that arrived meanwhile |
| OK | 38 | sound results: manual key changes during loading remain in the final measured result |
| OK | 41 | sound results: cleanup cancels a pending refresh and detaches the native listener |
| OK | 46 | sound results: a late provisional excerpt cannot replace a complete versioned measurement |
| OK | 52 | sound results: a complete native snapshot wins over an excerpt arriving during IPC |
| OK | 58 | sound results: an updated full measurement survives an older native snapshot |
| OK | 74 | passage decoder: a permanently stalled process is terminated and rejected within its deadline |
| OK | 78 | passage decoder: abort stops the child without publishing an unfinished descriptor |
| OK | 81 | passage decoder: spawn failure releases its deadline and allows a later decoder |
| OK | 84 | passage decoder: all uneven byte boundaries preserve the same analysis |
| OK | 97 | sound cache: invalid measurements are ignored rather than reaching mixes and the player |
| OK | 101 | sound cache: facts for replaced or removed local audio cannot be used as current measurements |
| OK | 106 | sound cache: shutdown commits in-flight measurements even without another dirty update |
| OK | 106 | sound cache: shutdown commits in-flight measurements and an older asynchronous save cannot overwrite them |

## tests/app-update-gate.test.mjs

[Testquelle](../tests/app-update-gate.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 68 | GitHub switched off: the updater asks GitHub nothing and fetches nothing |
| OK | 68 | only my own servers: the updater asks GitHub nothing and fetches nothing |
| OK | 83 | GitHub on: the updater asks and fetches, and the log notes it; off again mid-way, nothing more |

## tests/app-update.test.mjs

[Testquelle](../tests/app-update.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 79 | a build that can't replace itself says so and asks GitHub for the number alone |
| OK | 96 | Windows: the updater knows the newest version, and nothing is fetched by asking |
| OK | 107 | a release without its update files still has a number |
| OK | 114 | fetching: progress, then ready, and it waits |
| OK | 126 | already the newest: nothing to fetch |
| OK | 134 | a download that fails says so and can be tried again |
| OK | 146 | no check, no download: it fails instead of hanging |
| OK | 154 | two presses, one download |
| OK | 160 | closing the app puts it in, quietly, without opening again |
| OK | 167 | Restart now: the normal way out, and the new version opens |
| OK | 179 | nothing ready, or a crash: closing installs nothing |

## tests/archive-import.test.mjs

[Testquelle](../tests/archive-import.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 69 | a flat Bandcamp archive becomes one album folder named after it; only music and its extras come out |
| OK | 88 | an archive holding one album folder (Qobuz) unpacks as that folder, subfolders kept |
| OK | 100 | an archive that climbs out of its folder is refused whole, and nothing is written |
| OK | 112 | names Windows can't hold are made safe; archives without music or not ZIPs are refused |
| OK | 127 | Exportify's Export All: every CSV comes out as text, the Mac's leftovers stay behind |
| OK | 142 | Spotify's data download gives its playlists and Liked Songs, not the listening history |
| OK | 154 | a store's album is no Spotify export, and only ZIPs are read |

## tests/archive-targets.test.mjs

[Testquelle](../tests/archive-targets.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 32 | a picked folder and the artist folders it lists: the album goes into the picked one, unasked |
| OK | 39 | two picked folders: both are offered |
| OK | 46 | the offline downloads folder only when it's the only one |

## tests/artist-banner.test.mjs

[Testquelle](../tests/artist-banner.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 18 | Genius writes a picture's size into its name |
| OK | 24 | the Wikimedia picture at banner size beats Genius's 1000 px banner; the stored photo, then the covers last |
| OK | 40 | a small Wikimedia original loses to Genius's banner; a strip of a banner loses to a photo |
| OK | 48 | without web pictures the stored photo leads, the cover after it; nothing at all, nothing |
| OK | 53 | a Wikimedia address names its wiki and file — Commons, or a Wikipedia's own |
| OK | 69 | the image-info answer: the scaled copy where there is one, else the original; nothing usable, nothing |

## tests/artist-liked.test.mjs

[Testquelle](../tests/artist-liked.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 11 | only the liked ones, the latest like first |
| OK | 18 | nothing liked: an empty list, so the page shows no strip |
| OK | 23 | a like on another copy of the song counts, in the place of its latest like |

## tests/audio-lifecycle-races.test.mjs

[Testquelle](../tests/audio-lifecycle-races.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 6 | audio lifecycle: pausing while a source resolves cannot start playback when its URL arrives |
| OK | 12 | audio lifecycle: an obsolete resolved source lookup cannot cancel a newer transition |
| OK | 12 | audio lifecycle: an obsolete unavailable source lookup cannot cancel a newer transition |
| OK | 12 | audio lifecycle: an obsolete rejected source lookup cannot cancel a newer transition |
| OK | 22 | audio lifecycle: turning skip-silence off during analysis prevents a late seek |
| OK | 29 | audio lifecycle: disabling skip-silence stops an already scheduled tail skip |
| OK | 36 | audio lifecycle: cached head trims stay inactive after skip-silence was disabled |
| OK | 43 | audio lifecycle: a prepared next song resolves its source once while waiting for the fade point |
| OK | 48 | audio lifecycle: a seek during prebuffering cancels the old scheduled fade |
| OK | 54 | audio lifecycle: pausing before a prepared fade reschedules it from the resumed media clock |
| OK | 60 | audio lifecycle: prepared crossfades respect slower and faster playback speeds |

## tests/audio-output.test.mjs

[Testquelle](../tests/audio-output.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 36 | snapshot picks the default group from the virtual default entry |
| OK | 42 | snapshot excludes the virtual communications entry and dedupes groups |
| OK | 48 | snapshot ignores input devices |
| OK | 54 | snapshot handles a default entry with no group (invisible) conservatively |
| OK | 59 | active output vanished while playing → pause |
| OK | 63 | active output vanished while paused → no action (just a snapshot refresh) |
| OK | 67 | intentional switch to another alive device → play on |
| OK | 72 | new device connect stealing the default → play on |
| OK | 78 | unrelated device removed while default stays → play on |
| OK | 89 | no previous snapshot (startup) → never pauses |
| OK | 93 | invisible previous default group → never pauses |
| OK | 98 | the full disconnect-while-playing scenario, end to end |
| OK | 118 | snapshot with a selected sink reports that device's group |
| OK | 125 | snapshot with no selected sink aliases selectedGroup to the default |
| OK | 131 | selected (non-default) sink vanished while playing → pause |
| OK | 137 | selected sink alive while the default drifts → play on |
| OK | 147 | selected sink vanished while paused → no action |
| OK | 154 | choices: system default first, then physical outputs, virtuals skipped |
| OK | 168 | choices: unlabeled devices degrade to Speaker N instead of empty labels |
| OK | 177 | choices: real labels are kept and trimmed |
| OK | 185 | choices: devices sharing a group (endpoint pairs) appear once |
| OK | 194 | choices: the endpoint the OS default points at is flagged activeDefault |
| OK | 201 | choices: activeDefault moves with the OS default |

## tests/audio-resilience.test.mjs

[Testquelle](../tests/audio-resilience.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 6 | audio resilience: stalled outgoing media cannot trigger a fade from wall-clock time alone |
| OK | 13 | audio resilience: turning crossfade off while prebuffered cancels the planned blend |
| OK | 19 | audio resilience: changing fade length while prebuffered applies to the upcoming transition |
| OK | 24 | audio resilience: a missing prefetch is attempted once before the normal end fallback |
| OK | 24 | audio resilience: a rejected prefetch is attempted once before the normal end fallback |
| OK | 31 | audio resilience: a rejected standby play restores the outgoing deck and permits normal fallback |
| OK | 37 | audio resilience: a standby media error cannot promote a silent dead deck |
| OK | 42 | audio resilience: a late standby play rejection recovers after the deck was promoted |
| OK | 42 | audio resilience: a late standby play rejection cannot break a newer song |

## tests/audio-volume.test.mjs

[Testquelle](../tests/audio-volume.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 20 | Song DNA preview starts at the same quiet slider level as the main player |
| OK | 30 | volume and mute changes apply immediately to a looping preview, also after changing A/B |
| OK | 48 | a muted preview starts silent and stopping releases the volume subscription |
| OK | 64 | volume gain stays within the media element range |
| OK | 70 | switching A/B keeps each song's ReplayGain and follows leveling settings |

## tests/automix-interrupt.test.mjs

[Testquelle](../tests/automix-interrupt.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 21 | pause during a blend freezes it; resume still promotes the same deck |
| OK | 50 | manual next during a blend promotes the fading-in track instead of replaying it |
| OK | 84 | manual previous during a blend cancels it cleanly |
| OK | 105 | seek during a blend cancels it and leaves no stale callback behind |
| OK | 138 | removing the incoming track mid-blend stops its deck instead of orphaning it |
| OK | 154 | an incoming track shorter than the blend is promoted and the queue keeps moving |
| OK | 174 | shuffled, the next song is known: it's the queue's, and the transition arms as usual |
| OK | 191 | repeat-one suppresses pre-arming entirely |
| OK | 213 | a playback-rate change mid-blend applies to both decks and restarts nothing |
| OK | 230 | rapid next clicks during a blend never leave two decks sounding |
| OK | 251 | turning the crossfade off mid-blend still cancels it cleanly |

## tests/automix-transition.test.mjs

[Testquelle](../tests/automix-transition.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 28 | automix: the track that starts during the blend becomes active and keeps its position |
| OK | 64 | automix: holds the incoming position when the blend completes before the outgoing track ends |
| OK | 80 | automix: the blended deck is promoted, never reloaded |
| OK | 96 | automix off: the next track starts at 0:00 and nothing plays early |

## tests/backup-acceptance.test.mjs

[Testquelle](../tests/backup-acceptance.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 26 | desktop backup restores the individual listening journal after a fresh install |
| OK | 29 | restored historical time stays local; future measured time can still be shared |
| OK | 32 | restored journal rows are not uploaded again under a fresh device identity |
| OK | 35 | a restored backup retains measured foreign Replay instead of reverting to song-length estimates |
| OK | 38 | a failed multi-store restore leaves every existing setting and library unchanged |
| OK | 41 | backup imports reject a malformed library before changing any data |
| OK | 44 | the original device returning after a restore cannot double the backed-up public time |
| OK | 47 | restoring again on the same install keeps totals and does not publish history again |
| OK | 50 | old version-one backups remain usable and retain today's journal without resending it |
| OK | 53 | personal profile, edits and organisation round-trip while account and session data stay outside |
| OK | 56 | a malformed version-two journal is refused before settings or history change |
| OK | 59 | a restored own journal line is not duplicated when its original device syncs it back |
| OK | 62 | backup provenance survives making previously published time private |
| OK | 65 | an old journal privacy cursor cannot hide newly heard time after a restore |
| OK | 68 | restored public epochs cannot consume private time when an old shared epoch was removed |

## tests/backup-interruption.test.mjs

[Testquelle](../tests/backup-interruption.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 9 | a process killed after committing a.json recovers every old file before a read |
| OK | 9 | a process killed after committing b.json recovers every old file before a read |
| OK | 9 | a process killed after committing listens.jsonl recovers every old file before a read |

## tests/backup-roundtrip.test.mjs

[Testquelle](../tests/backup-roundtrip.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 19 | settings and recent searches survive export → wipe → import |
| OK | 66 | import keeps this machine's device-local settings |
| OK | 81 | a backup knows every setting there is |
| OK | 96 | legacy backup shapes still import |
| OK | 107 | unknown settings keys never enter the backup or the import |
| OK | 114 | malformed payloads degrade to empty, never throw |
| OK | 124 | whole-store sections must be real envelopes, else import is refused |

## tests/browser-analysis.test.mjs

[Testquelle](../tests/browser-analysis.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 13 | browser analysis: concurrent requests for one failed measurement decode it only once |
| OK | 17 | browser analysis: a declared oversized file is stopped before decoding or downloading its body |
| OK | 21 | browser analysis: chunked transfers without Content-Length are bounded and cancelled |
| OK | 26 | browser analysis: stalled downloads time out, release the queue and can be retried |
| OK | 35 | browser analysis: an HTTP error does not prevent the next queued measurement |
| OK | 39 | browser analysis: uneven network chunks are joined without dropping or adding bytes |
| OK | 43 | browser analysis: songs outside the local and media-server library never fetch audio |

## tests/camelot-wheel.test.mjs

[Testquelle](../tests/camelot-wheel.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 36 | every place on the wheel is one key, and every key one place |
| OK | 52 | the wheel turns the shorter way round |
| OK | 59 | a key set by hand counts everywhere and remembers what was measured; given back, the measurement counts again |
| OK | 76 | songs to hear a key by: just that key, the most played first, each artist once before any comes twice |
| OK | 98 | a slice of the wheel: no outline needed, a gap all round, corners rounded and never larger than the slice |

## tests/cast-engine.test.mjs

[Testquelle](../tests/cast-engine.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 12 | casting: the decks fall silent, the follower gets the queue, the player's reports count, the music comes back |
| OK | 95 | the music handed back from another device goes on with the same song, from the same place |
| OK | 110 | a play() cut off by a pause is no broken song |
| OK | 123 | while a load is on its way a new song wins, and a seek goes along with it |
| OK | 142 | what a silent deck does while another device plays changes nothing here |
| OK | 158 | a load on its way when another device takes over never sounds here |

## tests/cast-follow.test.mjs

[Testquelle](../tests/cast-follow.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 111 | connecting hands the music over: the song where it is, playing or not |
| OK | 123 | the queue steers the player: pause, play, seek, the next song |
| OK | 141 | the player's reports: only about the song it was given |
| OK | 156 | a report sent off before a seek doesn't pull the position back |
| OK | 166 | paused or resumed on the player itself: followed here, not echoed back |
| OK | 183 | right after a command, the player's older state isn't adopted |
| OK | 193 | the end of a song moves the queue on; repeat-one plays it again on the player |
| OK | 209 | an album played again from its first song: from the top on the player too |
| OK | 218 | moving to a player that takes its time: no word of playing until it does |
| OK | 238 | a song handed over that never starts: why, as far as it can be told, and the music comes back here, paused |
| OK | 266 | one of a group that never starts just goes; the first one leaving hands the group to the next |
| OK | 285 | the end of the queue: nothing is sent to the stopped player |
| OK | 293 | a copy that can't play gives way to the next; none at all pauses with a message |
| OK | 315 | a player that stops answering hands the music back, paused |
| OK | 328 | taking the music back: this computer plays on, the player hears nothing more |
| OK | 342 | the volume: the player's while casting (latest value wins), this computer's otherwise |
| OK | 369 | searching lists the players found |

## tests/cast.test.mjs

[Testquelle](../tests/cast.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 189 | only http on a private, loopback or link-local IPv4 address counts as the local network |
| OK | 198 | SSDP replies are read as headers, names lower-cased |
| OK | 205 | a description gives the player's name and its control URLs, resolved against it |
| OK | 218 | a description pointing its controls off the local network, or without AVTransport, is no player |
| OK | 228 | a description that redirects is not followed |
| OK | 234 | clock strings both ways |
| OK | 244 | the DIDL item escapes everything put into it |
| OK | 253 | SOAP: the action goes in the header and the body, escaped; a refusal carries the player's own words |
| OK | 266 | byte ranges the way players ask for them |
| OK | 277 | only songs of the library can be cast; their texts are trimmed to size |
| OK | 289 | the address offered to the player is the one on its network |
| OK | 305 | server songs are announced in the format they stream in |
| OK | 324 | a whole session: find, connect, play a file and a server song, steer, the end, stop |
| OK | 448 | a server song goes straight to a device that can fetch it; one that never comes for a song through here is told of once, and gets it again |
| OK | 513 | the computer's own addresses on its networks: not its loopback, not IPv6 |

## tests/catalog-foreign-id.test.mjs

[Testquelle](../tests/catalog-foreign-id.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 41 | another device's song under this computer's local id is found by what it is or not at all, never as this computer's file |

## tests/command-order.test.mjs

[Testquelle](../tests/command-order.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 40 | a list whose document is slow to store still goes out before the word said after it |
| OK | 53 | a hand-over waits its turn too, and a word that fails doesn't hold up the next one |

## tests/continuity.test.mjs

[Testquelle](../tests/continuity.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 18 | the next track of the same album follows on, the next disc's first too |
| OK | 27 | live albums and DJ mixes run on by nature; 'Alive' isn't live |
| OK | 36 | a studio album runs on only where two songs measurably meet sounding |
| OK | 44 | a live album runs on even before it is measured |
| OK | 53 | mood mixes take the calmest and the most energetic fifth of the measured songs |
| OK | 64 | a calm song may measure 0 energy and still count |
| OK | 70 | too few measured songs, no mood mixes; unmeasured songs don't count |

## tests/data-folder.test.mjs

[Testquelle](../tests/data-folder.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 20 | the old folder moves whole to the new name |
| OK | 33 | what Chromium already set up in the new folder doesn't stop the move |
| OK | 43 | data in the new folder is never overwritten |
| OK | 53 | a fresh install has nothing to move |
| OK | 59 | a folder that can't move stays in use where it is |

## tests/data-place.test.mjs

[Testquelle](../tests/data-place.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 29 | where a move may go |
| OK | 45 | a move asked for happens at the next start: everything but caches and locks, the old copy kept |
| OK | 66 | back to the usual folder: its stale copy gives way to the data in use |
| OK | 87 | a move that can't work leaves everything where it was, and says why |
| OK | 103 | the caches go at the next start when asked; nothing else does |

## tests/deletion-stores.test.mjs

[Testquelle](../tests/deletion-stores.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 52 | library public mutations persist adds/deletes atomically and later explicit re-adds survive |
| OK | 90 | metadata edits are versioned independently from membership and duplicate adds are no-ops |
| OK | 114 | likes and ordered clear/history intents survive restore hydration with their metadata |
| OK | 130 | offline delete → drain → reset → reload durable backup does not resurrect a like |
| OK | 149 | ordinary hydration preserves versions without inventing fresh additions |
| OK | 156 | an import that leads to one song twice likes it once |
| OK | 165 | songs checked after the first add land in their Spotify place, not above the songs liked before |
| OK | 176 | a liked song back in To check keeps its Spotify place, even when no earlier add is on record |
| OK | 187 | a song an import brought goes below it once the export no longer has it, add after add |
| OK | 198 | server favorites become likes: new ones on top, a server's first sync below, one copy per song |
| OK | 212 | the import remembers every song an add laid out, not just the last add's |
| OK | 220 | a song an older version liked twice is liked once after loading, its sync metadata untouched |
| OK | 230 | search remove/clear is case-insensitive, versioned and later search wins |
| OK | 244 | search hydration replays removes and clear/add order, not accidental additions |

## tests/deletion-sync.test.mjs

[Testquelle](../tests/deletion-sync.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 10 | explicit live additions use strictly increasing clocks within one tick and after clock rollback |
| OK | 23 | liked: deletion beats unchanged, tie deletes, later explicit add wins |
| OK | 23 | playlists: deletion beats unchanged, tie deletes, later explicit add wins |
| OK | 23 | tracks: deletion beats unchanged, tie deletes, later explicit add wins |
| OK | 23 | folders: deletion beats unchanged, tie deletes, later explicit add wins |
| OK | 23 | followedArtists: deletion beats unchanged, tie deletes, later explicit add wins |
| OK | 23 | history: deletion beats unchanged, tie deletes, later explicit add wins |
| OK | 23 | searches: deletion beats unchanged, tie deletes, later explicit add wins |
| OK | 35 | edits never count as membership adds |
| OK | 41 | legacy absence is not deletion and real additions union deterministically |
| OK | 51 | track keys are scoped and delimiter-safe |
| OK | 58 | history: clear suppresses even unseen old ids but permits newer adds |
| OK | 58 | searches: clear suppresses even unseen old ids but permits newer adds |
| OK | 65 | compaction bounds tombstones; persistent floor prevents stale resurrection without aging away |
| OK | 83 | metadata growth follows live records plus bounded deletes, not historical additions |
| OK | 94 | malformed metadata is ignored without poisoning clocks/prototypes |

## tests/device-hub.test.mjs

[Testquelle](../tests/device-hub.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 23 | a frame survives the wire, also cut in pieces and with any letters |
| OK | 102 | the client starts the device's own player, loads a song and steers it |
| OK | 130 | a second song needs no second start of the player; a song the device can't play says so |
| OK | 145 | the device's pings are answered, its status read without starting anything |
| OK | 156 | a connection that breaks fails what's waiting and says so |
| OK | 196 | a Cast device is read from its mDNS answer, with its name and port |
| OK | 203 | the question asks for each service; rubbish in a packet breaks nothing |
| OK | 213 | an Echo or a Fire TV is told apart from what its Connect service says; others aren't listed from there |
| OK | 269 | a zone plays its own queue and moves on when a song ends |
| OK | 291 | at the queue's end a zone stops, unless it repeats |
| OK | 305 | a group: every member gets the song and the commands, the first one tells the time |
| OK | 328 | a device that stops answering is let go; the next member takes over |
| OK | 339 | paused on the device itself: the zone follows, but only once a command of ours has settled |
| OK | 353 | the queue can change under the song that's on |
| OK | 368 | a song that won't load stands still instead of loading forever, and play tries again |
| OK | 382 | back on a zone that stands still starts the song again; a device can't seek in nothing |
| OK | 401 | a status that never comes back doesn't stop the zone for good |
| OK | 429 | the end of a song: stopped near its end or told so, once; stopped halfway isn't an end |
| OK | 449 | a device's model doesn't say its maker twice |

## tests/device-power.test.mjs

[Testquelle](../tests/device-power.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 41 | only brands with a way of being switched off |
| OK | 46 | what a device's status page says |
| OK | 54 | only a device on the home network is asked anything |
| OK | 68 | a device that doesn't answer is just not switched off |
| OK | 76 | half a minute after the music left, it goes off, and somebody hears of it first |
| OK | 89 | told twice, it counts once |
| OK | 99 | left on when somebody says so |
| OK | 108 | left on when it plays again by then |
| OK | 116 | left on when it was switched over to something else in between |
| OK | 124 | no count at all while it's on something else already |
| OK | 133 | no count for one that doesn't say how it stands |
| OK | 141 | still on its way up when told: one more look, then it counts |
| OK | 152 | off and staying off: left alone |
| OK | 161 | by hand: right away, and its music going away after that starts no count |
| OK | 176 | from who's playing now and who was before: the ones that left count, the ones that came back don't |
| OK | 190 | only the words a receiver should hear go out, and only on the home network |
| OK | 205 | an input goes by the receiver's word, whatever it calls it on the display |
| OK | 248 | a receiver on the right input already is left alone |
| OK | 257 | on another input: it's told, and looked at again |
| OK | 266 | in standby: on first, then the input |
| OK | 273 | one that isn't listening yet is told again |
| OK | 288 | one that never answers: it gives up, without a word sent |
| OK | 295 | one that doesn't switch: it gives up in the end |
| OK | 302 | the music gone again on the way: it stops trying |
| OK | 317 | a receiver counts as in use while what hangs on it has music |
| OK | 325 | who needs its receiver now |
| OK | 336 | music moving over to what hangs on the receiver starts no count |
| OK | 346 | a receiver on its HDMI inputs isn't on the network: no count, also not for the Media Player input |
| OK | 354 | a receiver's own player: told only when it's not there by itself, and woken by nobody but its song |
| OK | 370 | what counts as a TV with a remote of its own |
| OK | 407 | gone from the TV and the receiver altogether: both go off within the half minute |
| OK | 416 | a TV that isn't paired can't go off, the receiver still does |
| OK | 424 | back on the receiver: only the TV goes off |
| OK | 434 | music back on the TV in time: nothing goes off |
| OK | 445 | a film on the TV by then: the TV stays, and so does the receiver it sounds through |
| OK | 455 | a film on the TV when the music leaves: no count for either |
| OK | 463 | the receiver switched over to another input in between: it stays, the TV goes |
| OK | 472 | a TV that's off already isn't counted down |
| OK | 481 | a receiver going off along with the TV is noticed, and only while it has music |

## tests/device-start.test.mjs

[Testquelle](../tests/device-start.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 95 | the watch: silence gets the song again, less and less often; working on it gets longer; then it's over |
| OK | 115 | a receiver waking up: yes to everything, then silence; it gets the song again and plays from the same place |
| OK | 144 | a device that started without the place it was told gets it once it plays |
| OK | 157 | a device that doesn't answer yet: no error, and it starts as soon as it's there |
| OK | 171 | after long enough it counts as not having started, said once |
| OK | 185 | the song itself refused: at once, no waiting helps with that |
| OK | 193 | paused while it wakes: it isn't handed the song any more; play starts the wait over |
| OK | 214 | once it has played, what it says about its place counts, also paused, and it goes on from there |
| OK | 236 | moved while it wakes: the new place is where it starts |
| OK | 250 | a device that spells the address its own way isn't handed the song over and over |
| OK | 270 | a song near its end doesn't count as played out while the device is still on its way |
| OK | 306 | a zone on a device that wakes: waiting says waiting, then it plays |
| OK | 325 | a zone on a device that never starts says so and lets it go |
| OK | 338 | in a group the one still waking is looked after too, and goes if it never starts; the others play on |
| OK | 369 | the last song played out says so: the phone's queue may go on from there |

## tests/discord-cover.test.mjs

[Testquelle](../tests/discord-cover.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 61 | iTunes' picture comes first: straight from its CDN, at 600 px, and MusicBrainz isn't asked |
| OK | 68 | without iTunes, the archive's picture goes by its final address, not the redirecting one |
| OK | 76 | a final address Discord can't take leaves the logo: not a picture, not https, or too long |
| OK | 88 | nothing anywhere, or no real names: no cover, and placeholders ask nobody |
| OK | 96 | an album found once is answered from memory |

## tests/discord-own-app.test.mjs

[Testquelle](../tests/discord-own-app.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 52 | an Application ID from before Songsta had its own is let go, the rest stays |
| OK | 65 | an application chosen now stays across a restart |
| OK | 74 | a backup carries the chosen application, and an old backup can't bring the old one back |

## tests/discord-presence.test.mjs

[Testquelle](../tests/discord-presence.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 108 | handshake carries the Application ID; the song shows as a Listening status, paused clears it |
| OK | 138 | the album's cover from the open databases shows, with Songsta's logo in its corner; only public addresses go out |
| OK | 171 | asked for, a button to Songsta's page |
| OK | 184 | a Discord that refuses pictures as well gets the plain status, a step at a time |
| OK | 201 | a burst of song changes is spaced out, and only the newest one is sent |
| OK | 219 | an older Discord that refuses the Listening fields still gets the plain status |
| OK | 236 | a refused Application ID is reported and not retried; a new ID tries again |
| OK | 253 | Discord not running: waits for it; a Discord restart gets the song again |
| OK | 274 | turning it off closes the connection; an invalid ID never connects |
| OK | 293 | lines fit Discord's 2–128 characters |
| OK | 314 | the renderer's input is checked: anything malformed means nothing playing |

## tests/dna-loading.test.mjs

[Testquelle](../tests/dna-loading.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 6 | DNA playback: request at position zero and prepare the next queued song before it starts |
| OK | 11 | DNA playback: rapid skipping drops obsolete prefetch jobs and prioritizes the current song |
| OK | 16 | DNA playback: ordinary position and volume ticks do not repeat expensive library comparisons |
| OK | 21 | DNA playback: completing the passage index refreshes current and upcoming songs immediately |
| OK | 26 | DNA playback: unmount removes subscriptions and cannot start another analysis |
| OK | 30 | DNA requests: identical concurrent requests share one worker and cache result |
| OK | 34 | DNA requests: a scan ending during a comparison cannot leave its old negative result cached |
| OK | 39 | DNA requests: one rejected comparison releases the queue and the song can be retried |
| OK | 43 | DNA requests: unsupported identifiers never start a worker |
| OK | 46 | DNA requests: manual requests are not discarded when playback skips past an automatic prefetch |
| OK | 51 | DNA automatic index: paused sources do not scan and no work continues after cleanup |
| OK | 54 | DNA automatic index: pausing while status is loading prevents a late scan |
| OK | 58 | DNA automatic index: a busy source waits, then scans once and announces completion |
| OK | 63 | shared automatic index: complete old DNA still schedules missing full sound facts |
| OK | 68 | shared automatic index: a global pause blocks DNA work and resuming schedules it again |
| OK | 73 | DNA playback: restored queue metadata is usable before the library has hydrated |
| OK | 78 | DNA playback: changed album metadata reclassifies cached results without comparing audio again |

## tests/dna-preview-lifecycle.test.mjs

[Testquelle](../tests/dna-preview-lifecycle.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 5 | DNA A/B: initial volume, all slider steps, mute and cleanup use the real Compare component |
| OK | 21 | DNA A/B: changing sides preserves loop phase and uses the selected song's leveling |
| OK | 33 | DNA A/B: a late source response never replaces the more recent choice |
| OK | 42 | DNA A/B: closing during source lookup cancels playback and leaves no state updates |
| OK | 49 | DNA A/B: failed lookup, rejected play and media errors release every listener |
| OK | 62 | DNA A/B: passage changes stop the old loop and natural end resumes the original player |
| OK | 73 | DNA A/B: starting the main player stops a preview instead of mixing both |
| OK | 81 | DNA A/B: selecting another main song cancels a preview and never resumes the former song |
| OK | 89 | DNA A/B: a newer main-player choice also cancels a pending source lookup |
| OK | 98 | DNA A/B: the selected audio output is applied before playback and follows device changes |
| OK | 108 | DNA A/B: rapid output changes settle on the latest device before the first sound |
| OK | 118 | DNA A/B: unavailable output retries then falls back; stopping while routing prevents a late play |

## tests/dna-share.test.mjs

[Testquelle](../tests/dna-share.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 22 | a song's relatives travel short, named by sound keys; one without a key or a passage stays home |
| OK | 43 | a document is read with care: what doesn't fit is left out |
| OK | 73 | two copies become one: per song the later finding, the same on every device |
| OK | 87 | the document keeps the songs found last |
| OK | 97 | the phone finds the songs a document names: by the server song's id, else by artist, title and length |
| OK | 125 | the dna document is one of the library's, merged like the others, and not one a service must have |

## tests/download-reconcile.test.mjs

[Testquelle](../tests/download-reconcile.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 6 | stale queued/downloading rows absent from the live queue are failed |
| OK | 17 | rows still present in the live snapshot are left alone |
| OK | 25 | done/failed rows are never touched, and junk entries are ignored |
| OK | 35 | an absent or malformed registry yields nothing |

## tests/echo-mix.test.mjs

[Testquelle](../tests/echo-mix.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 61 | at its change the mix goes over into the song it planned for, at that song's passage |
| OK | 72 | paused at the change, or moved there while paused, the mix waits for the music to go on |
| OK | 92 | a song put in as next meanwhile isn't started at the other one's passage: the mix lets go |

## tests/explore-rows.test.mjs

[Testquelle](../tests/explore-rows.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 17 | a playlist's row counts its songs' plays and length |
| OK | 24 | the playlists sort by name, size, length, plays and when they were made |

## tests/favorite-sync.test.mjs

[Testquelle](../tests/favorite-sync.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 8 | the first sync only adds, both ways |
| OK | 15 | a like taken back here is taken back there, and the other way round |
| OK | 23 | a favorite the library doesn't list yet is never taken back for that |
| OK | 29 | a server call that failed is tried again next round |
| OK | 42 | gone on both sides is simply forgotten |
| OK | 48 | a play counts after half the song, at least 30 s and at most 4 minutes |

## tests/file-title.test.mjs

[Testquelle](../tests/file-title.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 17 | a leading track number leaves the title and becomes the song's number |
| OK | 24 | after the number, "Artist - Title" names both |
| OK | 30 | a number that is part of the title stays |

## tests/firewall.test.mjs

[Testquelle](../tests/firewall.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 19 | the rule: incoming, for this program only, from the same network only |
| OK | 29 | the script asks Windows for the OK and says how it went |
| OK | 37 | a quote in a path stays inside its string |

## tests/flow-order.test.mjs

[Testquelle](../tests/flow-order.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 15 | each next song is close on the wheel and in tempo |
| OK | 31 | a mix's energy climbs to a peak about two thirds in and eases off |
| OK | 41 | an artist doesn't come twice in a row while another can come between |
| OK | 54 | unmeasured songs come behind, apart by artist; a first song asked for comes first all the same |

## tests/gapless.test.mjs

[Testquelle](../tests/gapless.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 11 | gapless: the next song starts right as this one ends — no silence between, no restart |
| OK | 30 | gapless off: the next song only starts once this one has ended |
| OK | 41 | gapless sits out where songs don't run on: skip silence, the last song |

## tests/genius-extract.test.mjs

[Testquelle](../tests/genius-extract.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 18 | the lines of every part, one under the other |
| OK | 26 | links and marks around a line stay out of the text, entities read as what they are |
| OK | 31 | what isn't lyrics inside a part goes |
| OK | 46 | a paragraph starts on a new line |
| OK | 51 | Genius's own words at the edges go, odd spaces become plain ones |
| OK | 56 | the older form of the page |
| OK | 60 | no lyrics on the page: nothing, also with an empty part |

## tests/genre-graph-neighbours.test.mjs

[Testquelle](../tests/genre-graph-neighbours.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 18 | under a genre: the library's genres below it in the graph, as the library spells them |
| OK | 28 | close to a genre: related ones either way round and its family, closest first, only what the library has |
| OK | 38 | a genre the graph doesn't know has no neighbours |

## tests/genre-profile.test.mjs

[Testquelle](../tests/genre-profile.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 11 | all editorial nodes, parents, related links and normalized aliases resolve unambiguously |
| OK | 30 | separate track evidence, album context, graph neighbors and unmapped raw tags |
| OK | 41 | album consensus applies only to a consistent album and never crosses compilation artists or track IDs |
| OK | 51 | Replay shares time only between credible labels and suppresses poor coverage |
| OK | 60 | acoustic suggestions need agreement from independently tagged artists and abstain on disagreement |

## tests/genres.test.mjs

[Testquelle](../tests/genres.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 14 | a tag splits into its genres, but a name with a slash in it stays whole |
| OK | 23 | spellings that mean the same are one genre |
| OK | 35 | every genre belongs to one family |
| OK | 54 | the library's genres: spellings folded under the one most songs carry, a song without one takes its album's |

## tests/group-sync.test.mjs

[Testquelle](../tests/group-sync.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 39 | reports in whole seconds still tell the place to some hundredths: the moment they turn over, looked for closely |
| OK | 47 | exact reports need one look |
| OK | 60 | one not playing, or standing still, gives no place |
| OK | 67 | a late device is moved on, and comes out close |
| OK | 79 | what a seek costs a device is learned: the next one needs one try |
| OK | 93 | close enough is left alone: a seek leaves a gap on the device |
| OK | 100 | this phone is put right to a tenth, without whole-second steps |
| OK | 108 | the first device woke up late: the others aren't thrown back, it catches up with them |
| OK | 117 | how much later each starts is remembered for the next song: the slowest gets it first |
| OK | 136 | what each waited is taken out again when learning |
| OK | 146 | one waking up says nothing about the next song |
| OK | 154 | one set by hand to play ahead ends up that far ahead: it sounds that much later than it says |
| OK | 164 | set to play behind: below zero works the other way |
| OK | 173 | once one is set by hand, the group is held closer: 0.2 s off is moved too |
| OK | 183 | set back to zero by hand: that look is still a close one, so nothing of the old setting stays |
| OK | 192 | the first one set to play ahead: the others go by what's heard from it, and it isn't moved |
| OK | 202 | this phone set to play ahead, for a Bluetooth speaker on it: put right to the millisecond |
| OK | 212 | not at the very end of a song |
| OK | 219 | somebody doing something else in between: it stops at once |
| OK | 226 | one that isn't playing is left out of it |
| OK | 233 | a device that can't seek doesn't stop the others |

## tests/ha-activity.test.mjs

[Testquelle](../tests/ha-activity.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 30 | Home Assistant's version and areas reach the owner and admins, not other people |
| OK | 54 | starts from Home Assistant are listed with how they came; the apps' own starts aren't |
| OK | 109 | the recent list shows the ten newest, and unlinking forgets it |
| OK | 128 | another person linking Home Assistant starts with an empty list |
| OK | 138 | a part of the day finds the mix of the moment; a mix's own name comes first |

## tests/ha-adversarial.test.mjs

[Testquelle](../tests/ha-adversarial.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 6 | HA network gate rejects malformed private-looking IP addresses |
| OK | 9 | HA network gate checks standardized Forwarded addresses too |
| OK | 12 | HA seeking forward does not immediately earn a play |
| OK | 17 | HA short actual listening time is published in measured Replay without a full play |
| OK | 23 | HA buffering does not earn a play just because wall-clock position advances |
| OK | 27 | HA replacing the owner revokes the previous owners stream tickets |
| OK | 33 | HA unlinking during library lookup cannot resurrect rooms or publish a stale play |
| OK | 41 | HA reconnect performs the intended catalog warm-up |
| OK | 46 | HA unlink closes an old authenticated long poll before it can receive a new owners commands |
| OK | 53 | HA paused time stays unchanged and resume adds only new actual listening |
| OK | 60 | HA starts earning heard time only when a speaker really starts |
| OK | 65 | HA reconnection does not count the disconnected gap as heard time |
| OK | 71 | HA late end report cannot count beyond the remaining song length |
| OK | 76 | HA stopping a short clip near its start does not skip to the next song |
| OK | 81 | HA buffering freezes the displayed position as well as Replay time |
| OK | 86 | HA unlink revokes a search that was already awaiting Jellyfin |
| OK | 90 | HA voice request cannot cross into a replacement owners session during lookup |

## tests/ha-bridge.test.mjs

[Testquelle](../tests/ha-bridge.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 153 | addresses: only the home network counts |
| OK | 166 | the service says it has Home Assistant, a computer's own service doesn't |
| OK | 182 | linking: an administrator's code, once, from the home network |
| OK | 214 | speakers: said by the integration, played on only once given to Songsta |
| OK | 253 | a list from an app plays in the room, from the song asked for |
| OK | 299 | the speaker finishes a song: on to the next, and a play counts once it played long enough |
| OK | 328 | steered from an app: pause, volume, seek, and the music going elsewhere |
| OK | 371 | by name, for automations and voices: a mix, a search, and one stream |
| OK | 419 | handed over from a computer: the room goes on from where it stood |
| OK | 456 | after a restart: still linked, the integration's key still good |
| OK | 475 | unlinking: the key stops working and the rooms go |

## tests/ha-desktop-session.test.mjs

[Testquelle](../tests/ha-desktop-session.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 15 | HA pairing cannot send a previous key after a server change |
| OK | 15 | HA pairing cannot send a previous key after a user change |
| OK | 15 | HA pairing cannot send a previous key after a service change |
| OK | 22 | HA unlink cannot remove another servers Jellyfin key after a delayed response |
| OK | 26 | HA pairing returns only its code and expiry, never a service secret |
| OK | 29 | HA configuration IPC rejects arbitrary bridge-control and secret-management routes |

## tests/ha-locales.test.mjs

[Testquelle](../tests/ha-locales.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 6 | HA English/German dictionaries cover their integration schema without empty values or broken placeholders |

## tests/ha-mix-share.test.mjs

[Testquelle](../tests/ha-mix-share.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 17 | HA mix sharing clears the service document when the local mixes become empty |
| OK | 18 | HA mix sharing republishes corrected track metadata for the same song ids |
| OK | 19 | HA mix sharing retries failed publication without another library edit |
| OK | 20 | HA mix sharing deduplication is scoped to the destination and current device login |
| OK | 21 | HA mix sharing skips ordinary services and does not send duplicate unchanged documents |
| OK | 22 | HA mix sharing drops an old offer after the login changes before its timer fires |

## tests/ha-package.test.mjs

[Testquelle](../tests/ha-package.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 11 | HA container includes the complete import graph and can initialize the service |
| OK | 11 | HA release archive includes the complete import graph and can initialize the service |

## tests/ha-replay.test.mjs

[Testquelle](../tests/ha-replay.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 15 | HA measured Replay matches client hour/day/month buckets: hour |
| OK | 15 | HA measured Replay matches client hour/day/month buckets: month |
| OK | 15 | HA measured Replay matches client hour/day/month buckets: fractional |
| OK | 18 | HA Replay serializes 100 concurrent room contributions without losing another device |
| OK | 21 | HA Replay retries a competing device update using its new revision |
| OK | 24 | HA Replay recovers after a failed publication without poisoning later work |
| OK | 27 | HA Replay migrates legacy journal estimates once and preserves measured time on later credit |
| OK | 30 | HA Replay repeated play publication uses the durable deduplicated journal |
| OK | 33 | HA Replay removal rejects delayed spans and fresh epoch does not resurrect legacy estimates |
| OK | 36 | HA Replay safely stores unusual music tags without changing object prototypes |
| OK | 39 | HA Replay replaces missing artwork when a later report has a cover |
| OK | 42 | HA Replay rejects invalid spans before writing anything |
| OK | 45 | HA Replay normalizes malformed saved counters and keeps unrelated devices intact |

## tests/ha-room-retirement.test.mjs

[Testquelle](../tests/ha-room-retirement.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 4 | HA keeps the final heard interval on disable |
| OK | 4 | HA keeps the final heard interval on inventory removal |
| OK | 4 | HA keeps the final heard interval on unlink |
| OK | 4 | HA keeps the final heard interval on new owner |
| OK | 4 | HA keeps the final heard interval on same owner re-pair |
| OK | 14 | HA unlink does not wait behind a catalog lookup for an existing room |

## tests/home-link.test.mjs

[Testquelle](../tests/home-link.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 69 | a phone finds this computer by its name and id, and learns whether it may pair now |
| OK | 75 | without the code shown here, nobody pairs; five wrong codes close the pairing |
| OK | 86 | the right code pairs once and hands out a token that gets the phone into the sync service |
| OK | 110 | a token nobody paired gets nothing, and a phone taken off is out |
| OK | 120 | pairing the same phone again replaces it: the old token stops working |
| OK | 133 | a pairing that doesn't name the device or comes too big is turned away |
| OK | 142 | only the home network and this computer itself are let in |
| OK | 147 | a paired phone fetches this computer's songs with its files key, and nothing else does |

## tests/home-sync-paths.test.mjs

[Testquelle](../tests/home-sync-paths.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 64 | every request the engine makes gets through |
| OK | 77 | taking this computer's plays off the service, on asking: that one DELETE gets through |
| OK | 82 | and nothing else |

## tests/home-sync.test.mjs

[Testquelle](../tests/home-sync.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 246 | the phone took the music: this computer stops, shows it, and says so right away |
| OK | 259 | the note the phone just wrote isn't overwritten by this computer's pause |
| OK | 275 | the same song as another copy stays the same song: the list here isn't thrown away |
| OK | 294 | the same song in another list: the list comes along |
| OK | 306 | a yield that comes while already following doesn't stop the very music it's about |
| OK | 315 | while following, what was meant for this computer before the music moved on is dropped; asked to play here, it does |
| OK | 336 | handed back with shuffle and repeat on: it goes on the same way, and shuffle off finds the list's own order |
| OK | 350 | this computer's note says how it goes on, with the list's own order along |
| OK | 358 | sent a song this computer doesn't have: the next one it does, from its start, and it says so; none at all, nothing starts |
| OK | 381 | sent a song only the phone has, with where the phone hands it out: it stays and plays from the phone |
| OK | 396 | told to go to a song by the phone's copy of it: the song, in this computer's own list |
| OK | 408 | a skip here while following says which song it means, in words the other device understands |
| OK | 426 | repeat-one ending with a skip is up to the device that plays: this computer shows what it says |
| OK | 436 | the phone's reports: a small difference is no move, a real one is, and the words on screen go by this clock |
| OK | 452 | a clock behind the other device's doesn't make what happens here old |
| OK | 464 | the music taken here from the phone: pause and step aside for it, the place stays, and the music starts once |
| OK | 478 | waiting for a speaker: taken from the phone without playing here |
| OK | 488 | started here with the service away: the others hear of it when it's back |
| OK | 512 | a list started here past its 800th song: the phone gets the stretch around it and starts at that very song |
| OK | 524 | cleared here while the phone plays a longer queue than this computer knows: all of it goes there |
| OK | 539 | a volume meant for the phone and not sent yet doesn't reach the kitchen once the music moved there |
| OK | 566 | an edit anchored to a song taken out here meanwhile keeps what came after it |
| OK | 579 | following a phone that takes edits by entry: an edit made here goes out as edits of its entries |
| OK | 595 | an edit by entry from the phone lands where its entries stand here, also after an edit here meanwhile |
| OK | 610 | desktop sends the selected entry ID for adjacent copies |
| OK | 622 | starting a playlist again invalidates an old clear even with identical tracks |
| OK | 641 | on to the next song from a named entry: the phone's word coming twice moves this computer on once |
| OK | 652 | a list the phone starts here with its order kept is a new list, though it shares songs with the last one |

## tests/hook-order.test.mjs

[Testquelle](../tests/hook-order.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 133 | the check itself sees a hook behind && and one after an early return |
| OK | 152 | no component or hook in either app breaks the rule of hooks |

## tests/i18n.test.mjs

[Testquelle](../tests/i18n.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 42 | in English the text is its own key, with what's put into it |
| OK | 48 | in German the same, and what it doesn't have shows in English |
| OK | 57 | a value that isn't there leaves its place visible; a zero is a value |
| OK | 62 | a system's locale means a language we have, or English |
| OK | 74 | dates in a sentence speak the interface's language, in the system's region when it speaks it too |
| OK | 94 | a translation only uses placeholders its English text has |
| OK | 102 | all nine language packs cover the imported key inventory, add only texts German has, without blanks or duplicate keys |
| OK | 124 | every language choice persists, auto removes it, and unknown stored values stay automatic |
| OK | 147 | Brazilian and Simplified Chinese date formats follow only compatible system locales |
| OK | 170 | counts use full locale forms, including Russian, Chinese and Japanese |
| OK | 193 | Replay and count status catalogs have whole messages and matching placeholders in all languages |
| OK | 221 | every text of the screens has its German, apart from names that stay as they are |

## tests/integrations.test.mjs

[Testquelle](../tests/integrations.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 64 | adapter slots are explicit, discoverable and disabled in desktop-owned services |
| OK | 78 | independent adapters and legacy HA keep keys, rooms and stream tickets isolated |
| OK | 91 | read/control clients are scoped, hashed, persistent and individually revocable |
| OK | 107 | queue controls and volume are exposed through integration credentials |
| OK | 122 | stable list ids survive renaming and unknown ids do not fall back to a search |
| OK | 132 | command retries are deduplicated and transport results distinguish acceptance from execution |
| OK | 145 | status events wake on changes and revoke an already waiting reader |
| OK | 158 | generic player ids cannot access inherited properties and survive restart |
| OK | 165 | unlink revokes clients and tickets without affecting another adapter |
| OK | 176 | Replay contributions stay separate per adapter and retain HA totals |
| OK | 187 | controller reads cannot keep an absent output adapter connected |
| OK | 200 | revoking a controller during library resolution cannot start a stale command |

## tests/ipc-fuzz.test.mjs

[Testquelle](../tests/ipc-fuzz.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 140 | every IPC handler survives the hostile-input matrix without non-Error throws |

## tests/ipc-security.test.mjs

[Testquelle](../tests/ipc-security.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 69 | reserved/noncanonical persistence names are rejected before storage on both channels |
| OK | 83 | negative control detects the original missing persistence gate |
| OK | 89 | library:addFolders cannot mint filesystem approvals from renderer input |

## tests/kept-lists.test.mjs

[Testquelle](../tests/kept-lists.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 17 | the songs still to fetch: each once, however many lists it's on |
| OK | 25 | a list counts as whole only with something on it and all of it there |
| OK | 37 | a playlist and an album can't be taken for each other |
| OK | 102 | computer: a song added to a kept playlist later comes by itself |
| OK | 115 | computer: what's on its way isn't asked for twice, what failed is |
| OK | 124 | computer: a copy on this computer counts, also one of the same song from elsewhere |
| OK | 134 | computer: nothing happens before the library has been read, or for lists that aren't kept |
| OK | 145 | computer: an album stays whole too, and a list that's gone is no problem |
| OK | 154 | computer: pressed once it's kept and fetched, pressed again it's no longer kept and the files stay |
| OK | 165 | computer: it looks at the start and on Refresh, not only every quarter of an hour |
| OK | 206 | computer at start: a copy deleted from the disk comes back, one still there stays as it is |
| OK | 215 | computer at start: a download that broke off or failed goes again, unless the server doesn't have the song any more |
| OK | 222 | computer at start: taken off by hand stays off, also on a list kept whole |
| OK | 232 | computer at start: one note for all of it, the lists kept whole included, each song once |
| OK | 305 | phone: a song added to a kept playlist later comes by itself |
| OK | 315 | phone: taken off by hand, it stays off, until somebody asks for it again |
| OK | 327 | phone: an album's downloads taken off leave the songs a kept playlist has, and nothing comes back |
| OK | 349 | phone: a playlist's downloads taken off leave what a kept album has, and stop what's still coming |
| OK | 365 | phone: what a list brings by itself doesn't count as somebody changing their mind |
| OK | 371 | phone: failed songs get another go, the ones on their way are left alone, folders count as there |
| OK | 386 | phone: albums and liked songs stay whole as well, and a list that's gone is no problem |
| OK | 396 | phone: a list no longer kept brings nothing |
| OK | 403 | phone: nothing before what it remembers has been read |
| OK | 410 | phone: it looks at the start, when the app comes back and after a pull-down, not only every quarter of an hour |
| OK | 443 | phone at opening: a song that gave up gets new tries, unless the server doesn't have it any more |
| OK | 453 | phone at opening: a file cleared from outside comes back, unless it was taken off by hand or the server lost it |
| OK | 466 | phone at opening: nothing before what it remembers and the library have been read |
| OK | 474 | phone at opening: one note for all of it; not again when back soon, again after a while away |

## tests/library-check.test.mjs

[Testquelle](../tests/library-check.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 20 | case, accents, a leading 'The', '&' and punctuation don't make another artist |
| OK | 28 | an artist under two spellings is found, the most used one suggested |
| OK | 36 | equally used, the spelling with accents is suggested |
| OK | 41 | album parts by the same artist belong together, into the part with the most songs |
| OK | 52 | a song on this computer twice: the first file plays, the others are spare; a server copy doesn't count |
| OK | 64 | albums without a cover, a year or a genre |
| OK | 71 | a spelling changes only the names it is about, in artist and album artist |

## tests/library-groups.test.mjs

[Testquelle](../tests/library-groups.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 15 | two things make a group; each is only ever in one |
| OK | 24 | put in a group: at the end, or next to one of its items; out of the group it was in |
| OK | 37 | a group's own order: moved inside it by putting it in again |
| OK | 45 | one place up or down, past what's shown only |
| OK | 55 | taken out, renamed, dissolved |
| OK | 64 | a new group's name nobody has yet |
| OK | 71 | arranged: a group stands where its first member would, its members in the group's own order |
| OK | 85 | arranged under a filter: only the members the list shows |
| OK | 91 | read with care: broken entries left out, an item in one group only, the albums-only test builds come along |
| OK | 117 | Explore's Playlists tab keeps its groups when an app from before it sends none (2026-12-05) |

## tests/library-merge.test.mjs

[Testquelle](../tests/library-merge.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 42 | a local file and its Jellyfin copy become one song that plays the better file first |
| OK | 50 | case, accents, punctuation and feat. credits don't split a song |
| OK | 58 | lengths more than a few seconds apart are different recordings |
| OK | 62 | the same title on different albums stays two songs (studio vs live) |
| OK | 66 | two tracks of one album with the same title are not duplicates |
| OK | 72 | without an album on one side, only a matching length ties two copies |
| OK | 77 | quality precedes location, with local copies available as fallbacks |
| OK | 84 | the merged song keeps its first version's album identity and fills other gaps |
| OK | 90 | songs without duplicates pass through untouched, in order |
| OK | 104 | a queue holds one copy of each song — a song is never played twice in a row |
| OK | 110 | the clicked copy is the one that stays |
| OK | 117 | collapsing a saved queue keeps the playing entry and its place |
| OK | 124 | the same copy queued twice is a deliberate repeat and stays |
| OK | 134 | release type tags decide first |
| OK | 141 | titles mark EPs and singles |
| OK | 149 | size rule: up to 3 short songs is a single, up to 6 an EP, more an album |
| OK | 156 | half an album stays an album when its track numbers or total say so |
| OK | 162 | various artists releases are compilations |
| OK | 166 | the release year is the original year where tagged |
| OK | 174 | 24-bit / 96 kHz FLAC is hi-res lossless |
| OK | 181 | CD-quality FLAC is lossless but not hi-res |
| OK | 187 | an MP3 is lossy and shows its bit rate |
| OK | 194 | a local ALAC file is converted to FLAC without loss |
| OK | 201 | local DSD plays as 24-bit / 176.4 kHz PCM |
| OK | 208 | Jellyfin FLAC plays as the original file |
| OK | 215 | Jellyfin ALAC is transcoded to FLAC and stays lossless; WMA arrives as 320 kbps MP3 |
| OK | 225 | Navidrome transcodes AIFF to 320 kbps MP3 |
| OK | 230 | sample rates read like the stores write them |
| OK | 238 | Jellyfin sends the original file for everything the player decodes |
| OK | 245 | Jellyfin transcodes the rest: lossless to FLAC, lossy to MP3 |
| OK | 254 | a credit line splits into linkable artists, keeping band names whole |
| OK | 264 | comma-separated artists are separate artists, never one long one |
| OK | 275 | artists whose name holds a comma stay whole |
| OK | 281 | an album artist line credits each of its artists |

## tests/library-mixes.test.mjs

[Testquelle](../tests/library-mixes.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 19 | On Repeat stays your most played first, even when the other mixes flow by sound |
| OK | 29 | a genre's mix holds its genre page's songs: the albums' genres where they're known |
| OK | 40 | decades group their songs |
| OK | 46 | a genre with too few songs for a whole mix widens through the genre graph, its own songs first (2026-11-28) |

## tests/library-order.test.mjs

[Testquelle](../tests/library-order.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 21 | pinned rows lead as placed, the not yet placed after them; the rest by when they last played |
| OK | 31 | a pinned row dragged onto another lands above it, or below |
| OK | 60 | a queue plays the album it covers at least half of; one song of it plays none |
| OK | 69 | a queue plays the playlist or Liked Songs it covers best; a mix of elsewhere plays none |
| OK | 86 | where the shelves know artists, an artist's songs from two albums play the artist; an album or a playlist still comes first |

## tests/library-sync.test.mjs

[Testquelle](../tests/library-sync.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 50 | the later change wins, whichever side it's on |
| OK | 59 | the first time two devices meet, both sides' pins and groups stay, the computer's first |
| OK | 85 | played times only grow, and only the latest are kept |
| OK | 94 | album edits merge entry by entry, and what was taken away doesn't come back |
| OK | 118 | two devices merging two albums into each other: the older merge goes, the same on both |
| OK | 128 | what isn't one of these documents is left out when read |
| OK | 140 | equal documents compare equal whatever order their keys came in |
| OK | 145 | a device's own pins keep their order and places; another device's stay where they stood |
| OK | 153 | moments for what changed, and a clock that goes on from the latest seen |
| OK | 271 | pins and album names go from one device to the other and back, and edits made apart both stay |
| OK | 302 | unchanged on both sides, a device that starts again fetches nothing of these |
| OK | 317 | a service from before these documents: everything stays on the device, the rest syncs on |
| OK | 331 | an older app's look at the changes isn't disturbed by the new documents |

## tests/linux-package.test.mjs

[Testquelle](../tests/linux-package.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 30 | the Linux build makes an AppImage and a .deb for x64 |
| OK | 37 | the .deb has a maintainer with an address (fpm refuses one without) |
| OK | 41 | the desktop name is the installed .desktop file, so docks match the window to it |
| OK | 47 | the .deb scripts use only names electron-builder fills in |
| OK | 51 | the .deb scripts are plain LF text (bash chokes on CR) |
| OK | 59 | the AppArmor profile is made for the installed binary and removed only on removal |
| OK | 68 | the filled-in .deb scripts parse in bash |
| OK | 107 | without a keyring on Linux a secret is kept as plain, not under Chromium's fixed key |

## tests/list-hover.test.mjs

[Testquelle](../tests/list-hover.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 16 | a row that swaps its number and play button on hover keeps that spot's size |
| OK | 27 | that spot has a size of its own and is never the scroll anchor |

## tests/listen-sync.test.mjs

[Testquelle](../tests/listen-sync.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 28 | a listen travels safely: odd ones out, only a web picture along |
| OK | 39 | a page from the service is read safely |
| OK | 85 | the service keeps every device's plays in order, each once, and hands them out from any point |
| OK | 114 | one device's plays can be taken out; the rest keep their order and get their places again |
| OK | 200 | measured Replay totals travel independently of song lengths and update without a new play |
| OK | 223 | the computer's plays reach the phone and the phone's the computer; more than one page goes too |
| OK | 244 | a service that started over is read from the start, and gets this device's plays again |
| OK | 269 | a shared history that goes wrong never holds up the rest of the sync |
| OK | 302 | a service from before the shared history: each device counts its own, and it's said once |
| OK | 337 | the history has a generation: the same through new plays and a restart, a new one when plays are taken out or the history isn't what the service wrote |
| OK | 373 | a play taken out and others in while a device was away: it reads the history again and has the new ones, though the length stayed the same |

## tests/listening-history-sync.test.mjs

[Testquelle](../tests/listening-history-sync.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 43 | listening lands in the listening-history store, not loose stats files |
| OK | 56 | Replay survives a reload |
| OK | 72 | importAll (backup import) replaces every bucket |
| OK | 84 | legacy monthly stats files are recovered into the store once, then consumed |
| OK | 106 | live months win over an older legacy snapshot |
| OK | 127 | a nested legacy snapshot from an older userData layout is recovered too |
| OK | 139 | listening records cover art for albums |
| OK | 160 | another device's plays count in Replay: a play each, the song's length as the time |

## tests/listens-durable.test.mjs

[Testquelle](../tests/listens-durable.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 44 | other devices' plays that couldn't be written fail the call and are new again next time |
| OK | 61 | this computer's own plays wait for the next flush when a write fails |
| OK | 79 | a line cut short doesn't swallow the next play, and lines written twice count once |
| OK | 105 | the same play from another device arriving twice at once is new once and written once |

## tests/listens.test.mjs

[Testquelle](../tests/listens.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 36 | listens read back newest first, a page at a time |
| OK | 58 | the spreadsheet: oldest first, quoted where needed, no formula ever runs |
| OK | 74 | clearing forgets every listen, written or waiting |
| OK | 88 | a listen is written once, when it counts as a play, stamped with its start |
| OK | 125 | the shared history: another device's plays come in once, with their device; only this computer's go out |
| OK | 151 | this computer's plays go out in the order they counted, whatever their clock said |
| OK | 168 | played together: neighbours in the same session count, the nearer the more; another session doesn't |
| OK | 193 | played together: another device playing at the same time wasn't the same session |
| OK | 243 | the journal is read from disk once a start: Replay's pages and the shared history's rounds go by what's kept, new plays included |
| OK | 259 | a journal left ending in the middle of a line: the first play after it isn't glued to the broken one |

## tests/local-library-concurrency.test.mjs

[Testquelle](../tests/local-library-concurrency.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 72 | drive roots normalize to C:\ — never a drive-relative C: |
| OK | 83 | a rename that lands during a scan is not clobbered by the scan save |
| OK | 99 | a remove that lands during a scan is not resurrected by the scan save |
| OK | 114 | the parsed store is cached across reads and invalidated by reset |
| OK | 135 | mutating saves commit in call order — the last mutation wins |

## tests/local-paths.test.mjs

[Testquelle](../tests/local-paths.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 9 | a child folder is under its root at any depth |
| OK | 15 | the root itself counts as under (a folder entry covers its own path) |
| OK | 20 | siblings and unrelated drives are not under |
| OK | 26 | prefix sharing must not pass without a separator |
| OK | 31 | matching is case-insensitive on Windows and macOS (same as track-id hashing) |
| OK | 36 | on Linux case tells folders apart |
| OK | 42 | posix separators work everywhere |
| OK | 49 | mixed separators (forward-slash root stored by an old version) |
| OK | 53 | on Linux a backslash is part of a name, not a separator |
| OK | 58 | empty inputs are never under anything |
| OK | 68 | samePath ignores the slash style and a trailing slash, and case where it doesn't count |
| OK | 74 | off Linux the folded form is exactly the lower-cased path, so no track id changes |
| OK | 82 | the exported helpers follow the system they run on |

## tests/lrc.test.mjs

[Testquelle](../tests/lrc.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 8 | a line with several stamps comes back at each of them |
| OK | 17 | stamps come with two or three digits, one, or none at all |
| OK | 24 | an [offset] header moves the whole file, positive means sooner |
| OK | 30 | the desktop's reader takes the same files |
| OK | 42 | a line in parentheses in the middle of a song is sung |
| OK | 47 | only what nobody sings goes: section marks, and credits before the first sung line |
| OK | 60 | a song that really starts at 0:00 keeps its first line |
| OK | 64 | the lines come in the song's order, gaps included |
| OK | 69 | untimed lyrics stay as they are |
| OK | 74 | lines kept with a further stamp in their text get it back |

## tests/lyrics-edition.test.mjs

[Testquelle](../tests/lyrics-edition.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 9 | the words that name another rendition are found |
| OK | 17 | as whole words only, and a plain title names none |
| OK | 24 | no control characters in the lyrics source |

## tests/lyrics-index.test.mjs

[Testquelle](../tests/lyrics-index.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 38 | case, accents, apostrophes and punctuation don't count |
| OK | 44 | lines keep their times; gaps and blank lines are dropped |
| OK | 53 | matches rank a line start first, then a word start, then the rest |
| OK | 67 | noted lyrics are found, with the time of their line, and survive a restart |
| OK | 84 | the index lives beside the lyrics cache, not among the data that backups carry |

## tests/lyrics-placeholder.test.mjs

[Testquelle](../tests/lyrics-placeholder.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 5 | an instrumental's "no lyrics" line counts as no lyrics, in every spelling the providers use |
| OK | 21 | real lyrics are never taken for the placeholder |
| OK | 34 | lyrics a file or a server carries are skipped when they only say there are none |
| OK | 41 | what older versions cached for an instrumental is recognised |

## tests/m3u.test.mjs

[Testquelle](../tests/m3u.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 6 | an extended M3U: names, lengths, paths; directives and comments skipped |
| OK | 25 | file names stand in for a missing #EXTINF |
| OK | 30 | export writes files as paths and server songs as notes only ByTune reads back |
| OK | 46 | import finds songs by id, path, artist + title, and a title only one song has |

## tests/mac-menu.test.mjs

[Testquelle](../tests/mac-menu.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 33 | menu has the six macOS menus in order |
| OK | 41 | every application item is wired — no dead menu items |
| OK | 58 | transport items never take accelerators (typing must stay safe) |
| OK | 81 | play label mirrors playing state; settings and find are reachable |
| OK | 96 | shuffle checkbox and repeat radios reflect pushed state |
| OK | 112 | clicking a repeat radio sets exactly the mode it shows; selected mode is a no-op |
| OK | 130 | file menu items route to the native backup flows; window menu raises the main window |
| OK | 147 | developer items exist only in dev builds |
| OK | 155 | standard edit roles are present (mac text editing must work) |

## tests/media-key-tap.test.mjs

[Testquelle](../tests/media-key-tap.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 39 | single press applies the pressed command once, after the window |
| OK | 47 | single press of play applies play |
| OK | 55 | double press cancels the pending single and advances exactly once |
| OK | 66 | double press works across play/pause kinds (state-conditional events) |
| OK | 79 | two presses outside the window are two independent play/pause actions |
| OK | 89 | triple press advances exactly once — no double skip |
| OK | 99 | held button collapses into one action — repeats cannot machine-gun |
| OK | 107 | state resets after a multi: the next press is a fresh single |
| OK | 118 | cancelPending drops a pending single press entirely |
| OK | 127 | cancelPending is safe when nothing is pending, and does not poison the next press |
| OK | 136 | a cancelled press does not swallow the next press |
| OK | 146 | recognition window is the Windows double-click default (500ms) |

## tests/mix-variety.test.mjs

[Testquelle](../tests/mix-variety.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 37 | a mix takes at most four songs of one album and six of one artist |
| OK | 48 | a song more or less in the pool leaves the rest of the day's mix as it was |
| OK | 58 | liked and often played songs come more often, songs heard yesterday and skipped ones less |
| OK | 81 | the spread shuffle shares an artist out over the whole list, and an artist's albums take turns |
| OK | 98 | a genre that is mostly one big album fills up from close genres instead of becoming a wall |
| OK | 116 | every mix keeps albums to their share, and the order that flows spreads them out |
| OK | 131 | the order that flows puts two songs of one album side by side only where nothing else fits |
| OK | 147 | a list that is half one artist has that artist spread over it, not left over for the end |

## tests/moment-mix.test.mjs

[Testquelle](../tests/moment-mix.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 38 | listens near this time of day count, the nearer the more; far ones don't |
| OK | 50 | the same weekday counts most, the same kind of day less, the other kind least |
| OK | 62 | recent habits outweigh old ones; the current session and anything past two years don't count |
| OK | 76 | the mix is named by weekday and part of the day; after midnight it is still the night before |
| OK | 83 | the mix needs eight songs, maps played copies to their songs and drops what's gone |

## tests/net-gate.test.mjs

[Testquelle](../tests/net-gate.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 45 | before the page says anything, the saved settings hold: a switched-off service gets nothing |
| OK | 59 | only my own servers: nothing but your server and the home network |
| OK | 78 | the log: when, which service, which name; no paths, no queries; your own servers only counted |
| OK | 105 | random combinations of every switch: a request goes out exactly when its switch says so, and the log says the same |
| OK | 148 | a server address typed in goes through with only my own servers on while it's set up; saved, it's yours |
| OK | 179 | signed out of the last server: it's no longer one of yours |

## tests/net-services.test.mjs

[Testquelle](../tests/net-services.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 28 | every address the code asks belongs to a service in the list |
| OK | 44 | the names services answer at, pictures and videos included |
| OK | 72 | the home network and this computer |
| OK | 77 | your own servers always go; a switched-off service doesn't; only my own servers stops the rest |
| OK | 97 | every combination of the switches: each set of services off, with and without only my own servers |
| OK | 122 | every name a service answers at is held back by its own switch, and by no other |
| OK | 143 | saved settings are read with care |

## tests/new-version.test.mjs

[Testquelle](../tests/new-version.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 20 | numbers are compared as numbers |
| OK | 30 | what isn't a version never counts as newer |
| OK | 36 | GitHub's answer gives its tag as a version, or none |
| OK | 53 | a newer version is told once; the same one stays quiet after that |
| OK | 63 | the next version is told again |
| OK | 69 | GitHub hears at most once a day |
| OK | 79 | no answer doesn't count as one: the next look asks again, and what was known stays |
| OK | 89 | a clock set back doesn't keep the next question away |
| OK | 95 | a note missed by a closed app still comes, without asking again |
| OK | 102 | after the update there's nothing to say |
| OK | 107 | fetching by itself: only what's newer, only once, and only where it can install |
| OK | 120 | the phone's APK in a release: only a proper one |

## tests/offline-download.test.mjs

[Testquelle](../tests/offline-download.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 34 | a Jellyfin song's original lands in the offline library folder, filed by artist and album |

## tests/other-versions-parity.test.mjs

[Testquelle](../tests/other-versions-parity.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 13 | desktop and phone classify the same input matrix identically through their public entry points |
| OK | 19 | both apps separate remasters, live takes, covers and unrelated songs consistently |
| OK | 29 | both apps respect the duration boundary, copies and unknown durations in named alternatives |
| OK | 33 | both apps label original releases and take descriptions identically |

## tests/other-versions.test.mjs

[Testquelle](../tests/other-versions.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 16 | a song's name leaves out what its title says about the take and who's featured |
| OK | 27 | the same name and artist is the song on another release, unless a title names another take |
| OK | 37 | another artist under the same name is a cover; Song DNA's 'version' makes it the song again whatever it's called |
| OK | 47 | by name alone: the same artist and name, and either a take word or about the same length |
| OK | 60 | the words for each: the release's kind, the take's own words, cover or original by year |

## tests/passage-index-integrity.test.mjs

[Testquelle](../tests/passage-index-integrity.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 31 | passage index: truncated descriptors are unindexed and cannot permanently masquerade as finished |
| OK | 34 | passage index: one damaged fingerprint cannot break recognition of valid recordings |
| OK | 37 | passage index: merged copies of one recording are one recognition candidate |
| OK | 40 | passage index: similar-passage search excludes other copies of its own seed |
| OK | 43 | passage index: damaged descriptors are rebuilt even with an unchanged audio signature |
| OK | 46 | passage index: cancellation preserves committed songs and never writes an unfinished one |
| OK | 49 | passage index: source cleanup cannot erase a different library's analysis |
| OK | 52 | passage index: replacing audio invalidates DNA, similarity and recognition until reanalysis |
| OK | 55 | passage index: an unreadable song does not block the rest and progress stays consistent |

## tests/passage-progress.test.mjs

[Testquelle](../tests/passage-progress.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 11 | analysis progress adopts a scan already running when the page loads |
| OK | 12 | new live progress wins over an older startup reply |
| OK | 13 | a late startup reply cannot resurrect a completed scan |
| OK | 14 | a live scan on another source makes the old startup snapshot obsolete |
| OK | 15 | a disposed observer ignores its delayed startup reply and unsubscribes once |
| OK | 16 | a fresh empty startup snapshot clears an old cached running badge |
| OK | 17 | failed startup lookup does not erase subsequent live progress |
| OK | 18 | an already queued callback cannot update a disposed observer |

## tests/passage-search.test.mjs

[Testquelle](../tests/passage-search.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 42 | arbitrary PCM chunk boundaries preserve descriptors and timestamps |
| OK | 45 | a quieter noisy excerpt identifies its offset, silence and a different recording do not match |
| OK | 54 | locates a passage inside another song, in both modes |
| OK | 63 | persist, reopen, match and invalidate a local file by signature |
| OK | 105 | DNA locates a transposed phrase at second offsets and rejects a static pulse |
| OK | 123 | independent arrangements sharing a sustained bass and chord palette are rejected |
| OK | 137 | DNA says the same both ways: a chord held in one of the two songs asks the longer match of either (Codex, 2026-11-30) |

## tests/peer-songs.test.mjs

[Testquelle](../tests/peer-songs.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 39 | only a phone's file server at home passes as a song's address |
| OK | 59 | the stream proxy gives a phone's song an address of its own and turns anything else away |
| OK | 69 | a song the phone said it hands out plays from there; without such an address it isn't one |

## tests/perf-regressions.test.mjs

[Testquelle](../tests/perf-regressions.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 38 | createProgressBuffer: a 4Hz progress storm applies at most once per tick, latest payload wins |

## tests/persist-coalescing.test.mjs

[Testquelle](../tests/persist-coalescing.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 46 | coalesced storage: a 4Hz burst writes to disk at most once per 2s window, last value wins |
| OK | 65 | coalesced storage: pending writes flush on pagehide and removals are immediate |
| OK | 86 | lazy JSON storage: only states that get written are stringified, the newest one wins |

## tests/persist-ordering.test.mjs

[Testquelle](../tests/persist-ordering.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 13 | reset removes listening signals and artist cache but preserves downloaded audio |
| OK | 40 | same-file writes commit in invocation order and snapshot mutable input |

## tests/phase9-scale.test.mjs

[Testquelle](../tests/phase9-scale.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 54 | library scale: scan + read + trackurl at 100/1000/5000 tracks |

## tests/phone-addresses.test.mjs

[Testquelle](../tests/phone-addresses.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 9 | a cover or a song made at one address works at the other |
| OK | 16 | what comes from somewhere else stays as it is |
| OK | 22 | a picture is the same one at both addresses |
| OK | 27 | at home the direct way, anywhere else the way around |
| OK | 34 | another server at the same address in somebody else's home doesn't count |
| OK | 39 | a login from before the server's id was kept learns it at its own address |

## tests/phone-backup-replay.test.mjs

[Testquelle](../tests/phone-backup-replay.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 16 | phone backup includes measured Replay, both journals and own profile without login files |
| OK | 17 | restored phone keeps its measured total and publishes only newly heard time |
| OK | 18 | phone restore deduplicates its original source while retaining later growth |
| OK | 19 | restored phone never resends historical journal rows, even after switching service |
| OK | 20 | original journal rows returning to a restored phone are shown once |
| OK | 21 | a restored phone retains private time across removed source epochs |
| OK | 22 | phone restore does not mutate the backup's own or private originals |
| OK | 23 | an older phone backup without Replay leaves today's history files alone |
| OK | 24 | malformed phone history is refused before a restore can produce replacement stores |
| OK | 25 | phone Replay refuses to publish a snapshot whose source write failed |
| OK | 26 | phone privacy does not advance its baseline when the commit fails |

## tests/phone-backup.test.mjs

[Testquelle](../tests/phone-backup.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 65 | a backup holds what the phone keeps for itself, and nothing of the install's or the server's |
| OK | 88 | a phone that never wrote a file has nothing of it in its backup |
| OK | 94 | read back as written; other files and the computer's backup are told apart |
| OK | 111 | put back on a phone just set up: everything as it was, the pictures written anew |
| OK | 147 | put back on a phone in use: what's this phone's stays, nothing doubles |
| OK | 185 | an address entered here stays when the backup has none |
| OK | 196 | a phone without local songs gets no library file from a backup |
| OK | 203 | the folders to pick again, the file's name, and what the question says |

## tests/phone-history-hydration.test.mjs

[Testquelle](../tests/phone-history-hydration.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 15 | phone history hydration: concurrent startup loads read and merge the saved history once |
| OK | 19 | phone history hydration: deleting during startup cannot restore old plays from a late file read |
| OK | 23 | phone history hydration: switching services during startup discards the old remote history and cursor |
| OK | 27 | phone history hydration: plays recorded before loading completes are persisted after the saved entries |
| OK | 31 | phone history hydration: a privacy action before load excludes only plays up to that action |

## tests/phone-library-outbox.test.mjs

[Testquelle](../tests/phone-library-outbox.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 61 | a busy server's wait holds for both steps of a refresh and for the timer, also when the timer is told to wait again |
| OK | 82 | liked while a busy server asked to wait: the like isn't sent at once, it goes with what's owed after the wait |

## tests/phone-listens.test.mjs

[Testquelle](../tests/phone-listens.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 41 | the plays go out in the order they counted, whatever the clock said |
| OK | 55 | letting the oldest go moves the place along, also while a batch is on its way |
| OK | 70 | a sync service that started over, or another one, gets every play again |
| OK | 82 | taken off the sync service on asking: those plays never go there again, new ones do |
| OK | 100 | Delete my plays: everything kept on the phone goes; what was read of the shared history isn't read again |
| OK | 109 | plays not kept while that's switched off (Settings → Network & privacy) |
| OK | 122 | read back at the start: the place kept, or from the start where the plays were lost |
| OK | 140 | another version of the shared history: read from its start, this phone's plays go again, what came in stays |
| OK | 160 | plays taken off the service stay off after a change of profile and back; later plays go to each (Codex, 2026-11-30) |

## tests/phone-local-scan.test.mjs

[Testquelle](../tests/phone-local-scan.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 70 | A taken out while it's read and B added meanwhile: only B ends up in the files, and in what's kept |
| OK | 87 | A picked anew while it's read: what was read before goes, and A is read again |

## tests/phone-net-gate.test.mjs

[Testquelle](../tests/phone-net-gate.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 40 | every combination of the phone's switches: each service by its own switch, your servers always |
| OK | 59 | a server address typed in goes through with only my own servers on, for ten minutes |
| OK | 86 | the phone's fetch: held back when switched off, through when on |

## tests/phone-outbox.test.mjs

[Testquelle](../tests/phone-outbox.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 70 | a like made offline goes once the server takes it: a 401 and a 429 keep it, the 429 with the time it named |
| OK | 85 | what's owed outlasts a restart and a sign-in to the same account; another account never gets it |
| OK | 99 | a song the library doesn't know yet waits for it to be read anew; still unknown then, it's dropped and said |
| OK | 109 | a play sent once without an answer in time is asked about before it goes again, so it isn't counted twice |
| OK | 124 | refused for good: dropped and said; liked again while it was on its way: the newer wish stays |
| OK | 140 | an outbox kept before there was one per account goes to the first account it's needed for |
| OK | 148 | a rate-limited lookup of an uncertain play keeps the play for verification |
| OK | 159 | overlapping outbox sends submit a single pending play once |
| OK | 179 | a check of an unsure play that gets no answer keeps it unsure, and it goes only after a clear no |
| OK | 189 | a busy server's wait is kept with the account, also through a restart; the round that gets to ask ends it |

## tests/phone-played.test.mjs

[Testquelle](../tests/phone-played.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 51 | a song from a playlist makes the playlist recent, not its album or its artist |
| OK | 60 | the album's own page counts for the album; songs added after it don't, nor what comes by itself |
| OK | 74 | songs from anywhere else, a search say, count for nothing |
| OK | 81 | with Keep my plays off nothing becomes recent; back on, it counts again |
| OK | 97 | another device's music shown here is that device's to count |
| OK | 105 | past plays aren't turned into guessed played times: a library with songs played before adds nothing |
| OK | 117 | Home counts what's played from since it started counting: times from before don't show, Liked Songs counts, the latest first |

## tests/phone-player-save.test.mjs

[Testquelle](../tests/phone-player-save.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 75 | on to the next song: where it stands is written, the queue isn't written again; an edit writes the queue |
| OK | 94 | at a start: the queue from its own file, with its entries, and where it stood |
| OK | 111 | at a start, a queue kept the old way (in player.json) is read too |

## tests/phone-player.test.mjs

[Testquelle](../tests/phone-player.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 111 | disconnecting sync removes old devices and ends following their frozen playback |
| OK | 120 | disconnecting sync preserves the phone's own queue, position and playback |
| OK | 133 | a later remote play choice stays last when preparing a local file takes time |
| OK | 153 | a pending remote play belongs to the link on which it was requested |
| OK | 180 | first come, first played: a song, a branch, a song, another branch |
| OK | 194 | each branch goes back by itself, and what it took out of the list comes back where it was |
| OK | 208 | the same list again: the branch starts at the other song, and only goes once |
| OK | 218 | taken out, a song stays out, and what's asked for by hand leaves a branch |
| OK | 230 | only what was asked for by hand goes |
| OK | 240 | moving a song across the end of the line takes it out of the line or into it |
| OK | 252 | Playing from: the branch's list while its songs play, then back |
| OK | 269 | Previous before a branch's first song: chosen again, and the list's name is back |
| OK | 278 | from the very song that's playing: the list plays on behind it |
| OK | 301 | Next shows at once, and what the device says before it got there doesn't move it back |
| OK | 320 | a swipe back goes one way only |
| OK | 333 | Previous goes back near a song's start; well into it, it starts over |
| OK | 345 | two skips in a row wait for the last one |
| OK | 359 | a device that doesn't get there: after a while, what it says counts again |
| OK | 374 | a list arriving while a skip is under way keeps the screen on the skip |
| OK | 383 | Pause shows at once; a moment later the old word doesn't flip it back |
| OK | 401 | a new list started from here: it stays on screen until the device has it |
| OK | 413 | a song in the queue twice, heard and asked for again: every word finds the right copy |
| OK | 431 | adopted while it stands on the later copy of a song: that one |
| OK | 438 | told to go to a song that's there twice, this phone takes the copy that was meant |
| OK | 448 | what's asked for shows at once and goes to the device: a song, a branch, taking it back |
| OK | 467 | the device's list brings the hand-made part and the branches with it |
| OK | 477 | what another device changes: the list, the line and the branches go together |
| OK | 488 | told to go to a song by another copy's name: the song, wherever this phone has it |
| OK | 508 | following a device, what was meant for this phone before the music moved on is dropped |
| OK | 522 | a clock behind the other device's doesn't make this phone's own news old |
| OK | 534 | the music gone to another device: that it's paused here is no news, until somebody starts something here |
| OK | 546 | a song only just starting on the other device doesn't know its length yet |
| OK | 553 | starting to follow is said right away: the others shouldn't go by what this phone said before |
| OK | 563 | a small difference from the clock running here is no move; a real one is |
| OK | 579 | taken over from a device, the music goes round the way it did there |
| OK | 590 | handed over, the note says how it goes on, and the list's own order comes along |
| OK | 611 | sent a song this phone doesn't have: the next one it does, from its start; none at all, it stays as it was |
| OK | 624 | linked to a computer at home: a song only the computer has stays in the list and plays from there |
| OK | 642 | a song only this phone has goes to the linked computer with the address it fetches it from |
| OK | 659 | while the computer it follows plays this phone's songs, the phone stays awake for it; taken back, it rests |
| OK | 685 | repeat-one ends with a skip, however it came: the buttons, a swipe, the queue, the lock screen |
| OK | 709 | the last song on repeat-one: Next goes round, on a player that would stay there by itself |
| OK | 719 | the same song over, or the end of it, isn't a skip; nor is a song removed from before it |
| OK | 731 | with the setting off, repeat-one stays when skipping |
| OK | 748 | Play goes by the shuffle that's on; the Shuffle button turns it on; as on the computer |
| OK | 761 | a new list while something plays is another song too; with nothing on, repeat-one is left alone |
| OK | 773 | what this phone tells the others holds the line and the branches |
| OK | 794 | a smaller copy the server can't make: the file itself takes over, and a paused player stays paused |
| OK | 810 | a smaller copy the server can't make: a song under way goes on from the file |
| OK | 826 | started with the service away: the others hear of it when it's back |
| OK | 856 | an edit made while only a stretch of the followed queue is known says up to which song it knew |
| OK | 872 | a whole queue known: an edit replaces what comes next, as before |
| OK | 879 | the device playing keeps what comes after the song the edit was anchored to |
| OK | 895 | cleared here while only a stretch of the followed queue is known: all of that queue goes, also what this phone never saw |
| OK | 909 | cleared with shuffle on: shuffle off brings none of it back, nor what was asked for by hand and cleared |
| OK | 926 | cleared further on with a song in the queue twice: what was heard stays, and shuffle off adds nothing |
| OK | 940 | edited on another device with shuffle on: what it took out stays out here too, and cleared there is cleared here |
| OK | 960 | a volume meant for the PC and not sent yet doesn't reach the kitchen once the music moved there |
| OK | 990 | told to play a list from the second copy of a song in it: that copy, and what comes after it |
| OK | 1000 | two controllers removing different songs from one queue preserve both deletions |
| OK | 1011 | an edit anchored to a song another controller took out meanwhile keeps what came after it |
| OK | 1029 | a word still waiting when the link changes goes nowhere: the new link hears only what's said on it |
| OK | 1065 | an edit from an older app that saw only a stretch of this queue keeps what comes after that stretch |
| OK | 1084 | edits by entry from two devices at once, and a song put in behind place 1,000 by a third: all of it stays here, in one order |
| OK | 1110 | of a song in the queue twice, an edit by entry takes out just the one chosen |
| OK | 1122 | following a computer that takes edits by entry: an edit made here goes out as edits of its entries, never the whole list |
| OK | 1151 | turning shuffle on and off at a second occurrence preserves the following queue |
| OK | 1163 | independent removals of adjacent copies keep the surviving entry addressable |
| OK | 1180 | shuffle on and off at the first of two copies: B comes next; started shuffled from the second copy: shuffle off goes on after it |
| OK | 1198 | the same song object twice in a list (as the library hands it out): shuffle off still finds the copy that plays |
| OK | 1212 | starting an overlapping playlist rejects a clear from the previous session |
| OK | 1234 | two to five copies side by side taken out by their entries in every order (152 in all): each removal done, the ids left the ones not taken out |
| OK | 1264 | on to the next song from a named entry: the word coming twice goes on once; from another entry, it stays |
| OK | 1281 | a list started from another device is a new list, also when it shares songs with the last one: a late clear of that one finds nothing |

## tests/phone-playing-from.test.mjs

[Testquelle](../tests/phone-playing-from.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 26 | a song's album key comes from its library address, and only from there |
| OK | 32 | the song's own album, also when a queue from the computer names nothing |
| OK | 38 | each list has its own page |
| OK | 48 | an album or artist the queue started from, while another song plays |
| OK | 53 | branching off: the rest of the list first, then what was coming, without playing a song twice |
| OK | 61 | what has no page of its own leads to the song's album, and says what it was |

## tests/phone-quality.test.mjs

[Testquelle](../tests/phone-quality.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 14 | Original is the file, whatever the connection |
| OK | 18 | Compact is small, but never bigger than the file |
| OK | 23 | Automatic plays the file when the connection carries it, with room to spare |
| OK | 30 | Automatic takes the best transcode the connection carries |
| OK | 40 | Automatic never turns a small file into a bigger transcode |
| OK | 45 | before any measurement the file is tried |
| OK | 50 | over mobile data Automatic stops at AAC 256 kbps, whatever the connection carries |
| OK | 58 | over mobile data Original still means the file |
| OK | 62 | a song without a bitrate counts as a big file |
| OK | 66 | what failed to play smoothly limits it, whatever the estimate says |
| OK | 71 | each stall steps down one level, until there is none left |
| OK | 80 | choices compare by what they fetch |
| OK | 88 | volume leveling goes to Spotify's level: a song at -7 LUFS comes down to -14, not to -18 |
| OK | 95 | volume leveling only turns down |
| OK | 101 | without leveling or a measurement the song stays as it is |
| OK | 106 | a file of up to 320 kbps plays as it is over mobile data: AAC 256 would only make it worse |
| OK | 110 | the tiers: lossless on top, then down by the bitrate |
| OK | 121 | the bottom row says what really plays, in few characters |

## tests/phone-replay-clock.test.mjs

[Testquelle](../tests/phone-replay-clock.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 6 | phone Replay: native clock counts short listens, pause/resume and one play at the threshold |
| OK | 20 | phone Replay: source time is converted to actual heard time at four playback speeds |
| OK | 28 | phone Replay: forward and backward seeks and buffering earn no artificial time |
| OK | 40 | phone Replay: changing a queue's song at the same index resets play-credit time even at a nonzero start |
| OK | 50 | phone Replay: private listening cannot satisfy the later recorded play-credit threshold |

## tests/phone-replay-measured.test.mjs

[Testquelle](../tests/phone-replay-measured.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 26 | the phone keeps old song lengths as estimates once and records actual time independently of plays |
| OK | 46 | keeping time private excludes it from later uploads; another service clears only imported totals |
| OK | 64 | deleting while files are still loading cannot bring old measured time back |
| OK | 74 | the privacy floor from an older phone version also applies to measured-time migration |

## tests/phone-replay-recovery.test.mjs

[Testquelle](../tests/phone-replay-recovery.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 22 | phone Replay recovers a malformed own bucket container: object |
| OK | 22 | phone Replay recovers a malformed own bucket container: string |
| OK | 22 | phone Replay recovers a malformed own bucket container: number |
| OK | 26 | phone Replay discards malformed rows while keeping valid saved time and new recording |
| OK | 30 | phone Replay an invalid private baseline keeps existing time private and permits new public recording |
| OK | 34 | phone Replay a private baseline with broken row cannot expose previously private time |
| OK | 34 | phone Replay a private baseline with invalid duration cannot expose previously private time |
| OK | 38 | phone Replay an invalid archive cannot crash the local Replay view |
| OK | 42 | phone Replay ignores corrupt saved clocks and retains a finite monotonically growing publication |
| OK | 46 | phone Replay skips invalid legacy rows without abandoning the remaining valid history |
| OK | 50 | phone Replay valid local artwork and a valid privacy baseline survive recovery |
| OK | 54 | phone Replay privacy recovery keeps already shared time once and adds only newly recorded public time |
| OK | 58 | phone Replay privacy recovery can publish new time after an older shared snapshot was removed |
| OK | 62 | phone Replay skips a broken legacy row without shifting the private-history boundary |

## tests/phone-replay-story.test.mjs

[Testquelle](../tests/phone-replay-story.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 16 | new to you: the songs first played in the period, most played first; one heard before isn't |
| OK | 24 | genres, formats and sources, by time listened |
| OK | 38 | a share bar: four parts and the rest |
| OK | 44 | the pulse: every day of this month up to today, quiet days included, with the day's longest song |
| OK | 66 | the pulse of a year goes by month; of all of it, the last twelve months |
| OK | 82 | the phone tells a song back after a long pause and an artist heard for the first time (2026-11-27) |
| OK | 104 | the period before on the phone: last month's month before, last year, and none without history before it |

## tests/phone-storage-durability.test.mjs

[Testquelle](../tests/phone-storage-durability.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 16 | phone storage keeps its last complete recovery file when a new write fails |
| OK | 17 | phone storage preserves recovery beside a malformed main file through a partial write |
| OK | 18 | phone storage survives a refused rename followed by another partial write |
| OK | 19 | phone storage serializes before touching its sole recovery file |
| OK | 20 | a failed phone restore leaves every existing JSON store unchanged |
| OK | 21 | a successful phone restore replaces all stores and blocks stale writers until restart |
| OK | 22 | phone storage reports a failed write without deleting its committed main file |

## tests/player-queue.test.mjs

[Testquelle](../tests/player-queue.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 43 | shuffled, the queue itself is the order: what's on screen is what plays |
| OK | 56 | Previous, shuffled: the song that was heard before, and Next again the song it came from |
| OK | 73 | shuffle turned on keeps what was heard and mixes what's coming; off brings the list's order back |
| OK | 87 | a jump further down a shuffled queue: what it jumped stays to come, and Previous finds the song that was on |
| OK | 98 | at the very start Previous starts the song over, and only Repeat goes round |
| OK | 109 | one way to queue: right behind the playing song, first come, first played |
| OK | 121 | a song further down comes up instead of playing twice; one in the line stays where it is |
| OK | 131 | what was asked to come next stays next when shuffle changes |
| OK | 140 | Branch off behind what was asked for, and taking it back brings back what was coming |
| OK | 154 | first come, first played: what's asked for next goes behind the whole branch, and so does the next branch |
| OK | 166 | each branch goes back by itself; the rest of the line stays as it is |
| OK | 180 | a song belongs to the newest branch that brings it |
| OK | 189 | a song taken out stays out: also when shuffle goes off or a branch goes back |
| OK | 206 | only what was asked for by hand goes, and the list stays |
| OK | 217 | a song of the branch that was asked for already plays with the branch, once |
| OK | 227 | asked for by hand, a song leaves the branch it was in |
| OK | 238 | another song of the same list: the branch starts there instead |
| OK | 249 | the mark goes when the chosen song comes on; taking back still works until the branch is through |
| OK | 264 | back before a branch's first song, it's chosen again |
| OK | 274 | jumped over its first song, a branch starts from the song that's on |
| OK | 283 | while a device is followed, what's asked here goes there |
| OK | 343 | repeat-one ends with a skip: Next, Previous, a song of the queue |
| OK | 361 | repeat-one stays when the song stays: Previous well into it, the queue going on by itself, a queue of one |
| OK | 376 | with the setting off, repeat-one stays when skipping |
| OK | 385 | a new song or list while something plays is another song too; with nothing on, repeat-one is left alone |
| OK | 404 | while a device is followed the skip goes there, and that device says what became of repeat |
| OK | 415 | Next past the last song: round to the start, or with Autoplay on, what the queue's end does |
| OK | 452 | the song on screen taken out: the next one starts from its top |
| OK | 459 | an older save, shuffled: its order is mixed once, and it's the queue from then on |
| OK | 477 | a single song with nothing queued: a queue of one that plays it, also after the last song was taken out |
| OK | 494 | cleared with shuffle on: shuffle off brings none of it back, nor what was asked for by hand and cleared |
| OK | 511 | cleared further on with a song in the queue twice: what was heard stays, and shuffle off adds nothing |
| OK | 526 | edited on another device with shuffle on: what it took out stays out here too, and cleared there is cleared here |
| OK | 542 | cleared while a device is followed: all of that queue goes, also what this computer never saw of it |

## tests/playlist-sync.test.mjs

[Testquelle](../tests/playlist-sync.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 51 | a song travels without what belongs to one machine |
| OK | 56 | a playlist from the other side arrives in its order, not sorted |
| OK | 63 | the order survives a merge in both directions |
| OK | 74 | rearranging on one device wins over the old order elsewhere |
| OK | 85 | edits made apart both arrive |
| OK | 98 | a deleted playlist stays deleted, and its songs don't come back with it |
| OK | 111 | the later rename wins |
| OK | 124 | a merge of the same content is no change, whatever order the device keeps |
| OK | 136 | a device keeps its own order of playlists; a new one goes on top |
| OK | 149 | the desktop's versions of likes and history aren't touched by a merge of playlists |
| OK | 162 | a document that isn't one counts as empty |
| OK | 170 | a local file in a desktop playlist finds its server copy on the phone |
| OK | 182 | Liked Songs stand in the order the computer arranged |
| OK | 193 | a song liked on the computer as its own file is the same like here |
| OK | 199 | two orders are the same when their songs stand the same |
| OK | 206 | a second copy of a song in the arranged order is no new like: it stands with its song and shows once |
| OK | 220 | a playlist's picture goes where the playlist goes, and only a picture does |
| OK | 228 | a song travels with what its tags say, whatever name its album goes by here |
| OK | 235 | a phone's own likes in the shared order: each where it stands among its likes, taken back only what it put there or only it has (Codex, 2026-11-30) |
| OK | 254 | a rename on one device and a new order on another, offline: both stay (Codex, 2026-11-30) |
| OK | 280 | a local file of another computer at the same path is another song, not this one's (Codex, 2026-11-30) |
| OK | 295 | a rename on one device and a new cover, pin or folder on another, offline: the name stays and so does the rest (Codex, 2026-11-30) |
| OK | 340 | likes: another device's song under the phone's local id stays, and the phone's own goes in under an id of its own (Codex, 2026-11-30) |
| OK | 361 | two different songs with one local id, added apart to one playlist: both stay, the same way on both sides (Codex, 2026-11-30) |

## tests/preview-output-races.test.mjs

[Testquelle](../tests/preview-output-races.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 5 | preview output: a setting changed in the same turn as a completed no-op still reaches the device |
| OK | 10 | preview output: a device which recovered after fallback is tried again before the next passage |
| OK | 15 | preview output: all concurrent callers await the newest device when settings change during routing |

## tests/privacy-ipc.test.mjs

[Testquelle](../tests/privacy-ipc.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 89 | Keep my plays on: plays count, the history goes out and comes in |
| OK | 102 | Keep my plays off: nothing counts, nothing of the history goes out or comes in |
| OK | 121 | a private restart of an already credited song re-arms only its next public play |
| OK | 137 | a private restart cannot carry the previous listen's partial credit into a new listen |

## tests/profiles-adversarial.test.mjs

[Testquelle](../tests/profiles-adversarial.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 29 | profiles: every private document and Replay stays with its owner across a two-profile access matrix |
| OK | 51 | profiles: 12 simultaneous successful unlocks all survive persistence and service restart |
| OK | 66 | profiles: an unapproved login cannot borrow another device's permission by copying its device header |
| OK | 85 | profiles: parallel wrong passwords engage the pause even when a login changes its device header |
| OK | 96 | profiles: a login's grant survives MediaBrowser client version changes |
| OK | 110 | profiles: a locked profile clears cached listening history even without cached playlists or a load timestamp |
| OK | 121 | profiles: a device signed in anew that unlocks again leaves one grant; its old login's goes, other devices' stay |
| OK | 150 | profiles: a grant from before grants knew their login goes once that device gives the password again |

## tests/profiles-home.test.mjs

[Testquelle](../tests/profiles-home.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 98 | somebody else's phone: a profile of its own, chosen after pairing, with what the computer's holds shown first |
| OK | 133 | one home: everybody paired here sees the others, their lists to look at and never to write |
| OK | 170 | the computer's person's own phone, and an older app: one profile, as always |
| OK | 188 | the sync service: a home made with an invitation code, joined once, left again |
| OK | 218 | two phones choosing a profile of their own at the same moment: both are in the home |
| OK | 236 | the same phone paired again: its own profile back, lists and all; joining the computer's leaves none without a device |
| OK | 257 | a profile made earlier, arriving late, replaces nothing: the service keeps the newer one and says so |
| OK | 270 | profile protection: a password lets a device change the lists, and look at them through a read lock; it keeps that until the owner takes it back |
| OK | 340 | profile protection on the sync service: what a password opened is that device's, not the person's other ones |

## tests/profiles-lib.test.mjs

[Testquelle](../tests/profiles-lib.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 22 | a profile: read safely, a colour of its own, the initial of its name |
| OK | 37 | a first name from the device's: a person's name when it says one, else You |
| OK | 45 | the home as the service says it: everybody, a name for a profile without one, devices read |
| OK | 64 | how a person is doing: what plays where, a device that's on, or not around |
| OK | 72 | what a pairing shows first: playlists side by side, liked songs once each, histories added up |
| OK | 82 | listening together: in turn from both, each song once, only what plays here |
| OK | 91 | songs both like: liked by both, or liked by one and much played by the other |
| OK | 100 | a song of another device in a list: from there, only there, or away since when |
| OK | 118 | Liked Songs with another device's own songs: each after the song it follows, liked here as it stands |
| OK | 134 | the home asked afresh: lists kept only for those still in it, a visit to somebody gone ends |
| OK | 146 | what a pairing shows of a large collection: the count the answer gives, past the keys it names |
| OK | 156 | songs both like, and in turn: a studio take and a concert one of the same title are two songs (Codex, 2026-11-30) |
| OK | 166 | protection as the service says it, and a change to another person's playlist with the versions their devices merge by |
| OK | 185 | lists shut to this device now (a read lock, or access taken back): what was kept of them goes, the name stays |
| OK | 201 | the colours are calmer: the loud ones of before map to their calm ones, the default is the lavender |
| OK | 210 | a profile's picture: a small image travels with it, anything else stays out |
| OK | 217 | a square cut for a round picture: covering the circle, held inside the photo |

## tests/profiles-lifecycle.test.mjs

[Testquelle](../tests/profiles-lifecycle.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 22 | desktop profile lifecycle: a read lock applied during loading prevents a late private cache entry |
| OK | 22 | desktop profile lifecycle: disconnecting invalidates an in-flight private profile read |
| OK | 22 | desktop profile lifecycle: disconnecting after one profile response arrived invalidates the entire response batch |
| OK | 22 | desktop profile lifecycle: an explicit read denial removes cached private data and marks the profile locked |
| OK | 22 | desktop profile lifecycle: an obsolete denial cannot erase data successfully reloaded after unlocking |
| OK | 22 | desktop profile lifecycle: an obsolete successful read cannot restore private data after a newer denial |
| OK | 22 | desktop profile lifecycle: a temporary read failure retains the previously authorized cache |
| OK | 22 | desktop profile lifecycle: concurrent reads of different people do not invalidate one another |
| OK | 22 | desktop profile lifecycle: closing the watcher rejects a late home snapshot |
| OK | 22 | desktop profile lifecycle: a slower first visit cannot replace the profile opened after it |
| OK | 22 | desktop profile lifecycle: leaving while a visit loads prevents that visit reopening |
| OK | 22 | desktop profile lifecycle: a protection response from a disconnected session cannot restore its permissions |
| OK | 22 | desktop profile lifecycle: two saves in the same clock millisecond retain their order |
| OK | 22 | desktop profile lifecycle: a backward system clock cannot make a newer local edit look older |
| OK | 22 | desktop profile lifecycle: a delayed protection read cannot undo a confirmed read-lock change |
| OK | 22 | desktop profile lifecycle: a delayed failed protection read cannot clear a confirmed password change |
| OK | 22 | desktop profile lifecycle: a delayed protection read cannot restore a revoked device in the display |
| OK | 22 | desktop profile lifecycle: a slower protection read cannot replace the snapshot loaded after it |
| OK | 22 | desktop profile lifecycle: a failed protection change still allows the pending service snapshot to load |
| OK | 22 | desktop profile lifecycle: a fresh read after a confirmed change can adopt a later edit from another device |
| OK | 22 | desktop profile lifecycle: a read begun during a mutation cannot undo its later confirmation |
| OK | 22 | phone profile lifecycle: a read lock applied during loading prevents a late private cache entry |
| OK | 22 | phone profile lifecycle: disconnecting invalidates an in-flight private profile read |
| OK | 22 | phone profile lifecycle: disconnecting after one profile response arrived invalidates the entire response batch |
| OK | 22 | phone profile lifecycle: an explicit read denial removes cached private data and marks the profile locked |
| OK | 22 | phone profile lifecycle: an obsolete denial cannot erase data successfully reloaded after unlocking |
| OK | 22 | phone profile lifecycle: an obsolete successful read cannot restore private data after a newer denial |
| OK | 22 | phone profile lifecycle: a temporary read failure retains the previously authorized cache |
| OK | 22 | phone profile lifecycle: concurrent reads of different people do not invalidate one another |
| OK | 22 | phone profile lifecycle: closing the watcher rejects a late home snapshot |
| OK | 22 | phone profile lifecycle: a slower first visit cannot replace the profile opened after it |
| OK | 22 | phone profile lifecycle: leaving while a visit loads prevents that visit reopening |
| OK | 22 | phone profile lifecycle: a protection response from a disconnected session cannot restore its permissions |
| OK | 22 | phone profile lifecycle: two saves in the same clock millisecond retain their order |
| OK | 22 | phone profile lifecycle: a backward system clock cannot make a newer local edit look older |
| OK | 22 | phone profile lifecycle: a delayed protection read cannot undo a confirmed read-lock change |
| OK | 22 | phone profile lifecycle: a delayed failed protection read cannot clear a confirmed password change |
| OK | 22 | phone profile lifecycle: a delayed protection read cannot restore a revoked device in the display |
| OK | 22 | phone profile lifecycle: a slower protection read cannot replace the snapshot loaded after it |
| OK | 22 | phone profile lifecycle: a failed protection change still allows the pending service snapshot to load |
| OK | 22 | phone profile lifecycle: a fresh read after a confirmed change can adopt a later edit from another device |
| OK | 22 | phone profile lifecycle: a read begun during a mutation cannot undo its later confirmation |
| OK | 173 | phone profile lifecycle: late file hydration cannot overwrite a profile edited meanwhile |

## tests/queue-branch.test.mjs

[Testquelle](../tests/queue-branch.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 59 | a song goes in where it is put — never before the playing one |
| OK | 73 | Branch off: the song next, then the rest of its list, then what was coming — once each |
| OK | 81 | Branch off with nothing queued plays the branch |
| OK | 88 | after a drop, Branch off continues the list behind the dropped song, wherever it is now |
| OK | 109 | the menu has one way to queue, Branch off right under it — only when the list goes on |
| OK | 118 | on the chosen song the menu takes the branch back |

## tests/queue-core.test.mjs

[Testquelle](../tests/queue-core.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 24 | asked for by hand: first come, first played; one already in the line stays, one further down comes up |
| OK | 36 | on the computer another copy of a song is the same song |
| OK | 44 | a branch goes behind the line and takes back what it took out; from the song playing, its list plays on |
| OK | 59 | an entry out stays out of the list's own order and its branch; moved, the line follows |
| OK | 75 | shuffle keeps what was asked for next, and off brings the list's own order back from the song playing |
| OK | 85 | cleared, or the hand-made part cleared: shuffle off brings none of it back |
| OK | 96 | turning shuffle off after branching from the current song restores the album tail |
| OK | 104 | edited on another device: what it took out stays out, the rest after the cut stays, nothing at all is a clear |
| OK | 117 | shuffled, a branch from the very song playing: the song keeps its place in the list's own order, the branch right behind it |
| OK | 127 | shuffled, a branch behind songs asked for by hand: those stay ahead of it in the list's own order too, one taken by the branch moves with it |
| OK | 135 | shuffled, one of two copies of a song taken out: shuffle off keeps the other |
| OK | 144 | moved across the song playing: the line is counted from where it stands now, never past the end |
| OK | 162 | shuffle off with the list's own order read back, its copies no longer one of a kind: the copy as many times in as it's been heard |
| OK | 170 | shuffle on makes the list's entries one of a kind, the one playing left as it is |

## tests/queue-entries.test.mjs

[Testquelle](../tests/queue-entries.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 41 | lining up two orders finds a longest common run, in order, of equal songs |
| OK | 60 | an entry keeps its id through a removal, a move, songs put in and a shuffle; of a song twice, the one taken out goes |
| OK | 87 | a shuffle of a long queue keeps every entry's id |
| OK | 153 | two devices take out two songs of a 1,200-song queue at once, a third puts a song in behind place 1,000: all of it stays, in one order |
| OK | 169 | of a song in the queue twice, only the entry chosen goes; an entry gone meanwhile finds nothing |
| OK | 179 | a move and songs put in land behind the entries they were put behind, wherever those are by then |
| OK | 196 | an entry playing by the time a removal arrives plays on; the one playing where the edit was made may go |
| OK | 208 | songs put in on another device carry the ids it named, so its next edit finds them |
| OK | 219 | an edit from an older app that sends the whole list is lined up with the state it saw: another device's removal meanwhile stays |
| OK | 233 | edits read from another device: what isn't one is left out, songs stay with their ids |
| OK | 255 | two devices' changes to one order both stay: moves either way, a song liked and one taken out |

## tests/queue-sections.test.mjs

[Testquelle](../tests/queue-sections.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 22 | nothing asked for: nothing to show |
| OK | 27 | the songs asked for, in the order they were asked for, and nothing of the list behind them |
| OK | 33 | a short branch shows whole, under a line that names it |
| OK | 39 | a long branch folds behind its first three songs until it's opened |
| OK | 48 | while a branch plays, only what's left of it counts |
| OK | 53 | the places in the queue stay right past what's folded |
| OK | 58 | branches one after the other, with a song between them |
| OK | 63 | a branch stays until all its songs are behind |
| OK | 73 | back before its first song, it's chosen again |
| OK | 78 | its first song gone or jumped over: the next one takes the mark |
| OK | 86 | songs leave a branch; one left with none goes |
| OK | 93 | a branch's songs go back behind the song they came after; what's there now keeps its order |
| OK | 105 | a song in the queue twice: where it was seen settles it, else the nearest copy, ahead rather than behind |
| OK | 117 | where the hand-made part ends, in a list that starts further on |
| OK | 122 | where a device is told to go: the song, or one step along the list when it isn't known there |
| OK | 134 | the part of a list that goes along: around the song, within what's there |

## tests/quiet-tail-analysis.test.mjs

[Testquelle](../tests/quiet-tail-analysis.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 40 | a piece quieter than the floor but louder than silence counts as silence |
| OK | 50 | a song ending in a fade at -65 dBFS keeps a whole analysis |
| OK | 50 | a song ending in a fade at -62 dBFS keeps a whole analysis |
| OK | 50 | a song ending in a fade at -58 dBFS keeps a whole analysis |
| OK | 58 | pieces outside the gap are measured as before |

## tests/release-order.test.mjs

[Testquelle](../tests/release-order.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 15 | same year, no days known: a series runs from its highest part down (Season 9 before Season 6) |
| OK | 22 | the day decides within a year; a known day goes before the year alone — but a series keeps its order |
| OK | 38 | THE FINALS: Jellyfin's 1 January is no day, and the seasons stay in order |
| OK | 60 | other titles keep alphabetical order |
| OK | 64 | a release's day: the most precise one in its own year, never a reissue's |
| OK | 78 | release days from tags, Jellyfin and OpenSubsonic come out as YYYY-MM-DD |

## tests/relink-songs.test.mjs

[Testquelle](../tests/relink-songs.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 35 | an MP3 deleted for a FLAC of the same song: the FLAC takes its place |
| OK | 41 | both files there: the better one, first among the merged song's versions, takes the list's place |
| OK | 51 | a deleted song with nothing like it is gone; a live take of another length doesn't stand in |
| OK | 58 | a folder that's away isn't a deletion; an unmatched server entry stays intact |
| OK | 66 | server files replaced under a new ID are repaired just like local files |
| OK | 75 | a better server copy also replaces an existing local playlist reference |
| OK | 81 | a known replacement can be linked while the old folder is away |
| OK | 85 | ambiguous recordings and a different artist must not be substituted |
| OK | 92 | matching uses original tags while replacements keep the user's displayed album and artist |
| OK | 98 | the stand-in from the same album wins over another album's copy |
| OK | 105 | replacement FLACs may correct the album name, switch album to single, or correct track numbers |
| OK | 118 | soundtrack attributions and comma-versus-ampersand credits do not strand a replaced file |
| OK | 124 | tag corrections need a known matching duration and a unique recording; live albums remain separate |

## tests/renderer-stores.test.mjs

[Testquelle](../tests/renderer-stores.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 44 | every store the page keeps may be written by it, and Reset app data erases it |

## tests/repeat-single.test.mjs

[Testquelle](../tests/repeat-single.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 39 | a single on repeat-all starts over at its end instead of standing still |
| OK | 50 | an EP on repeat-all goes from its last song back to its first |
| OK | 57 | without repeat a single ends there |
| OK | 63 | Next on a single starts it over; Previous early in it too |

## tests/replay-adversarial.test.mjs

[Testquelle](../tests/replay-adversarial.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 13 | Replay: 12,000 deterministic events agree with an independent calendar/album/hour oracle |
| OK | 46 | Replay: all 120 delivery orders preserve each epoch exactly once and use its latest version |
| OK | 56 | Replay: 500 partition/merge/subtract trials conserve time, plays, hours and source objects |
| OK | 72 | Replay: 2,000 malformed JSON shapes never throw and cannot introduce non-finite totals |
| OK | 85 | Replay: dictionary-shaped names do not change prototypes or disappear from totals |
| OK | 95 | Replay: invalid span timestamps and play counts cannot poison an otherwise valid month |
| OK | 105 | Replay: a failed snapshot save is retried before publication and keeps its epoch on restart |
| OK | 120 | Replay: a pending save from a previous service cannot restore its totals after switching |
| OK | 134 | Replay: two simultaneous imports of the same snapshot do not double count archived epochs |
| OK | 145 | Replay: removals cannot be undone by stale uploads in any of 24 delivery orders |
| OK | 153 | Replay: a measured span crossing a month or year is split at the calendar boundary |
| OK | 166 | Replay: the monthly play total is preserved when a 601st song prunes the track list |
| OK | 178 | Replay: a failed shutdown write is retried rather than marking unsaved listening as saved |
| OK | 190 | Replay: a failed scheduled save is retained for the next shutdown save |
| OK | 202 | Replay: failed legacy migration keeps its source files for a successful restart |
| OK | 217 | Replay: the real recorder and imported plays accept artist names matching object property names |
| OK | 232 | Replay: local clock partitions match a per-second oracle through DST and fractional time zones |

## tests/replay-artwork.test.mjs

[Testquelle](../tests/replay-artwork.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 26 | a failed cover tries the next real source, then a placeholder, and resets for another song |

## tests/replay-audio-clock.test.mjs

[Testquelle](../tests/replay-audio-clock.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 6 | desktop Replay clock: short audible listens are flushed on pause |
| OK | 11 | desktop Replay clock: replacing the queue preserves the previous song's pending heard time |
| OK | 16 | desktop Replay clock: clearing the queue flushes the old song instead of losing its final span |
| OK | 21 | desktop Replay clock: four playback speeds count wall listening time without duplicate pause credits |
| OK | 30 | desktop Replay clock: repeated small seeks do not turn skipped positions into heard time |
| OK | 36 | desktop Replay clock: privacy changes isolate private time from later public spans |
| OK | 36 | desktop Replay clock: privacy changes isolate private time without losing the prior public span |

## tests/replay-lines.test.mjs

[Testquelle](../tests/replay-lines.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 58 | the facts: shares, the day with the most, weekends against weekdays per day the month had |
| OK | 76 | a concrete story goes before a general one, filled in |
| OK | 86 | a line whose placeholder is missing stays out; month lines only for a month; the same on every opening |
| OK | 97 | the small month and the quiet cards |
| OK | 149 | the period before: the same top artist again and a new top genre, as lines that take their turn |
| OK | 170 | the period before: too little music, someone else on top, the same genre, untrusted genres |
| OK | 193 | the change card: which way the time went, both numbers, German and English only |
| OK | 218 | an album run: songs heard of all, only for albums and EPs of four songs or more |
| OK | 231 | an album run's line: from four fifths of the album on, by its id |

## tests/replay-measured.test.mjs

[Testquelle](../tests/replay-measured.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 19 | the 34h desktop album replaces its 28h journal estimate on the phone |
| OK | 36 | snapshots update by replacement, retain unsynced devices and count short listens without a play |
| OK | 51 | extracting this device's contribution excludes imported time, plays, albums, hours and days |
| OK | 65 | total and previous-period time survive song pruning; later months can supply album artwork |
| OK | 78 | the snapshot reader rejects unsafe shapes and device-only artwork |
| OK | 90 | a cleared device snapshot suppresses old journal estimates and older uploads |
| OK | 97 | a local reset preserves time already shared; removing sharing preserves previously received copies |
| OK | 112 | covers prefer current library addresses, match retired IDs and album/track artist credits |
| OK | 128 | desktop snapshots preserve exact measured history, replace remote estimates and survive restart |

## tests/replay-publication-durability.test.mjs

[Testquelle](../tests/replay-publication-durability.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 8 | Replay publication survives a crash before the scheduled history flush |
| OK | 19 | Replay refuses publication when its measured source history cannot be saved |
| OK | 32 | Replay source and publication describe the same capture while more listening arrives |
| OK | 46 | Replay privacy baseline and subsequent shared time survive a crash after publication |
| OK | 58 | Replay does not publish an in-flight capture after a reset invalidates it |
| OK | 69 | Replay's source commit preserves all play credits and calendar totals across restart |
| OK | 81 | keeping Replay private commits its local source even without publishing a snapshot |
| OK | 86 | keeping Replay private does not commit its baseline if the source cannot be saved |
| OK | 91 | a delayed privacy commit excludes only the listening captured when the action began |

## tests/replay-publication-files.test.mjs

[Testquelle](../tests/replay-publication-files.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 30 | Replay uses real files: process exits immediately after publication and a second process retains the total |
| OK | 37 | Replay uses real files: the play journal and its credit survive the same process exit |
| OK | 42 | Replay uses real files: imported journal estimates survive restart without being republished as own time |

## tests/replay-stories.test.mjs

[Testquelle](../tests/replay-stories.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 23 | a song last heard 100 days before the month is back; one heard 30 days before isn't |
| OK | 29 | without history reaching back past the pause, nothing is a comeback and nobody is new |
| OK | 38 | a brief listen isn't a comeback |
| OK | 42 | new faces: never heard before, with real time, ranked among all the period's artists |
| OK | 53 | headlines take turns month by month and stay put on reopening; all of it keeps the first |
| OK | 63 | the calendar period of each Replay period |

## tests/reset-handler.test.mjs

[Testquelle](../tests/reset-handler.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 24 | actual main reset IPC clears files and stops the real stats timer |

## tests/reset-operations.test.mjs

[Testquelle](../tests/reset-operations.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 39 | sync write wins over preparing and queued async snapshots; later async writes still work |
| OK | 70 | a sync write during rename retry invalidates the async fallback commit |
| OK | 96 | failed writes do not poison the per-file queue |
| OK | 116 | reset drains old writes, blocks new writes and removes ownership archives but not audio or unrelated stores |
| OK | 168 | reset surfaces deletion failures rather than reporting a complete reset |
| OK | 188 | reset invalidates a paused metadata scan before artwork, save or progress |
| OK | 224 | reset cancels an in-flight download, cleans only its partial file, and drops queued work |
| OK | 265 | only songs on a server can be downloaded |

## tests/restore-hydration.test.mjs

[Testquelle](../tests/restore-hydration.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 73 | library likes, playlist tracks and history hydrate from disk in a fresh store |
| OK | 90 | a user like during restore hydration survives in the live store and on disk |

## tests/search-scope.test.mjs

[Testquelle](../tests/search-scope.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 30 | a song kept here and on Jellyfin is found under both, once each; Jellyfin stays to pick though its songs all have local copies |
| OK | 39 | under Jellyfin, an album only on this computer isn't there, nor its artist; the same goes for Navidrome's |

## tests/security-hardening.test.mjs

[Testquelle](../tests/security-hardening.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 39 | canvas manifest URLs are https-only |
| OK | 51 | the community canvas index: a bare list or its newer { items } form, https only |
| OK | 62 | artwork scheme gate: web/data/blob/localart only, hostile schemes collapse to empty |
| OK | 77 | stream proxy: origins outside the app are refused; media/null/dev still allowed |
| OK | 89 | download filenames: traversal, reserved names and bidi spoofing are neutralized |
| OK | 104 | local-library scan bounds hostile tag strings and oversize artwork |

## tests/seek-bar-pace.test.mjs

[Testquelle](../tests/seek-bar-pace.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 48 | a whole song on a normal bar: a few paints a second, instead of one every frame |
| OK | 54 | a short song moves faster and gets more paints: as smooth as it was |
| OK | 60 | a sharper screen shows smaller moves |
| OK | 66 | it never waits longer than a quarter of a second |
| OK | 70 | a jump shows at the next look, however slow the song |
| OK | 84 | a clock standing still paints nothing more |
| OK | 90 | the first look always paints, and starts the next one right away |
| OK | 94 | the little bars in the list aren't a CSS animation |

## tests/server-analysis-lifecycle.test.mjs

[Testquelle](../tests/server-analysis-lifecycle.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 17 | server analysis: immediate mount/cleanup/remount still starts exactly one analysis |
| OK | 21 | server analysis: unmount during an excerpt request cannot publish its late result |
| OK | 24 | server analysis: an old run cannot write into a newly mounted session |
| OK | 29 | server analysis: failed persistence is not marked measured and explicit retry can recover |
| OK | 33 | server analysis: cleanup while initial measurements load cannot start a late fetch |
| OK | 36 | server analysis: paused analysis does not fetch another song and cleanup releases every wait |
| OK | 40 | server shared analysis: normal background work uses the full scan without a second excerpt |
| OK | 45 | server shared analysis: an explicit quick excerpt is later upgraded by the full scan |
| OK | 50 | server shared analysis: opening Klingt wie during the same full-song read waits for that result |
| OK | 55 | server shared analysis: failed upgrades of legacy excerpts do not rescan in a loop |
| OK | 60 | server shared analysis: an unavailable source with no rows does not cause a scan loop |
| OK | 65 | server shared analysis: unmount while the native scan finishes does not publish to the old session |

## tests/server-away.test.mjs

[Testquelle](../tests/server-away.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 76 | an address away from home that leads to the same server is kept; at home the direct way stays in use |
| OK | 85 | somebody else's server at that address is refused |
| OK | 90 | nothing answering there is said as such |
| OK | 96 | out of the house: the address away takes over, and back home the direct one again |
| OK | 110 | another server at the home address, in somebody else's house: not taken for ours |
| OK | 122 | neither answering: the address stays, and it says so |
| OK | 131 | taken back: home again, and nothing switches any more |
| OK | 141 | an address away without a scheme is https |

## tests/server-line.test.mjs

[Testquelle](../tests/server-line.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 12 | a listening request opens a window of QUIET_MS |
| OK | 19 | inside a window a scan read keeps to the rate; outside it waits for nothing and starts afresh |
| OK | 37 | by default the scan reads give way to a listening request just made |
| OK | 50 | the paced rate follows the line the scan measured at full speed |
| OK | 67 | outside a window a scan read measures the line; the next window keeps to a tenth of it |
| OK | 85 | the default pacer feeds what it measured into the next window's rate |

## tests/server-priority.test.mjs

[Testquelle](../tests/server-priority.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 56 | jf stream priority: finishing the incoming HTTP request does not truncate its paced response |
| OK | 62 | jf playback: a completed incoming request keeps the slow audio response alive |
| OK | 68 | jf stream priority: a full analysis read does not mark itself as listening |
| OK | 74 | jf stream priority: playback and seeking stay responsive while analysis is paced |
| OK | 84 | jf stream priority: cancelling a paced read promptly releases the upstream connection |
| OK | 92 | jf stream priority: an obsolete analysis scope neither fetches audio nor opens a listening window |
| OK | 56 | ss stream priority: finishing the incoming HTTP request does not truncate its paced response |
| OK | 62 | ss playback: a completed incoming request keeps the slow audio response alive |
| OK | 68 | ss stream priority: a full analysis read does not mark itself as listening |
| OK | 74 | ss stream priority: playback and seeking stay responsive while analysis is paced |
| OK | 84 | ss stream priority: cancelling a paced read promptly releases the upstream connection |
| OK | 92 | ss stream priority: an obsolete analysis scope neither fetches audio nor opens a listening window |

## tests/server-relist.test.mjs

[Testquelle](../tests/server-relist.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 44 | a listing that came back different is announced, the same one isn't |
| OK | 56 | while the server can't be reached it tries again after each wait, then stops |
| OK | 77 | the first try that gets through ends the tries |
| OK | 97 | a stop drops the tries to come and a listing under way stays quiet |
| OK | 199 | Jellyfin: a listing says whether the songs or their covers changed |
| OK | 209 | Jellyfin: a reload during the start's listing shares it |
| OK | 224 | Jellyfin: a listing that ends after signing out leaves nothing behind |
| OK | 199 | Navidrome: a listing says whether the songs or their covers changed |
| OK | 209 | Navidrome: a reload during the start's listing shares it |
| OK | 224 | Navidrome: a listing that ends after signing out leaves nothing behind |

## tests/server-sound.test.mjs

[Testquelle](../tests/server-sound.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 35 | a server song's measurement is kept, by the ids Jellyfin and Navidrome really use |
| OK | 58 | a song that can't be measured is kept as such, counted, and tried again in a month |
| OK | 89 | and nothing that isn't a server song's id or a measurement |

## tests/server-sync-http.test.mjs

[Testquelle](../tests/server-sync-http.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 84 | an API-key login picks the user whose favorites and plays these are |
| OK | 97 | Jellyfin favorites both ways, and a play, on servers before and after 10.9 |
| OK | 129 | Navidrome: starred songs, star/unstar and scrobbles |
| OK | 144 | a device gets a song straight from a server on its own network that needs no login; anything else goes through this computer |

## tests/share-switches.test.mjs

[Testquelle](../tests/share-switches.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 117 | every combination of the share switches: only what's shared goes to the service, only what's kept comes in |
| OK | 144 | switched on while running (the apps start the sync again): the history goes out from then on |
| OK | 167 | the rule both apps use |

## tests/shutdown-drain.test.mjs

[Testquelle](../tests/shutdown-drain.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 28 | drainData waits for writes accepted during the drain before returning |
| OK | 52 | drainData resolves despite a rejected queued job |

## tests/skips-watch.test.mjs

[Testquelle](../tests/skips-watch.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 45 | a queue emptied while a song plays isn't a skip: it wasn't left for another |
| OK | 53 | a song restored at the start and never played isn't skipped by picking another |
| OK | 60 | a song that played and was left within half a minute is skipped; one heard past it isn't |
| OK | 71 | paused for minutes at its start, then another picked: not a skip by the clock |
| OK | 81 | Remember songs I skip off: nothing is kept |

## tests/slide-paging.test.mjs

[Testquelle](../tests/slide-paging.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 21 | a notched wheel's turn and a touchpad's stream are told apart |
| OK | 29 | one swipe, however long it glides, is one move |
| OK | 36 | two swipes with a pause between are two moves, either way |
| OK | 44 | a fresh push while the last swipe still glides is the next move |
| OK | 51 | a small nudge isn't a move |
| OK | 56 | landing on the history by a swipe: its glide is swallowed there, the next swipe scrolls |
| OK | 67 | a move made otherwise (a notch, the stop at the history's top): the rest of the stream is its tail |

## tests/smart-sound.test.mjs

[Testquelle](../tests/smart-sound.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 32 | tempo, energy, key and family as rules |
| OK | 45 | a flowing order: measured songs flow, unmeasured ones behind |
| OK | 54 | a random order holds while the app runs: a play counted doesn't shuffle the list |
| OK | 74 | which smart playlists read play counts (and so change when a play counts) |
| OK | 79 | a skip is leaving within the first half minute, before the song's half; it fades by half in 90 days |

## tests/song-dna-relatives.test.mjs

[Testquelle](../tests/song-dna-relatives.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 29 | a song with several passages comes up once, its passages inside in order |
| OK | 46 | overlapping matches at the same offset are one passage; at another offset they stay two |
| OK | 64 | the kinship: another take, another key, the same album, one long passage, a like run of notes |
| OK | 82 | a short faint likeness is folded away |
| OK | 88 | shifts read the nearer way round |
| OK | 92 | the family over one corner: relatives of relatives, not the song itself, linked through who |
| OK | 116 | an echo mix steps on at a strong passage far enough into the song, never to another take or one it had |
| OK | 134 | where the playhead is inside a passage, the same spot in the other song |
| OK | 142 | short faint passages next to clear ones are left out; alone, the best of them stays |
| OK | 164 | an echo mix at its change: paused it waits, and it goes over only into the song it planned for (Codex, 2026-11-30) |

## tests/song-genres.test.mjs

[Testquelle](../tests/song-genres.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 26 | a choice is the song's genre: the graph's genre by any spelling, a name of its own as given, nothing else |
| OK | 36 | chosen genres win over tags and the album, under any copy's id, and move the song to its new genre page |
| OK | 52 | a genre's mix follows the choices |
| OK | 60 | chosen genres travel with the album edits: read with care, the later choice for a song wins |

## tests/song-info.test.mjs

[Testquelle](../tests/song-info.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 59 | a Genius song as the panel shows it: credits written, produced, then the rest; samples, not covers |
| OK | 80 | only an artist of exactly that name counts; Genius's stand-in pictures are no picture |
| OK | 108 | a hit that only shares the title isn't this artist's song: nothing is told about it, and that's remembered |
| OK | 122 | names match across case, accents, '&' and any script |
| OK | 130 | answers and misses are remembered, an offline moment is not |

## tests/song-replacement.test.mjs

[Testquelle](../tests/song-replacement.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 50 | replaced server MP3 repairs likes, own and Spotify playlists, their order, dates and manual picks |
| OK | 71 | stale entries arriving after the catalog loaded are repaired; deleted playlist membership stays deleted |
| OK | 82 | best reachable quality plays; offline or failed server falls back to local MP3, then recovers |
| OK | 101 | saved queues with vanished IDs resolve current copies without replaying a stale file |
| OK | 113 | equal lossless quality prefers local even if compressed FLAC sizes differ |
| OK | 120 | Spotify auto-completion notices a replacement with unchanged catalog size |

## tests/sound-adopt.test.mjs

[Testquelle](../tests/sound-adopt.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 68 | taken in: a file isn't measured again, a server song keeps what came, the odd ones are left out |

## tests/sound-analysis.test.mjs

[Testquelle](../tests/sound-analysis.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 56 | tempo of steady beats, at their real speed and not double or half |
| OK | 63 | no steady beat, no tempo |
| OK | 69 | held chords without a beat have no tempo and little energy |
| OK | 75 | the key of a chord progression, major and minor |
| OK | 84 | an even chroma has no clear key |
| OK | 88 | silence at the ends is measured, and how loud the song starts and ends |
| OK | 100 | busy and loud is more energetic than quiet and sparse |
| OK | 107 | a silent file has no facts to speak of |
| OK | 114 | long work lets others in between |

## tests/sound-match.test.mjs

[Testquelle](../tests/sound-match.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 15 | keys on the Camelot wheel |
| OK | 26 | a key as the app's language says it: in German B is H, B♭ is B, minor keys small |
| OK | 42 | neighbours on the wheel: one step round, or the relative key |
| OK | 52 | tempo: half and double time count as the same when asked |
| OK | 59 | matching by both: the tempo window and the key rule decide, the closer the higher |
| OK | 75 | tempo alone ignores the key; key alone ignores the tempo; energy can lead the way |
| OK | 85 | the mixes made from how songs sound |

## tests/sound-share-sync.test.mjs

[Testquelle](../tests/sound-share-sync.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 105 | the computer's measurements and keys reach the laptop, a key given back is given back on both |
| OK | 151 | a service from before the sound documents: they stay on each device, the rest syncs on |

## tests/sound-share.test.mjs

[Testquelle](../tests/sound-share.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 16 | a song's key: a server song by its id, a file by artist, title and length |
| OK | 27 | a measurement travels short and comes back as it was; one from a stretch keeps its ends unknown |
| OK | 36 | documents from the service are read with care |
| OK | 55 | two copies of the measurements become the same one on every device, whichever way they meet |
| OK | 70 | keys set by hand: the later one wins, a key given back stays given back |
| OK | 79 | a device's own: copies under their songs' keys; what the others tell is taken in only where it's new here |
| OK | 97 | keys set elsewhere reach the copies here, by moment; given back elsewhere, given back here |
| OK | 111 | the sound documents are synced like the library's, but a service without them isn't called too old |
| OK | 118 | a server song is also looked for under its artist, title and length, where a computer measured it as a file |
| OK | 125 | the phone finds what the computer measured of a file under the server copy it plays |

## tests/sound-skip.test.mjs

[Testquelle](../tests/sound-skip.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 69 | a file FFmpeg can't read is left until it changes, and counted; a file that isn't there only for now |

## tests/spotify-import.test.mjs

[Testquelle](../tests/spotify-import.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 34 | CSV: quotes, commas and line breaks inside fields, a BOM and a semicolon separator |
| OK | 39 | an Exportify export comes out newest like first, artists split |
| OK | 48 | Spotify's YourLibrary.json keeps the file's order and has no dates |
| OK | 62 | a file that isn't a Liked Songs export says so |
| OK | 67 | the same song listed twice under one URI counts once |
| OK | 77 | same title and artist is a match — Spotify's "- Remastered" and a leading "The" don't matter |
| OK | 83 | a differing title suffix, length or artist spelling asks the user |
| OK | 104 | among several copies the one on the same album wins |
| OK | 113 | a song nowhere in the library is missing |
| OK | 121 | decisions settle uncertain rows and follow the song into a fresh export |
| OK | 147 | Add lays out the matches, plus liked songs still to check in their Spotify place |
| OK | 163 | a song without a URI is known by its title and artists |
| OK | 169 | the shopping list opens in Excel: BOM, semicolons, quoted fields, Spotify links |
| OK | 181 | a playlist's Exportify CSV keeps the playlist's order and is named after its file |
| OK | 190 | Spotify's Playlist1.json: every playlist with songs, in order — local files too, episodes not |
| OK | 217 | a playlist after an import: Spotify's order first, songs added in ByTune after, each song once |
| OK | 231 | a song found later goes to its place in the export |
| OK | 239 | the first songs of an export go on top; songs added here stay where they are |
| OK | 245 | a song taken out by hand stays out |
| OK | 252 | songs to check and songs still missing wait |
| OK | 260 | an arrangement made since stays: the new song follows the song before it, wherever that went |
| OK | 266 | a song already there under another copy counts as there |
| OK | 276 | a previously imported song's vanished ID is replaced in place, without re-adding removed songs |
| OK | 289 | Spotify finds a soundtrack song after title attribution and artist separators changed |
| OK | 307 | an export says what it holds: playlists, Liked Songs, or neither |
| OK | 318 | files that come together give every playlist in their order, set the Liked Songs apart, and name what they couldn't read |
| OK | 335 | one file alone is the playlist it was picked as, even Exportify's Liked Songs |
| OK | 341 | one index of the library serves every export matched against the same songs |
| OK | 354 | the songs several playlists miss are listed once, with every playlist that wants them |
| OK | 372 | a playlist brought over beside one of its name gets a name of its own |

## tests/startup.test.mjs

[Testquelle](../tests/startup.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 75 | the stand-in has Electron's faults: an entry under a name isn't openAtLogin, a spaced path isn't found unquoted |
| OK | 83 | off Windows, or a development run: nothing is offered and nothing written |
| OK | 92 | on (installed under a path with a space): the entry under Songsta's name, for this very program, and the switch stays on |
| OK | 101 | switched off in Windows' list it says so; switching it on here allows it again (installed under a path with a space) |
| OK | 109 | off (installed under a path with a space): the entry goes, and an older one of this program under another name with it |
| OK | 92 | on (under a plain path): the entry under Songsta's name, for this very program, and the switch stays on |
| OK | 101 | switched off in Windows' list it says so; switching it on here allows it again (under a plain path) |
| OK | 109 | off (under a plain path): the entry goes, and an older one of this program under another name with it |
| OK | 119 | another program's entry isn't Songsta's |

## tests/stats-reset.test.mjs

[Testquelle](../tests/stats-reset.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 12 | production stats timer stays cleared after the real five-second deadline |
| OK | 41 | reset cancels stats flush and clears cached buckets and play-credit state |

## tests/store-links.test.mjs

[Testquelle](../tests/store-links.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 7 | store searches use the lead artist and title, in the user's country |
| OK | 16 | other countries, a bare language and an unknown place |
| OK | 23 | a title with characters of its own stays one search |

## tests/stream-response-lifecycle.test.mjs

[Testquelle](../tests/stream-response-lifecycle.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 22 | a local audio response survives incoming request completion while the listener reads slowly |
| OK | 27 | closing the actual local audio response promptly releases its file stream |
| OK | 33 | an already flushed upstream write finishes even when its drain event preceded the waiter |
| OK | 50 | a coalesced analysis response is paced before delivery and its final byte promptly finishes HTTP |

## tests/sync-handover-adversarial.test.mjs

[Testquelle](../tests/sync-handover-adversarial.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 37 | handover receipt 'done': only a positive terminal result confirms the transfer |
| OK | 37 | handover receipt 'declined': only a positive terminal result confirms the transfer |
| OK | 37 | handover receipt 'unknown': only a positive terminal result confirms the transfer |
| OK | 37 | handover receipt 'failed': only a positive terminal result confirms the transfer |
| OK | 37 | handover receipt 'missing': only a positive terminal result confirms the transfer |
| OK | 37 | handover receipt 'unsent': only a positive terminal result confirms the transfer |
| OK | 37 | handover receipt 'unexpected': only a positive terminal result confirms the transfer |
| OK | 37 | handover receipt '': only a positive terminal result confirms the transfer |
| OK | 43 | handover compatibility: no service receipts retains send-only behaviour |
| OK | 43 | handover compatibility: older target retains send-only behaviour |
| OK | 50 | handover receipt network: an indeterminate delivery preserves the existing compatibility contract |
| OK | 50 | handover receipt timeout: an indeterminate delivery preserves the existing compatibility contract |
| OK | 56 | handover refuses to leave a command when publishing queue fails |
| OK | 56 | handover refuses to leave a command when publishing position fails |
| OK | 62 | switching services republishes an unchanged queue and position on the new service |
| OK | 68 | a handover after switching services publishes its queue before the command |
| OK | 74 | the first routine playback update on a new service is not held back by the old service's timer |
| OK | 79 | polling rest on the same connection retains a successfully sent playback note |
| OK | 85 | an absent device on the new service does not inherit the previous device's capabilities |
| OK | 90 | a mismatched queue on a new service cannot reuse the previous service's waiting marker |

## tests/sync-listens-durable.test.mjs

[Testquelle](../tests/sync-listens-durable.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 58 | a play whose write fails is stored by the next try, once, also after a restart |
| OK | 88 | a line cut short by a broken write doesn't swallow the next play |
| OK | 101 | plays standing twice in the file count once |
| OK | 112 | taking a device's plays out can be tried again after a failed write |

## tests/sync-search.test.mjs

[Testquelle](../tests/sync-search.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 94 | never found here: looked for once at the start, then nothing, whatever happens on the device |
| OK | 111 | a service started later is found when asked, and from then on it's known |
| OK | 128 | a new address, or the next start, looks again |
| OK | 143 | a known service that's away for a while is retried and back within seconds, as before |

## tests/sync-service-version.test.mjs

[Testquelle](../tests/sync-service-version.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 47 | the service says its version and documents, without a login |
| OK | 57 | a service from before the library's documents is too old; one that says nothing usable can't be judged |
| OK | 111 | linked: what the service says is asked once per start |
| OK | 125 | linked to an old service: it's found too old |
| OK | 133 | not linked: no service answers, and nothing is asked of it beyond looking for it |

## tests/sync-service.test.mjs

[Testquelle](../tests/sync-service.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 83 | anyone may ask whether it's there, nothing else without a login |
| OK | 89 | each Jellyfin user has their own documents |
| OK | 97 | a login asks Jellyfin once in a while, not at every request |
| OK | 105 | an API key names its user, and that user must exist |
| OK | 115 | Jellyfin being away isn't a rejected login |
| OK | 123 | a playlists write must be built on the current revision |
| OK | 133 | what isn't a document or isn't known is refused |
| OK | 144 | a long poll answers at once when behind, and the moment something changes |
| OK | 158 | a long poll ends when its wait runs out |
| OK | 163 | everything is still there after a restart |
| OK | 174 | the last versions of the playlists stay on disk, not more |
| OK | 271 | a playlist made on one device arrives on the other, in its order, without being asked |
| OK | 282 | changes go both ways while both are running |
| OK | 295 | edits made apart meet when both are back |
| OK | 312 | a playlist deleted on one device goes on the other and doesn't come back |
| OK | 328 | a device that isn't playing continues from where the other stopped |
| OK | 345 | a device that is playing isn't interrupted, and looks again when it comes to the front |
| OK | 362 | without the service the engine says so and keeps trying |
| OK | 385 | no word from the service for a while: nobody counts as around, until it answers again |
| OK | 438 | a refused login isn't asked again at once |
| OK | 456 | the service is looked for on Jellyfin's host |
| OK | 463 | behind https it shares Jellyfin's name: a tunnel has one door |
| OK | 469 | the service answers under that path as well |
| OK | 479 | a service from before the likes document is no reason to stop syncing |
| OK | 512 | the computer's order of Liked Songs reaches the phone, and only one way |
| OK | 558 | devices say what they're doing, and each hears of the others through the long poll |
| OK | 577 | a command waits for its device and is handed over once |
| OK | 626 | one device sees what the other plays and steers it |
| OK | 651 | a device takes over from another: where that one stands, then playing |
| OK | 676 | no hand-over until where the device stands is stored: the music stays where it is |
| OK | 704 | a take-over without the other device's word doesn't start what this device had before |
| OK | 729 | a long list goes ahead as the queue document, and its command brings the songs along |
| OK | 749 | two pending enqueue lists keep their own songs when both senders have the same time |
| OK | 777 | muted songs are one list for all devices: the newer one wins |
| OK | 818 | who's around: an answer to an earlier question arriving after a newer one doesn't set the screen back |
| OK | 861 | an observer ignores a delayed device list and sees a third device's real skip back |
| OK | 910 | where the music stands: an older note arriving after a newer one isn't gone on from |
| OK | 938 | a hand-over that arrives late, after a newer word from a third device, starts nothing |
| OK | 980 | a hand-over still goes on when the device that handed over said something newer since |
| OK | 1026 | a hand-over whose word on where the music stands is from another device by now starts nothing |
| OK | 1042 | a hand-over the service stumbles on is tried again, and the commands after it still arrive |
| OK | 1057 | a hand-over that keeps failing doesn't take the pause behind it along |
| OK | 1071 | two lists sent in the same millisecond never run as the same list twice |
| OK | 1108 | a document file the service can't read goes on from its newest kept version, not as an empty one |
| OK | 1123 | without a kept version, a document the apps merge stays shut, and the rest goes on |
| OK | 1140 | a command taken on is still there after a restart, and one taken isn't handed over again |
| OK | 1150 | a list the service stumbles on is asked for again, and the word behind it still arrives |
| OK | 1193 | a word sent again with the same id is there once; kept until the device says it's done, and what came of it stays a while |
| OK | 1213 | a list of songs in a place of its own: there for a while, its id and its songs checked |
| OK | 1224 | an answer lost on the way to the device taking its words loses nothing: it takes them again and does each once |
| OK | 1249 | a word whose answer got lost on the way is sent again: the sender knows it arrived, and it arrives once |
| OK | 1270 | a hand-over the other device can't play is declined, and the device that handed over hears so |
| OK | 1284 | a list for an app not known to take lists of their own goes where it always looked as well; for one that does, only to its own place |
| OK | 1311 | a hand-over goes on from the very queue it was made with, whatever another device writes to the queue document meanwhile |
| OK | 1342 | the device that handed over moved on to another song meanwhile: the target goes on from where it is now, not from the song it left |
| OK | 1403 | two computers change Liked Songs' order on the same revision: both changes stay, and each takes the order put together |
| OK | 1426 | a word on where the music stands that came with another list in the queue document waits for its own list, and isn't taken with only its song |
| OK | 1446 | a word whose list doesn't come back while the word moves on is taken as before, so nothing hangs |
| OK | 1462 | three controllers converge on three independent favorite swaps from one revision |
| OK | 1478 | a restarted target executes a next command only once across a missing receipt |
| OK | 1510 | a started word that comes out the same however often it's done (a step from a named entry) runs again after a restart; the receipt follows |
| OK | 1534 | losing the first start response keeps the next queued command executable |
| OK | 1558 | a guarded step whose start response was lost still reaches the player once |
| OK | 1581 | a cold target retains its pending step until health recovers |
| OK | 1581 | a cold target retains its pending step until health recovers across a restart |
| OK | 1618 | a phone's like of its own file reaches the order every device shares, and so does taking it back; the computer's likes stay (Codex, 2026-11-30) |
| OK | 1681 | a like the phone put in and takes back goes out even when another device writes in between and the phone tries again (Codex, 2026-11-30) |

## tests/sync-session-lifecycle.test.mjs

[Testquelle](../tests/sync-session-lifecycle.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 32 | sync stopped: delayed playlists response cannot apply data or send follow-up requests |
| OK | 32 | sync stopped: delayed likes response cannot apply data or send follow-up requests |
| OK | 32 | sync stopped: delayed muted response cannot apply data or send follow-up requests |
| OK | 32 | sync stopped: delayed order response cannot apply data or send follow-up requests |
| OK | 32 | sync stopped: delayed devices response cannot apply data or send follow-up requests |
| OK | 32 | sync stopped: delayed listens response cannot apply data or send follow-up requests |
| OK | 32 | sync stopped: delayed playback response cannot apply data or send follow-up requests |
| OK | 52 | sync stopped during local history hydration: its pending batch is not uploaded afterwards |
| OK | 60 | sync stopped during library application: a merged document is not uploaded afterwards |
| OK | 68 | sync stopped during feature discovery: queued device commands are cancelled |
| OK | 76 | a service upgraded after a missing Replay document is checked again after restarting sync |
| OK | 90 | switching the service invalidates old replies and reads documents even when revisions match |
| OK | 111 | an explicitly stopped engine cannot send commands or flush playback until enabled again |
| OK | 119 | resting only the poll still permits a local playback flush |
| OK | 127 | stopping during a received command prevents the remainder of its round reaching a new service |
| OK | 143 | a new connection's device commands do not wait for an unresponsive previous connection |

## tests/test-reporting.test.mjs

[Testquelle](../tests/test-reporting.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 7 | test documentation: structured results distinguish pass, failure, skip and TODO |
| OK | 14 | test documentation: the catalog contains every result and escapes Markdown table cells |
| OK | 19 | test documentation: an incomplete report cannot be presented as a completed run |

## tests/track-columns.test.mjs

[Testquelle](../tests/track-columns.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 20 | the columns stand as they come, the time last, until one is moved |
| OK | 33 | a saved order that misses a column puts it where it belongs in a row |
| OK | 42 | a click on a name: that order, the other way round, then the list's own again |
| OK | 54 | songs order by a column's words and numbers, those without one at the end |
| OK | 69 | one album's songs keep their disc and track order under an album or artist order |
| OK | 77 | the added order gives undated songs the place their list put them in |
| OK | 88 | quality and release days order as numbers |
| OK | 95 | tempo, key and time listened order as numbers; unmeasured songs go last, unplayed ones count as none |
| OK | 113 | the flowing order is the list's flow, turned round when asked; without a flow the list stays |
| OK | 123 | the search takes every word, wherever it stands, without accents |

## tests/transliterate.test.mjs

[Testquelle](../tests/transliterate.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 5 | Russian reads the way song titles spell it |
| OK | 15 | capitals stay capitals; Latin, digits and punctuation pass through |
| OK | 22 | Ukrainian, Bulgarian and Serbian letters read as their own languages do |
| OK | 29 | only text with Cyrillic in it gets a Latin line |

## tests/tv-remote.test.mjs

[Testquelle](../tests/tv-remote.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 79 | SHA-256 by hand says what the real one says |
| OK | 87 | this app's certificate is a real one: self-signed, ten years, the key inside fits |
| OK | 100 | the code: its first byte is a check, the rest goes into the hash with both keys |
| OK | 173 | pairing from start to end: the code typed goes back right, and the TV takes it |
| OK | 189 | the TV turning a code down is said as such |
| OK | 229 | how a TV stands: what's on it, and it answers its pings along the way |
| OK | 240 | an app open means somebody may be watching; Cast sitting there doesn't |
| OK | 256 | switching off: the power key once, when it's on |
| OK | 264 | one that's off already gets no key: the key is a toggle |
| OK | 273 | nobody there: it says so instead of hanging |
| OK | 280 | messages arrive however the network cuts them |

## tests/unified-analysis.test.mjs

[Testquelle](../tests/unified-analysis.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 29 | unified keys: all twelve major and twelve minor reference progressions retain their known key |
| OK | 36 | unified keys: leading silence and longer chords preserve all twenty-four reference keys |
| OK | 42 | unified keys: tonal passages outside the old middle-two-minute crop still determine the key |
| OK | 49 | unified keys: clearly different equally long key regions remain a changing/uncertain result |
| OK | 54 | unified keys: inaudible tonal tails cannot outweigh the audible song |
| OK | 61 | unified full stream: steady tempos stay correct across thirty-second processing boundaries |
| OK | 71 | unified full stream: empty, silent and nonfinite PCM never publishes invalid facts |
| OK | 77 | unified keys: unpitched broadband noise has no claimed tonality |
| OK | 81 | unified full stream: arbitrary PCM chunk boundaries preserve both ends, tone and tempo |
| OK | 87 | unified full stream: a long song uses its real end and harmonic regions over the whole recording |
| OK | 92 | unified index: one FFmpeg read commits DNA and complete sound facts together and reuses them after restart |
| OK | 101 | unified index: old DNA remains usable, then a single upgrade fills sound facts |
| OK | 109 | unified index: corrupt cached sound is rebuilt while valid DNA stays available |
| OK | 118 | unified index: cancellation publishes neither half a sound measurement nor an incomplete DNA row |
| OK | 121 | unified sync: full versioned results replace old and provisional data in either arrival order |

## tests/unified-coordinator.test.mjs

[Testquelle](../tests/unified-coordinator.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 25 | shared coordinator: simultaneous sound and DNA starts use one worker and publish both consumers |
| OK | 28 | shared coordinator: sources queue behind one another and duplicate starts join the same task |
| OK | 31 | shared coordinator: cancelling a queued source cannot start its decoder after another source finishes |
| OK | 34 | shared coordinator: reset before worker creation prevents late background work |
| OK | 37 | shared coordinator: a worker failure releases the queue and a later source can recover |
| OK | 40 | shared coordinator: a full server result replaces a provisional excerpt and rejects its late replacement |
| OK | 44 | shared coordinator: a synced versioned excerpt still schedules full analysis of the local recording |
| OK | 52 | shared coordinator: an obsolete server scope cannot publish its completed analysis into a new login |

## tests/window-place.test.mjs

[Testquelle](../tests/window-place.test.mjs)

| Ergebnis | Zeile | Prüffall |
|---|---:|---|
| OK | 21 | what was written down is read as a place, and nonsense as none |
| OK | 29 | a window left on the second screen comes back there, maximized or not |
| OK | 36 | its screen unplugged: no place, so it opens as on the first day |
| OK | 41 | a window larger than today's screen is cut to it, with its top edge in reach |
| OK | 49 | a sliver left on a screen doesn't count as being there |
| OK | 54 | a window filling the second screen, whose own bounds still lie on the main one, is written down on the second |
| OK | 67 | back from the taskbar on the other screen is told apart from staying |
| OK | 75 | own bounds reaching over the border into the main screen count as astray and are pulled whole onto the second |
