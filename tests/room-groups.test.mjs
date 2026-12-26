/** Home Assistant's rooms along with a computer or a phone, and several of them chosen at once in an app's Devices. */
import assert from "node:assert/strict";
import test from "node:test";
import { ENTITY, ROOM, haHarness, track } from "./qa-ha-harness.mjs";

const BED = "media_player.qa_bedroom";
const PC = "pc-qa-1";
const list = [track(1, { duration: 200 }), track(2, { duration: 200 }), track(3, { duration: 200 })];

async function twoRooms(t, { hold = false, ...options } = {}) {
  const h = await haHarness(t, options);
  // The server's song list, read when Home Assistant says hello: here it takes its time.
  const held = hold ? h.holdCatalog() : null;
  await h.pair();
  const speaker = (entity, name, area) => ({ entity, name, area, state: "idle", volume: 0.2 });
  await h.integration("POST", "/v1/ha/link/hello", { base: "http://192.168.1.50:8196", players: [speaker(ENTITY, "QA speaker", "Kitchen"), speaker(BED, "Bed speaker", "Bedroom")] });
  assert.equal((await h.request("PUT", `/v1/ha/players/${BED}`, { on: true, startVolume: 0.2, maxVolume: 0.5 })).status, 200);
  let song = null;
  /** The computer says where it stands, as src/lib/syncEngine.ts sendPresence does. */
  const says = async (more = {}) => {
    if ("track" in more) song = more.track;
    const doc = { name: "QA computer", kind: "computer", playing: true, positionMs: 0, durationMs: 200_000, track: song, queueId: "q1", ...more };
    assert.equal((await h.request("PUT", `/v1/devices/${PC}`, { doc })).status, 200);
  };
  const devices = async () => Object.fromEntries((await h.request("GET", "/v1/devices")).body.devices.map((d) => [d.id, d.doc]));
  /** A word from an app for a room, and what came of it. */
  const tell = async (entity, command) => {
    const posted = await h.request("POST", `/v1/devices/ha.${entity}/commands`, { command });
    assert.equal(posted.status, 200);
    return until(async () => {
      const r = await h.request("GET", `/v1/devices/ha.${entity}/commands/${posted.body.id}`);
      return r.body.state === "done" ? r.body.result : undefined;
    });
  };
  const report = (entity, state, position, extra = {}) =>
    h.integration("POST", "/v1/ha/link/states", { players: [{ entity, state, ...(position === undefined ? {} : { position }), ...extra }] });
  const now = async () => Object.fromEntries((await h.integration("GET", "/v1/ha/now")).body.rooms.map((r) => [r.entity, r]));
  let since = 0;
  const words = async () => {
    const said = (await h.words(since)).commands;
    if (said.length) since = said.at(-1).n;
    return said.filter((c) => c.type !== "volume").map((c) => [c.entity, c.type, ...(c.type === "play" ? [c.title, c.positionMs] : [])]);
  };
  /** The next words, once there are any (the rooms follow a device a moment after it spoke). */
  const nextWords = () =>
    until(async () => {
      const said = await words();
      return said.length ? said : undefined;
    });
  return { h, held, says, devices, tell, report, now, words, nextWords };
}

// (By the real clock: some tests set their own.)
async function until(look, ms = 3000) {
  for (const end = performance.now() + ms; ; ) {
    const got = await look();
    if (got !== undefined && got !== false) return got;
    if (performance.now() > end) throw new Error("It didn't come to that");
    await new Promise((r) => setTimeout(r, 15));
  }
}
const quiet = () => new Promise((r) => setTimeout(r, 120));

test("the service says that rooms can play along with a device", async (t) => {
  const { h } = await twoRooms(t);
  assert.ok((await h.request("GET", "/health")).body.features.includes("room-groups"));
});

test("a room plays along with a computer: its songs from where it is, paused, sought and skipped with it", async (t) => {
  const { says, devices, tell, report, now, words, nextWords } = await twoRooms(t);
  await says({ track: list[0], positionMs: 60_000 });
  assert.equal(await tell(BED, { action: "join", to: PC }), "done");
  let [said] = await words();
  assert.deepEqual(said.slice(0, 3), [BED, "play", "QA song 1"]);
  // As far in as the computer is by the time a speaker starts: about a second and a half on.
  assert.ok(said[3] >= 61_400 && said[3] < 63_500, String(said[3]));

  let bed = (await devices())[`ha.${BED}`];
  assert.equal(bed.playing, true);
  assert.equal(bed.track.title, "QA song 1");
  assert.equal(bed.room.along, PC);
  // Nobody follows it as if it were the music, or stops it by starting something.
  assert.equal(bed.separate, true);
  assert.equal(bed.queueId, undefined);
  let rooms = await now();
  assert.equal(rooms[BED].follows, null);
  assert.equal(rooms[BED].followsDevice, "QA computer");
  await report(BED, "playing", 0);

  await says({ playing: false, positionMs: 60_300 });
  assert.deepEqual(await nextWords(), [[BED, "pause"]]);
  await report(BED, "paused", 10);
  await says({ playing: true, positionMs: 60_300 });
  assert.deepEqual(await nextWords(), [[BED, "resume"]]);
  await report(BED, "playing", 10);

  // Where it says no more than that it plays on, nothing is sent anew.
  await says({ positionMs: 60_400 });
  await quiet();
  assert.deepEqual(await words(), []);

  await says({ positionMs: 120_000 });
  [said] = await nextWords();
  assert.deepEqual(said.slice(0, 3), [BED, "play", "QA song 1"]);
  assert.ok(said[3] >= 120_000 && said[3] < 124_000, String(said[3]));

  await says({ track: list[1], positionMs: 0 });
  [said] = await nextWords();
  assert.deepEqual(said.slice(0, 3), [BED, "play", "QA song 2"]);
  assert.ok(said[3] < 4000, String(said[3]));

  assert.equal(await tell(BED, { action: "leave" }), "done");
  assert.deepEqual(await nextWords(), [[BED, "stop"]]);
  rooms = await now();
  assert.equal(rooms[BED].playing, false);
  assert.equal(rooms[BED].followsDevice, undefined);
  await says({ track: list[2], positionMs: 0 });
  await quiet();
  assert.deepEqual(await words(), []);
});

test("a song this server doesn't have: silent there, and along again with the next", async (t) => {
  const { says, devices, tell, words, nextWords } = await twoRooms(t);
  await says({ track: list[0], positionMs: 1000 });
  assert.equal(await tell(BED, { action: "join", to: PC }), "done");
  await words();
  await says({ track: { id: "local:only-here", title: "Demo tape", artist: "Me", duration: 90 }, positionMs: 0 });
  assert.deepEqual(await nextWords(), [[BED, "stop"]]);
  const bed = await until(async () => {
    const doc = (await devices())[`ha.${BED}`];
    return doc.room.missing ? doc : undefined;
  });
  assert.equal(bed.playing, false);
  assert.equal(bed.room.along, PC);
  // The computer's copy of a song the server has as well plays from the server.
  await says({ track: { ...track(2, { duration: 180 }), id: "local:copy" }, positionMs: 0 });
  const [said] = await nextWords();
  assert.deepEqual(said.slice(0, 3), [BED, "play", "QA song 2"]);
});

test("a word for the room is the computer's to do; the speaker stopped by hand leaves", async (t) => {
  const { h, says, tell, report, now, words } = await twoRooms(t);
  await says({ track: list[0], positionMs: 1000 });
  assert.equal(await tell(BED, { action: "join", to: PC }), "done");
  await report(BED, "playing", 0);
  await words();
  assert.equal(await tell(BED, { action: "next" }), "done");
  assert.equal((await h.integration("POST", "/v1/ha/commands", { room: BED, command: { action: "pause" } })).body.result, "done");
  const waiting = (await h.request("GET", `/v1/devices/${PC}/commands?keep=1`)).body.commands;
  assert.deepEqual(waiting.map((c) => c.action), ["next", "pause"]);
  assert.deepEqual(await words(), []);

  await report(BED, "paused", 3);
  assert.equal((await now())[BED].followsDevice, undefined);
  await says({ track: list[1], positionMs: 0 });
  await quiet();
  assert.deepEqual(await words(), []);
});

test("said to a speaker while a computer plays: along with it, unless the server hasn't got the song", async (t) => {
  const { h, says, now, words } = await twoRooms(t);
  const position = (song) => h.request("PUT", "/v1/docs/position", { doc: { device: { id: PC, name: "QA computer" }, at: Date.now(), playing: true, positionMs: 1000, track: song, queueId: "q1", place: 0 } });
  const join = async () => (await h.integration("POST", "/v1/ha/commands", { room: BED, command: { action: "join" } })).body.result;
  const own = { id: "local:only-here", title: "Demo tape", artist: "Me", duration: 90 };
  await says({ track: own });
  await position(own);
  assert.equal(await join(), "elsewhere");
  assert.equal((await now())[BED].followsDevice, undefined);
  await says({ track: list[0], positionMs: 1000 });
  await position(list[0]);
  assert.equal(await join(), "done");
  assert.equal((await words())[0][2], "QA song 1");
  // Another room, along with the one that already is: with the computer too.
  assert.equal((await h.integration("POST", "/v1/ha/commands", { room: ENTITY, command: { action: "join", to: BED } })).body.result, "done");
  assert.equal((await now())[ENTITY].followsDevice, "QA computer");
});

test("the music moves to a room that plays along: the others stay with it, the computer yields", async (t) => {
  const { h, says, tell, report, now, words } = await twoRooms(t);
  await says({ track: list[0], positionMs: 1000 });
  await h.request("PUT", "/v1/docs/queue", { doc: { id: "q1", tracks: list, from: 0, total: 3 } });
  await h.request("PUT", "/v1/docs/position", { doc: { device: { id: PC, name: "QA computer" }, at: Date.now(), playing: true, positionMs: 30_000, track: list[0], queueId: "q1", place: 0 } });
  assert.equal(await tell(BED, { action: "join", to: PC }), "done");
  assert.equal(await tell(ENTITY, { action: "join", to: PC }), "done");
  await report(BED, "playing", 0);
  await report(ENTITY, "playing", 0);
  await words();
  assert.equal(await tell(BED, { action: "takeOver", from: PC }), "done");
  let rooms = await now();
  assert.equal(rooms[BED].queueLength, 3);
  assert.deepEqual(rooms[BED].with, [ENTITY]);
  assert.equal(rooms[ENTITY].follows, BED);
  assert.deepEqual((await words()).map((w) => w.slice(0, 3)), [[BED, "play", "QA song 1"], [ENTITY, "play", "QA song 1"]]);
  const waiting = (await h.request("GET", `/v1/devices/${PC}/commands?keep=1`)).body.commands;
  assert.deepEqual(waiting.map((c) => [c.action, c.to]), [["yield", `ha.${BED}`]]);

  // And back: the computer takes it, both rooms along again.
  assert.equal(await tell(BED, { action: "yield", to: PC }), "done");
  await says({ track: list[0], positionMs: 40_000 });
  assert.equal(await tell(BED, { action: "join", to: PC }), "done");
  assert.equal(await tell(ENTITY, { action: "join", to: PC }), "done");
  await words();
  // "Only here", said in the bedroom: its music, and nobody else's.
  assert.equal(await tell(BED, { action: "alone" }), "done");
  rooms = await now();
  assert.equal(rooms[BED].playing, true);
  assert.deepEqual(rooms[BED].with, []);
  assert.equal(rooms[ENTITY].playing, false);
  assert.equal(rooms[ENTITY].followsDevice, undefined);
});

test("music started in another room, or a computer gone quiet, ends it", async (t) => {
  const { h, says, tell, report, now, words, nextWords } = await twoRooms(t, { clock: true });
  await says({ track: list[0], positionMs: 1000 });
  assert.equal(await tell(BED, { action: "join", to: PC }), "done");
  await report(BED, "playing", 0);
  await words();
  assert.equal(await tell(ENTITY, { action: "playList", tracks: list, start: 1 }), "done");
  const said = [...(await words()), ...(await until(async () => ((await now())[BED].playing ? undefined : []))), ...(await words())];
  assert.ok(said.some(([e, w]) => e === BED && w === "stop"), JSON.stringify(said));
  assert.equal((await now())[ENTITY].title, "QA song 2");

  assert.equal(await tell(ENTITY, { action: "yield", to: PC }), "done");
  await says({ track: list[0], positionMs: 5000 });
  assert.equal(await tell(BED, { action: "join", to: PC }), "done");
  await report(BED, "playing", 0);
  await words();
  h.advance(60_000);
  await report(BED, "playing", 60);
  assert.equal((await now())[BED].followsDevice, "QA computer");
  h.advance(60_000);
  await report(BED, "playing", 120);
  assert.equal((await now())[BED].followsDevice, undefined);
  assert.ok((await nextWords()).some(([e, w]) => e === BED && w === "stop"));
});

test("it's kept when the service starts anew, and goes on once the computer says something", async (t) => {
  const { h, says, tell, report, now, words, nextWords } = await twoRooms(t);
  await says({ track: list[0], positionMs: 1000 });
  assert.equal(await tell(BED, { action: "join", to: PC }), "done");
  await report(BED, "playing", 0);
  await words();
  await h.restart();
  await report(BED, "idle");
  assert.equal((await now())[BED].followsDevice, "QA computer");
  await says({ track: list[0], positionMs: 20_000 });
  const [said] = await nextWords();
  assert.deepEqual(said.slice(0, 3), [BED, "play", "QA song 1"]);
  assert.ok(said[3] >= 20_000 && said[3] < 23_500, String(said[3]));
});

test("how long a speaker takes to start is learnt, and its timing can be set by hand", async (t) => {
  const { h, says, devices, tell, report, words } = await twoRooms(t, { clock: true });
  await says({ track: list[0], positionMs: 50_000 });
  assert.equal(await tell(BED, { action: "join", to: PC }), "done");
  const { commands, seq } = await h.words(0);
  await h.integration("POST", "/v1/ha/link/results", { results: commands.map((c) => ({ n: c.n, state: "succeeded" })) });
  assert.ok(seq);
  await words();
  // Heard for the first time four seconds after the word, one second into what it was sent: it took three.
  h.advance(4000);
  await report(BED, "playing", 1);
  assert.equal(await tell(BED, { action: "leave" }), "done");
  await words();
  await says({ track: list[0], positionMs: 60_000 });
  assert.equal(await tell(BED, { action: "join", to: PC }), "done");
  let [said] = await words();
  assert.ok(Math.abs(said[3] - 63_000) < 400, String(said[3]));

  assert.equal(await tell(BED, { action: "timing", aheadMs: 400 }), "done");
  assert.equal((await devices())[`ha.${BED}`].room.aheadMs, 400);
  // Sent anew on its own, a moment after the last step.
  [said] = await until(async () => {
    const w = await words();
    return w.length ? w : undefined;
  });
  assert.ok(Math.abs(said[3] - 63_400) < 1200, String(said[3]));
});

test("what a speaker still says of the song before isn't taken for the new one", async (t) => {
  const { h, says, devices, tell, report, now, words, nextWords } = await twoRooms(t, { clock: true });
  await says({ track: list[0], positionMs: 0 });
  assert.equal(await tell(BED, { action: "join", to: PC }), "done");
  h.advance(2000);
  await report(BED, "playing", 0);
  h.advance(60_000);
  await report(BED, "playing", 60);
  await words();
  await says({ track: list[1], positionMs: 0 });
  assert.equal((await nextWords())[0][2], "QA song 2");
  // Half a second on it's still in the first one; then it's quiet for a moment, and then it plays the second.
  h.advance(500);
  await report(BED, "playing", 60.5);
  await report(BED, "idle");
  assert.equal((await now())[BED].followsDevice, "QA computer");
  h.advance(1000);
  await report(BED, "playing", 0);
  assert.deepEqual(await words(), []);

  // The same for the room whose music it is: the bar isn't moved by it.
  assert.equal(await tell(BED, { action: "playList", tracks: list, start: 0 }), "done");
  h.advance(2000);
  await report(BED, "playing", 0);
  h.advance(50_000);
  await report(BED, "playing", 50);
  assert.equal(await tell(BED, { action: "next" }), "done");
  h.advance(400);
  await report(BED, "playing", 50.4);
  await report(BED, "idle");
  const bed = (await devices())[`ha.${BED}`];
  assert.equal(bed.track.title, "QA song 2");
  assert.equal(bed.playing, true);
  assert.ok(bed.positionMs < 3000, String(bed.positionMs));
});

test("several rooms chosen at once: the others wait for the music on its way to the first", async (t) => {
  const { held, now, tell } = await twoRooms(t, { hold: true });
  const copies = [{ ...track(1, { duration: 180 }), id: "local:one" }, { ...track(2, { duration: 180 }), id: "local:two" }];
  const first = tell(ENTITY, { action: "playList", tracks: copies, start: 0 });
  await held.entered;
  const second = tell(BED, { action: "join", to: ROOM });
  await quiet();
  held.release();
  assert.equal(await first, "done");
  assert.equal(await second, "done");
  const rooms = await now();
  assert.deepEqual(rooms[ENTITY].with, [BED]);
  assert.equal(rooms[BED].title, "QA song 1");
});

test("speakers that were paused, and still say so while their new song is on its way, stay together", async (t) => {
  const { says, tell, report, now, words, nextWords } = await twoRooms(t);
  await says({ track: list[0], positionMs: 1000 });
  for (const room of [ENTITY, BED]) {
    assert.equal(await tell(room, { action: "join", to: PC }), "done");
    await report(room, "playing", 0);
  }
  await words();
  await says({ playing: false, positionMs: 5000 });
  assert.ok((await nextWords()).every((w) => w[1] === "pause"));
  await report(ENTITY, "paused", 5);
  await report(BED, "paused", 5);
  // Now the rooms by themselves, with other music: the volume is set first, and Home Assistant says how things stood.
  assert.equal(await tell(ENTITY, { action: "playList", tracks: [list[1], list[2]], start: 0 }), "done");
  await report(ENTITY, "paused", 5, { volume: 0.3 });
  await report(BED, "paused", 5);
  let rooms = await now();
  assert.deepEqual([rooms[ENTITY].playing, rooms[ENTITY].with, rooms[BED].follows], [true, [BED], ENTITY]);
  // Once it plays, a pause at the speaker counts as before: the other one goes on.
  await report(ENTITY, "playing", 0);
  await report(BED, "playing", 0);
  await report(ENTITY, "paused", 3);
  rooms = await now();
  assert.deepEqual([rooms[ENTITY].playing, rooms[BED].playing, rooms[BED].title], [false, true, "QA song 2"]);
});

test("the service started anew: a room that plays is said again with the integration's first word", async (t) => {
  const { h, devices, tell, report } = await twoRooms(t, { clock: true });
  assert.equal(await tell(BED, { action: "playList", tracks: list, start: 0 }), "done");
  await report(BED, "playing", 0);
  const age = async () => {
    const { now, devices: list } = (await h.request("GET", "/v1/devices")).body;
    return now - list.find((d) => d.id === `ha.${BED}`).updatedAt;
  };
  h.advance(35_000);
  await h.restart();
  assert.ok((await age()) >= 35_000);
  // Not a hello, nothing new about the speaker: just the next round of what it does.
  await report(BED, "playing", 35);
  await until(async () => (await age()) < 1000);
  assert.equal((await devices())[`ha.${BED}`].playing, true);
});
