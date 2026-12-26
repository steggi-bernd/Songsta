import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
export const root = fileURLToPath(new URL("../", import.meta.url));
export const plain = (value) => JSON.parse(JSON.stringify(value));
export async function pureReplay() {
  const built = await build({ stdin: { contents: `export * from "./src/lib/replayStats"; export * from "./src/lib/replaySummary"; export * from "./src/lib/replayWindow"; export * from "./mobile/src/replayMeasured";`, resolveDir: root, loader: "ts" }, bundle: true, platform: "node", format: "cjs", write: false });
  const module = { exports: {} };
  const context = vm.createContext({ module, exports: module.exports, require, console });
  vm.runInContext(built.outputFiles[0].text, context, { filename: "qa-replay.cjs" });
  return { ...module.exports, context };
}
let statsCode;
export async function replayStatsHarness() {
  if (!statsCode) {
    const built = await build({ stdin: { contents: `export * from "./electron/stats"; export { noteRemoteListens } from "./electron/listens";`, resolveDir: root, loader: "ts" }, bundle: true, platform: "node", format: "cjs", write: false, external: ["electron"], plugins: [{ name: "durable-store", setup(b) {
      b.onLoad({ filter: /[\\/]electron[\\/]persist\.ts$/ }, () => ({ contents: `
        export const readData = (name) => globalThis.__store.read(name);
        export const writeData = (name, value) => globalThis.__store.write(name, value);
        export const writeDataSync = (name, value) => globalThis.__store.writeSync(name, value);
      ` }));
    } }] });
    statsCode = built.outputFiles[0].text;
  }
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "songsta-qa-replay-"));
  const data = new Map();
  const modules = [];
  let failures = 0;
  const syncFailures = new Map();
  const asyncFailures = new Map();
  const timers = new Set();
  let gate;
  let gateName = "replay-state";
  const store = {
    read: (name) => data.has(name) ? plain(data.get(name)) : null,
    writeSync: (name, value) => {
      if (syncFailures.get(name)) { syncFailures.set(name, syncFailures.get(name) - 1); throw new Error("injected synchronous disk failure"); }
      data.set(name, plain(value));
    },
    async write(name, value) {
      const saved = plain(value);
      if (asyncFailures.get(name)) { asyncFailures.set(name, asyncFailures.get(name) - 1); throw new Error("injected asynchronous disk failure"); }
      if (name === "replay-state" && failures > 0) { failures--; throw new Error("injected disk failure"); }
      if (name === gateName && gate) await gate;
      data.set(name, saved);
    },
  };
  const load = () => {
    const module = { exports: {} };
    vm.runInNewContext(statsCode, { module, exports: module.exports, console, Buffer, __store: store, setTimeout: (fn) => { timers.add(fn); return fn; }, clearTimeout: (fn) => timers.delete(fn), require: (n) => n === "electron" ? { app: { getPath: () => folder } } : require(n) }, { filename: "qa-stats.cjs" });
    modules.push(module.exports);
    module.exports.initStats();
    return module.exports;
  };
  return { api: load(), load, data, folder,
    failNextWrite: () => { failures++; },
    failSync: (name) => syncFailures.set(name, 1), failAsync: (name) => asyncFailures.set(name, 1),
    async tick() { const pending = [...timers]; timers.clear(); pending.forEach((fn) => fn()); await new Promise(setImmediate); },
    gateWrites: (promise, name = "replay-state") => { gate = promise; gateName = name; }, close() { modules.forEach((m) => m.resetStats()); if (path.dirname(path.resolve(folder)) !== path.resolve(os.tmpdir())) throw new Error("Unexpected test directory"); fs.rmSync(folder, { recursive: true, force: true }); } };
}

export const song = (id = "local:a", more = {}) => ({ id, title: id, artist: "Band", album: "Album", duration: 200, thumb: "localart://a.jpg", ...more });
export const timestamp = new Date(2026, 10, 15, 12).getTime();
export const seeded = (seed = 0x197e321) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
export const permutations = (items) => items.length ? items.flatMap((v, i) => permutations(items.filter((_, n) => n !== i)).map((tail) => [v, ...tail])) : [[]];
