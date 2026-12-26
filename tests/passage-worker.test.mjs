// What the analysis knows already is handed over by the hundred, whole and in order, before the pass says it's done (electron/passage-worker.ts).
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { DatabaseSync } from "node:sqlite";
import { build } from "esbuild";
import { root } from "./qa-replay-harness.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "songsta-passage-worker-"));
test.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
const worker = path.join(dir, "passage-worker.cjs");
await build({ entryPoints: [path.join(root, "electron/passage-worker.ts")], bundle: true, platform: "node", format: "cjs", outfile: worker, external: ["electron"] });
const facts = (bpm) => ({ bpm, key: 0, minor: false, energy: .5, loudness: -12, introSilence: 0, outroSilence: 1, headDb: -12, tailDb: -120, analysisVersion: 2, keyConfidence: .8, keyAgreement: 1, keyWindows: 8, keyStatus: "known" });

/** The worker's messages for one job over an index that holds `known` songs. */
async function run(known, tracks, request) {
  const file = path.join(dir, `${Math.random().toString(36).slice(2)}.sqlite`);
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE songs(id TEXT PRIMARY KEY, sig TEXT NOT NULL, sections BLOB NOT NULL, prints BLOB NOT NULL, sound TEXT, sound_version INTEGER)");
  const write = db.prepare("INSERT INTO songs VALUES(?,?,?,?,?,?)");
  db.exec("BEGIN");
  for (const [i, t] of known.entries()) write.run(t.id, t.sig, new Uint8Array(0), new Uint8Array(0), JSON.stringify(facts(60 + (i % 100))), 2);
  db.exec("COMMIT");
  db.close();
  const said = [];
  await new Promise((resolve, reject) => {
    const w = new Worker(worker, { workerData: { file, tracks, request } });
    w.on("message", (m) => said.push(m));
    w.once("error", reject);
    w.once("exit", resolve);
  });
  return said;
}
const songs = (n) => Array.from({ length: n }, (_, i) => ({ id: `local:${String(i).padStart(4, "0")}`, sig: `v${i}`, title: `Song ${i}`, group: `g${i}` }));

test("a known library arrives whole, in order and in few messages, before the result", async () => {
  const list = songs(1234);
  const said = await run(list, list, { action: "scan", ffmpeg: "missing-program", source: "local" });
  const batches = said.filter((m) => m.sounds);
  assert.deepEqual(batches.flatMap((m) => m.sounds.map((s) => s.id)), list.map((t) => t.id));
  assert.deepEqual(batches.flatMap((m) => m.sounds.map((s) => s.sig)), list.map((t) => t.sig));
  assert.equal(batches[0].sounds[7].facts.bpm, 67);
  assert.ok(batches.length <= 13, `${batches.length} messages`);
  assert.equal(said.findIndex((m) => m.value), said.length - 1, "the result comes last");
  assert.equal(said.at(-1).value.indexed, 1234);
});

test("what was known before a song that can't be read is told before that song's failure", async () => {
  const list = songs(6).map((t, i) => (i === 3 ? { ...t, path: path.join(dir, "absent.flac") } : t));
  const said = await run(list.filter((_, i) => i !== 3), list, { action: "scan", ffmpeg: "missing-program", source: "local" });
  const failed = said.findIndex((m) => m.failed);
  assert.equal(said[failed].failed.id, list[3].id);
  assert.deepEqual(said.slice(0, failed).flatMap((m) => m.sounds ?? []).map((s) => s.id), list.slice(0, 3).map((t) => t.id));
  assert.deepEqual(said.slice(failed).flatMap((m) => m.sounds ?? []).map((s) => s.id), list.slice(4).map((t) => t.id));
  assert.equal(said.at(-1).value.failed, 1);
});

test("other questions hand over no sounds", async () => {
  const list = songs(40);
  const said = await run(list, list, { action: "status", source: "local" });
  assert.deepEqual(Object.keys(said[0]), ["value"]);
  assert.equal(said.length, 1);
});
