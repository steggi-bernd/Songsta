import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
export const root = fileURLToPath(new URL("../", import.meta.url));
export function area(file) {
  const name = path.basename(file);
  if (/^(ha-|integrations\.)/.test(name)) return "Home Assistant und Smart-Home-Schnittstellen";
  if (/^(replay-|phone-replay-|listens|listen-|listening-history|sync-listens-|phone-listen|phone-played|stats-reset|skips-watch)/.test(name)) return "Replay und Hörhistorie";
  if (/^(unified-|passage-|song-dna-|dna-|analysis-|sound-|server-sound|server-analysis-|browser-analysis|camelot-)/.test(name)) return "Song DNA und Audioanalyse";
  if (/^(audio-|automix-|gapless|continuity|repeat-single|phone-player|phone-playing|phone-quality|smart-sound|seek-bar)/.test(name)) return "Wiedergabe und Audioausgabe";
  if (/^(profiles-|home-link|home-sync|share-switch)/.test(name)) return "Profile und Haushalt";
  if (/^(sync-|playlist-sync|favorite-sync|deletion-|command-order|phone-outbox|phone-library-outbox|phone-net-gate|server-sync)/.test(name)) return "Synchronisierung";
  if (/^(cast|device-|group-sync|tv-remote|peer-songs)/.test(name)) return "Geräte, Cast und gemeinsame Wiedergabe";
  if (/^(backup-|archive-|persist-|restore-|reset-|shutdown-|data-|phone-backup)/.test(name)) return "Speicherung, Backup und Wiederherstellung";
  if (/^(ipc-|privacy-|security-|net-|firewall)/.test(name)) return "Schnittstellen und Zugriffsschutz";
  if (/^(app-update|new-version|release-|startup|linux-|mac-|window-)/.test(name)) return "Start, Updates und Plattformen";
  if (/^(test-reporting)/.test(name)) return "Testwerkzeuge";
  return "Bibliothek, Suche, Oberfläche und Metadaten";
}
const escape = text => String(text).replaceAll("|", "\\|").replace(/[\r\n]/g, " ");
export function catalog(report) {
  if (report.schemaVersion !== 1 || !Array.isArray(report.cases) || !report.summary?.counts) throw Error("No complete structured test report");
  const files = new Map(), areas = new Map();
  for (const row of report.cases) {
    const file = row.file ?? "unknown"; const rows = files.get(file) ?? []; rows.push(row); files.set(file, rows);
    const name = area(file), counts = areas.get(name) ?? { tests: 0, passed: 0, failed: 0, skipped: 0, todo: 0 };
    counts.tests++; counts[row.status]++; areas.set(name, counts);
  }
  const counts = report.summary.counts;
  const out = ["# Ausgeführter Testkatalog", "", "Automatisch aus dem Node-Testlauf erzeugt. Fachliche Einordnung, native Prüfungen, Fehlerbefunde und Grenzen stehen in [TESTDOKUMENTATION.md](TESTDOKUMENTATION.md).", "", `Lauf: ${report.finishedAt} · ${report.node} · ${report.platform}/${report.arch}.`, "", `Ergebnis: **${counts.passed}/${counts.tests} bestanden**, ${counts.failed ?? report.cases.filter(t => t.status === "failed").length} fehlgeschlagen, ${counts.skipped} übersprungen, ${counts.cancelled} abgebrochen, ${counts.todo} TODO.`, "", `Testdateien: ${files.size}. Quelländerungen während des Laufs: ${report.changedFiles.length}.`, "", "Die Zählung stammt vom Test-Runner. Ein Test kann mehrere Referenzen, Datenkombinationen oder Assertions prüfen. Diese Zahlen sind keine Messung der Codeabdeckung. Die Bereiche dienen der Navigation; einzelne Tests können mehrere Bereiche prüfen.", "", "## Bereiche", "", "| Bereich | Tests | Bestanden | Fehlgeschlagen | Übersprungen/TODO |", "|---|---:|---:|---:|---:|"];
  for (const [name, n] of areas) out.push(`| ${name} | ${n.tests} | ${n.passed} | ${n.failed} | ${n.skipped + n.todo} |`);
  out.push("", "## Dateien", "", "| Datei | Bereich | Tests | Ergebnis |", "|---|---|---:|---|");
  for (const [file, rows] of [...files].sort(([a], [b]) => a.localeCompare(b))) out.push(`| [${file}](../${file}) | ${area(file)} | ${rows.length} | ${rows.every(t => t.status === "passed") ? "Bestanden" : rows.filter(t => t.status !== "passed").map(t => t.status).join(", ")} |`);
  for (const [file, rows] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
    out.push("", `## ${file}`, "", `[Testquelle](../${file})`, "", "| Ergebnis | Zeile | Prüffall |", "|---|---:|---|");
    for (const row of rows) out.push(`| ${row.status === "passed" ? "OK" : row.status} | ${row.line ?? ""} | ${escape(row.name)} |`);
  }
  return out.join("\n") + "\n";
}
export function writeCatalog(report, destination = path.join(root, "docs/TESTKATALOG.md")) {
  fs.writeFileSync(destination, catalog(report));
}
