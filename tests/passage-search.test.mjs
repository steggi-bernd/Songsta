import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../electron/", import.meta.url));
const { outputFiles } = await build({
  stdin: { contents: 'export * from "./song-dna"; export * from "./passage-analysis"; export * from "./passage-worker"', resolveDir: dir },
  bundle: true, platform: "node", format: "esm", write: false,
});
const { dnaMatches, STRIDE, PassageAnalysis, PASSAGE_RATE: rate, bestPassage, fingerprintQuery, identifyPassage, runIndex } =
  await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64"));

function music(seconds, seed) {
  let random = seed;
  const next = () => ((random = (Math.imul(random, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const data = new Float32Array(rate * seconds);
  const voices = [140, 500, 1250, 2600];
  let notes = [];
  for (let i = 0; i < data.length; i++) {
    const beat = Math.floor(i / (rate / 4));
    if (!i || beat !== Math.floor((i - 1) / (rate / 4))) notes = voices.map(f => f * 2 ** (Math.floor(next() * 12) / 12));
    const age = (i / rate) % 0.25;
    // Distinct drum accents in each four-second bar, so the groove also changes.
    const bar = Math.floor(beat / 16);
    const accent = (beat % (2 + bar % 5)) === 0 ? 1 : 0.18;
    data[i] = accent * notes.reduce((v, f, j) => v + Math.sin(2 * Math.PI * f * i / rate) * Math.exp(-age * (j + 2)), 0) / 7;
  }
  return data;
}
function extract(data, chunk = data.length) {
  const a = new PassageAnalysis();
  for (let i = 0; i < data.length; i += chunk) a.push(data.subarray(i, i + chunk));
  return a.finish();
}
const sample = music(32, 15);
const reference = extract(sample);
test("arbitrary PCM chunk boundaries preserve descriptors and timestamps", () => {
  assert.deepEqual(extract(sample, 4193), reference);
});
test("a quieter noisy excerpt identifies its offset, silence and a different recording do not match", () => {
  const start = Math.round(13.237 * rate);
  const clip = sample.slice(start, start + rate * 8).map((v, i) => 0.5 * v + 0.008 * Math.sin(i * 13.7));
  const q = fingerprintQuery(extract(clip).prints);
  const hit = identifyPassage(q, reference.prints);
  assert.ok(hit && Math.abs(hit.seconds - 13.237) < 0.2);
  assert.equal(identifyPassage(q, extract(music(30, 752)).prints), null);
  assert.equal(identifyPassage(fingerprintQuery(extract(new Float32Array(rate * 8)).prints), reference.prints), null);
});
test("locates a passage inside another song, in both modes", () => {
  const shifted = new Float32Array(sample.length + 8 * rate);
  shifted.set(sample, rate * 8);
  for (const mode of ["harmony", "groove"]) {
    const match = bestPassage(reference.sections, 4, extract(shifted).sections, mode);
    assert.ok(match && Math.abs(match.seconds - 12) <= 4, mode + " " + JSON.stringify(match));
    assert.equal(bestPassage(reference.sections, 4, extract(new Float32Array(rate * 12)).sections, mode), null);
  }
});
test("persist, reopen, match and invalidate a local file by signature", { skip: spawnSync("ffmpeg", ["-version"], { windowsHide: true }).status !== 0 }, async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), "songsta-passages-"));
  try {
    const file = path.join(tmp, "song.wav"), db = path.join(tmp, "index.sqlite");
    const header = Buffer.alloc(44);
    header.write("RIFF"); header.writeUInt32LE(36 + sample.length * 2, 4); header.write("WAVEfmt ", 8);
    header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
    header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2, 28); header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34); header.write("data", 36); header.writeUInt32LE(sample.length * 2, 40);
    writeFileSync(file, Buffer.concat([header, Buffer.from(Int16Array.from(sample, v => v * 32767).buffer)]));
    const tracks = [{ id: "local:a", sig: "v1", path: file }];
    const run = (request, library = tracks) => runIndex(db, library, request, () => {});
    assert.equal((await run({ action: "scan", ffmpeg: "ffmpeg" })).indexed, 1);
    assert.equal((await run({ action: "scan", ffmpeg: "missing-executable" })).failed, 0);
    const req = { action: "recognize", audio: sample.slice(rate * 11, rate * 19) };
    assert.equal((await run(req)).hits[0].id, tracks[0].id);
    assert.deepEqual((await run(req, [{ ...tracks[0], sig: "v2" }])).hits, []);
    await run({ action: "scan", ffmpeg: "ffmpeg" }, []);
    assert.deepEqual((await run(req)).hits, []);
    const copies = ["local:first", "jf:second", "ss:third"].map(id => ({ id, sig: "original", path: file }));
    for (const source of ["jf", "local", "ss"]) {
      const s = await run({ action: "scan", ffmpeg: "ffmpeg", source }, copies);
      assert.equal(s.indexed, 1);
      assert.equal(s.total, 1);
    }
    assert.equal((await run({ action: "status", source: "jf" }, copies)).totalIndexed, 3);
    const changed = copies.map(t => t.id.startsWith("jf:") ? { ...t, sig: "different server or audio" } : t);
    assert.equal((await run({ action: "status", source: "jf" }, changed)).indexed, 0);
    await run({ action: "scan", ffmpeg: "ffmpeg", source: "jf" }, []);
    assert.equal((await run({ action: "status", source: "ss" }, copies)).totalIndexed, 2);
    const aliases = copies.slice(0,2).map(t => ({ ...t, group: "one-recording" }));
    const unseen = { ...aliases[0], id: "ss:unread", path: "absent", sig: "new-copy" };
    const shared = [...aliases, unseen];
    const reused = await run({ action: "scan", ffmpeg: "missing-executable", source: "ss" }, shared);
    assert.equal(reused.indexed, 1);
    assert.equal(reused.failed, 0);
    const dna = await run({ action: "dna", id: unseen.id }, shared);
    assert.equal(dna.indexed, true);
    assert.equal(dna.compared, 0);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test("DNA locates a transposed phrase at second offsets and rejects a static pulse", () => {
  function descriptor(notes) {
    const data = new Uint8Array(Math.ceil(notes.length/4)*STRIDE);
    notes.forEach((n,i) => { if(n>=0) data[Math.floor(i/4)*STRIDE+(i%4)*12+n]=255; });
    return data;
  }
  const notes=[0,3,7,2,4,8,3,6,7,0,2,9,1,5,10,6];
  const a=descriptor([-1,...notes,-1]);
  const b=descriptor([-1,-1,-1,...notes.map(n=>(n+2)%12)]);
  // The match also says how far the other one lies above it (2026-11-27: the page tells "2 semitones higher").
  assert.deepEqual(dnaMatches(a,b,"other").map(({strength,...range})=>range),[{id:"other",a:1,b:3,length:16,shift:2}]);
  const altered = notes.map(n => (n+2)%12);
  altered[2]=9; altered[5]=1;
  assert.ok(dnaMatches(a,descriptor([-1,-1,-1,...altered]),"other").some(m => m.a===1 && m.b===3 && m.length>=14));
  const pulse=descriptor(Array(32).fill(0));
  assert.deepEqual(dnaMatches(pulse,pulse,"pulse"),[]);
});

test("independent arrangements sharing a sustained bass and chord palette are rejected", () => {
  function arrangement(seed) {
    const data = new Uint8Array(48*STRIDE);
    for (let i=0;i<192;i++) {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const row=data.subarray(Math.floor(i/4)*STRIDE+(i%4)*12);
      row[0]=220; row[7]=195; row[[0,2,4,5,7,9,11][Math.floor(seed/2**32*7)]]=255;
    }
    return data;
  }
  const seed=arrangement(100);
  for(let i=1;i<=16;i++) assert.deepEqual(dnaMatches(seed,arrangement(i),"other"),[]);
});

test("DNA says the same both ways: a chord held in one of the two songs asks the longer match of either (Codex, 2026-11-30)", () => {
  // Twelve seconds of one melody; in one song a chord rings under it just loud enough to count as held, in the other just not.
  function phrase(notes, chord) {
    const data = new Uint8Array(Math.ceil(notes.length/4)*STRIDE);
    notes.forEach((n,i) => {
      if (n<0) return;
      const at = Math.floor(i/4)*STRIDE+(i%4)*12;
      data[at]=chord; data[at+7]=chord; data[at+n]=255;
    });
    return data;
  }
  const melody=[2,4,9,3,5,10,4,6,11,2,5,9];
  const ranges = (list) => list.map(({strength,...range})=>range);
  const a=phrase([-1,...melody,-1],200), b=phrase([-1,...melody,-1],180);
  assert.deepEqual(ranges(dnaMatches(a,b,"b")), ranges(dnaMatches(b,a,"a")).map(m=>({...m,id:"b"})));
  assert.deepEqual(dnaMatches(a,b,"b"),[]);
  // Without the held chord in either, the twelve seconds count both ways.
  const plainA=phrase([-1,...melody,-1],0), plainB=phrase([-1,...melody,-1],0);
  assert.deepEqual(ranges(dnaMatches(plainA,plainB,"b")),[{id:"b",a:1,b:1,length:12,shift:0}]);
  assert.deepEqual(ranges(dnaMatches(plainB,plainA,"a")),[{id:"a",a:1,b:1,length:12,shift:0}]);
});
