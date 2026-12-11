// The analysis once it's through (the user, 2026-12-05: "anstatt fertig zu sein blinkt der kreis oben rechts um
// den server. die geschwindigkeit von allem ist immernoch sehr langsam"): a library whose only gaps are songs
// that failed asks for no further pass (src/lib/autoPassages.ts), a song the server no longer has but the history
// or Liked Songs still name doesn't start one scan after another (src/lib/serverSound.ts), and while a scan runs
// nobody asks for every library's status every second and a half (each one read the whole library in the main
// process). Each pass flashed the ring round the library's button and kept the main process busy.
import assert from "node:assert/strict";
import test from "node:test";
import { vmBundle, clock, settle, state } from "./qa-analysis-harness.mjs";

const facts = { bpm: 120, key: 0, minor: false, energy: 0.5, loudness: -12, introSilence: 0, outroSilence: 0, headDb: -12, tailDb: -12 };

async function autoHarness(status) {
  const timers = clock(), scans = [], statuses = [], storage = new Map();
  const tracks = [{ id: "jf:a" }, { id: "jf:b" }];
  const catalog = state({ byId: new Map(tracks.map((t) => [t.id, t])), tracks, loaded: true });
  const settings = state({ soundAnalysis: true, soundAnalysisStarted: true });
  const window = Object.assign(new EventTarget(), timers, {
    bytune: {
      passageStatus: async (source) => { statuses.push(source); return status(); },
      scanPassages: async (source) => { scans.push(source); return status(); },
    },
  });
  const api = await vmBundle(
    'export * from "./src/lib/autoPassages"; export { usePassageProgress } from "./src/stores/passageProgress";',
    { "src/stores/catalog.ts": "export const useCatalog=globalThis.__catalog;", "src/stores/settings.ts": "export const useSettings=globalThis.__settings;" },
    { window, Event, localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k) }, ...timers, __catalog: catalog, __settings: settings },
  );
  return { api, timers, scans, statuses, catalog };
}

test("a library whose only gaps are songs that failed asks for no further pass, however often the catalogue changes", async () => {
  const h = await autoHarness(() => ({ total: 10, indexed: 9, failed: 1, pendingSound: 0, running: false, bytes: 0 }));
  const off = h.api.watchAutoPassages();
  try {
    await h.timers.advance(1500);
    await settle();
    for (let i = 0; i < 3; i++) {
      h.catalog.setState({ byId: new Map(h.catalog.getState().byId) });
      await h.timers.advance(1500);
      await settle();
    }
    assert.ok(h.statuses.length >= 4, "it looked each time");
    assert.deepEqual(h.scans, [], "and found nothing to do");
  } finally {
    off();
  }
  // Songs still to do: a pass, as before.
  const more = await autoHarness(() => ({ total: 10, indexed: 8, failed: 0, pendingSound: 2, running: false, bytes: 0 }));
  const stop = more.api.watchAutoPassages();
  try {
    await more.timers.advance(1500);
    await settle();
    assert.deepEqual(more.scans, ["jf"]);
  } finally {
    stop();
  }
});

test("while a scan runs, the next look waits for its end instead of asking every second and a half", async () => {
  let running = true;
  const h = await autoHarness(() => ({ total: 10, indexed: running ? 5 : 10, failed: 0, pendingSound: running ? 5 : 0, running, bytes: 0 }));
  h.api.usePassageProgress.setState({ running: { jf: { total: 10, indexed: 5, failed: 0, running: true, bytes: 0 } } });
  const off = h.api.watchAutoPassages();
  try {
    await h.timers.advance(60_000);
    await settle();
    assert.equal(h.statuses.length, 0, "nobody asked while it ran");
    running = false;
    h.api.usePassageProgress.setState({ running: {} });
    await h.timers.advance(1500);
    await settle();
    assert.deepEqual(h.statuses, ["jf"], "one look once it was over");
    assert.deepEqual(h.scans, []);
  } finally {
    off();
  }
});

async function soundHarness(library) {
  const timers = clock(), scans = [];
  const songs = [{ id: "jf:a", title: "A", duration: 200, artist: "QA" }, { id: "jf:b", title: "B", duration: 200, artist: "QA" }];
  const measured = Object.fromEntries(songs.map((t) => [t.id, { ...facts, analysisVersion: 2 }]));
  const catalog = state({ tracks: songs, byId: new Map(songs.map((t) => [t.id, t])), loaded: true });
  const player = state({ queue: [], index: 0, playing: false });
  const settings = state({ soundAnalysis: true, soundAnalysisStarted: true });
  const lib = state({ liked: [], history: [], playlists: [], ...library });
  const sound = state({ facts: measured, skipped: new Set(), skipReasons: {}, async load() {}, noteMeasured() {} });
  const window = Object.assign(new EventTarget(), timers, {
    bytune: {
      soundMeasured: async () => Object.keys(measured),
      soundExcerpt: async () => new Uint8Array(0),
      soundKeep: async () => true,
      soundSkip: async () => true,
      // A scan comes back on the next turn; past a handful, never: a loop shows as a count instead of hanging the test.
      scanPassages: (source) => {
        scans.push(source);
        return scans.length > 6 ? new Promise(() => {}) : new Promise((resolve) => setImmediate(() => resolve({ total: 2, indexed: 2, failed: 0, pendingSound: 0 })));
      },
      passageStatus: async () => ({ running: false }),
    },
  });
  const stubs = {
    "electron/key-analysis.ts": "export const SOUND_ANALYSIS_VERSION=2;",
    "electron/sound-analysis.ts": "export const analyseSamples=async()=>globalThis.__facts;",
    "src/stores/catalog.ts": "export const useCatalog=globalThis.__catalog;export const versionsOf=t=>t.versions??[];",
    "src/stores/player.ts": "export const usePlayer=globalThis.__player;",
    "src/stores/settings.ts": "export const useSettings=globalThis.__settings;",
    "src/stores/library.ts": "export const useLibrary=globalThis.__library;",
    "src/stores/sound.ts": "export const useSound=globalThis.__sound;",
  };
  const api = await vmBundle('export * from "./src/lib/serverSound";', stubs, {
    window, Event, Uint8Array, Float32Array, ...timers, __facts: facts, __catalog: catalog, __player: player, __settings: settings, __sound: sound, __library: lib,
  });
  return { api, timers, scans };
}

test("songs the server no longer has, still in the history and Liked Songs, don't start one scan after another", async () => {
  const gone = { id: "jf:gone", title: "Gone", duration: 200, artist: "QA" };
  const h = await soundHarness({ history: [gone], liked: [{ ...gone, id: "jf:gone-too" }], playlists: [{ id: "p", name: "P", tracks: [gone] }] });
  const close = h.api.watchServerSound();
  try {
    await h.timers.advance(20_000);
    await settle();
    await h.timers.advance(15 * 60_000);
    await settle();
    assert.deepEqual(h.scans, ["jf"], "one pass, then rest");
  } finally {
    close();
  }
});
