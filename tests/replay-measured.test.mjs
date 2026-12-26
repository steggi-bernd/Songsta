import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../", import.meta.url));
const built = await build({ stdin: { contents: `export * from "./src/lib/replayStats"; export * from "./src/lib/replaySummary"; export * from "./src/lib/replayWindow"; export * from "./mobile/src/replayMeasured"; export * from "./src/lib/replayArtwork";`, resolveDir: root, loader: "ts" }, bundle: true, platform: "node", format: "esm", write: false });
const { addReplaySpan, bucketsWithSnapshots, combineBuckets, readReplayDoc, mergeReplayDocs, retainReplay, retainedReplay, summarizeBuckets, rollingSummary, phoneStory, replayArtworkIndex } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString("base64")}`);
const at = new Date(2026, 10, 15, 12).getTime();
const track = { id: "jf:one", title: "One", artist: "Band", album: "Album", duration: 200, thumb: "jfart://current/cover" };
const bucketsOf = (ms, plays = 1, song = track) => { const out = []; addReplaySpan(out, song, ms, plays, at); return out; };

test("the 34h desktop album replaces its 28h journal estimate on the phone", () => {
  const actual = bucketsOf(123_090_041, 605);
  const journal = [{ ...track, at, ms: 101_196_000, device: "pc" }];
  const doc = readReplayDoc({ devices: { pc: { at, name: "PC", buckets: actual } } });
  const phone = bucketsWithSnapshots([], journal, doc);
  const desktop = summarizeBuckets(actual, "all");
  const slides = phoneStory(rollingSummary(phone, journal, "all", 0, new Date(at)), () => ({ codec: "FLAC", genre: "Rock" }), new Date(at));
  assert.equal(slides.data.albums[0].ms, 123_090_041);
  assert.equal(slides.data.albums[0].plays, 605);
  assert.equal(slides.input.totalMs, desktop.totalMs);
  assert.deepEqual(slides.input.hours, desktop.hours);
  assert.deepEqual(slides.input.days, desktop.days);
  assert.equal(slides.pulse.reduce((n, r) => n + r.ms, 0), desktop.totalMs);
  assert.equal(slides.facts.formats.lossless, desktop.totalMs);
  assert.equal(slides.data.estimatedMs, 0);
});

test("snapshots update by replacement, retain unsynced devices and count short listens without a play", () => {
  const own = bucketsOf(12_000, 0);
  const journal = [{ ...track, at, ms: 200_000, device: "old-phone" }, { ...track, at, ms: 200_000, device: "pc" }];
  const old = readReplayDoc({ devices: { pc: { at, name: "PC", buckets: bucketsOf(100_000) } } });
  const newer = readReplayDoc({ devices: { pc: { at: at + 1, name: "PC", buckets: bucketsOf(120_000) } } });
  const merged = mergeReplayDocs(old, newer);
  assert.deepEqual(mergeReplayDocs(merged, old), merged);
  const summary = summarizeBuckets(bucketsWithSnapshots(own, journal, merged), "all");
  assert.equal(summary.totalMs, 332_000);
  assert.equal(summary.plays, 2);
  assert.equal(summary.estimatedMs, 200_000);
  assert.equal(summarizeBuckets(own, "all").plays, 0);
  assert.equal(own[0].tracks[track.id].ms, 12_000, "saved source data is not changed by merging");
});

test("extracting this device's contribution excludes imported time, plays, albums, hours and days", () => {
  const own = bucketsOf(80_123, 1);
  const remote = bucketsOf(200_456, 1);
  const mixed = combineBuckets(own, remote);
  const extracted = combineBuckets(mixed, remote, -1);
  const expected = summarizeBuckets(own, "all");
  const actual = summarizeBuckets(extracted, "all");
  assert.equal(actual.totalMs, expected.totalMs);
  assert.equal(actual.albums[0].ms, expected.albums[0].ms);
  assert.equal(actual.plays, expected.plays);
  assert.deepEqual(actual.hours, expected.hours);
  assert.deepEqual(actual.days, expected.days);
});

test("total and previous-period time survive song pruning; later months can supply album artwork", () => {
  const before = bucketsOf(100_000);
  before[0].month = "2026-10"; before[0].days = { "2026-10-15": 100_000 };
  const older = bucketsOf(20_000); older[0].month = "2026-09"; older[0].days = { "2026-09-15": 20_000 };
  const now = bucketsOf(80_000); now[0].days["2026-11-15"] += 40_000;
  const all = [...older, ...before, ...now];
  assert.equal(summarizeBuckets(all, "month", new Date(at)).totalMs, 120_000);
  delete before[0].tracks[track.id];
  assert.equal(summarizeBuckets(all, "month", new Date(at)).before.totalMs, 100_000);
  delete older[0].albums["album|band"].thumb;
  assert.equal(summarizeBuckets(all, "all").albums[0].thumb, track.thumb);
});

test("the snapshot reader rejects unsafe shapes and device-only artwork", () => {
  const raw = { devices: { pc: { at, name: "PC", buckets: bucketsOf(30_000) }, broken: { at: NaN, buckets: [] } } };
  raw.devices.pc.buckets[0].hours[0] = Infinity;
  raw.devices.pc.buckets[0].tracks.bad = { title: "Bad", ms: -1, plays: Infinity, thumb: "file:///secret" };
  const doc = readReplayDoc(raw);
  assert.equal(doc.devices.broken, undefined);
  assert.equal(doc.devices.pc.buckets[0].tracks[track.id].thumb, "");
  assert.equal(doc.devices.pc.buckets[0].tracks.bad.ms, 0);
  assert.equal(doc.devices.pc.buckets[0].tracks.bad.thumb, "");
  assert.equal(doc.devices.pc.buckets[0].hours[0], 0);
});

test("a cleared device snapshot suppresses old journal estimates and older uploads", () => {
  const original = readReplayDoc({ devices: { pc: { at, name: "PC", buckets: bucketsOf(50_000) } } });
  const removed = readReplayDoc({ devices: { pc: { at: at + 1, name: "PC", buckets: [] } } });
  const doc = mergeReplayDocs(removed, original);
  assert.equal(summarizeBuckets(bucketsWithSnapshots([], [{ ...track, at, ms: 200_000, device: "pc" }], doc), "all").totalMs, 0);
});

test("a local reset preserves time already shared; removing sharing preserves previously received copies", () => {
  const first = readReplayDoc({ devices: { pc: { at, epoch: 1, name: "PC", buckets: bucketsOf(50_000) } } });
  const reset = readReplayDoc({ devices: { pc: { at: at + 1, epoch: 2, name: "PC", buckets: bucketsOf(5000, 0) } } });
  const merged = mergeReplayDocs(first, reset);
  const updated = mergeReplayDocs(merged, readReplayDoc({ devices: { pc: { at: at + 2, epoch: 2, name: "PC", buckets: bucketsOf(7000, 0) } } }));
  assert.equal(summarizeBuckets(bucketsWithSnapshots([], [], updated), "all").totalMs, 57_000, "prior epoch stays once; current epoch replaces");
  const removed = readReplayDoc({ devices: { pc: { at: at + 3, epoch: 3, removed: true, name: "PC", buckets: [] } } });
  const kept = retainReplay(removed, updated);
  assert.equal(summarizeBuckets(bucketsWithSnapshots([], [], retainedReplay(kept.remote, kept.archives)), "all").totalMs, 57_000);
  const later = readReplayDoc({ devices: { pc: { at: at + 4, epoch: 4, name: "PC", buckets: bucketsOf(3000, 0) } } });
  const next = retainReplay(later, kept.remote, kept.archives);
  assert.equal(summarizeBuckets(bucketsWithSnapshots([], [], retainedReplay(next.remote, next.archives)), "all").totalMs, 60_000);
  assert.equal(summarizeBuckets(bucketsWithSnapshots([], [], mergeReplayDocs(removed, later)), "all").totalMs, 3000, "fresh readers get only what is still shared");
});

test("covers prefer current library addresses, match retired IDs and album/track artist credits", () => {
  const art = replayArtworkIndex([{ ...track, albumArtist: "Various Artists" }, { ...track, id: "local:one", thumb: "localart://another.jpg" }]);
  assert.deepEqual(art.song({ ...track, id: "retired", thumb: "jfart://old/cover" }), [track.thumb, "localart://another.jpg", "jfart://old/cover"]);
  assert.deepEqual(art.album({ name: "Album", artist: "Band", thumb: "stale" }), [track.thumb, "localart://another.jpg", "stale"]);
  assert.equal(art.album({ name: "Album", artist: "Various Artists" })[0], track.thumb);
  assert.deepEqual(art.album({ name: "Album", artist: "Somebody else" }), []);
});

async function statsHarness(dir) {
  const folder = dir ?? fs.mkdtempSync(path.join(os.tmpdir(), "songsta-replay-measured-"));
  const result = await build({ stdin: { contents: `export * from "./electron/stats"; export { noteRemoteListens } from "./electron/listens";`, resolveDir: root, loader: "ts" }, bundle: true, platform: "node", format: "cjs", external: ["electron"], write: false });
  const module = { exports: {} };
  vm.runInNewContext(result.outputFiles[0].text, { module, exports: module.exports, console, Buffer, setTimeout, clearTimeout, require: (n) => n === "electron" ? { app: { getPath: () => folder } } : require(n) });
  return { api: module.exports, folder, close() { module.exports.resetStats(); if (!dir) fs.rmSync(folder, { recursive: true, force: true }); } };
}

test("desktop snapshots preserve exact measured history, replace remote estimates and survive restart", async () => {
  const h = await statsHarness();
  try {
    h.api.initStats();
    h.api.recordListening(track, 80_123);
    const journal = [{ ...track, at, ms: 200_456, device: "phone", n: 1 }];
    const fresh = await h.api.noteRemoteListens(journal, {});
    h.api.recordRemotePlays(fresh);
    const own = await h.api.readReplay("service", "PC");
    assert.equal(summarizeBuckets(own.buckets, "all").totalMs, 80_123);
    const doc = { devices: { phone: { at, name: "Phone", buckets: bucketsOf(130_321) }, pc: own } };
    assert.equal(await h.api.takeReplay("service", doc, "pc"), true);
    assert.equal(await h.api.takeReplay("service", doc, "pc"), false);
    assert.equal(h.api.summary("all").totalMs, 210_444);
    h.api.flushSync();
    const again = await statsHarness(h.folder);
    try { again.api.initStats(); assert.equal(again.api.summary("all").totalMs, 210_444); }
    finally { again.close(); }
    await h.api.keepReplayHere("service");
    assert.equal(summarizeBuckets((await h.api.readReplay("service", "PC")).buckets, "all").totalMs, 0);
    h.api.recordListening(track, 5000);
    assert.equal(summarizeBuckets((await h.api.readReplay("service", "PC")).buckets, "all").totalMs, 5000);
    await h.api.readReplay("other-profile", "PC");
    assert.equal(await h.api.takeReplay("service", doc, "pc"), false, "stale response cannot enter another profile");
  } finally { h.close(); }
});
