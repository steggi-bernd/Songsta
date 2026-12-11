import assert from "node:assert/strict";
import test from "node:test";
import { phoneReplayHarness } from "./qa-phone-replay-harness.mjs";

const song = (id = "local:a") => ({ id, title: id, artist: "Band", album: "Album", duration: 60, thumb: "" });
test("phone Replay: native clock counts short listens, pause/resume and one play at the threshold", async () => {
  const h = await phoneReplayHarness();
  try {
    h.start(song()); for (let pos = 500; pos <= 5000; pos += 500) h.say(pos);
    assert.equal(h.totals().ms, 5000); assert.equal(h.totals().plays, 0);
    h.say(5250, { isPlaying: false, playWhenReady: false }); h.say(5250, { isPlaying: false, playWhenReady: false });
    assert.equal(h.totals().ms, 5250);
    h.say(5250); for (let pos = 5750; pos <= 30_250; pos += 500) h.say(pos);
    assert.equal(h.totals().ms, 30_250); assert.equal(h.totals().plays, 1);
    for (let pos = 30_750; pos <= 40_250; pos += 500) h.say(pos);
    assert.equal(h.totals().plays, 1);
  } finally { h.close(); }
});

test("phone Replay: source time is converted to actual heard time at four playback speeds", async () => {
  for (const speed of [0.5, 1, 1.5, 2]) {
    const h = await phoneReplayHarness({ speed });
    try { h.start(song()); for (let tick = 1; tick <= 20; tick++) h.say(tick * 500 * speed); assert.equal(h.totals().ms, 10_000, `speed ${speed}`); }
    finally { h.close(); }
  }
});

test("phone Replay: forward and backward seeks and buffering earn no artificial time", async () => {
  const h = await phoneReplayHarness();
  try {
    h.start(song()); h.say(500); h.say(1000);
    h.player().seek(50_000); h.say(50_000); h.say(50_500);
    assert.equal(h.totals().ms, 1500);
    h.player().seek(10_000); h.say(10_000); h.say(10_500);
    h.say(10_500, { isBuffering: true }); h.say(10_500, { isBuffering: true }); h.say(10_500); h.say(11_000);
    assert.equal(h.totals().ms, 2500); assert.equal(h.totals().plays, 0);
  } finally { h.close(); }
});

test("phone Replay: changing a queue's song at the same index resets play-credit time even at a nonzero start", async () => {
  const h = await phoneReplayHarness();
  try {
    h.start(song()); for (let pos = 500; pos <= 29_000; pos += 500) h.say(pos);
    h.usePlayer.setState({ queue: [song("local:b")], index: 0 }); h.say(40_000); h.say(40_500); h.say(41_000);
    const b = h.totals().buckets.flatMap((b) => Object.entries(b.tracks)).find(([id]) => id === "local:b")[1];
    assert.equal(b.ms, 1000); assert.equal(b.plays, 0, "the former song's 29 seconds do not credit this song");
  } finally { h.close(); }
});

test("phone Replay: private listening cannot satisfy the later recorded play-credit threshold", async () => {
  const h = await phoneReplayHarness({ recordListening: false });
  try {
    h.start(song()); for (let pos = 500; pos <= 35_000; pos += 500) h.say(pos);
    assert.equal(h.totals().ms, 0); assert.equal(h.totals().plays, 0);
    h.setConfig({ recordListening: true });
    for (let pos = 35_500; pos <= 60_000; pos += 500) h.say(pos);
    assert.equal(h.totals().ms, 25_000); assert.equal(h.totals().plays, 0);
    for (let pos = 60_500; pos <= 65_000; pos += 500) h.say(pos);
    assert.equal(h.totals().ms, 30_000); assert.equal(h.totals().plays, 1);
    assert.deepEqual(h.credits.map((call) => call[1]), ["server", "local"], "later local credit never sends the same server play twice");
  } finally { h.close(); }
});
