// Music folders that can't be reached for a while: a drive not plugged in, a network share that sleeps. Their songs
// stay in the library, nothing waits for them, and they're read anew once they're back
// (electron/local-library.ts, reach.ts, folder-watch.ts).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(5)) if (await what()) return true;
  return false;
};

/** The real modules on a folder of their own; tags come from the file's name and its length, unless `parse` says otherwise. */
async function stage() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "songsta-away-"));
  const store = new Map();
  const state = { writes: 0, parsed: [], parse: null };
  globalThis.__away = {
    electron: { app: { getPath: () => path.join(dir, "userdata") } },
    persist: { readData: (n) => store.get(n) ?? null, writeData: async (n, v) => { state.writes++; store.set(n, v); } },
    tags: { parseFile: async (file) => {
      state.parsed.push(path.basename(file));
      if (state.parse) await state.parse(file);
      return { common: { title: path.basename(file, ".mp3"), album: "Album" }, format: { duration: 100 + fs.statSync(file).size } };
    } },
  };
  const out = path.join(dir, "bundle.cjs");
  await build({
    stdin: { contents: `export * as lib from "./electron/local-library.ts"; export * as reach from "./electron/reach.ts"; export * as watch from "./electron/folder-watch.ts";`, resolveDir: fileURLToPath(new URL("..", import.meta.url)) },
    bundle: true, platform: "node", format: "cjs", outfile: out, logLevel: "silent",
    plugins: [{ name: "stand-ins", setup(b) {
      b.onResolve({ filter: /^electron$|\/persist$|^music-metadata$/ }, (a) => ({ path: a.path, namespace: "stand-in" }));
      b.onLoad({ filter: /.*/, namespace: "stand-in" }, (a) => ({ contents: `module.exports = globalThis.__away.${a.path === "electron" ? "electron" : a.path === "music-metadata" ? "tags" : "persist"};`, loader: "js" }));
    } }],
  });
  const music = (name, ...songs) => {
    const at = path.join(dir, name);
    fs.mkdirSync(at, { recursive: true });
    for (const s of songs) {
      fs.mkdirSync(path.dirname(path.join(at, s)), { recursive: true });
      fs.writeFileSync(path.join(at, `${s}.mp3`), "sound");
    }
    return at;
  };
  const api = require(out);
  return { ...api, dir, store, state, music, titles: () => api.lib.readLocalLibrary().tracks.map((t) => t.title).sort(), clean: () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) };
}

test("a drive that isn't there keeps its songs, and the other folders are read all the same", async () => {
  const s = await stage();
  try {
    const here = s.music("here", "One", "Two");
    const usb = s.music("usb", "deep/Three", "Four");
    await s.lib.setLibraryFolders([here, usb]);
    assert.equal((await s.lib.scanLibrary(false)).changed, true);
    const known = s.lib.readLocalLibrary().tracks.find((t) => t.title === "Three");

    fs.renameSync(usb, `${usb}-pulled`);
    s.music("here", "Five");
    await s.lib.scanLibrary(false);
    assert.deepEqual(s.titles(), ["Five", "Four", "One", "Three", "Two"]);
    assert.deepEqual((await s.lib.folderStatuses()).map((f) => f.exists), [true, false]);
    assert.equal(s.lib.localStreamPath(known.id), null, "it can't play meanwhile");

    fs.renameSync(`${usb}-pulled`, usb);
    fs.rmSync(path.join(usb, "Four.mp3"));
    s.state.parsed = [];
    await s.lib.scanLibrary(false);
    assert.deepEqual(s.titles(), ["Five", "One", "Three", "Two"], "back again, what was deleted there is gone");
    assert.deepEqual(s.state.parsed, [], "and nothing had to be read a second time");
    assert.equal(s.lib.readLocalLibrary().tracks.find((t) => t.title === "Three").addedAt, known.addedAt);
    assert.ok(s.lib.localStreamPath(known.id));
  } finally { s.clean(); }
});

test("a folder that can't be read, a file held by another program: what was known stays", async () => {
  const s = await stage();
  const { readdir, stat } = fs.promises;
  try {
    const at = s.music("music", "a/One", "b/Two", "Three");
    await s.lib.setLibraryFolders([at]);
    await s.lib.scanLibrary(false);
    fs.promises.readdir = (p, o) => (path.basename(String(p)) === "b" ? Promise.reject(Object.assign(new Error("no"), { code: "EIO" })) : readdir(p, o));
    fs.promises.stat = (p) => (path.basename(String(p)) === "One.mp3" ? Promise.reject(Object.assign(new Error("no"), { code: "EACCES" })) : stat(p));
    fs.appendFileSync(path.join(at, "Three.mp3"), "tagged");
    fs.utimesSync(path.join(at, "Three.mp3"), new Date(), new Date(Date.now() + 5000));
    s.state.parse = (file) => { if (/Three/.test(file)) throw Object.assign(new Error("busy"), { code: "EBUSY" }); };
    await s.lib.scanLibrary(false);
    assert.deepEqual(s.titles(), ["One", "Three", "Two"]);
    assert.equal(s.lib.readLocalLibrary().tracks.find((t) => t.title === "Three").duration, 105, "as it was");

    Object.assign(fs.promises, { readdir, stat });
    s.state.parse = null;
    await s.lib.scanLibrary(false);
    assert.equal(s.lib.readLocalLibrary().tracks.find((t) => t.title === "Three").duration, 111, "read once it's let go");
  } finally { Object.assign(fs.promises, { readdir, stat }); s.clean(); }
});

test("a drive pulled out in the middle of a scan loses nothing", async () => {
  const s = await stage();
  const { stat } = fs.promises;
  try {
    const usb = s.music("usb", "One", "Two", "Three");
    await s.lib.setLibraryFolders([usb]);
    await s.lib.scanLibrary(false);
    let pulled = false;
    fs.promises.stat = async (p) => {
      if (!pulled && String(p).endsWith(".mp3")) { pulled = true; fs.renameSync(usb, `${usb}-pulled`); }
      return stat(p);
    };
    await s.lib.scanLibrary(false);
    assert.deepEqual(s.titles(), ["One", "Three", "Two"]);
  } finally { fs.promises.stat = stat; s.clean(); }
});

test("nothing new: nothing is written and nobody is told; two scans at once don't undo each other", async () => {
  const s = await stage();
  try {
    const a = s.music("a", "One");
    await s.lib.setLibraryFolders([a]);
    await s.lib.scanLibrary(false);
    const writes = s.state.writes;
    assert.equal((await s.lib.scanLibrary(false)).changed, false);
    assert.equal(s.state.writes, writes);

    // One scan is under way when a folder is added and read.
    s.music("a", "Two");
    s.state.parse = () => wait(60);
    const first = s.lib.scanLibrary(false);
    await wait(20);
    const b = s.music("b", "Three");
    await s.lib.addLibraryFolders([b]);
    await Promise.all([first, s.lib.scanLibrary(false)]);
    assert.deepEqual(s.titles(), ["One", "Three", "Two"]);
  } finally { s.clean(); }
});

test("covers found while a scan runs stay with their songs", async () => {
  const s = await stage();
  try {
    const at = s.music("music", "One");
    await s.lib.setLibraryFolders([at]);
    await s.lib.scanLibrary(false);
    const id = s.lib.readLocalLibrary().tracks[0].id;
    s.music("music", "Two");
    s.state.parse = () => wait(40);
    const scan = s.lib.scanLibrary(false);
    await wait(15);
    await s.lib.applyTrackFills(new Map([[id, { art: "localart://0123456789abcdef.jpg" }]]));
    await scan;
    assert.deepEqual(s.titles(), ["One", "Two"]);
    assert.equal(s.lib.readLocalLibrary().tracks.find((t) => t.id === id).art, "localart://0123456789abcdef.jpg");
  } finally { s.clean(); }
});

test("a share that doesn't answer counts as away after three seconds, and isn't asked again while it hangs", async () => {
  const s = await stage();
  const { stat } = fs.promises;
  try {
    const nas = s.music("nas", "One");
    await s.lib.setLibraryFolders([nas]);
    await s.lib.scanLibrary(false);
    const id = s.lib.readLocalLibrary().tracks[0].id;
    let questions = 0, answer;
    fs.promises.stat = (p) => (String(p) === nas ? (questions++, new Promise((r) => { answer = async () => r(await stat(p)); })) : stat(p));
    const from = Date.now();
    const [status] = await s.lib.folderStatuses();
    assert.equal(status.exists, false);
    assert.ok(Date.now() - from < 3600, `answered after ${Date.now() - from} ms`);
    const again = Date.now();
    assert.equal((await s.lib.folderStatuses())[0].exists, false);
    await s.lib.scanLibrary(false);
    assert.ok(Date.now() - again < 200, "the next looks don't wait");
    assert.equal(questions, 1);
    assert.deepEqual(s.titles(), ["One"]);
    assert.equal(s.lib.localStreamPath(id), null, "its song isn't opened: that would hold the app up");
    const back = [];
    s.reach.whenBack((dir) => back.push(dir));
    await answer();
    assert.ok(await until(() => back.length), "told once it answers");
    assert.deepEqual(back, [nas]);
    assert.ok(s.lib.localStreamPath(id));
  } finally { fs.promises.stat = stat; s.clean(); }
});

test("on Linux a drive that isn't mounted leaves an empty folder: its songs stay", async (t) => {
  const s = await stage();
  const was = Object.getOwnPropertyDescriptor(process, "platform");
  try {
    const at = s.music("mnt", "One");
    await s.lib.setLibraryFolders([at]);
    await s.lib.scanLibrary(false);
    fs.rmSync(path.join(at, "One.mp3"));
    Object.defineProperty(process, "platform", { value: "linux" });
    await s.lib.scanLibrary(false);
    assert.deepEqual(s.titles(), ["One"]);
    assert.equal((await s.lib.folderStatuses())[0].exists, false);
    Object.defineProperty(process, "platform", { value: "win32" });
    await s.lib.scanLibrary(false);
    assert.deepEqual(s.titles(), [], "on Windows an empty folder is an emptied one");
  } finally { Object.defineProperty(process, "platform", was); s.clean(); }
});

test("one look after the start finds what changed while Songsta was closed; a folder that comes back is read anew", async (t) => {
  const s = await stage();
  const real = { setTimeout: globalThis.setTimeout };
  try {
    const at = s.music("music", "One");
    await s.lib.setLibraryFolders([at]);
    await s.lib.scanLibrary(false);
    s.music("music", "Two");
    // The waits of the watcher, a hundred times as fast.
    globalThis.setTimeout = (f, ms, ...rest) => real.setTimeout(f, ms >= 3500 ? ms / 100 : ms, ...rest);
    const told = [];
    s.watch.configureFolderWatch({ onRescanned: (lib) => told.push(lib.tracks.length) });
    assert.ok(await until(() => told.length === 1), "the look after the start");
    assert.deepEqual(s.titles(), ["One", "Two"]);

    fs.renameSync(at, `${at}-pulled`);
    assert.equal((await s.lib.folderStatuses())[0].exists, false);
    fs.writeFileSync(path.join(`${at}-pulled`, "Three.mp3"), "sound");
    s.watch.syncFolderWatchers();
    await wait(80);
    assert.deepEqual(told, [2], "away: nothing new, nobody told");
    fs.renameSync(`${at}-pulled`, at);
    assert.ok(await until(() => told.length === 2), "asked for again, and read once it's back");
    assert.deepEqual(s.titles(), ["One", "Three", "Two"]);

    s.watch.setFolderWatchEnabled(false);
    await wait(50);
  } finally { globalThis.setTimeout = real.setTimeout; s.clean(); }
});
