import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { vmBundle, plain } from "./qa-analysis-harness.mjs";
const api = await vmBundle('export * from "./electron/sound-analysis";export * from "./electron/key-analysis";export * from "./electron/full-sound-analysis";export * from "./electron/passage-worker";export * from "./src/lib/soundShare";', {});
const rate = 11025;
const withFfmpeg = { skip: spawnSync("ffmpeg", ["-version"], { windowsHide: true }).status !== 0 && "FFmpeg isn't installed" };
function progression(tonic = 0, minor = false, hold = 4) {
  const samples = new Float32Array(Math.round(hold * 4 * rate));
  [0, 5, 7, 0].forEach((step, part) => {
    const root = 48 + tonic + step, isMinor = minor && part !== 2;
    for (let n = 0; n < hold * rate; n++) {
      let value = 0;
      for (const semitone of [0, isMinor ? 3 : 4, 7]) for (const harmonic of [1, 2, 3]) value += Math.sin(2 * Math.PI * 440 * 2 ** ((root + semitone - 69) / 12) * harmonic * n / rate) / harmonic ** 2;
      samples[Math.round(part * hold * rate) + n] = value * .07;
    }
  }); return samples;
}
function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "songsta-unified-qa-"));
  return { dir, file: path.join(dir, "index.sqlite"), close() { assert.equal(path.dirname(path.resolve(dir)), path.resolve(os.tmpdir())); fs.rmSync(dir, { recursive: true, force: true }); } };
}
function wav(file, samples) {
  const bytes = Buffer.from(Int16Array.from(samples, value => Math.max(-32767, Math.min(32767, Math.round(value * 32767)))).buffer), header = Buffer.alloc(44);
  header.write("RIFF"); header.writeUInt32LE(36 + bytes.length, 4); header.write("WAVEfmt ", 8); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22); header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write("data", 36); header.writeUInt32LE(bytes.length, 40); fs.writeFileSync(file, Buffer.concat([header, bytes]));
}
test("unified keys: all twelve major and twelve minor reference progressions retain their known key", async () => {
  for (const minor of [false, true]) for (let tonic = 0; tonic < 12; tonic++) {
    const f = await api.analyseSamples(progression(tonic, minor), rate);
    assert.equal(f.key, tonic, `${tonic} ${minor ? "minor" : "major"}: ${JSON.stringify(f)}`); assert.equal(f.minor, minor); assert.equal(f.keyStatus, "known");
  }
});

test("unified keys: leading silence and longer chords preserve all twenty-four reference keys", async () => {
  for (const minor of [false, true]) for (let tonic = 0; tonic < 12; tonic++) {
    const phrase = progression(tonic, minor, 8), samples = new Float32Array(phrase.length + Math.round(7.3 * rate)); samples.set(phrase, samples.length - phrase.length);
    const f = await api.analyseSamples(samples, rate); assert.equal(f.key, tonic, `${tonic} ${minor}: ${JSON.stringify(f)}`); assert.equal(f.minor, minor);
  }
});
test("unified keys: tonal passages outside the old middle-two-minute crop still determine the key", async () => {
  const samples = new Float32Array(240 * rate), phrase = progression(0, false, 8);
  samples.set(phrase); samples.set(phrase, samples.length - phrase.length);
  // An unpitched, changing noise/percussion middle has no representative harmony.
  let seed = 41; for (let n = 60 * rate; n < 180 * rate; n++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; samples[n] = (seed / 2 ** 32 - .5) * .06 * Math.exp(-12 * (n / rate % .5)); }
  const f = await api.analyseSamples(samples, rate); assert.equal(f.key, 0); assert.equal(f.minor, false); assert.ok(f.keyWindows > 4);
});
test("unified keys: clearly different equally long key regions remain a changing/uncertain result", async () => {
  const a = progression(0, false, 8), b = progression(6, false, 8), samples = new Float32Array(a.length + b.length); samples.set(a); samples.set(b, a.length);
  const f = await api.analyseSamples(samples, rate); assert.equal(f.key, -1); assert.ok(["changing", "ambiguous"].includes(f.keyStatus));
});

test("unified keys: inaudible tonal tails cannot outweigh the audible song", async () => {
  const phrase = progression(0, false, 8), quiet = progression(6, false, 32), samples = new Float32Array(quiet.length + phrase.length);
  samples.set(Float32Array.from(quiet, n => n * 1e-4)); samples.set(phrase, quiet.length);
  const f = await api.analyseSamples(samples, rate); assert.equal(f.key, 0); assert.equal(f.minor, false);
  const analysis = new api.FullSoundAnalysis(rate); await analysis.push(Float32Array.from(quiet, n => n * 1e-4)); assert.equal((await analysis.finish()).key, -1);
});

test("unified full stream: steady tempos stay correct across thirty-second processing boundaries", async () => {
  for (const bpm of [90, 120, 128, 150]) {
    const samples = new Float32Array(rate * 95); let seed = 42;
    const noise = () => { seed = Math.imul(seed, 1664525) + 1013904223 >>> 0; return seed / 2 ** 32 - .5; };
    for (let beat = 0; beat * 60 / bpm < 95; beat++) { const at = Math.round(beat * 60 / bpm * rate); for (let n = 0; n < 900 && at + n < samples.length; n++) samples[at + n] += .6 * Math.exp(-n / 160) * (.8 * noise() + .6 * Math.sin(2 * Math.PI * 70 * n / rate)); }
    const analysis = new api.FullSoundAnalysis(rate); for (let at = 0; at < samples.length; at += 17411) await analysis.push(samples.subarray(at, at + 17411));
    const f = await analysis.finish(); assert.ok(Math.abs(f.bpm - bpm) < 1.5, `${bpm} measured as ${f.bpm}`);
  }
});

test("unified full stream: empty, silent and nonfinite PCM never publishes invalid facts", async () => {
  for (const samples of [new Float32Array(), new Float32Array(rate * 35), Float32Array.from({ length: rate * 2 }, (_, n) => n % 2 ? Infinity : NaN)]) {
    const analysis = new api.FullSoundAnalysis(rate); await analysis.push(samples); const f = await analysis.finish(); assert.equal(f.key, -1); assert.equal(f.bpm, 0); assert.equal(api.validCompleteSound(f), true);
  }
});

test("unified keys: unpitched broadband noise has no claimed tonality", async () => {
  let seed = 41; const samples = Float32Array.from({ length: rate * 65 }, () => { seed = Math.imul(seed, 1664525) + 1013904223 >>> 0; return (seed / 2 ** 32 - .5) * .2; });
  const analysis = new api.FullSoundAnalysis(rate); await analysis.push(samples); const f = await analysis.finish(); assert.equal(f.key, -1, JSON.stringify(f));
});
test("unified full stream: arbitrary PCM chunk boundaries preserve both ends, tone and tempo", async () => {
  const phrase = progression(), samples = new Float32Array(phrase.length + rate * 5); samples.set(phrase, rate * 3);
  const answers = [];
  for (const size of [719, 16001, samples.length]) { const analysis = new api.FullSoundAnalysis(rate); for (let at = 0; at < samples.length; at += size) await analysis.push(samples.subarray(at, at + size)); answers.push(plain(await analysis.finish())); }
  assert.deepEqual(answers[0], answers[1]); assert.deepEqual(answers[0], answers[2]); assert.ok(Math.abs(answers[0].introSilence - 3) < .2); assert.ok(Math.abs(answers[0].outroSilence - 2) < .2); assert.equal(answers[0].key, 0, JSON.stringify(answers[0]));
});
test("unified full stream: a long song uses its real end and harmonic regions over the whole recording", async () => {
  const analysis = new api.FullSoundAnalysis(rate), phrase = progression(0, false, 8);
  await analysis.push(phrase); for (let n = 0; n < 8; n++) await analysis.push(new Float32Array(rate * 30)); await analysis.push(phrase); await analysis.push(new Float32Array(rate * 4));
  const f = await analysis.finish(); assert.equal(f.key, 0, JSON.stringify(f)); assert.ok(Math.abs(f.outroSilence - 4) < .3); assert.ok(f.tailDb < -70); assert.equal(f.analysisVersion, api.SOUND_ANALYSIS_VERSION);
});
test("unified index: one FFmpeg read commits DNA and complete sound facts together and reuses them after restart", withFfmpeg, async () => {
  const h = fixture(); try {
    const file = path.join(h.dir, "audio.wav"); wav(file, progression()); const tracks = [{ id: "local:a", sig: "v1", path: file }], measured = [];
    const first = await api.runIndex(h.file, tracks, { action: "scan", source: "local", ffmpeg: "ffmpeg" }, () => {}, undefined, value => measured.push(value));
    assert.equal(first.indexed, 1); assert.equal(first.pendingSound, 0); assert.equal(measured.length, 1); assert.equal(measured[0].facts.key, 0); assert.equal(measured[0].facts.excerpt, undefined);
    const db = new DatabaseSync(h.file); try { const row = db.prepare("SELECT length(sections) AS n,sound,sound_version FROM songs").get(); assert.ok(row.n > 0); assert.equal(row.sound_version, api.SOUND_ANALYSIS_VERSION); assert.equal(JSON.parse(row.sound).key, 0); } finally { db.close(); }
    measured.length = 0; const again = await api.runIndex(h.file, tracks, { action: "scan", source: "local", ffmpeg: "must-not-be-started" }, () => {}, undefined, value => measured.push(value)); assert.equal(again.failed, 0); assert.equal(measured.length, 1, "the JSON sound cache can be recovered without decoding audio again");
  } finally { h.close(); }
});
test("unified index: old DNA remains usable, then a single upgrade fills sound facts", withFfmpeg, async () => {
  const h = fixture(); try { const file = path.join(h.dir, "audio.wav"); wav(file, progression()); const db = new DatabaseSync(h.file); db.exec("CREATE TABLE songs(id TEXT PRIMARY KEY,sig TEXT NOT NULL,sections BLOB NOT NULL,prints BLOB NOT NULL)"); db.prepare("INSERT INTO songs VALUES(?,?,?,?)").run("local:a", "v1", new Uint8Array(96), new Uint8Array()); db.close(); const tracks = [{ id: "local:a", sig: "v1", path: file }];
    assert.equal((await api.runIndex(h.file, tracks, { action: "dna", id: "local:a" }, () => {})).indexed, true);
    assert.equal((await api.runIndex(h.file, tracks, { action: "status", source: "local" }, () => {})).pendingSound, 1);
    const upgraded = await api.runIndex(h.file, tracks, { action: "scan", source: "local", ffmpeg: "ffmpeg" }, () => {}); assert.equal(upgraded.indexed, 1); assert.equal(upgraded.pendingSound, 0);
  } finally { h.close(); }
});

test("unified index: corrupt cached sound is rebuilt while valid DNA stays available", withFfmpeg, async () => {
  const h = fixture(); try {
    const file = path.join(h.dir, "audio.wav"); wav(file, progression()); const tracks = [{ id: "local:a", sig: "v1", path: file }];
    await api.runIndex(h.file, tracks, { action: "scan", source: "local", ffmpeg: "ffmpeg" }, () => {});
    const db = new DatabaseSync(h.file); try { const f = JSON.parse(db.prepare("SELECT sound FROM songs").get().sound); db.prepare("UPDATE songs SET sound=?").run(JSON.stringify({ ...f, energy: null })); } finally { db.close(); }
    const before = await api.runIndex(h.file, tracks, { action: "status", source: "local" }, () => {}); assert.equal(before.indexed, 1); assert.equal(before.pendingSound, 1);
    const measured = [], next = await api.runIndex(h.file, tracks, { action: "scan", source: "local", ffmpeg: "ffmpeg" }, () => {}, undefined, value => measured.push(value)); assert.equal(next.indexed, 1); assert.equal(next.pendingSound, 0); assert.equal(api.validCompleteSound(measured[0].facts), true);
  } finally { h.close(); }
});
test("unified index: cancellation publishes neither half a sound measurement nor an incomplete DNA row", async () => {
  const h = fixture(); try { const controller = new AbortController(); controller.abort(); const measured = []; const result = await api.runIndex(h.file, [{ id: "local:a", sig: "v1", path: "unreadable" }], { action: "scan", ffmpeg: "ffmpeg" }, () => {}, controller.signal, value => measured.push(value)); assert.equal(result.indexed, 0); assert.equal(measured.length, 0); const db = new DatabaseSync(h.file); try { assert.equal(db.prepare("SELECT count(*) AS n FROM songs").get().n, 0); } finally { db.close(); } } finally { h.close(); }
});
test("unified sync: full versioned results replace old and provisional data in either arrival order", () => {
  const full = { bpm: 120, key: 0, minor: false, energy: .5, loudness: -12, introSilence: 0, outroSilence: 1, headDb: -12, tailDb: -100, analysisVersion: api.SOUND_ANALYSIS_VERSION, keyConfidence: .8, keyAgreement: .9, keyWindows: 8, keyStatus: "known" };
  const old = { songs: { a: api.toWireSound({ ...full, analysisVersion: 1, key: 7 }) } }, excerpt = { songs: { a: api.toWireSound({ ...full, excerpt: true, key: 9 }) } }, next = { songs: { a: api.toWireSound(full) } };
  for (const before of [old, excerpt]) for (const pair of [[before, next], [next, before]]) { const merged = api.mergeSoundsDocs(...pair); const decoded = api.fromWireSound(merged.songs.a); assert.equal(decoded.key, 0); assert.equal(decoded.analysisVersion, api.SOUND_ANALYSIS_VERSION); assert.equal(decoded.keyWindows, 8); }
});
