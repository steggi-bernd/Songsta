import assert from "node:assert/strict";
import test from "node:test";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { vmBundle, clock, deferred, settle, state } from "./qa-analysis-harness.mjs";
import { unreadableSharedAnalysis } from "./qa-shared-analysis-stub.mjs";
const facts = (bpm = 120) => ({ bpm, key: 0, minor: false, energy: .5, loudness: -12, introSilence: 0, outroSilence: 0, headDb: -12, tailDb: -12 });
const soundStubs = { "src/stores/catalog.ts": "export const versionsOf=t=>t.versions??[];", "src/stores/keyEdits.ts": "export const useKeyEdits=globalThis.__keys;export const withKeyEdits=(facts,keys)=>Object.fromEntries(Object.entries(facts).map(([id,f])=>[id,{...f,...keys[id]}]));" };
async function soundStore(api) {
  const keys = state({ keys: {} }); keys.persist = { onFinishHydration: () => () => {} };
  const timers = clock(), window = { bytune: api, ...timers };
  const exports = await vmBundle('export * from "./src/stores/sound";', soundStubs, { window, __keys: keys });
  return { ...exports, keys, timers };
}
test("sound results: an old load cannot overwrite a newer completed request", async () => {
  const gate = deferred(); let n = 0;
  const h = await soundStore({ soundFacts: () => ++n === 1 ? gate.promise : Promise.resolve({ "ss:a": facts(140) }), soundSkipped: async () => [] });
  const old = h.useSound.getState().load(); await h.useSound.getState().load(); gate.resolve({ "ss:a": facts(90) }); await old;
  assert.equal(h.useSound.getState().facts["ss:a"].bpm, 140);
});
test("sound results: a measurement arriving during initial loading must not disappear", async () => {
  const gate = deferred(), h = await soundStore({ soundFacts: () => gate.promise, soundSkipped: async () => [] });
  const load = h.useSound.getState().load(); h.useSound.getState().noteMeasured("ss:new", facts(144)); gate.resolve({ "ss:old": facts() }); await load;
  assert.equal(h.useSound.getState().facts["ss:new"]?.bpm, 144); assert.equal(h.useSound.getState().facts["ss:old"].bpm, 120);
});
test("sound results: a newly measured song is removed from skipped songs and reasons", async () => {
  const h = await soundStore({ soundFacts: async () => ({}), soundSkipped: async () => [{ id: "ss:a", reason: "short" }] });
  await h.useSound.getState().load(); h.useSound.getState().noteMeasured("ss:a", facts()); assert.equal(h.useSound.getState().skipped.has("ss:a"), false); assert.equal(h.useSound.getState().skipReasons["ss:a"], undefined);
});
test("sound results: late skip information cannot override a measurement that arrived meanwhile", async () => {
  const gate = deferred(), h = await soundStore({ soundFacts: async () => ({}), soundSkipped: () => gate.promise });
  const load = h.useSound.getState().load(); h.useSound.getState().noteMeasured("ss:a", facts()); gate.resolve([{ id: "ss:a", reason: "unreadable" }]); await load;
  assert.equal(h.useSound.getState().skipped.has("ss:a"), false);
});
test("sound results: manual key changes during loading remain in the final measured result", async () => {
  const gate = deferred(), h = await soundStore({ soundFacts: () => gate.promise, soundSkipped: async () => [] }); const load = h.useSound.getState().load(); h.keys.setState({ keys: { "ss:a": { key: 9, minor: true } } }); gate.resolve({ "ss:a": facts() }); await load; assert.equal(h.useSound.getState().facts["ss:a"].key, 9); assert.equal(h.useSound.getState().measured["ss:a"].key, 0);
});
test("sound results: cleanup cancels a pending refresh and detaches the native listener", async () => {
  let callback, off = 0, calls = 0; const h = await soundStore({ soundFacts: async () => { calls++; return {}; }, soundSkipped: async () => [], onSoundUpdated(fn) { callback = fn; return () => off++; } });
  const close = h.watchSound(); await settle(); callback(); close(); await h.timers.advance(5000); assert.equal(calls, 1); assert.equal(off, 1);
});

test("sound results: a late provisional excerpt cannot replace a complete versioned measurement", async () => {
  const h = await soundStore({ soundFacts: async () => ({}), soundSkipped: async () => [] });
  h.useSound.getState().noteMeasured("ss:a", { ...facts(128), analysisVersion: 2 }); h.useSound.getState().noteMeasured("ss:a", { ...facts(90), analysisVersion: 2, excerpt: true });
  assert.equal(h.useSound.getState().facts["ss:a"].bpm, 128); assert.equal(h.useSound.getState().facts["ss:a"].excerpt, undefined);
});

test("sound results: a complete native snapshot wins over an excerpt arriving during IPC", async () => {
  const gate = deferred(), h = await soundStore({ soundFacts: () => gate.promise, soundSkipped: async () => [] }), pending = h.useSound.getState().load();
  h.useSound.getState().noteMeasured("ss:a", { ...facts(90), excerpt: true }); gate.resolve({ "ss:a": { ...facts(128), analysisVersion: 2 } }); await pending;
  assert.equal(h.useSound.getState().facts["ss:a"].bpm, 128); assert.equal(h.useSound.getState().facts["ss:a"].excerpt, undefined);
});

test("sound results: an updated full measurement survives an older native snapshot", async () => {
  const gate = deferred(), h = await soundStore({ soundFacts: () => gate.promise, soundSkipped: async () => [] }), pending = h.useSound.getState().load();
  h.useSound.getState().noteMeasured("ss:a", { ...facts(128), analysisVersion: 2 }); gate.resolve({ "ss:a": { ...facts(90), analysisVersion: 1 } }); await pending;
  assert.equal(h.useSound.getState().facts["ss:a"].bpm, 128);
});

async function decoder() {
  const timers = clock(), children = [];
  const spawn = (_exe, _args, options) => {
    const child = new EventEmitter(); child.stdout = new PassThrough(); child.killed = false;
    child.kill = () => { if (child.killed) return; child.killed = true; child.stdout.end(); child.emit("close", null); };
    options.signal?.addEventListener("abort", () => { child.emit("error", Error("aborted")); child.kill(); }, { once: true }); children.push(child); return child;
  };
  const api = await vmBundle('export {analyseFile} from "./electron/passage-worker";', {}, { ...timers }, { "node:child_process": { spawn } });
  return { ...api, timers, children };
}
test("passage decoder: a permanently stalled process is terminated and rejected within its deadline", async () => {
  const h = await decoder(); const pending = h.analyseFile("ffmpeg", "audio.wav"); const caught = pending.catch(() => null);
  try { await settle(); await h.timers.advance(120_000); assert.equal(h.children[0].killed, true); await assert.rejects(pending); assert.equal(h.timers.size(), 0); } finally { h.children[0]?.kill(); await caught; }
});
test("passage decoder: abort stops the child without publishing an unfinished descriptor", async () => {
  const h = await decoder(), controller = new AbortController(); const pending = h.analyseFile("ffmpeg", "audio.wav", controller.signal); const caught = pending.catch(() => null); controller.abort(); await assert.rejects(pending); await caught; assert.equal(h.children[0].killed, true); assert.equal(h.timers.size(), 0);
});
test("passage decoder: spawn failure releases its deadline and allows a later decoder", async () => {
  const h = await decoder(); const pending = h.analyseFile("ffmpeg", "audio.wav"); const caught = pending.catch(() => null); h.children[0].emit("error", Error("injected spawn failure")); await assert.rejects(pending); await caught; assert.equal(h.timers.size(), 0);
});
test("passage decoder: all uneven byte boundaries preserve the same analysis", async () => {
  const data = Float32Array.from({ length: 16000 }, (_, i) => Math.sin(i / 11) * .3), bytes = Buffer.from(data.buffer), answers = [];
  for (const size of [1, 3, 7, 1001, bytes.length]) {
    const h = await decoder(), pending = h.analyseFile("ffmpeg", "audio.wav"); const child = h.children[0]; for (let i = 0; i < bytes.length; i += size) child.stdout.write(bytes.subarray(i, i + size)); child.stdout.end(); child.emit("close", 0); const result = await pending; answers.push({ sections: Array.from(result.sections), prints: Array.from(result.prints) }); assert.equal(h.timers.size(), 0);
  }
  for (const answer of answers) assert.deepEqual(answer, answers[0]);
});

async function cachedSound(saved, tracks = [], overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "songsta-sound-cache-qa-")); fs.mkdirSync(path.join(dir, "analysis-cache")); fs.writeFileSync(path.join(dir, "analysis-cache", "sound.json"), JSON.stringify(saved));
  const api = await vmBundle('export * from "./electron/sound-library";', { "electron/passage-library.ts": unreadableSharedAnalysis, "electron/local-library.ts": "export const readLocalLibrary=()=>globalThis.__library;", "electron/transcode.ts": "export const ffmpegStatus=()=>({path:null});", "electron/sound-library.ts": fs.readFileSync(new URL("../electron/sound-library.ts", import.meta.url), "utf8") + "\nexport const __qaDrain=()=>saving;" }, { __library: { tracks } }, { electron: { app: { getPath: () => dir } }, ...overrides });
  return { api, dir, close() { assert.equal(path.dirname(path.resolve(dir)), path.resolve(os.tmpdir())); fs.rmSync(dir, { recursive: true, force: true }); } };
}
test("sound cache: invalid measurements are ignored rather than reaching mixes and the player", async () => {
  const h = await cachedSound({ v: 1, songs: { "ss:valid": { sig: "server", ...facts() }, "ss:bad": { sig: "server", ...facts(), energy: null }, "ss:bad2": { sig: "server", ...facts(), bpm: -10 } } });
  try { assert.deepEqual(Object.keys(h.api.soundFacts()), ["ss:valid"]); } finally { h.close(); }
});
test("sound cache: facts for replaced or removed local audio cannot be used as current measurements", async () => {
  const h = await cachedSound({ v: 1, songs: { "local:changed": { sig: "1:10", ...facts(90) }, "local:gone": { sig: "1:10", ...facts() }, "local:kept": { sig: "1:10", ...facts(130) } } }, [{ id: "local:changed", mtime: 2, size: 10 }, { id: "local:kept", mtime: 1, size: 10 }]);
  try { assert.deepEqual(Object.keys(h.api.soundFacts()), ["local:kept"]); } finally { h.close(); }
});

for (const addAnother of [false, true]) test(`sound cache: shutdown commits in-flight measurements${addAnother ? " and an older asynchronous save cannot overwrite them" : " even without another dirty update"}`, async () => {
  const gate = deferred(), started = deferred(); let waiting = true;
  const fakeFs = { ...fs, promises: { ...fs.promises, async writeFile(file, data) { if (waiting) { waiting = false; started.resolve(); await gate.promise; } return fs.promises.writeFile(file, data); } } };
  const h = await cachedSound({ v: 1, songs: {} }, [], { fs: fakeFs });
  try {
    for (let n = 0; n < 10; n++) h.api.keepServerSound(`ss:${n}`, facts());
    await started.promise;
    if (addAnother) h.api.keepServerSound("ss:latest", facts(144));
    h.api.saveSoundIndexSync();
    const read = () => JSON.parse(fs.readFileSync(path.join(h.dir, "analysis-cache", "sound.json"), "utf8"));
    assert.equal(Object.keys(read().songs).length, addAnother ? 11 : 10, "shutdown must commit before it returns");
    gate.resolve(); await h.api.__qaDrain();
    assert.equal(Object.keys(read().songs).length, addAnother ? 11 : 10, "the older pending save cannot put back older facts");
  } finally { gate.resolve(); await h.api.__qaDrain(); h.close(); }
});
