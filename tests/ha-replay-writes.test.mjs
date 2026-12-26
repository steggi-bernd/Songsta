/**
 * A room's listening goes into the shared replay when something changes there, else once a minute: its speaker says
 * every few seconds that it still plays, and each write had every device at home fetch the replay anew.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { haHarness, home, until, ENTITY as KITCHEN, BED } from "./qa-ha-harness.mjs";

const song = (name) => ({ id: `jf:${Buffer.from(name.padEnd(16, ".")).toString("hex")}`, title: name, artist: "A", album: "B", duration: 180 });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

test("playing on, a room doesn't write each time its speaker says so; pausing and the next song do, with all of it", async (t) => {
  const h = await haHarness(t);
  await h.pair();
  await h.command({ action: "playList", tracks: [song("one"), song("two")], start: 0 });
  const replay = async () => (await h.request("GET", "/v1/docs/replay")).body;
  const heard = (body, title) => (body.doc?.devices?.ha?.buckets ?? []).flatMap((b) => Object.values(b.tracks)).filter((r) => r.title === title).reduce((sum, r) => sum + r.ms, 0);
  await h.report("playing", 1);
  const start = Date.now();
  const rev = (await replay()).rev ?? 0;
  for (let i = 0; i < 6; i++) {
    await wait(25);
    await h.report("playing", 1 + i);
  }
  assert.equal((await replay()).rev ?? 0, rev, "nothing written while it just plays on");
  await h.command({ action: "pause" });
  const paused = await replay();
  assert.ok((paused.rev ?? 0) > rev);
  const played = heard(paused, "one");
  assert.ok(played >= 130 && played <= Date.now() - start + 50, `${played} ms of the first song`);
  await h.report("paused", 7);
  await h.command({ action: "play" });
  await h.report("playing", 7);
  await wait(40);
  await h.report("playing", 7);
  await wait(40);
  await h.command({ action: "next" });
  const next = await replay();
  assert.ok(heard(next, "one") >= played + 70, "what was heard before the next song belongs to the first");
  assert.equal(heard(next, "two"), 0);
});

test("music that goes elsewhere: what the room heard until then is said, not kept for its next song", async (t) => {
  const { h, room, report, took, doc } = await home(t, { clock: true });
  const heard = async (title) => ((await doc("replay"))?.devices?.ha?.buckets ?? []).flatMap((b) => Object.values(b.tracks)).filter((r) => r.title === title).reduce((sum, r) => sum + r.ms, 0);
  await room(KITCHEN, { action: "playList", tracks: [song("one")] });
  await took();
  await report(KITCHEN, "playing", 0);
  h.advance(45_000);
  await report(KITCHEN, "playing", 45);
  h.advance(5000);
  // Another list, in another room: one stream.
  await room(BED, { action: "playList", tracks: [song("two")] });
  await until(async () => (await heard("one")) === 50_000, "fifty seconds of the first song");
  // The same where a speaker that only played along gets a list of its own.
  await took();
  await report(BED, "playing", 0);
  await room(KITCHEN, { action: "join" });
  await took();
  await report(KITCHEN, "playing", 0);
  h.advance(40_000);
  await room(KITCHEN, { action: "playList", tracks: [song("three")] });
  assert.equal(await heard("two"), 40_000);
});
