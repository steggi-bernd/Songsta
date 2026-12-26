import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { build } from "esbuild";
import { root } from "./qa-replay-harness.mjs";
const require = createRequire(import.meta.url);
const out = await build({ stdin: { contents: 'export * from "./electron/passage-worker";export * from "./electron/passage-analysis";', resolveDir: root, loader: "ts" }, bundle: true, platform: "node", format: "cjs", write: false });
const module = { exports: {} }; vm.runInNewContext(out.outputFiles[0].text, { module, exports: module.exports, require, console, Buffer, setTimeout, clearTimeout }, { filename: "qa-passage-index.cjs" });
const { runIndex, PassageAnalysis, PASSAGE_RATE: rate, STRIDE } = module.exports;
const samples = new Float32Array(rate * 24);
for (let i = 0; i < samples.length; i++) { const beat = Math.floor(i / (rate / 4)), age = i / rate % .25; samples[i] = [140, 500, 1250, 2600].reduce((sum, f, n) => sum + Math.sin(2 * Math.PI * f * 2 ** (((beat * (n + 3) + n * 7) % 12) / 12) * i / rate) * Math.exp(-age * (n + 2)), 0) / 7; }
const analysis = new PassageAnalysis(); analysis.push(samples); const descriptor = analysis.finish();
function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "songsta-index-qa-")), file = path.join(dir, "index.sqlite");
  const db = new DatabaseSync(file); db.exec("CREATE TABLE songs(id TEXT PRIMARY KEY,sig TEXT NOT NULL,sections BLOB NOT NULL,prints BLOB NOT NULL)"); db.close();
  return { dir, file, seed(rows) { const db = new DatabaseSync(file); try { const write = db.prepare("INSERT OR REPLACE INTO songs VALUES(?,?,?,?)"); for (const row of rows) write.run(row.id, row.sig ?? "v1", row.sections ?? descriptor.sections, row.prints ?? new Uint8Array(descriptor.prints.buffer)); } finally { db.close(); } },
    run(tracks, request, progress = () => {}, signal) { return runIndex(file, tracks, request, progress, signal); },
    close() { assert.equal(path.dirname(path.resolve(dir)), path.resolve(os.tmpdir())); fs.rmSync(dir, { recursive: true, force: true }); } };
}
function wav(file) {
  const data = Buffer.from(Int16Array.from(samples, value => Math.round(value * 32767)).buffer), header = Buffer.alloc(44);
  header.write("RIFF"); header.writeUInt32LE(36 + data.length, 4); header.write("WAVEfmt ", 8); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22); header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write("data", 36); header.writeUInt32LE(data.length, 40); fs.writeFileSync(file, Buffer.concat([header, data]));
}
const clip = samples.slice(7 * rate, 16 * rate);
const withFfmpeg = { skip: spawnSync("ffmpeg", ["-version"], { windowsHide: true }).status !== 0 && "FFmpeg isn't installed" };

test("passage index: truncated descriptors are unindexed and cannot permanently masquerade as finished", async () => {
  const h = fixture(); try { const tracks = [{ id: "local:a", sig: "v1" }, { id: "local:b", sig: "v1" }]; h.seed([{ ...tracks[0], sections: new Uint8Array(STRIDE - 1) }, { ...tracks[1], prints: new Uint8Array(3) }]); assert.equal((await h.run(tracks, { action: "status" })).indexed, 0); } finally { h.close(); }
});
test("passage index: one damaged fingerprint cannot break recognition of valid recordings", async () => {
  const h = fixture(); try { const tracks = [{ id: "local:valid", sig: "v1" }, { id: "local:broken", sig: "v1" }]; h.seed([tracks[0], { ...tracks[1], prints: new Uint8Array(3) }]); const answer = await h.run(tracks, { action: "recognize", audio: clip }); assert.equal(answer.hits[0]?.id, "local:valid"); } finally { h.close(); }
});
test("passage index: merged copies of one recording are one recognition candidate", async () => {
  const h = fixture(); try { const tracks = ["local:a", "ss:copy"].map(id => ({ id, sig: "v1", group: "same-recording" })); h.seed(tracks); const answer = await h.run(tracks, { action: "recognize", audio: clip }); assert.equal(answer.hits.length, 1, "two copies are not two ambiguous different recordings"); } finally { h.close(); }
});
test("passage index: similar-passage search excludes other copies of its own seed", async () => {
  const h = fixture(); try { const tracks = [{ id: "local:a", sig: "v1", group: "same" }, { id: "ss:copy", sig: "v1", group: "same" }, { id: "ss:other", sig: "v1", group: "other" }]; h.seed(tracks); const answer = await h.run(tracks, { action: "similar", id: "local:a", seconds: 4, mode: "harmony" }); assert.ok(answer.hits.length); assert.ok(answer.hits.every(hit => hit.id === "ss:other")); } finally { h.close(); }
});
test("passage index: damaged descriptors are rebuilt even with an unchanged audio signature", withFfmpeg, async () => {
  const h = fixture(); try { const file = path.join(h.dir, "audio.wav"); wav(file); const track = { id: "local:a", sig: "v1", path: file }; h.seed([{ ...track, sections: new Uint8Array(3) }]); const answer = await h.run([track], { action: "scan", ffmpeg: "ffmpeg", source: "local" }); assert.equal(answer.failed, 0); assert.equal((await h.run([track], { action: "dna", id: track.id })).indexed, true); const db = new DatabaseSync(h.file); try { assert.equal(db.prepare("SELECT length(sections) AS n FROM songs").get().n % STRIDE, 0); } finally { db.close(); } } finally { h.close(); }
});
test("passage index: cancellation preserves committed songs and never writes an unfinished one", async () => {
  const h = fixture(); try { const tracks = [{ id: "local:kept", sig: "v1" }, { id: "local:next", sig: "v1", path: "must-not-be-opened" }]; h.seed([tracks[0]]); const controller = new AbortController(); controller.abort(); const answer = await h.run(tracks, { action: "scan", ffmpeg: "missing-program", source: "local" }, () => {}, controller.signal); assert.equal(answer.indexed, 1); assert.equal(answer.failed, 0); assert.equal((await h.run(tracks, { action: "dna", id: tracks[0].id })).indexed, true); } finally { h.close(); }
});
test("passage index: source cleanup cannot erase a different library's analysis", async () => {
  const h = fixture(); try { const tracks = [{ id: "local:gone", sig: "v1" }, { id: "ss:kept", sig: "v1" }]; h.seed(tracks); await h.run(tracks.slice(1), { action: "scan", source: "local", ffmpeg: "missing-program" }); assert.equal((await h.run(tracks.slice(1), { action: "dna", id: "ss:kept" })).indexed, true); assert.equal((await h.run(tracks, { action: "status", source: "local" })).indexed, 0); } finally { h.close(); }
});
test("passage index: replacing audio invalidates DNA, similarity and recognition until reanalysis", async () => {
  const h = fixture(); try { const old = { id: "local:a", sig: "v1" }; h.seed([old]); const changed = [{ ...old, sig: "v2" }]; assert.equal((await h.run(changed, { action: "dna", id: old.id })).indexed, false); assert.equal((await h.run(changed, { action: "similar", id: old.id, seconds: 0, mode: "harmony" })).indexed, false); assert.equal((await h.run(changed, { action: "recognize", audio: clip })).hits.length, 0); } finally { h.close(); }
});
test("passage index: an unreadable song does not block the rest and progress stays consistent", withFfmpeg, async () => {
  const h = fixture(); try { const file = path.join(h.dir, "audio.wav"); wav(file); const tracks = [{ id: "local:bad", sig: "v1", path: path.join(h.dir, "absent.wav") }, { id: "local:good", sig: "v1", path: file }], progress = []; const answer = await h.run(tracks, { action: "scan", source: "local", ffmpeg: "ffmpeg" }, s => progress.push(s)); assert.equal(answer.indexed, 1); assert.equal(answer.failed, 1); assert.equal(answer.running, false); for (const s of progress) { assert.ok(s.indexed >= 0 && s.indexed <= s.total); assert.ok(s.bytes >= 0); } assert.equal((await h.run(tracks.slice(1), { action: "scan", source: "local", ffmpeg: "missing-program" })).failed, 0); } finally { h.close(); }
});
