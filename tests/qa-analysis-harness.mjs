import vm from "node:vm";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { root } from "./qa-replay-harness.mjs";
export { deferred, settle } from "./qa-dna-preview-harness.mjs";
const require = createRequire(import.meta.url);
export async function vmBundle(contents, stubs, globals = {}, overrides = {}) {
  const built = await build({ stdin: { contents, resolveDir: root, loader: "ts" }, bundle: true, platform: "node", format: "cjs", write: false, external: ["zustand", "electron"], plugins: [{ name: "qa-boundaries", setup(b) {
    for (const [file, contents] of Object.entries(stubs)) b.onLoad({ filter: new RegExp(file.replaceAll("/", "[\\\\/]").replaceAll(".", "\\.") + "$") }, () => ({ contents, loader: "ts" }));
  } }] });
  const module = { exports: {} };
  vm.runInNewContext(built.outputFiles[0].text, { module, exports: module.exports, console, Buffer, process, setTimeout, clearTimeout, setImmediate, require: name => overrides[name] ?? require(name), ...globals }, { filename: "qa-analysis.cjs" });
  return module.exports;
}
export const plain = value => JSON.parse(JSON.stringify(value));
export function state(initial) {
  let value = initial; const listeners = new Set();
  return { getState: () => value, setState(patch) { const before = value; value = { ...value, ...(typeof patch === "function" ? patch(value) : patch) }; for (const fn of [...listeners]) fn(value, before); }, subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }, size: () => listeners.size };
}
export function clock() {
  let now = 0, serial = 0; const timers = new Map();
  return { setTimeout(fn, ms = 0) { const id = ++serial; timers.set(id, { fn, at: now + ms }); return id; }, clearTimeout(id) { timers.delete(id); }, size: () => timers.size,
    async advance(ms) { const end = now + ms; for (let i = 0; i < 1000; i++) { const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!next) { now = end; return; } now = next[1].at; timers.delete(next[0]); next[1].fn(); for (let n = 0; n < 4; n++) await new Promise(setImmediate); } throw Error("Timer loop did not settle"); } };
}
let compiled;
export async function dnaStoreHarness(options = {}) {
  if (!compiled) {
    const built = await build({ stdin: { contents: 'export * from "./src/stores/songDna";export * from "./src/lib/autoPassages";', resolveDir: root, loader: "ts" }, bundle: true, platform: "node", format: "cjs", write: false, external: ["zustand"], plugins: [{ name: "analysis-boundaries", setup(b) {
      b.onLoad({ filter: /[\\/]src[\\/]stores[\\/]player\.ts$/ }, () => ({ contents: "export const usePlayer=globalThis.__player;" }));
      b.onLoad({ filter: /[\\/]src[\\/]stores[\\/]catalog\.ts$/ }, () => ({ contents: "export const useCatalog=globalThis.__catalog; export const songKey=id=>id;" }));
      b.onLoad({ filter: /[\\/]src[\\/]stores[\\/]settings\.ts$/ }, () => ({ contents: "export const useSettings=globalThis.__settings;" }));
      b.onLoad({ filter: /[\\/]src[\\/]lib[\\/]audio\.ts$/ }, () => ({ contents: "export const getPlaybackPosition=()=>globalThis.__player.getState().position;" }));
    } }] }); compiled = built.outputFiles[0].text;
  }
  const tracks = options.tracks ?? ["ss:a", "ss:b", "ss:c"].map(id => ({ id, title: id, artist: "Band", album: "Album", duration: 200, thumb: "" }));
  const player = state({ queue: tracks, index: 0, position: 0, playing: true, shuffle: false });
  const catalog = state({ byId: new Map(tracks.map(t => [t.id, t])), tracks, loaded: true });
  const settings = state({ soundAnalysis: true, soundAnalysisStarted: false });
  const calls = [], scans = [], statuses = [], timers = clock(), storage = new Map(), window = new EventTarget();
  window.bytune = { songDna: async id => { calls.push(id); return options.dna ? options.dna(id) : { indexed: true, compared: 1, matches: [] }; },
    passageStatus: async source => { statuses.push(source); return options.status ? options.status(source) : { total: 1, indexed: 1, running: false, failed: 0, bytes: 0 }; },
    scanPassages: async source => { scans.push(source); return options.scan ? options.scan(source) : { total: 1, indexed: 1, running: false, failed: 0, bytes: 0 }; } };
  Object.assign(window, timers);
  const module = { exports: {} };
  vm.runInNewContext(compiled, { module, exports: module.exports, require, console, Event, window, localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) }, __player: player, __catalog: catalog,
    __settings: settings, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout, setInterval, clearInterval }, { filename: "qa-analysis-store.cjs" });
  return { api: module.exports, player, catalog, settings, calls, scans, statuses, timers, storage, window };
}
