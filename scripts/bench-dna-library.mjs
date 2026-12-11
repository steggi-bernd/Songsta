/** Worst-case synthetic library: many distinct recordings share a strong 64-second motif. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const { runIndex } = createRequire(import.meta.url)("../dist-electron/passage-worker.js");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "songsta-dna-scale-")), file = path.join(dir, "index.sqlite");
const reports = [];
try {
  const db = new DatabaseSync(file); db.exec("CREATE TABLE songs(id TEXT PRIMARY KEY,sig TEXT NOT NULL,sections BLOB NOT NULL,prints BLOB NOT NULL)");
  const notes = [0, 3, 7, 2, 4, 8, 3, 6, 7, 0, 2, 9, 1, 5, 10, 6], sections = new Uint8Array(16 * 96);
  for (let n = 0; n < 64; n++) sections[Math.floor(n / 4) * 96 + (n % 4) * 12 + notes[n % 16]] = 255;
  const tracks = Array.from({ length: 5000 }, (_, n) => ({ id: "local:" + n.toString(16).padStart(16, "0"), sig: "v1" }));
  const insert = db.prepare("INSERT INTO songs VALUES(?,?,?,?)"); db.exec("BEGIN"); for (const t of tracks) insert.run(t.id, t.sig, sections, new Uint8Array()); db.exec("COMMIT"); db.close();
  for (const size of [100, 1000, 5000]) {
    const began = performance.now(); const result = await runIndex(file, tracks.slice(0, size), { action: "dna", id: tracks[0].id }, () => {});
    if (!result.indexed || result.compared !== size - 1 || result.matches.length < size - 1) throw Error("Missing comparison at library size " + size);
    if (result.matches.some(m => !Number.isFinite(m.strength) || m.a < 0 || m.b < 0 || m.length <= 0 || m.a + m.length > 64 || m.b + m.length > 64)) throw Error("Invalid passage at library size " + size);
    const report = { tracks: size, compared: result.compared, matches: result.matches.length, ms: Math.round(performance.now() - began), peakRssMiB: Math.round(process.resourceUsage().maxRSS / 1024) }; reports.push(report); console.log(JSON.stringify(report));
  }
  fs.writeFileSync(path.join(root, ".test-build", "qa-dna-scale.json"), JSON.stringify({ pass: true, synthetic: true, reports }, null, 2));
} finally {
  if (path.dirname(path.resolve(dir)) !== path.resolve(os.tmpdir())) throw Error("Unexpected benchmark directory");
  fs.rmSync(dir, { recursive: true, force: true });
}
