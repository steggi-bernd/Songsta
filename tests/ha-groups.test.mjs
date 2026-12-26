/** Speakers playing along with a room: "spiel hier auch", "überall", "hier nicht mehr", "nur noch hier". */
import assert from "node:assert/strict";
import test from "node:test";
import { ENTITY, haHarness, track } from "./qa-ha-harness.mjs";

const BED = "media_player.qa_bedroom";
const BATH = "media_player.qa_bath";
const list = [track(1, { duration: 200 }), track(2, { duration: 200 }), track(3, { duration: 200 })];

/** Three speakers in three areas, all of them Songsta's. */
async function three(t) {
  const h = await haHarness(t);
  await h.pair();
  const speaker = (entity, name, area) => ({ entity, name, area, state: "idle", volume: 0.2 });
  const hello = await h.integration("POST", "/v1/ha/link/hello", {
    base: "http://192.168.1.50:8196",
    players: [speaker(ENTITY, "QA speaker", "Kitchen"), speaker(BED, "Bed speaker", "Bedroom"), speaker(BATH, "Bath speaker", "Bath")],
  });
  assert.equal(hello.status, 200);
  for (const entity of [BED, BATH]) assert.equal((await h.request("PUT", `/v1/ha/players/${entity}`, { on: true, startVolume: 0.2, maxVolume: 0.5 })).status, 200);
  const room = async (entity, command) => {
    const r = await h.integration("POST", "/v1/ha/commands", { room: entity, command });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.result;
  };
  const report = (entity, state, position, extra = {}) =>
    h.integration("POST", "/v1/ha/link/states", { players: [{ entity, state, ...(position === undefined ? {} : { position }), ...extra }] });
  const now = async () => Object.fromEntries((await h.integration("GET", "/v1/ha/now")).body.rooms.map((r) => [r.entity, r]));
  let since = 0;
  /** The words to the speakers since the last look: [speaker, word, from (ms), title]. */
  const words = async () => {
    const said = (await h.words(since)).commands;
    if (said.length) since = said.at(-1).n;
    return said.filter((c) => c.type !== "volume").map((c) => [c.entity, c.type, ...(c.type === "play" ? [c.positionMs, c.title] : [])]);
  };
  const position = async () => (await h.doc("position")).doc;
  return { h, room, report, now, words, position };
}

/** The kitchen plays the list, the bedroom along with it. */
async function along(t) {
  const it = await three(t);
  assert.equal(await it.room(ENTITY, { action: "playList", tracks: list }), "done");
  await it.report(ENTITY, "playing", 0);
  await it.words();
  assert.equal(await it.room(BED, { action: "join" }), "done");
  return it;
}

test("a speaker plays along: the same song, skipped, paused and going on with the room", async (t) => {
  const { room, report, now, words, position } = await along(t);
  assert.deepEqual(await words(), [[BED, "play", 0, "QA song 1"]]);
  await report(BED, "playing", 0);
  let rooms = await now();
  assert.equal(rooms[BED].playing, true);
  assert.equal(rooms[BED].follows, ENTITY);
  assert.equal(rooms[BED].title, "QA song 1");
  assert.deepEqual(rooms[ENTITY].with, [BED]);
  assert.equal((await position()).device.name, "Kitchen · QA speaker + Bedroom");

  // Skipped where it only plays along: the room's word.
  assert.equal(await room(BED, { action: "next" }), "done");
  assert.deepEqual(await words(), [[ENTITY, "play", 0, "QA song 2"], [BED, "play", 0, "QA song 2"]]);
  await report(ENTITY, "playing", 0);
  await report(BED, "playing", 0);

  assert.equal(await room(ENTITY, { action: "pause" }), "done");
  assert.deepEqual(await words(), [[ENTITY, "pause"], [BED, "pause"]]);
  // (Paused by the room's word, not by hand: it stays along.)
  await report(ENTITY, "paused", 4);
  await report(BED, "paused", 4);
  rooms = await now();
  assert.equal(rooms[BED].follows, ENTITY);
  assert.equal(rooms[BED].playing, false);

  assert.equal(await room(BED, { action: "play" }), "done");
  assert.deepEqual(await words(), [[ENTITY, "resume"], [BED, "resume"]]);
  // Its own volume stays its own.
  assert.equal(await room(BED, { action: "volume", level: 0.4 }), "done");
  const volume = (await words()).length;
  assert.equal(volume, 0);
});

test("stopped there by hand, a speaker no longer plays along; the room's own speaker stopped, the others go on", async (t) => {
  const { room, report, now, words, position } = await along(t);
  assert.equal(await room(BATH, { action: "join" }), "done");
  await report(BED, "playing", 0);
  await report(BATH, "playing", 0);
  await words();

  await report(BATH, "idle");
  let rooms = await now();
  assert.equal(rooms[BATH].follows, null);
  assert.equal(rooms[BATH].playing, false);
  assert.deepEqual(rooms[ENTITY].with, [BED]);

  // The kitchen's speaker stopped by hand: the bedroom leads now, with the song it plays, and nobody's told anything.
  await report(ENTITY, "idle");
  rooms = await now();
  assert.equal(rooms[ENTITY].playing, false);
  assert.equal(rooms[BED].playing, true);
  assert.equal(rooms[BED].follows, null);
  assert.equal(rooms[BED].title, "QA song 1");
  assert.deepEqual(await words(), []);
  assert.equal((await position()).device.id, `ha.${BED}`);

  // Paused by hand where it plays along: no longer along, the others go on.
  assert.equal(await room(ENTITY, { action: "join" }), "done");
  assert.deepEqual((await words()).map((w) => w.slice(0, 2)), [[ENTITY, "play"]]);
  await report(ENTITY, "playing", 1);
  await report(ENTITY, "paused", 2);
  rooms = await now();
  assert.equal(rooms[ENTITY].follows, null);
  assert.equal(rooms[BED].playing, true);
});

test("only here, and not here any more", async (t) => {
  const { room, report, now, words, position } = await along(t);
  assert.equal(await room(BATH, { action: "join" }), "done");
  await report(BED, "playing", 0);
  await report(BATH, "playing", 0);
  await words();

  // "Nur noch im Bad": the bath leads, alone, with the song it plays.
  assert.equal(await room(BATH, { action: "alone" }), "done");
  assert.deepEqual((await words()).sort(), [[BED, "stop"], [ENTITY, "stop"]]);
  let rooms = await now();
  assert.equal(rooms[BATH].playing, true);
  assert.deepEqual(rooms[BATH].with, []);
  assert.equal(rooms[ENTITY].playing, false);
  assert.equal(rooms[BED].follows, null);
  assert.equal((await position()).device.id, `ha.${BATH}`);

  // Along with whatever plays: the bath now.
  assert.equal(await room(BED, { action: "join" }), "done");
  assert.equal((await now())[BED].follows, BATH);
  await report(BED, "playing", 0);
  await words();

  // "Hier nicht mehr" where the music leads: the bedroom leads on.
  assert.equal(await room(BATH, { action: "leave" }), "done");
  assert.deepEqual(await words(), [[BATH, "stop"]]);
  rooms = await now();
  assert.equal(rooms[BED].playing, true);
  assert.equal(rooms[BED].follows, null);
  assert.equal(rooms[BATH].playing, false);

  // Alone, "hier nicht mehr" is a pause.
  assert.equal(await room(BED, { action: "leave" }), "done");
  assert.deepEqual(await words(), [[BED, "pause"]]);
});

test("nothing to play along with: nothing anywhere, or a computer playing", async (t) => {
  const { h, room } = await three(t);
  assert.equal(await room(BED, { action: "join" }), "nothing");
  const doc = { device: { id: "computer-qa", name: "QA computer" }, at: Date.now(), playing: true, positionMs: 1000, track: track(1), queueId: "q-qa", place: 0 };
  assert.equal((await h.request("PUT", "/v1/docs/position", { rev: 0, doc })).status, 200);
  assert.equal(await room(BED, { action: "join" }), "elsewhere");
});

test("something new where the music plays along: all of them play it; alone, only there", async (t) => {
  const { h, report, now, words } = await along(t);
  await report(BED, "playing", 0);
  await words();
  const play = async (entity, what, more = {}) => {
    const r = await h.integration("POST", "/v1/ha/play", { room: entity, what, ...more });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  };
  await play(BED, "QA song 2");
  let rooms = await now();
  assert.equal(rooms[BED].follows, null);
  assert.deepEqual(rooms[BED].with, [ENTITY]);
  assert.equal(rooms[ENTITY].follows, BED);
  assert.deepEqual((await words()).map((w) => w.slice(0, 2)), [[BED, "play"], [ENTITY, "play"]]);

  await play(ENTITY, "QA song 3", { alone: true });
  rooms = await now();
  assert.equal(rooms[ENTITY].follows, null);
  assert.deepEqual(rooms[ENTITY].with, []);
  assert.equal(rooms[BED].follows, null);
  assert.equal(rooms[BED].playing, false);
  const said = await words();
  assert.ok(said.some(([e, w]) => e === BED && w === "stop"), JSON.stringify(said));
});

test("an app that starts its own music ends the playing along; a restart keeps it", async (t) => {
  const { h, room, report, now, words } = await along(t);
  await report(BED, "playing", 0);
  await words();
  await h.restart();
  // The speakers lost their stream with the service: the bedroom waits for the kitchen's song to come again.
  await report(BED, "idle");
  assert.equal((await now())[BED].follows, ENTITY);
  await report(ENTITY, "idle");
  const again = (await words()).map((w) => w.slice(0, 2));
  assert.deepEqual(again, [[ENTITY, "play"], [BED, "play"]]);
  await report(ENTITY, "playing", 0);
  await report(BED, "playing", 0);

  // A computer starts its own music: it asks the rooms to yield (src/lib/homeSync.ts claimStream).
  assert.equal(await h.command({ action: "yield" }), "done");
  assert.deepEqual((await words()).sort(), [[BED, "stop"], [ENTITY, "stop"]]);
  const rooms = await now();
  assert.equal(rooms[BED].follows, null);
  assert.equal(rooms[BED].playing, false);
  assert.equal(rooms[ENTITY].playing, false);
  void room;
});
