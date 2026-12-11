import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const stores = fileURLToPath(new URL("../mobile/src/stores/", import.meta.url));
const out = await build({
  stdin: { contents: `export * from "./replay";`, resolveDir: stores, loader: "ts" }, bundle: true, platform: "node", format: "esm", write: false,
  plugins: [{ name: "phone-files", setup(b) {
    b.onLoad({ filter: /[\\/]mobile[\\/]src[\\/]storage\.ts$/ }, () => ({ contents: `
      export async function readJson(name) { if (globalThis.__readGate) await globalThis.__readGate; return structuredClone(globalThis.__files?.[name] ?? null); }
      export function writeJson(name, value) { globalThis.__writes[name] = structuredClone(value); }
    ` }));
    b.onLoad({ filter: /[\\/]mobile[\\/]src[\\/]stores[\\/]settings\.ts$/ }, () => ({ contents: "export const useSettings = { getState: () => ({ recordListening: globalThis.__keep !== false }) };" }));
  } }],
});
let serial = 0;
async function load(files = {}) {
  globalThis.__files = files; globalThis.__writes = {}; globalThis.__keep = true;
  const api = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text + `\n// ${serial++}`).toString("base64")}`);
  return api;
}
const at = new Date(2026, 10, 15, 12).getTime();
const track = { id: "local:one", title: "One", artist: "Band", album: "Album", duration: 200, thumb: "file:///phone/cover.jpg" };

test("the phone keeps old song lengths as estimates once and records actual time independently of plays", async () => {
  const { useReplay } = await load({ "listens.json": [{ ...track, ms: 200_000, at }] });
  try {
    await useReplay.getState().load();
    assert.equal(useReplay.getState().own[0].estimatedMs, 200_000);
    useReplay.getState().record(track, 5000.5, 0, at + 1000);
    useReplay.getState().record(track, 25_000.5, 1, at + 2000);
    const snapshot = useReplay.getState().snapshot("Phone");
    assert.equal(snapshot.buckets[0].tracks[track.id].ms, 230_001);
    assert.equal(snapshot.buckets[0].tracks[track.id].plays, 2);
    assert.equal(snapshot.buckets[0].estimatedMs, 200_000);
    await useReplay.getState().load();
    assert.equal(useReplay.getState().own[0].tracks[track.id].ms, 230_001, "migration runs once");
    assert.equal(globalThis.__writes["replay.json"].own[0].tracks[track.id].ms, 230_001, "pending time is durable before sharing");
    globalThis.__keep = false;
    useReplay.getState().record(track, 5000, 0, at + 3000);
    assert.equal(useReplay.getState().snapshot("Phone").buckets[0].tracks[track.id].ms, 230_001);
  } finally { useReplay.getState().clear(); }
});

test("keeping time private excludes it from later uploads; another service clears only imported totals", async () => {
  const { useReplay, phoneReplayBuckets } = await load();
  try {
    await useReplay.getState().load();
    useReplay.getState().record(track, 50_000, 1, at);
    useReplay.getState().keepHere();
    assert.deepEqual(useReplay.getState().snapshot("Phone").buckets[0].tracks, {});
    useReplay.getState().record(track, 12_345, 0, at + 1000);
    assert.equal(useReplay.getState().snapshot("Phone").buckets[0].tracks[track.id].ms, 12_345);
    const b = useReplay.getState().snapshot("Phone").buckets;
    useReplay.getState().take({ devices: { pc: { at: at + 1, name: "PC", buckets: b } } }, "phone");
    assert.equal(phoneReplayBuckets([])[0].tracks[track.id].ms, 74_690);
    useReplay.getState().useServer("other");
    assert.deepEqual(useReplay.getState().remote.devices, {});
    assert.equal(useReplay.getState().own[0].tracks[track.id].ms, 62_345);
  } finally { useReplay.getState().clear(); }
});

test("deleting while files are still loading cannot bring old measured time back", async () => {
  let release;
  globalThis.__readGate = new Promise((resolve) => { release = resolve; });
  const { useReplay } = await load({ "listens.json": [{ ...track, ms: 200_000, at }] });
  const loading = useReplay.getState().load();
  useReplay.getState().clear();
  release(); await loading; delete globalThis.__readGate;
  assert.deepEqual(useReplay.getState().own, []);
});

test("the privacy floor from an older phone version also applies to measured-time migration", async () => {
  const { useReplay } = await load({ "listens.json": [{ ...track, ms: 200_000, at }, { ...track, ms: 100_000, at: at + 1 }], "listens-shared.json": { sentFloor: 1 } });
  try {
    await useReplay.getState().load();
    assert.equal(useReplay.getState().own[0].tracks[track.id].ms, 300_000);
    const snapshot = useReplay.getState().snapshot("Phone");
    assert.equal(snapshot.buckets[0].tracks[track.id].ms, 100_000);
    assert.equal(snapshot.buckets[0].estimatedMs, 100_000);
  } finally { useReplay.getState().clear(); }
});
