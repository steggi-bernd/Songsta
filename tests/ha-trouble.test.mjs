/** What goes wrong around a playing room: a full disk, a file that can't be read, songs gone or cut off at Jellyfin's end, a speaker away for a moment. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { home, haHarness, heldTimers, until, track, ENTITY as KITCHEN, BED, OWNER, KEY } from "./qa-ha-harness.mjs";

const songs = [1, 2, 3].map((n) => track(n, { duration: 200 }));
/** The service says on its console what it couldn't do: not of interest here. */
function quiet(t) {
  const real = console.error;
  const said = [];
  console.error = (...args) => said.push(args.join(" "));
  t.after(() => { console.error = real; });
  return said;
}
async function kitchenPlays(t, along = [], tracks = songs, options = {}) {
  const at = await home(t, { clock: true, ...options });
  assert.equal(await at.room(KITCHEN, { action: "playList", tracks }), "done");
  for (const entity of along) assert.equal(await at.room(entity, { action: "join" }), "done");
  await at.took();
  for (const entity of [KITCHEN, ...along]) await at.report(entity, "playing", 0);
  await at.words();
  return at;
}
const heard = (doc, title) => (doc?.devices?.ha?.buckets ?? []).flatMap((b) => Object.values(b.tracks)).filter((r) => r.title === title).reduce((sum, r) => sum + r.ms, 0);
/** The service writes to a file beside it first: with something in the way there, it can't. */
const inTheWay = (file) => {
  fs.mkdirSync(`${file}.tmp`);
  return () => fs.rmdirSync(`${file}.tmp`);
};

/* ------------------------------------------------------------------ the disk */

test("a history that can't be written keeps nobody from their music, and gets what it missed later", async (t) => {
  quiet(t);
  const { h, room, report, now, words, doc } = await kitchenPlays(t);
  const free = inTheWay(path.join(h.dir, "users", OWNER, "replay.json"));
  for (let sec = 50; sec < 200; sec += 50) {
    h.advance(50_000);
    assert.equal((await report(KITCHEN, "playing", sec)).status, 200);
  }
  h.advance(49_000);
  assert.equal((await report(KITCHEN, "idle")).status, 200);
  assert.deepEqual(await words(), ["kitchen play 2 0"], "on to the next song");
  assert.equal(await room(KITCHEN, { action: "pause" }), "done");
  assert.equal(await room(KITCHEN, { action: "play" }), "done");
  assert.equal(await room(KITCHEN, { action: "playList", tracks: [songs[2]] }), "done");
  assert.equal((await now())[KITCHEN].title, "QA song 3");
  await report(KITCHEN, "playing", 0);
  h.advance(30_000);
  await report(KITCHEN, "playing", 30);
  assert.equal(heard(await doc("replay"), "QA song 3"), 0);
  free();
  h.advance(65_000);
  await report(KITCHEN, "playing", 95);
  assert.equal(heard(await doc("replay"), "QA song 3"), 95_000, "all of it, with the half minute from before");
});

test("a state that can't be written keeps nobody from their music either", async (t) => {
  quiet(t);
  const { h, room, report, now, words, doc } = await kitchenPlays(t, [BED]);
  const free = inTheWay(path.join(h.dir, "ha.json"));
  h.advance(199_000);
  assert.equal((await report(KITCHEN, "idle")).status, 200);
  assert.deepEqual(await words(), ["kitchen play 2 0", "bedroom play 2 0"]);
  assert.equal(await room(KITCHEN, { action: "next" }), "done");
  assert.equal(await room(KITCHEN, { action: "pause" }), "done");
  assert.deepEqual(await words(), ["kitchen play 3 0", "bedroom play 3 0", "kitchen pause", "bedroom pause"]);
  assert.equal((await now())[KITCHEN].title, "QA song 3");
  // The apps' documents are other files: they say what plays.
  assert.equal((await doc("position")).track.title, "QA song 3");
  // Home Assistant's hello counts as well: its speakers are there.
  assert.equal((await h.integration("POST", "/v1/ha/link/hello", { base: "http://192.168.1.50:8196", players: [{ entity: KITCHEN, name: "QA speaker", state: "idle" }, { entity: BED, name: "Bed speaker", state: "idle" }] })).status, 200);
  free();
});

test("a state that can't be read just now doesn't cost the link", async (t) => {
  quiet(t);
  const { h, room, now } = await kitchenPlays(t);
  const file = path.join(h.dir, "ha.json");
  await h.restart(() => {
    fs.renameSync(file, `${file}.away`);
    fs.mkdirSync(file);
  });
  assert.equal((await h.integration("GET", "/v1/ha/now")).status, 503, "not \"wrong key\": Home Assistant would ask to be linked anew");
  fs.rmdirSync(file);
  fs.renameSync(`${file}.away`, file);
  assert.equal((await now())[KITCHEN].title, "QA song 1");
  assert.equal(await room(KITCHEN, { action: "volume", level: 0.5 }), "done");
});

test("a damaged state is kept aside before a new one is written over it", async (t) => {
  quiet(t);
  const { h } = await kitchenPlays(t);
  const file = path.join(h.dir, "ha.json");
  await h.restart(() => fs.writeFileSync(file, fs.readFileSync(file, "utf8").slice(0, 200)));
  assert.equal((await h.request("GET", "/v1/ha")).body.linked, false);
  await h.pair();
  const kept = fs.readdirSync(h.dir).filter((name) => name.startsWith("ha.json.unreadable-"));
  assert.equal(kept.length, 1);
  assert.equal(fs.readFileSync(path.join(h.dir, kept[0]), "utf8").length, 200);
  assert.equal((await h.request("GET", "/v1/ha")).body.linked, true);
});

test("a replay that can't be read isn't written over by what a room plays", async (t) => {
  quiet(t);
  const { h, report, words } = await kitchenPlays(t);
  h.advance(65_000);
  await report(KITCHEN, "playing", 65);
  const file = path.join(h.dir, "users", OWNER, "replay.json");
  const damaged = `${fs.readFileSync(file, "utf8").slice(0, -3)}`;
  await h.restart(() => fs.writeFileSync(file, damaged));
  assert.equal((await h.request("GET", "/v1/docs/replay")).status, 423);
  await h.integration("POST", "/v1/ha/link/hello", { base: "http://192.168.1.50:8196", players: [{ entity: KITCHEN, name: "QA speaker", state: "playing" }] });
  for (let sec = 100; sec < 199; sec += 33) {
    await report(KITCHEN, "playing", sec);
    h.advance(33_000);
  }
  await report(KITCHEN, "idle");
  assert.equal((await words()).at(-1), "kitchen play 2 0", "the music goes on");
  assert.equal(fs.readFileSync(file, "utf8"), damaged, "still there to be mended");
  assert.equal((await h.request("GET", "/v1/docs/replay")).status, 423);
  // Nor by a device whose plays are taken out.
  assert.equal((await h.request("DELETE", "/v1/listens?device=ha")).status, 423);
  assert.equal(fs.readFileSync(file, "utf8"), damaged);
});

/* ------------------------------------------------------------------ songs */

test("a song the server doesn't have any more is passed over, a few in a row at most", async (t) => {
  quiet(t);
  const { h, room, report, now, words, took } = await home(t, { clock: true });
  const gone = new Set([songs[0].id.slice(3)]);
  h.audio((req, res, url) => {
    const there = !gone.has(url.pathname.split("/")[2]);
    res.writeHead(there ? 200 : 404, { "Content-Type": there ? "audio/flac" : "text/plain", "Content-Length": 4 });
    res.end("AUDI");
  });
  const fetched = async () => {
    const word = (await h.words()).commands.findLast((c) => c.type === "play" && c.entity === KITCHEN);
    return (await h.fetchSong(word)).status;
  };
  await room(KITCHEN, { action: "playList", tracks: songs });
  await took();
  assert.equal(await fetched(), 404);
  await until(async () => (await now())[KITCHEN].title === "QA song 2", "the next song");
  assert.equal(await fetched(), 200);
  await report(KITCHEN, "playing", 0);
  assert.equal((await now())[KITCHEN].playing, true);
  // The drive with the music is away: the room doesn't run through the whole list.
  for (const song of songs) gone.add(song.id.slice(3));
  await room(KITCHEN, { action: "playList", tracks: Array.from({ length: 40 }, (_, n) => songs[n % 3]) });
  await words();
  let passed = 0;
  for (; passed < 20; passed++) {
    const index = (await now())[KITCHEN].queueIndex;
    await fetched();
    const after = await until(async () => { const at = (await now())[KITCHEN]; return (at.queueIndex > index || !at.playing) && at; }, "the next one, or none");
    if (!after.playing) break;
  }
  assert.equal(passed, 5);
  assert.match((await now())[KITCHEN].error, /doesn't have/);
});

test("a song cut off at Jellyfin's end goes on from there, not again and again at the same place", async (t) => {
  quiet(t);
  const { h, report, now, words } = await kitchenPlays(t);
  const fetchCut = async () => {
    h.audio((req, res) => {
      res.writeHead(200, { "Content-Type": "audio/mpeg", "Content-Length": 1_000_000 });
      res.write(Buffer.alloc(1000));
      setTimeout(() => res.destroy(), 20);
    });
    const word = (await h.words()).commands.findLast((c) => c.type === "play" && c.entity === KITCHEN);
    await (await h.fetchSong(word)).arrayBuffer().then(() => assert.fail("it came whole"), () => undefined);
  };
  await fetchCut();
  h.advance(40_000);
  await report(KITCHEN, "playing", 40);
  h.advance(2000);
  await report(KITCHEN, "idle");
  assert.deepEqual(await words(), ["kitchen play 1 42"], "what it had is played, the rest is fetched anew");
  await report(KITCHEN, "playing", 0);
  await fetchCut();
  h.advance(1000);
  await report(KITCHEN, "idle");
  assert.equal((await now())[KITCHEN].playing, false, "hardly any further than before: it stops");
  assert.deepEqual(await words(), []);
});

test("stopped by hand, a room whose song came whole stays stopped", async (t) => {
  const { h, report, now, words } = await kitchenPlays(t);
  await (await h.fetchSong((await h.words()).commands.findLast((c) => c.type === "play"))).arrayBuffer();
  h.advance(40_000);
  await report(KITCHEN, "playing", 40);
  await report(KITCHEN, "idle");
  assert.equal((await now())[KITCHEN].playing, false);
  assert.deepEqual(await words(), []);
});

test("songs made from their middle don't share what Jellyfin made for another", async (t) => {
  const { h, room } = await kitchenPlays(t, [BED]);
  const sessions = [];
  for (const positionMs of [60_000, 90_000]) {
    await room(KITCHEN, { action: "seek", positionMs });
    const words = (await h.words()).commands.filter((c) => c.type === "play" && c.positionMs > 0).slice(-2);
    for (const word of words) await (await h.fetchSong(word)).arrayBuffer();
  }
  for (const call of h.calls.filter((c) => c.path.endsWith("/stream.mp3"))) sessions.push(new URLSearchParams(call.query).get("playSessionId"));
  assert.equal(sessions.length, 4);
  assert.equal(new Set(sessions).size, 4);
  assert.ok(sessions.every((id) => /^[a-f0-9]{32}$/.test(id)));
});

/* ------------------------------------------------------------------ the speakers */

test("a speaker that can't be reached for a moment doesn't lose its room or its place in a group", async (t) => {
  heldTimers(t);
  const { h, report, now, words } = await kitchenPlays(t, [BED]);
  h.advance(30_000);
  await report(KITCHEN, "playing", 30);
  for (const entity of [BED, KITCHEN]) await report(entity, "unavailable");
  h.advance(10_000);
  assert.equal((await now())[KITCHEN].playing, true);
  assert.deepEqual((await now())[KITCHEN].with, [BED]);
  for (const entity of [BED, KITCHEN]) await report(entity, "playing", 40);
  const rooms = await now();
  assert.deepEqual([rooms[KITCHEN].playing, rooms[BED].playing, rooms[BED].follows], [true, true, KITCHEN]);
  assert.deepEqual(await words(), []);
});

test("a song that ended while its speaker was away for a moment goes on with the next one", async (t) => {
  heldTimers(t);
  const { h, report, words } = await kitchenPlays(t);
  h.advance(190_000);
  await report(KITCHEN, "playing", 190);
  await report(KITCHEN, "unavailable");
  h.advance(12_000);
  await report(KITCHEN, "idle");
  assert.deepEqual(await words(), ["kitchen play 2 0"]);
});

test("a speaker gone for good ends its part; the others go on", async (t) => {
  const due = heldTimers(t);
  const { h, report, now } = await kitchenPlays(t, [BED]);
  h.advance(30_000);
  for (const entity of [KITCHEN, BED]) await report(entity, "playing", 30);
  await report(KITCHEN, "unavailable");
  h.advance(20_000);
  await due();
  const rooms = await until(async () => { const all = await now(); return !all[KITCHEN].playing && all; }, "the kitchen silent");
  assert.equal(rooms[BED].playing, true);
  assert.equal(rooms[BED].follows, null);
  assert.equal(rooms[BED].positionMs, 50_000);
});

for (const [how, ends] of Object.entries({
  "held there by hand": (at) => at.report(KITCHEN, "paused", 60, { foreign: false }),
  "told not to play along any more": (at) => at.room(KITCHEN, { action: "leave" }),
  "the other wanted alone": (at) => at.room(BED, { action: "alone" }),
}))
  test(`the first of two playing together falls silent (${how}): the other goes on to the next song`, async (t) => {
    heldTimers(t);
    const at = await kitchenPlays(t, [BED]);
    at.h.advance(60_000);
    // (The bedroom has nothing new to say of itself: many speakers only do when something changes.)
    await ends(at);
    at.h.advance(60_000);
    assert.equal((await at.now())[BED].positionMs, 120_000);
    await at.words();
    at.h.advance(80_000);
    await at.report(BED, "idle");
    assert.deepEqual(await at.words(), ["bedroom play 2 0"]);
  });

test("told to be silent while Home Assistant didn't see them, speakers that come back still playing are told again", async (t) => {
  const due = heldTimers(t);
  const at = await kitchenPlays(t, [BED]);
  const { h, room, report, now, words, took } = at;
  h.advance(30_000);
  for (const entity of [KITCHEN, BED]) await report(entity, "unavailable");
  await room(KITCHEN, { action: "pause" });
  assert.deepEqual(await words(), ["kitchen pause", "bedroom pause"]);
  // (Home Assistant passes over a speaker it doesn't see, and says nothing of it.)
  await took();
  h.advance(10_000);
  for (const entity of [KITCHEN, BED]) await report(entity, "playing", 40, { foreign: false });
  assert.deepEqual(await words(), ["kitchen pause", "bedroom pause"]);
  h.advance(1000);
  await report(KITCHEN, "playing", 41, { foreign: false });
  for (const entity of [KITCHEN, BED]) await report(entity, "paused", 41, { foreign: false });
  h.advance(5000);
  await due();
  assert.deepEqual([(await now())[KITCHEN].playing, (await now())[BED].playing, await words()], [false, false, []]);
  // Started there by hand after that, it plays.
  await report(KITCHEN, "playing", 41, { foreign: false });
  assert.equal((await now())[KITCHEN].playing, true);
});

test("the music taken to the computer while Home Assistant didn't see the speaker: that one is told again, the computer goes on", async (t) => {
  heldTimers(t);
  const at = await kitchenPlays(t);
  at.h.advance(30_000);
  await at.report(KITCHEN, "unavailable");
  await at.computerPlays(songs[1]);
  assert.equal(await at.h.command({ action: "yield" }), "done");
  assert.deepEqual(await at.words(), ["kitchen stop"]);
  await at.took();
  at.h.advance(10_000);
  await at.report(KITCHEN, "playing", 40, { foreign: false });
  assert.deepEqual(await at.words(), ["kitchen stop"]);
  // Once: what plays there then was started by somebody.
  await at.report(KITCHEN, "idle");
  assert.deepEqual([await at.words(), await at.computerTold()], [[], []]);
});

test("the song said while Home Assistant didn't see the speaker begins once it's back", async (t) => {
  heldTimers(t);
  const at = await kitchenPlays(t, [BED]);
  at.h.advance(30_000);
  for (const entity of [KITCHEN, BED]) await at.report(entity, "unavailable");
  await at.room(KITCHEN, { action: "next" });
  assert.deepEqual(await at.words(), ["kitchen play 2 0", "bedroom play 2 0"]);
  await at.took();
  at.h.advance(10_000);
  for (const entity of [KITCHEN, BED]) await at.report(entity, "idle");
  assert.deepEqual(await at.words(), ["kitchen play 2 0", "bedroom play 2 0"]);
  // Once: what comes of it then is the speaker's own affair.
  await at.report(BED, "idle");
  assert.deepEqual(await at.words(), []);
});

test("nor is it begun twice, or a speaker switched on that comes back switched off", async (t) => {
  heldTimers(t);
  const at = await kitchenPlays(t, [BED]);
  at.h.advance(30_000);
  for (const entity of [KITCHEN, BED]) await at.report(entity, "unavailable");
  await at.room(KITCHEN, { action: "next" });
  await at.words();
  at.h.advance(3000);
  // The word reached the one after all.
  await at.report(KITCHEN, "playing", 2, { foreign: false });
  await at.report(BED, "off");
  assert.deepEqual(await at.words(), []);
  assert.deepEqual([(await at.now())[KITCHEN].title, (await at.now())[KITCHEN].positionMs], ["QA song 2", 2000]);
});

test("a song that waited until Home Assistant was back is still on its way to every speaker of a group", async (t) => {
  heldTimers(t);
  const at = await kitchenPlays(t, [BED]);
  at.h.advance(30_000);
  await at.room(KITCHEN, { action: "next" });
  at.h.advance(40_000);
  // Its integration says first what the speakers do; its words it fetches a moment later.
  for (const entity of [BED, KITCHEN]) await at.report(entity, "idle");
  const rooms = await at.now();
  assert.deepEqual([rooms[KITCHEN].playing, rooms[BED].playing, rooms[BED].follows], [true, true, KITCHEN]);
  assert.deepEqual(await at.words(), ["kitchen play 2 0", "bedroom play 2 0"]);
});

test("a word to be silent that was never done is said again to a speaker that still plays", async (t) => {
  await t.test("it couldn't be reached just then", async (t) => {
    heldTimers(t);
    const at = await kitchenPlays(t);
    at.h.advance(30_000);
    await at.room(KITCHEN, { action: "pause" });
    assert.deepEqual(await at.words(), ["kitchen pause"]);
    await at.took("failed", "pause");
    await at.report(KITCHEN, "unavailable");
    at.h.advance(10_000);
    await at.report(KITCHEN, "playing", 40, { foreign: false });
    assert.deepEqual([await at.words(), (await at.now())[KITCHEN].playing], [["kitchen pause"], false]);
  });
  await t.test("Home Assistant was away until the word was too old", async (t) => {
    heldTimers(t);
    const at = await kitchenPlays(t);
    at.h.advance(30_000);
    assert.equal(await at.h.command({ action: "yield" }), "done");
    at.h.advance(61_000);
    assert.deepEqual(await at.words(), []);
    await at.report(KITCHEN, "playing", 91, { foreign: false });
    assert.deepEqual(await at.words(), ["kitchen stop"]);
    // Silent, and started again there by hand, it's believed.
    await at.took();
    await at.report(KITCHEN, "idle");
    await at.report(KITCHEN, "playing", 0, { foreign: false });
    assert.deepEqual(await at.words(), []);
  });
});

/** Home Assistant doesn't see that speaker for longer than a moment. */
async function gone(at, due, entity) {
  at.h.advance(30_000);
  await at.report(entity, "unavailable");
  at.h.advance(20_000);
  await due();
  await until(async () => !(await at.now())[entity].playing, "the room silent");
}

test("a computer started while the speaker was gone keeps the music when that one is back", async (t) => {
  const due = heldTimers(t);
  const at = await kitchenPlays(t);
  await gone(at, due, KITCHEN);
  await at.computerPlays(songs[1]);
  at.h.advance(10_000);
  await at.report(KITCHEN, "playing", 60, { foreign: false });
  assert.deepEqual([await at.computerTold(), await at.words()], [[], ["kitchen stop"]]);
  assert.equal((await at.now())[KITCHEN].playing, false);
});

test("one that dropped out of its group only because nobody saw it plays along again, unless the music is wanted elsewhere alone", async (t) => {
  for (const [away, stays] of [[BED, KITCHEN], [KITCHEN, BED]]) for (const alone of [false, true])
    await t.test(`${away.slice(16)}${alone ? ", the other one alone by now" : ""}`, async (t) => {
      const due = heldTimers(t);
      const at = await kitchenPlays(t, [BED]);
      await gone(at, due, away);
      if (alone) await at.room(stays, { action: "alone" });
      assert.deepEqual(await at.words(), []);
      at.h.advance(10_000);
      await at.report(away, "playing", 60, { foreign: false });
      const said = await at.words();
      const rooms = await at.now();
      const name = away.slice(16);
      if (alone) assert.deepEqual([said, rooms[away].follows, rooms[stays].playing], [[`${name} stop`], null, true]);
      else assert.deepEqual([said.length, said[0]?.startsWith(`${name} play 1 6`), rooms[away].follows, rooms[stays].playing], [1, true, stays, true]);
    });
});

test("music asked for while Home Assistant didn't see the speaker comes once it's back, in place of what it still plays", async (t) => {
  const due = heldTimers(t);
  const at = await kitchenPlays(t);
  await gone(at, due, KITCHEN);
  await at.room(KITCHEN, { action: "playList", tracks: [songs[2]] });
  assert.deepEqual(await at.words(), ["kitchen play 3 0"]);
  await at.took();
  at.h.advance(5000);
  await at.report(KITCHEN, "playing", 55, { foreign: false });
  assert.deepEqual(await at.words(), ["kitchen play 3 0"]);
  await at.report(KITCHEN, "playing", 0, { foreign: false });
  assert.deepEqual([(await at.now())[KITCHEN].title, (await at.now())[KITCHEN].positionMs, await at.words()], ["QA song 3", 0, []]);
});

test("a room busy with a slow server doesn't hold up the news of the others", async (t) => {
  const real = globalThis.setTimeout;
  globalThis.setTimeout = (run, ms, ...args) => real(run, ms === 5000 ? 50 : ms, ...args);
  t.after(() => { globalThis.setTimeout = real; });
  const { h, gate, room, now } = await kitchenPlays(t, [], songs, { catalogHeld: true });
  const waiting = room(BED, { action: "playList", tracks: [track(2, { id: "local:copy" })] });
  await new Promise((done) => real(done, 60));
  const began = performance.now();
  const said = await h.integration("POST", "/v1/ha/link/states", { players: [{ entity: BED, state: "idle" }, { entity: KITCHEN, state: "playing", position: 0, volume: 0.31 }] });
  assert.equal(said.status, 200);
  assert.ok(performance.now() - began < 2000);
  assert.equal((await now())[KITCHEN].volume, 0.31);
  gate.release();
  assert.equal(await waiting, "done");
});

/* ------------------------------------------------------------------ the service and its link */

test("told to stop in the middle of a song, the service knows where it was", async (t) => {
  const { h, room, report, words } = await kitchenPlays(t);
  await room(KITCHEN, { action: "volume", level: 0.6 });
  h.advance(50_000);
  await report(KITCHEN, "playing", 50);
  await h.restart(undefined, { told: true });
  h.advance(3000);
  await h.integration("POST", "/v1/ha/link/hello", { base: "http://192.168.1.50:8196", players: [{ entity: KITCHEN, name: "QA speaker", state: "idle" }, { entity: BED, name: "Bed speaker", state: "idle" }] });
  // The speaker's stream broke off with the service.
  await report(KITCHEN, "idle");
  const play = (await words()).at(-1);
  assert.equal(play, "kitchen play 1 50", "not from where it was written down last");
  const replay = (await h.doc("replay")).doc;
  assert.ok(heard(replay, "QA song 1") <= 50_000);
});

test("unlinked by one and linked by another, the speakers are given to Songsta anew", async (t) => {
  const h = await haHarness(t);
  await h.pair();
  const on = async (token) => (await h.request("GET", "/v1/ha", undefined, { token })).body.players.map((p) => p.on);
  assert.deepEqual(await on("owner"), [true]);
  // The same one links again: they stay.
  assert.equal((await h.request("DELETE", "/v1/ha/link")).status, 200);
  const link = async (token) => {
    const p = await h.request("POST", "/v1/ha/pair", { jellyfinKey: KEY }, { token });
    return (await h.request("POST", "/v1/ha/link", { code: p.body.code }, { token: null })).status;
  };
  assert.equal(await link("owner"), 200);
  assert.deepEqual(await on("owner"), [true]);
  assert.equal((await h.request("DELETE", "/v1/ha/link")).status, 200);
  await h.restart();
  assert.equal(await link("other"), 200);
  assert.deepEqual(await on("other"), [false]);
});
