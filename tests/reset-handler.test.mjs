import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import path from "node:path";
import os from "node:os";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { transform, build, buildSync } from "esbuild";
const require = createRequire(import.meta.url);

/** A module the main process shares with the renderer (src/lib), bundled as the build does. */
const sharedModules = new Map();
function sharedModule(name) {
  if (!sharedModules.has(name)) {
    const { outputFiles } = buildSync({ entryPoints: [fileURLToPath(new URL(`../electron/${name}.ts`, import.meta.url))], bundle: true, platform: "node", format: "cjs", write: false });
    const module = { exports: {} };
    vm.runInNewContext(outputFiles[0].text, { module, exports: module.exports, console, URL });
    sharedModules.set(name, module.exports);
  }
  return sharedModules.get(name);
}

test("actual main reset IPC clears files and stops the real stats timer", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bytune-reset-handler-"));
  const handlers = new Map();
  const electron = {
    app: { getPath: () => dir, requestSingleInstanceLock: () => false, quit() {} },
    protocol: { registerSchemesAsPrivileged() {} },
    ipcMain: { handle(name, fn) { handlers.set(name, fn); }, on() {} },
  };
  const loaded = {};
  async function load(name, suffix = "") {
    const source = fs.readFileSync(fileURLToPath(new URL(`../electron/${name}.ts`, import.meta.url)), "utf8");
    const { code } = await transform(source + suffix, { loader: "ts", format: "cjs" });
    const module = { exports: {} };
    vm.runInNewContext(code, {
      module, exports: module.exports, console, setTimeout, clearTimeout,
      process: { env: {}, on() {} },
      require(name) {
        if (name === "electron") return electron;
        if (name === "./app-update") return { configureAppUpdate() {}, installUpdate() {}, latestKnown: async () => null, startUpdate: async () => {}, updateState: () => ({}) };
        if (name === "./persist") return loaded.persist;
        if (name === "./stats") return loaded.stats;
        if (name === "./listens") return loaded.listens;
        if (name === "./data-transition") return loaded.transition;
        if (name === "./downloads") return { resetDownloads: async () => {}, addDownloadListener() {} };
        if (name === "./passage-library") return loaded.passages;
        if (name === "./local-library") return { resetLocalLibrary: async () => {} };
        if (name === "./pip") return { registerPipIpc() {}, isTrustedSender: () => true, restrictNavigation() {}, rendererUrl: () => "http://127.0.0.1:5173/" };
        if (name === "./album-genres") return { albumGenresKnown: () => ({}), askAlbumGenres: () => 0, stopAlbumGenres() {}, onAlbumGenres() {} };
        if (name === "./net-gate") return { installNetGate() {}, gatePages() {}, netActivity: () => ({ log: [], services: {}, own: { count: 0, last: 0 }, since: 0 }), privacy: () => ({ ownOnly: false, off: [], recordListening: true }), setPrivacy: () => ({}), trustEntered() {}, ownServersChanged() {} };
        if (name === "./data-location") return { askMove: () => "Choose a whole folder", cancelMove() {}, clearCachesAtStart() {}, dataPlace: () => ({}), forgetLeftover: () => false, networkCaches: () => [] };
        if (name === "./data-place") return { sizeOf: async () => 0 };
        if (name === "./stream-library") return { clearStreamCache: async () => {}, forgetStreamCache: async () => {} };
        if (name === "./replay-restore") return sharedModule(name);
        if (name.startsWith("../src/")) return sharedModule(name);
        if (name === "./plugins") return { registerPluginIpc() {}, startAllPlugins() {}, stopAllPlugins() {}, reloadAllPlugins() {}, forgetAllPlugins() {} };
        if (name === "./plugin-host") return { PLUGIN_SCHEME: { scheme: "songsta-plugin", privileges: {} } };
        if (name.startsWith("./")) return {};
        return require(name);
      },
    });
    return module.exports;
  }
  try {
    loaded.persist = await load("persist");
    loaded.listens = await load("listens");
    loaded.stats = await load("stats");
    loaded.transition = await load("data-transition");
    loaded.passages = await load("passage-library");
    const passageFile = path.join(dir, "analysis-cache", "passages-v1.sqlite");
    fs.mkdirSync(path.dirname(passageFile));
    fs.writeFileSync(passageFile, "derived audio descriptors");
    const main = await load("main", "\nexport { registerIpc };\n");
    main.registerIpc();
    const invoke = (name, ...args) => handlers.get(name)({}, ...args);
    const page = await invoke("data:scope");
    await invoke("data:write", "library", { state: { liked: [{ id: "A" }] }, version: 1 }, page);
    assert.equal((await invoke("data:read", "library", page)).state.liked[0].id, "A");
    loaded.stats.initStats();
    loaded.stats.recordListening({ id: "old", title: "Old", artist: "Artist", duration: 60 }, 30_000);
    for (const name of ["listening-signals", "artist-meta-cache", "library"]) await loaded.persist.writeData(name, { old: true });
    const audio = path.join(dir, "downloaded.mp3");
    fs.writeFileSync(audio, "original audio");
    await handlers.get("app:resetData")();
    assert.equal(fs.existsSync(passageFile), false);
    await new Promise((resolve) => setTimeout(resolve, 5_150));
    for (const name of ["listening-signals", "artist-meta-cache", "library"]) assert.equal(loaded.persist.readData(name), null);
    assert.equal(loaded.stats.summary("month").totalMs, 0);
    assert.equal(fs.existsSync(path.join(dir, "data", "stats")), false);
    assert.equal(fs.readFileSync(audio, "utf8"), "original audio");
    // A page from before the reset can't write its old state back.
    await assert.rejects(invoke("data:write", "library", { state: { liked: [{ id: "A" }] }, version: 1 }, page), /App data was reset/);
    assert.equal(loaded.persist.readData("library"), null);
  } finally {
    loaded.stats?.resetStats();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
