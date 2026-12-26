// A song whose file has a damaged spot (2026-12-20: skipped in the middle, not playable afterwards): Chromium
// stops reading a FLAC there for good. The song goes on from a copy written anew (electron/repaired.ts).
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { boot, flushMicrotasks, play, read, sounding, track } from "./automix-harness.mjs";
import { vmBundle } from "./qa-analysis-harness.mjs";

const BROKEN = { code: 4, message: "PipelineStatus::DEMUXER_ERROR_COULD_NOT_PARSE: FFmpegDemuxer: PTS is not defined" };
const stage = async (t, repair) => {
  const asked = [];
  const h = await boot();
  globalThis.__repairTrack = (id) => { asked.push(id); return repair(id); };
  t.after(() => { delete globalThis.__repairTrack; h.restore(); });
  h.engine.useSettings.getState().setCrossfadeSeconds(0);
  for (const id of ["A", "B", "fixed-A"]) h.setDuration(id, 100);
  await play(h, [track("A", 100), track("B", 100)]);
  return { h, asked };
};
const breakOff = async (h, error = BROKEN) => {
  const deck = h.elements.find((e) => /A$/.test(e.src) && !e.paused);
  deck.paused = true;
  deck.error = error;
  deck.emit("error");
  for (let i = 0; i < 6; i++) await flushMicrotasks();
};

test("a song that breaks off at a damaged spot goes on there from its repaired copy", async (t) => {
  const { h, asked } = await stage(t, async () => "fake:fixed-A");
  await h.advance(40_000);
  await breakOff(h);
  assert.deepEqual(asked, ["A"]);
  const [deck] = sounding(h);
  assert.equal(deck.src, "fake:fixed-A");
  assert.ok(deck.currentTime > 39 && deck.currentTime < 41.5, `goes on at ${deck.currentTime}`);
  assert.equal(read(h).id, "A");
  // Played again, the copy plays at once.
  h.engine.usePlayer.getState().playQueue([track("B", 100), track("A", 100)], 1);
  for (let i = 0; i < 6; i++) await flushMicrotasks();
  assert.equal(sounding(h)[0].src, "fake:fixed-A");
  assert.equal(asked.length, 1);
});

test("without a copy it is tried once more where it broke off, then skipped as before", async (t) => {
  const { h, asked } = await stage(t, async () => null);
  await h.advance(40_000);
  await breakOff(h);
  assert.equal(read(h).id, "A");
  assert.ok(sounding(h)[0].currentTime > 39);
  await breakOff(h);
  assert.equal(read(h).id, "B");
  assert.equal(asked.length, 1);
});

test("a dropped connection is no damaged file: no copy is asked for, and it goes on where it was", async (t) => {
  const { h, asked } = await stage(t, async () => "fake:fixed-A");
  await h.advance(40_000);
  await breakOff(h, { code: 2, message: "PIPELINE_ERROR_READ" });
  assert.deepEqual(asked, []);
  assert.equal(sounding(h)[0].src, "fake:A");
  assert.ok(sounding(h)[0].currentTime > 39);
});

test("another song chosen while the copy is being made stays the one that plays", async (t) => {
  let ready;
  const { h } = await stage(t, () => new Promise((resolve) => { ready = resolve; }));
  await h.advance(40_000);
  await breakOff(h);
  h.engine.usePlayer.getState().next(true);
  for (let i = 0; i < 4; i++) await flushMicrotasks();
  ready("fake:fixed-A");
  for (let i = 0; i < 6; i++) await flushMicrotasks();
  assert.equal(read(h).id, "B");
  assert.deepEqual(sounding(h).map((d) => d.src), ["fake:B"]);
});

test("the copy comes whole from the server, is kept on disk and can be sought in", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "songsta-repair-"));
  const bytes = Buffer.from(Array.from({ length: 50_000 }, (_, i) => i & 255));
  let answer = () => new Response(bytes, { headers: { "Content-Type": "audio/flac" } });
  const api = await vmBundle('export * from "./electron/repaired"; export * from "./electron/stream-proxy";', {
    "electron/jellyfin.ts": "export const fetchStream=async()=>new Response(null,{status:404}); export const fetchRewritten=async(id)=>globalThis.__answer(id);",
    "electron/subsonic.ts": "export const fetchStream=async()=>new Response(null,{status:404}); export const fetchRewritten=async()=>null;",
    "electron/local-library.ts": "export const lookForSong=async()=>{};export const localStreamPath=()=>null;",
    "electron/transcode.ts": `export const servedPathFor=p=>p; export const cacheDir=()=>${JSON.stringify(dir)}; export const pruneCache=()=>{}; export const rewrite=async()=>false;`,
  }, { fetch, Response, URL, AbortController, AbortSignal, __answer: () => answer() });
  await api.startStreamProxy();
  t.after(() => { api.stopStreamProxy(); fs.rmSync(dir, { recursive: true, force: true }); });

  assert.equal(api.proxyUrlForRepaired("jf:a"), null);
  assert.equal(await api.repairTrack("jf:a"), true);
  const url = api.proxyUrlForRepaired("jf:a");
  const part = await fetch(url, { headers: { Range: "bytes=40000-" } });
  assert.equal(part.status, 206);
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), bytes.subarray(40_000));

  // A FLAC that leaves its length open gets the song's own: 200 s at 44.1 kHz.
  const flac = Buffer.concat([Buffer.from("fLaC"), Buffer.from([0x80, 0, 0, 34]), Buffer.alloc(10), Buffer.from([0x0a, 0xc4, 0x42, 0xf0, 0, 0, 0, 0]), Buffer.alloc(20_000)]);
  answer = () => new Response(flac, { headers: { "Content-Type": "audio/flac" } });
  assert.equal(await api.repairTrack("jf:c", 200), true);
  const head = Buffer.from(await (await fetch(api.proxyUrlForRepaired("jf:c"))).arrayBuffer());
  assert.deepEqual([head[21], head.readUInt32BE(22)], [0xf0, 200 * 44_100]);
  assert.deepEqual(head.subarray(0, 21), flac.subarray(0, 21));
  assert.deepEqual(head.subarray(26), flac.subarray(26));

  // A refusal, or an answer that isn't a song, is no copy and leaves nothing behind.
  answer = () => new Response("no", { status: 500 });
  assert.equal(await api.repairTrack("jf:b"), false);
  answer = () => new Response("{}", { headers: { "Content-Type": "application/json" } });
  assert.equal(await api.repairTrack("jf:b"), false);
  assert.equal(await api.repairTrack("local:x"), false);
  assert.equal(api.proxyUrlForRepaired("jf:b"), null);
  assert.equal(fs.readdirSync(dir).length, 2);
});
