import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { vmBundle, plain } from "./qa-analysis-harness.mjs";
import { root, pureReplay } from "./qa-replay-harness.mjs";
const qa = await pureReplay(), at = new Date(2026, 10, 15, 12).getTime();
const song = { id: "local:phone", title: "Phone", artist: "QA", album: "Album", duration: 200, thumb: "file:///phone/album.jpg" };
const buckets = ms => { const out = []; qa.addReplaySpan(out, song, ms, 0, at); return plain(out); };
const saved = patch => ({ own: buckets(10_000), private: [], remote: { devices: {} }, server: "qa", at, epoch: at, ...patch });
async function harness(files) {
  const writes = {}, source = fs.readFileSync(path.join(root, "mobile/src/stores/replay.ts"), "utf8");
  assert.ok(source.includes("void useReplay.getState().load();"));
  const api = await vmBundle('export * from "./mobile/src/stores/replay";', {
    // Expose the existing automatic-start promise so a rejected startup is observed by the test.
    "mobile/src/stores/replay.ts": source.replace("void useReplay.getState().load();", "export const startup = useReplay.getState().load();"),
    "mobile/src/storage.ts": "export const readJson=async n=>globalThis.__files[n]??null,writeJson=(n,v)=>globalThis.__writes[n]=JSON.parse(JSON.stringify(v));",
    "mobile/src/stores/settings.ts": "export const useSettings={getState:()=>({recordListening:true})};",
  }, { __files: structuredClone(files), __writes: writes, setTimeout: () => 1, clearTimeout() {} });
  return { ...api, writes, total: () => qa.summarizeBuckets(api.useReplay.getState().own, "all").totalMs, close: () => api.useReplay.getState().clear() };
}
for (const own of [{}, "broken", 42]) test(`phone Replay recovers a malformed own bucket container: ${typeof own}`, async () => {
  const h = await harness({ "replay.json": saved({ own }), "listens.json": [{ ...song, at, ms: 2000 }] });
  try { await h.startup; assert.equal(h.total(), 2000, "usable legacy history recovers an invalid saved container"); h.useReplay.getState().record(song, 123, 0, at + 1000); assert.ok(h.useReplay.getState().snapshot("QA")); assert.equal(h.total(), 2123); } finally { h.close(); }
});
test("phone Replay discards malformed rows while keeping valid saved time and new recording", async () => {
  const h = await harness({ "replay.json": saved({ own: [null, { month: "not-a-month" }, ...buckets(10_000)] }) });
  try { await h.startup; h.useReplay.getState().record(song, 123, 0, at + 1000); assert.doesNotThrow(() => h.useReplay.getState().snapshot("QA")); assert.equal(h.total(), 10_123); } finally { h.close(); }
});
test("phone Replay an invalid private baseline keeps existing time private and permits new public recording", async () => {
  const h = await harness({ "replay.json": saved({ private: {} }) });
  try { await h.startup; assert.equal(qa.summarizeBuckets(h.useReplay.getState().snapshot("QA").buckets, "all").totalMs, 0); h.useReplay.getState().record(song, 1234, 0, at + 1000); assert.equal(qa.summarizeBuckets(h.useReplay.getState().snapshot("QA").buckets, "all").totalMs, 1234); assert.equal(h.total(), 11_234); } finally { h.close(); }
});
for (const [label, baseline] of [["broken row", [null]], ["invalid duration", (() => { const rows = buckets(4000); rows[0].tracks[song.id].ms = "broken"; return rows; })()]]) test(`phone Replay a private baseline with ${label} cannot expose previously private time`, async () => {
  const h = await harness({ "replay.json": saved({ private: baseline }) });
  try { await h.startup; assert.equal(qa.summarizeBuckets(h.useReplay.getState().snapshot("QA").buckets, "all").totalMs, 0); h.useReplay.getState().record(song, 123, 0, at + 1000); assert.equal(qa.summarizeBuckets(h.useReplay.getState().snapshot("QA").buckets, "all").totalMs, 123); } finally { h.close(); }
});
test("phone Replay an invalid archive cannot crash the local Replay view", async () => {
  const h = await harness({ "replay.json": saved({ archives: { bad: {} } }) });
  try { await h.startup; assert.equal(qa.summarizeBuckets(h.phoneReplayBuckets([]), "all").totalMs, 10_000); } finally { h.close(); }
});
test("phone Replay ignores corrupt saved clocks and retains a finite monotonically growing publication", async () => {
  const h = await harness({ "replay.json": saved({ at: "bad", epoch: "bad", clock: "bad" }) });
  try { await h.startup; h.useReplay.getState().record(song, 123, 0, at + 1000); const snapshot = h.useReplay.getState().snapshot("QA"); assert.ok(Number.isFinite(snapshot.at)); assert.ok(Number.isFinite(snapshot.epoch)); assert.equal(h.total(), 10_123); } finally { h.close(); }
});
test("phone Replay skips invalid legacy rows without abandoning the remaining valid history", async () => {
  const h = await harness({ "listens.json": [null, 1, { ...song, album: {}, ms: 5, at }, { ...song, ms: 2000, at }] });
  try { await h.startup; assert.equal(h.total(), 2005); assert.equal(h.useReplay.getState().own[0].estimatedMs, 2005); } finally { h.close(); }
});
test("phone Replay valid local artwork and a valid privacy baseline survive recovery", async () => {
  const h = await harness({ "replay.json": saved({ private: buckets(4000) }) });
  try { await h.startup; assert.equal(h.useReplay.getState().own[0].tracks[song.id].thumb, song.thumb); const snapshot = h.useReplay.getState().snapshot("QA"); assert.equal(qa.summarizeBuckets(snapshot.buckets, "all").totalMs, 6000); assert.equal(qa.readReplayDoc({ devices: { phone: snapshot } }).devices.phone.buckets[0].tracks[song.id].thumb, "", "local paths never travel to other devices"); } finally { h.close(); }
});
test("phone Replay privacy recovery keeps already shared time once and adds only newly recorded public time", async () => {
  const h = await harness({ "replay.json": saved({ private: {} }) });
  try { await h.startup; h.useReplay.getState().record(song, 123, 0, at + 1000); const next = h.useReplay.getState().snapshot("QA"), merged = qa.mergeReplayDocs({ devices: { phone: { at, epoch: at, name: "QA", buckets: buckets(10_000) } } }, { devices: { phone: next } }); assert.equal(qa.summarizeBuckets(qa.snapshotBuckets(merged.devices.phone), "all").totalMs, 10_123); } finally { h.close(); }
});
test("phone Replay privacy recovery can publish new time after an older shared snapshot was removed", async () => {
  const h = await harness({ "replay.json": saved({ private: {}, clock: at + 10 }) });
  try { await h.startup; h.useReplay.getState().record(song, 123, 0, at + 1000); const next = h.useReplay.getState().snapshot("QA"), merged = qa.mergeReplayDocs({ devices: { phone: { at: at + 10, epoch: at + 10, name: "QA", buckets: [], removed: true } } }, { devices: { phone: next } }); assert.equal(qa.summarizeBuckets(qa.snapshotBuckets(merged.devices.phone), "all").totalMs, 123); } finally { h.close(); }
});
test("phone Replay skips a broken legacy row without shifting the private-history boundary", async () => {
  const h = await harness({ "listens.json": [null, { ...song, at, ms: 1000 }, { ...song, at: at + 1, ms: 2000 }], "listens-shared.json": { sentFloor: 2 } });
  try { await h.startup; assert.equal(h.total(), 3000); assert.equal(qa.summarizeBuckets(h.useReplay.getState().snapshot("QA").buckets, "all").totalMs, 2000); } finally { h.close(); }
});
