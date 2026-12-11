import assert from "node:assert/strict";
import test from "node:test";
import { replayStatsHarness, song, pureReplay } from "./qa-replay-harness.mjs";
import { deferred, settle } from "./qa-analysis-harness.mjs";
const qa = await pureReplay();
const total = snapshot => qa.summarizeBuckets(snapshot.buckets, "all").totalMs;

test("Replay publication survives a crash before the scheduled history flush", async () => {
  const h = await replayStatsHarness();
  try {
    h.api.recordListening(song(), 12_345);
    assert.equal(total(await h.api.readReplay("service", "PC")), 12_345);
    const restarted = h.load();
    assert.equal(restarted.summary("all").totalMs, 12_345, "published time must already be durable locally");
    assert.equal(total(await restarted.readReplay("service", "PC")), 12_345, "restart cannot replace the shared snapshot with a lower total");
  } finally { h.close(); }
});

test("Replay refuses publication when its measured source history cannot be saved", async () => {
  const h = await replayStatsHarness();
  try {
    h.api.recordListening(song(), 1000); await h.api.readReplay("service", "PC");
    const before = JSON.stringify(h.data.get("replay-state"));
    h.api.recordListening(song(), 2345); h.failAsync("listening-history");
    await assert.rejects(h.api.readReplay("service", "PC"), /disk failure/);
    assert.equal(JSON.stringify(h.data.get("replay-state")), before, "failed source save cannot commit a newer publication");
    assert.equal(total(await h.api.readReplay("service", "PC")), 3345);
    assert.equal(h.load().summary("all").totalMs, 3345, "retry commits the full source once");
  } finally { h.close(); }
});

test("Replay source and publication describe the same capture while more listening arrives", async () => {
  const h = await replayStatsHarness(), gate = deferred();
  try {
    h.api.recordListening(song(), 1000); h.gateWrites(gate.promise, "listening-history");
    const publishing = h.api.readReplay("service", "PC"); await settle();
    h.api.recordListening(song(), 500); gate.resolve();
    const first = await publishing;
    assert.equal(total(first), 1000, "later ticks wait for the next snapshot");
    assert.equal(h.load().summary("all").totalMs, 1000, "the first published capture is durable");
    assert.equal(total(await h.api.readReplay("service", "PC")), 1500);
    assert.equal(h.load().summary("all").totalMs, 1500);
  } finally { gate.resolve(); h.close(); }
});

test("Replay privacy baseline and subsequent shared time survive a crash after publication", async () => {
  const h = await replayStatsHarness();
  try {
    h.api.recordListening(song(), 1000); await h.api.keepReplayHere("service");
    h.api.recordListening(song(), 2345);
    assert.equal(total(await h.api.readReplay("service", "PC")), 2345);
    const restarted = h.load();
    assert.equal(restarted.summary("all").totalMs, 3345);
    assert.equal(total(await restarted.readReplay("service", "PC")), 2345, "private time remains excluded after restart");
  } finally { h.close(); }
});

test("Replay does not publish an in-flight capture after a reset invalidates it", async () => {
  const h = await replayStatsHarness(), gate = deferred();
  try {
    h.api.recordListening(song(), 1000); h.gateWrites(gate.promise, "listening-history");
    const publishing = h.api.readReplay("service", "PC"); publishing.catch(() => {}); await settle();
    h.api.resetStats(); gate.resolve();
    await assert.rejects(publishing, /reset/);
    assert.equal(h.data.has("replay-state"), false);
  } finally { gate.resolve(); h.close(); }
});

test("Replay's source commit preserves all play credits and calendar totals across restart", async () => {
  const h = await replayStatsHarness();
  try {
    for (let i = 0; i < 12; i++) h.api.recordListening(song(`local:${i}`, { duration: 60 }), 30_000 + i);
    const before = h.api.summary("all"); await h.api.readReplay("service", "PC");
    const after = h.load().summary("all");
    assert.equal(after.totalMs, before.totalMs); assert.equal(after.plays, 12);
    assert.deepEqual(Array.from(after.hours), Array.from(before.hours));
    assert.equal(JSON.stringify(after.days), JSON.stringify(before.days));
  } finally { h.close(); }
});

test("keeping Replay private commits its local source even without publishing a snapshot", async () => {
  const h = await replayStatsHarness();
  try { h.api.recordListening(song(), 12_345); await h.api.keepReplayHere("service"); const restarted = h.load(); assert.equal(restarted.summary("all").totalMs, 12_345); assert.equal(total(await restarted.readReplay("service", "PC")), 0); } finally { h.close(); }
});

test("keeping Replay private does not commit its baseline if the source cannot be saved", async () => {
  const h = await replayStatsHarness();
  try { h.api.recordListening(song(), 12_345); h.failAsync("listening-history"); await assert.rejects(h.api.keepReplayHere("service"), /disk failure/); assert.equal(h.data.has("replay-state"), false); await h.api.keepReplayHere("service"); assert.equal(h.load().summary("all").totalMs, 12_345); } finally { h.close(); }
});

test("a delayed privacy commit excludes only the listening captured when the action began", async () => {
  const h = await replayStatsHarness(), gate = deferred();
  try { h.api.recordListening(song(), 1000); h.gateWrites(gate.promise, "listening-history"); const privateNow = h.api.keepReplayHere("service"); await settle(); h.api.recordListening(song(), 500); gate.resolve(); await privateNow; assert.equal(total(await h.api.readReplay("service", "PC")), 500); assert.equal(h.load().summary("all").totalMs, 1500); } finally { gate.resolve(); h.close(); }
});
