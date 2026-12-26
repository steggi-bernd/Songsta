// A big store asked for again and again is read once, and every new version of it is seen at once (electron/persist.ts readKept).
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const require = createRequire(import.meta.url);

async function load(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "songsta-kept-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL("../electron/persist.ts", import.meta.url))],
    bundle: true, platform: "node", format: "cjs", write: false, external: ["electron"],
  });
  const state = { userData: path.join(root, "one"), reads: 0, locked: false, timers: [] };
  const counting = {
    ...fs,
    readFileSync(file, ...rest) {
      if (!String(file).endsWith("jellyfin-library.json")) return fs.readFileSync(file, ...rest);
      if (state.locked) throw Object.assign(new Error("busy"), { code: "EBUSY" });
      state.reads += 1;
      return fs.readFileSync(file, ...rest);
    },
  };
  const module = { exports: {} };
  vm.runInNewContext(outputFiles[0].text, {
    module, exports: module.exports, console, Buffer, clearTimeout: (timer) => { if (timer) timer.off = true; },
    setTimeout: (fn, ms) => { const timer = { fn, ms, off: false, unref() {} }; if (ms < 60_000) return setTimeout(fn, ms); state.timers.push(timer); return timer; },
    require: (name) => (name === "electron" ? { app: { getPath: () => state.userData } } : name === "fs" ? counting : require(name)),
  });
  return { ...module.exports, state, root };
}
const songs = (...ids) => ({ tracks: ids.map((id) => ({ id })) });
const ids = (lib) => lib?.tracks.map((t) => t.id).join() ?? null;

test("a store asked for again and again is read once", async (t) => {
  const p = await load(t);
  assert.equal(p.readKept("jellyfin-library"), null, "nothing there yet");
  await p.writeData("jellyfin-library", songs("a", "b"));
  const first = p.readKept("jellyfin-library");
  assert.equal(ids(first), "a,b");
  for (let i = 0; i < 50; i++) assert.equal(p.readKept("jellyfin-library"), first, "the same one");
  assert.equal(p.state.reads, 1);
});

test("a new version is seen by the next question, written either way, also one just as long", async (t) => {
  const p = await load(t);
  for (let i = 10; i < 40; i++) {
    if (i % 2) await p.writeData("jellyfin-library", songs(`s${i}`));
    else p.writeDataSync("jellyfin-library", songs(`s${i}`));
    assert.equal(ids(p.readKept("jellyfin-library")), `s${i}`);
  }
  const file = path.join(p.state.userData, "data", "jellyfin-library.json");
  fs.unlinkSync(file);
  assert.equal(p.readKept("jellyfin-library"), null, "taken away");
});

test("another profile's folder has its own", async (t) => {
  const p = await load(t);
  p.writeDataSync("jellyfin-library", songs("mine"));
  assert.equal(ids(p.readKept("jellyfin-library")), "mine");
  p.state.userData = path.join(p.root, "two");
  assert.equal(p.readKept("jellyfin-library"), null);
  p.writeDataSync("jellyfin-library", songs("theirs"));
  assert.equal(ids(p.readKept("jellyfin-library")), "theirs");
  p.state.userData = path.join(p.root, "one");
  assert.equal(ids(p.readKept("jellyfin-library")), "mine");
});

test("a file that can't be read just now is tried again, and nothing is held for longer than a minute unasked", async (t) => {
  const p = await load(t);
  p.writeDataSync("jellyfin-library", songs("a"));
  p.state.locked = true;
  assert.equal(p.readKept("jellyfin-library"), null);
  p.state.locked = false;
  const first = p.readKept("jellyfin-library");
  assert.equal(ids(first), "a");
  assert.equal(p.readKept("jellyfin-library"), first);
  // Each question starts the minute anew; the last one's end lets go of it.
  const running = p.state.timers.filter((timer) => !timer.off);
  assert.equal(running.length, 1);
  running[0].fn();
  assert.notEqual(p.readKept("jellyfin-library"), first, "read again");
});

test("the servers' song lists are asked for this way", () => {
  for (const name of ["jellyfin", "subsonic"]) {
    const src = fs.readFileSync(new URL(`../electron/${name}.ts`, import.meta.url), "utf8");
    assert.match(src, /readKept\(LIBRARY_STORE\)/);
    assert.doesNotMatch(src, /readData\(LIBRARY_STORE\)/);
  }
});
