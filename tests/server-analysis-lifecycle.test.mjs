import assert from "node:assert/strict";
import test from "node:test";
import { vmBundle, clock, deferred, settle, state } from "./qa-analysis-harness.mjs";
const facts = { bpm: 120, key: 0, minor: false, energy: .5, loudness: -12, introSilence: 0, outroSilence: 0, headDb: -12, tailDb: -12 };
async function harness(options = {}) {
  const timers = clock(), requests = [], keeps = [], noted = [], scans = [], loads = [];
  const track = { id: "ss:a", title: "A", duration: 100, artist: "QA" };
  const catalog = state({ tracks: [track], byId: new Map([[track.id, track]]), loaded: true }), player = state({ queue: [track], index: 0, playing: false }), settings = state({ soundAnalysis: true, soundAnalysisStarted: true });
  const sound = state({ facts: options.initialFacts ?? {}, skipped: new Set(), skipReasons: {}, async load() { loads.push(true); sound.setState({ facts: options.loadedFacts ?? { "ss:a": { ...facts, analysisVersion: 2 } } }); }, noteMeasured(id, value) { noted.push(id); sound.setState(s => ({ facts: { ...s.facts, [id]: value } })); } });
  const window = Object.assign(new EventTarget(), timers, { bytune: { soundMeasured: async () => options.measured ? options.measured() : [], soundExcerpt: async id => { requests.push(id); return options.excerpt ? options.excerpt(id) : new Uint8Array(100); }, soundKeep: async (id, value) => { keeps.push(id); return options.keep ? options.keep(id, value) : true; }, soundSkip: async () => true } });
  if (options.shared) Object.assign(window.bytune, { scanPassages: async source => { scans.push(source); return options.scan ? options.scan(source) : { total: 1, indexed: 1, failed: 0, pendingSound: 0 }; }, passageStatus: async () => options.status ? options.status() : { running: false } });
  class OfflineAudioContext { async decodeAudioData() { return { length: 11025 * 12, numberOfChannels: 1, getChannelData: () => new Float32Array(11025 * 12) }; } }
  const stubs = { "electron/key-analysis.ts": "export const SOUND_ANALYSIS_VERSION=2;", "electron/sound-analysis.ts": "export const analyseSamples=async()=>globalThis.__facts;", "src/stores/catalog.ts": "export const useCatalog=globalThis.__catalog;export const versionsOf=t=>t.versions??[];", "src/stores/player.ts": "export const usePlayer=globalThis.__player;", "src/stores/settings.ts": "export const useSettings=globalThis.__settings;", "src/stores/library.ts": "export const useLibrary={getState:()=>({liked:[],history:[],playlists:[]})};", "src/stores/sound.ts": "export const useSound=globalThis.__sound;" };
  const api = await vmBundle('export * from "./src/lib/serverSound";', stubs, { window, Event, OfflineAudioContext, Uint8Array, Float32Array, ...timers, __facts: facts, __catalog: catalog, __player: player, __settings: settings, __sound: sound });
  return { api, timers, requests, keeps, noted, scans, loads, track, catalog, player, settings, sound };
}
test("server analysis: immediate mount/cleanup/remount still starts exactly one analysis", async () => {
  const h = await harness(); h.api.watchServerSound()(); const close = h.api.watchServerSound();
  try { await h.timers.advance(20_000); await settle(); assert.deepEqual(h.requests, ["ss:a"]); } finally { close(); }
});
test("server analysis: unmount during an excerpt request cannot publish its late result", async () => {
  const gate = deferred(), h = await harness({ excerpt: () => gate.promise }), close = h.api.watchServerSound(); await h.timers.advance(20_000); assert.equal(h.requests.length, 1); close(); gate.resolve(new Uint8Array(100)); await settle(); assert.equal(h.keeps.length, 0); assert.equal(h.noted.length, 0); assert.equal(h.timers.size(), 0);
});
test("server analysis: an old run cannot write into a newly mounted session", async () => {
  const gate = deferred(), h = await harness({ excerpt: id => id === "ss:a" ? gate.promise : new Uint8Array(100) });
  const first = h.api.watchServerSound(); await h.timers.advance(20_000); first(); const b = { id: "ss:b", duration: 100 }; h.catalog.setState({ tracks: [b], byId: new Map([[b.id, b]]) }); h.player.setState({ queue: [b] }); const close = h.api.watchServerSound();
  try { gate.resolve(new Uint8Array(100)); await h.timers.advance(20_000); await settle(); assert.deepEqual(h.noted, ["ss:b"]); assert.ok(!h.keeps.includes("ss:a")); } finally { close(); }
});
test("server analysis: failed persistence is not marked measured and explicit retry can recover", async () => {
  let count = 0; const h = await harness({ keep: () => ++count > 1 }), close = h.api.watchServerSound();
  try { await h.timers.advance(20_000); await settle(); assert.equal(h.noted.length, 0); h.api.retryServerSongs(); await settle(); await h.timers.advance(1500); await settle(); assert.deepEqual(h.noted, ["ss:a"]); assert.equal(h.requests.length, 2); } finally { close(); }
});
test("server analysis: cleanup while initial measurements load cannot start a late fetch", async () => {
  const gate = deferred(), h = await harness({ measured: () => gate.promise }), close = h.api.watchServerSound(); await h.timers.advance(20_000); close(); gate.resolve([]); await settle(); assert.equal(h.requests.length, 0); assert.equal(h.timers.size(), 0);
});
test("server analysis: paused analysis does not fetch another song and cleanup releases every wait", async () => {
  const h = await harness(), close = h.api.watchServerSound(); h.settings.setState({ soundAnalysis: false }); await h.timers.advance(20_000); assert.equal(h.requests.length, 0); close(); await settle(); assert.equal(h.timers.size(), 0);
});

test("server shared analysis: normal background work uses the full scan without a second excerpt", async () => {
  const h = await harness({ shared: true }), close = h.api.watchServerSound();
  try { await h.timers.advance(20_000); await settle(); assert.deepEqual(h.scans, ["ss"]); assert.deepEqual(h.requests, []); assert.equal(h.sound.getState().facts["ss:a"].analysisVersion, 2); await h.timers.advance(600_000); assert.equal(h.scans.length, 1); } finally { close(); }
});

test("server shared analysis: an explicit quick excerpt is later upgraded by the full scan", async () => {
  const h = await harness({ shared: true }), close = h.api.watchServerSound(); h.api.measureSoon(h.track);
  try { await h.timers.advance(20_000); await settle(); assert.deepEqual(h.requests, ["ss:a"]); assert.equal(h.sound.getState().facts["ss:a"].excerpt, true); await h.timers.advance(1500); await settle(); assert.deepEqual(h.scans, ["ss"]); assert.equal(h.sound.getState().facts["ss:a"].excerpt, undefined); } finally { close(); }
});

test("server shared analysis: opening Klingt wie during the same full-song read waits for that result", async () => {
  let running = true; const h = await harness({ shared: true, status: () => ({ running, currentId: "ss:a" }) }), close = h.api.watchServerSound(); h.api.measureSoon(h.track);
  try { await h.timers.advance(20_000); await settle(); assert.equal(h.requests.length, 0); assert.equal(h.scans.length, 0); running = false; h.sound.setState({ facts: { "ss:a": { ...facts, analysisVersion: 2 } } }); await h.timers.advance(1500); assert.equal(h.requests.length, 0); assert.equal(h.scans.length, 0); } finally { close(); }
});

test("server shared analysis: failed upgrades of legacy excerpts do not rescan in a loop", async () => {
  const old = { "ss:a": { ...facts, excerpt: true } }, h = await harness({ shared: true, initialFacts: old, loadedFacts: old, measured: () => ["ss:a"], scan: () => ({ failed: 1, pendingSound: 1 }) }), close = h.api.watchServerSound();
  try { await h.timers.advance(620_000); await settle(); assert.deepEqual(h.scans, ["ss"]); assert.equal(h.requests.length, 0); } finally { close(); }
});

test("server shared analysis: an unavailable source with no rows does not cause a scan loop", async () => {
  const h = await harness({ shared: true, loadedFacts: {}, scan: () => ({ total: 0, indexed: 0, failed: 0, pendingSound: 0 }) }), close = h.api.watchServerSound();
  try { await h.timers.advance(620_000); await settle(); assert.deepEqual(h.scans, ["ss"]); } finally { close(); }
});

test("server shared analysis: unmount while the native scan finishes does not publish to the old session", async () => {
  const gate = deferred(), h = await harness({ shared: true, scan: () => gate.promise }), close = h.api.watchServerSound(); await h.timers.advance(20_000); assert.equal(h.scans.length, 1); close(); gate.resolve({ failed: 0 }); await settle(); assert.equal(h.loads.length, 0); assert.equal(h.timers.size(), 0);
});
