/** A home as it is: Home Assistant and this service start anew, speakers are switched off, refuse a song or play a radio. */
import assert from "node:assert/strict";
import test from "node:test";
import { haHarness, ENTITY, ROOM, track } from "./qa-ha-harness.mjs";

const BASE = "http://192.168.1.50:8196";
const here = { entity: ENTITY, name: "QA speaker", state: "idle", volume: 0.2 };
const long = (n, extra) => track(n, { duration: 200, ...extra });

async function until(check, what, ms = 4000) {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    const value = await check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  assert.fail(`waited in vain for ${what}`);
}
const hello = (h, body) => h.integration("POST", "/v1/ha/link/hello", { base: BASE, ...body });
const room = async (h) => (await h.request("GET", "/v1/devices")).body.devices.find((d) => d.id === ROOM)?.doc;
const player = async (h) => (await h.request("GET", "/v1/ha")).body.players.find((p) => p.entity === ENTITY);
const plays = async (h) => (await h.words()).commands.filter((c) => c.type === "play");
const start = async (h, ...tracks) => assert.equal(await h.command({ action: "playList", tracks }), "done");

test("a speaker Home Assistant can't say anything of now keeps its room; one it doesn't have any more goes", async (t) => {
  const h = await haHarness(t);
  await h.pair();
  await start(h, long(1));
  await h.report("playing", 0);
  // Home Assistant starts: its speakers come one after the other.
  assert.equal((await hello(h, { starting: true, players: [] })).body.players.length, 1);
  assert.equal((await room(h)).playing, true);
  // It's there but switched off: a DLNA speaker can't do a thing then, so it isn't among the players.
  const off = await hello(h, { players: [], away: [ENTITY, "media_player.never_seen"] });
  assert.deepEqual(off.body.players.map((p) => [p.entity, p.on, p.state]), [[ENTITY, true, "unavailable"]]);
  assert.ok(!(await h.words()).commands.some((c) => c.type === "stop"));
  const back = await hello(h, { players: [here] });
  assert.equal(back.body.players[0].state, "idle");
  assert.equal(back.body.players[0].on, true);
  // Taken out of Home Assistant.
  assert.deepEqual((await hello(h, { players: [] })).body.players, []);
  assert.equal(await room(h), undefined);
});

test("a hello while a list is looked up doesn't turn the music away", async (t) => {
  const h = await haHarness(t);
  // Right after a start, the server's songs are still being read: a computer's copies wait for them.
  const gate = h.holdCatalog();
  await h.pair();
  await gate.entered;
  const posted = await h.request("POST", `/v1/devices/${ROOM}/commands`, { command: { action: "playList", tracks: [track(1, { id: "local:copy" })] } });
  await new Promise((resolve) => setTimeout(resolve, 60));
  await hello(h, { players: [here] });
  gate.release();
  const result = await until(async () => {
    const state = (await h.request("GET", `/v1/devices/${ROOM}/commands/${posted.body.id}`)).body;
    return state.state === "done" && state.result;
  }, "the list taken");
  assert.equal(result, "done");
  assert.equal((await plays(h))[0].title, "QA song 1");
});

test("a radio started on the speaker ends the room, and nobody tells the speaker to stop", async (t) => {
  const h = await haHarness(t, { clock: true });
  await h.pair();
  await start(h, long(1));
  await h.report("playing", 0);
  const { seq } = await h.words();
  const waiting = h.integration("GET", `/v1/ha/link/commands?wait=1&since=${seq}`);
  await new Promise((resolve) => setTimeout(resolve, 50));
  h.advance(30_000);
  await h.report("playing", 0, { foreign: true });
  assert.deepEqual((await waiting).body.commands, []);
  assert.equal((await room(h)).playing, false);
});

test("what the speaker said before it got the song doesn't end the room", async (t) => {
  const h = await haHarness(t, { clock: true });
  await h.pair();
  await start(h, long(1));
  const [word] = await plays(h);
  // The radio still on, said just before the speaker was given the song.
  await h.report("playing", 4000, { foreign: true });
  assert.equal((await room(h)).playing, true);
  assert.equal((await h.integration("POST", "/v1/ha/link/results", { results: [{ n: word.n, state: "succeeded" }] })).status, 200);
  await h.report("playing", 0, { foreign: false });
  assert.equal((await room(h)).playing, true);
  // It did get it: now a radio is a radio.
  await h.report("playing", 10, { foreign: true });
  assert.equal((await room(h)).playing, false);
});

test("a song the speaker refuses doesn't count as playing, and the reason is there", async (t) => {
  const h = await haHarness(t, { clock: true });
  await h.pair();
  await start(h, long(1), long(2));
  const [word] = await plays(h);
  await h.integration("POST", "/v1/ha/link/results", { results: [{ n: word.n, state: "failed", error: "Can't play that file" }] });
  await until(async () => (await room(h)).playing === false, "the room stopped");
  assert.equal((await player(h)).error, "Can't play that file");
  assert.equal((await plays(h)).length, 1, "it doesn't try the rest of the list by itself");
  // Started again, and it plays: the old trouble is over.
  assert.equal(await h.command({ action: "play" }), "done");
  await h.report("playing", 0);
  assert.equal((await player(h)).error, undefined);
  assert.equal((await room(h)).playing, true);
});

test("a speaker that takes the song and stays silent doesn't count as playing for ever", async (t) => {
  const real = globalThis.setTimeout;
  globalThis.setTimeout = (run, ms, ...args) => real(run, ms === 26_000 ? 40 : ms, ...args);
  t.after(() => { globalThis.setTimeout = real; });
  const h = await haHarness(t, { clock: true });
  await h.pair();
  await start(h, long(1));
  const [word] = await plays(h);
  await h.report("idle");
  h.advance(26_000);
  // Still being switched on: no verdict yet.
  await new Promise((resolve) => real(resolve, 120));
  assert.equal((await room(h)).playing, true);
  await h.integration("POST", "/v1/ha/link/results", { results: [{ n: word.n, state: "succeeded" }] });
  await until(async () => (await room(h)).playing === false, "the silent room stopped");
});

test("a speaker that begins is said at once, so nobody's clock runs ahead", async (t) => {
  const h = await haHarness(t, { clock: true });
  await h.pair();
  await start(h, long(1));
  await h.report("buffering", undefined, { volume: 0.2 });
  assert.equal((await room(h)).room.state, "buffering");
  h.advance(6000);
  await h.report("playing", undefined, { volume: 0.2 });
  const now = await room(h);
  assert.equal(now.room.state, "playing");
  assert.equal(now.positionMs, 0, "six seconds of silence aren't six seconds of music");
});

test("a song that ended while Home Assistant started anew goes on with the next one", async (t) => {
  const h = await haHarness(t, { clock: true });
  await h.pair();
  await start(h, long(1), long(2));
  await h.report("playing", 0);
  h.advance(60_000);
  await h.report("playing", 60);
  // Three minutes away; the song had two and a half left.
  h.advance(180_000);
  await hello(h, { players: [here] });
  await h.report("idle");
  const word = (await until(async () => (await plays(h)).filter((p) => p.title === "QA song 2"), "the next song"))[0];
  assert.equal(word.positionMs, 0);
  const heard = (await h.doc("replay")).doc.devices.ha.buckets.flatMap((b) => Object.values(b.tracks)).reduce((n, r) => n + r.ms, 0);
  assert.equal(heard, 60_000, "what nobody saw playing isn't counted");
});

test("music that ended long before Home Assistant came back doesn't start by itself", async (t) => {
  const h = await haHarness(t, { clock: true });
  await h.pair();
  await start(h, long(1), long(2));
  await h.report("playing", 0);
  h.advance(60_000);
  await h.report("playing", 60);
  const { seq } = await h.words();
  h.advance(60 * 60_000);
  await hello(h, { players: [here] });
  await h.report("idle");
  assert.deepEqual((await h.words(seq)).commands, []);
  assert.equal((await room(h)).playing, false);
});

test("after this service started anew, a speaker that empties its buffer gets the song again from there", async (t) => {
  const h = await haHarness(t, { clock: true });
  await h.pair();
  await start(h, long(1), long(2));
  await h.report("playing", 0);
  h.advance(90_000);
  await h.report("playing", 90, { volume: 0.21 });
  h.advance(30_000);
  await h.command({ action: "volume", level: 0.5 });
  // Told to stop, as Docker does it: where the song stands is written first.
  await h.restart(undefined, { told: true });
  // The integration is back first, the speaker still plays what it has.
  await hello(h, { players: [{ ...here, state: "playing" }] });
  await h.report("playing");
  h.advance(8000);
  await h.report("idle");
  const again = await until(async () => (await plays(h))[0], "the song again");
  assert.equal(again.title, "QA song 1");
  assert.ok(again.positionMs >= 120_000 && again.positionMs <= 130_000, `from ${again.positionMs} ms`);
  // And the next one is the next one.
  await h.report("playing", 0);
  h.advance(75_000);
  await h.report("idle");
  assert.ok(await until(async () => (await plays(h)).find((p) => p.title === "QA song 2"), "the next song"));
});

test("after a long outage the music doesn't start by itself", async (t) => {
  const h = await haHarness(t, { clock: true });
  await h.pair();
  await start(h, long(1), long(2));
  await h.report("playing", 0);
  h.advance(60_000);
  await h.report("playing", 60);
  // The power was gone for two hours, and everything starts anew at night.
  h.advance(2 * 60 * 60_000);
  await h.restart();
  await hello(h, { players: [here] });
  await h.report("idle");
  assert.deepEqual(await plays(h), []);
  const now = await room(h);
  assert.equal(now.playing, false);
  assert.equal(now.track.title, "QA song 1");
});

test("a speaker that isn't there after this service started anew isn't sent its song", async (t) => {
  const h = await haHarness(t, { clock: true });
  await h.pair();
  await start(h, long(1), long(2));
  await h.report("playing", 0);
  h.advance(60_000);
  await h.report("playing", 60);
  await h.restart();
  await hello(h, { away: [ENTITY], players: [] });
  await h.report("unavailable");
  assert.deepEqual(await plays(h), []);
  assert.equal((await room(h)).playing, false);
});
