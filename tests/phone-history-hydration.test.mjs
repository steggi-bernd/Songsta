import assert from "node:assert/strict";
import test from "node:test";
import { vmBundle, deferred, plain, settle } from "./qa-analysis-harness.mjs";
const at = new Date(2026, 10, 15, 12).getTime();
const song = id => ({ id, title: id, artist: "QA", album: "QA", duration: 200, thumb: "" });
const old = { ...song("ss:old"), ms: 200_000, at };
async function harness() {
  const gate = deferred(), files = { "listens.json": [old], "listens-shared.json": { server: "old-service", listens: [{ ...old, id: "ss:remote", device: "pc" }], readUpTo: 9, sentCount: 0, sentFloor: 0 } }, reads = [], timers = new Map(); let serial = 0;
  const api = await vmBundle('export {useListens} from "./mobile/src/stores/listens";export {useReplay} from "./mobile/src/stores/replay";', { "mobile/src/storage.ts": "export const readJson=globalThis.__read,writeJson=globalThis.__write;", "mobile/src/shared.ts": 'export {listenKey} from "../../src/lib/listenSync";', "mobile/src/stores/settings.ts": "export const useSettings={getState:()=>({recordListening:true})};" }, {
    __read: name => { reads.push(name); const value = structuredClone(files[name] ?? null); return gate.promise.then(() => value); }, __write: (name, value) => { files[name] = plain(value); }, setTimeout(fn) { const id = ++serial; timers.set(id, fn); return id; }, clearTimeout(id) { timers.delete(id); },
  });
  return { ...api, gate, files, reads, async release() { gate.resolve(); await Promise.all([api.useListens.getState().load(), api.useReplay.getState().load()]); await settle(); }, async flush() { for (const [id, fn] of [...timers]) { timers.delete(id); fn(); } await settle(); }, close() { api.useListens.getState().clearAll(); timers.clear(); } };
}

test("phone history hydration: concurrent startup loads read and merge the saved history once", async () => {
  const h = await harness(); try { const a = h.useListens.getState().load(), b = h.useListens.getState().load(); await h.release(); await Promise.all([a, b]); assert.deepEqual(Array.from(h.useListens.getState().listens, l => l.id), ["ss:old"]); } finally { h.close(); }
});

test("phone history hydration: deleting during startup cannot restore old plays from a late file read", async () => {
  const h = await harness(); try { h.useListens.getState().clearAll(); await h.release(); assert.equal(h.useListens.getState().listens.length, 0); assert.equal(h.useListens.getState().shared.length, 0); assert.equal(h.useReplay.getState().own.length, 0); } finally { h.close(); }
});

test("phone history hydration: switching services during startup discards the old remote history and cursor", async () => {
  const h = await harness(); try { h.useListens.getState().useServer("new-service"); await h.release(); const state = h.useListens.getState(); assert.equal(state.server, "new-service"); assert.equal(state.shared.length, 0); assert.equal(state.readUpTo, 0); assert.equal(state.listens.length, 1); } finally { h.close(); }
});

test("phone history hydration: plays recorded before loading completes are persisted after the saved entries", async () => {
  const h = await harness(); try { h.useListens.getState().note(song("ss:new"), at + 1); await h.release(); assert.deepEqual(h.files["listens.json"].map(l => l.id), ["ss:old", "ss:new"]); } finally { h.close(); }
});

test("phone history hydration: a privacy action before load excludes only plays up to that action", async () => {
  const h = await harness(); try {
    h.useListens.getState().note(song("ss:before"), at + 1); h.useReplay.getState().record(song("ss:before"), 5000, 0, at + 1);
    h.useListens.getState().keepOwnHere();
    h.useListens.getState().note(song("ss:after"), at + 2); h.useReplay.getState().record(song("ss:after"), 7000, 0, at + 2);
    await h.release(); await h.flush();
    assert.deepEqual(Array.from(h.useListens.getState().pending(10), l => l.id), ["ss:after"]);
    const snapshot = h.useReplay.getState().snapshot("QA"), ids = snapshot.buckets.flatMap(b => Object.keys(b.tracks)); assert.deepEqual(Array.from(ids), ["ss:after"]); assert.equal(snapshot.buckets.reduce((n, b) => n + Object.values(b.tracks).reduce((a, t) => a + t.ms, 0), 0), 7000);
  } finally { h.close(); }
});
