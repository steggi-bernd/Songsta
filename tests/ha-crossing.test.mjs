/** Words and news on their way at the same moment: what a speaker says late, or not at all, and two words that cross. */
import assert from "node:assert/strict";
import test from "node:test";
import { home, heldTimers, until, track, ENTITY as KITCHEN, BED, BATH, PC, ROOM } from "./qa-ha-harness.mjs";

const songs = [1, 2, 3].map((n) => track(n, { duration: 200 }));
/** The kitchen plays, heard; the ones named play along. */
async function kitchenPlays(t, along = [], tracks = songs, options = {}) {
  const at = await home(t, { clock: true, ...options });
  assert.equal(await at.room(KITCHEN, { action: "playList", tracks }), "done");
  for (const entity of along) assert.equal(await at.room(entity, { action: "join" }), "done");
  await at.took();
  for (const entity of [KITCHEN, ...along]) await at.report(entity, "playing", 0);
  await at.words();
  return at;
}

test("a room paused stays paused, though its speaker said just before that it plays", async (t) => {
  const due = heldTimers(t);
  const { h, room, report, now, words } = await kitchenPlays(t, [BED]);
  h.advance(30_000);
  for (const entity of [KITCHEN, BED]) await report(entity, "playing", 30);
  await room(KITCHEN, { action: "pause" });
  // Some say every second where they are: this went out before the word got there.
  await report(KITCHEN, "playing", 31);
  assert.equal((await now())[KITCHEN].playing, false);
  assert.deepEqual(await words(), ["kitchen pause", "bedroom pause"], "nobody is told to play again");
  h.advance(1000);
  await report(KITCHEN, "paused", 31);
  await report(BED, "paused", 31);
  h.advance(5000);
  await due();
  assert.deepEqual([(await now())[KITCHEN].playing, (await now())[BED].playing], [false, false]);
  // Somebody starts it at the speaker itself, a moment later: that counts.
  await report(KITCHEN, "playing", 31, { foreign: false });
  assert.equal((await now())[KITCHEN].playing, true);
});

test("a speaker that didn't take the pause is believed after a few seconds", async (t) => {
  const due = heldTimers(t);
  const { h, room, report, now } = await kitchenPlays(t);
  h.advance(30_000);
  await room(KITCHEN, { action: "pause" });
  await report(KITCHEN, "playing", 30);
  assert.equal((await now())[KITCHEN].playing, false);
  h.advance(5000);
  await due();
  const after = (await now())[KITCHEN];
  assert.equal(after.playing, true);
  assert.equal(after.positionMs, 35_000, "where it must be by now");
});

test("skipped past the last song, the room stays silent", async (t) => {
  const { h, room, report, now, words } = await kitchenPlays(t, [], [songs[0]]);
  h.advance(30_000);
  await room(KITCHEN, { action: "next" });
  await report(KITCHEN, "playing", 30);
  assert.equal((await now())[KITCHEN].playing, false);
  assert.deepEqual(await words(), ["kitchen stop"]);
});

test("the end of a last song that is longer than it says starts nothing", async (t) => {
  const due = heldTimers(t, { from: 1000, to: 300_000 });
  const { h, report, now, words } = await kitchenPlays(t, [], [songs[0]]);
  for (let sec = 50; sec <= 200; sec += 50) {
    h.advance(50_000);
    await report(KITCHEN, "playing", sec);
  }
  h.advance(21_000);
  await due();
  assert.equal((await now())[KITCHEN].playing, false, "20 s past its end the list counts as over");
  for (let n = 0; n < 5; n++) {
    h.advance(1000);
    await report(KITCHEN, "playing", 221 + n);
    assert.equal((await now())[KITCHEN].playing, false);
  }
  await report(KITCHEN, "idle");
  assert.deepEqual(await words(), []);
  // Played again there by hand afterwards.
  h.advance(60_000);
  await report(KITCHEN, "playing", 0, { foreign: false });
  assert.equal((await now())[KITCHEN].playing, true);
});

test("after a pause of hours the song comes anew, from where it stood", async (t) => {
  const { h, room, report, now, words } = await kitchenPlays(t, [BED]);
  h.advance(60_000);
  await room(KITCHEN, { action: "pause" });
  for (const entity of [KITCHEN, BED]) await report(entity, "paused", 60);
  await words();
  h.advance(10 * 60_000);
  await h.report("paused", 60);
  await room(KITCHEN, { action: "play" });
  assert.deepEqual(await words(), ["kitchen resume", "bedroom resume"], "ten minutes: it still has its song");
  for (const entity of [KITCHEN, BED]) await report(entity, "playing", 60);
  await room(KITCHEN, { action: "pause" });
  for (const entity of [KITCHEN, BED]) await report(entity, "paused", 60);
  await words();
  // Its address has run out by then: a speaker told only to go on would stay silent.
  h.advance(3 * 60 * 60_000);
  for (const entity of [KITCHEN, BED]) await report(entity, "paused", 60);
  await room(KITCHEN, { action: "play" });
  assert.deepEqual((await words()).sort(), ["bedroom play 1 60", "kitchen play 1 60"]);
  const word = (await h.words()).commands.findLast((c) => c.type === "play" && c.entity === KITCHEN);
  assert.equal((await h.fetchSong(word)).status, 200);
  assert.equal((await now())[KITCHEN].playing, true);
});

test("a speaker that can't go on with the song it held gets it anew", async (t) => {
  const { h, room, report, took, words } = await kitchenPlays(t, [BED]);
  h.advance(60_000);
  await room(KITCHEN, { action: "pause" });
  for (const entity of [KITCHEN, BED]) await report(entity, "paused", 60);
  await took();
  await words();
  h.advance(120_000);
  await room(KITCHEN, { action: "play" });
  await took("failed", "resume");
  assert.deepEqual((await until(async () => { const said = await words(); return said.length > 1 && said; }, "both songs")).slice(-2).sort(), ["bedroom play 1 60", "kitchen play 1 60"]);
});

test("a speaker that says nothing after its word to go on gets its song anew", async (t) => {
  const due = heldTimers(t);
  const { h, room, report, words, now } = await kitchenPlays(t, [BED]);
  h.advance(60_000);
  await room(KITCHEN, { action: "pause" });
  for (const entity of [KITCHEN, BED]) await report(entity, "paused", 60);
  h.advance(120_000);
  await room(KITCHEN, { action: "play" });
  // Said before the word got there.
  await report(KITCHEN, "paused", 60);
  assert.equal((await now())[KITCHEN].playing, true);
  await words();
  await report(BED, "playing", 60);
  h.advance(10_000);
  await due();
  // (The song sent anew is sent to the one along as well, so they're in step.)
  assert.deepEqual((await words()).sort(), ["bedroom play 1 60", "kitchen play 1 60"]);
});

test("one that goes on by itself after somebody talked to it is with the others again", async (t) => {
  const { h, report, now, room, words } = await kitchenPlays(t, [BED]);
  h.advance(30_000);
  await report(KITCHEN, "playing", 30);
  await report(BED, "paused", 30, { talk: true });
  assert.equal((await now())[BED].playing, false);
  h.advance(1000);
  await report(BED, "playing", 31);
  assert.equal((await now())[BED].playing, true);
  assert.deepEqual(await words(), []);
  await room(KITCHEN, { action: "pause" });
  assert.deepEqual(await words(), ["kitchen pause", "bedroom pause"]);
  // Held longer than a moment, it's behind the others: it gets the song from where they are.
  for (const entity of [KITCHEN, BED]) await report(entity, "paused", 31);
  await room(KITCHEN, { action: "play" });
  for (const entity of [KITCHEN, BED]) await report(entity, "playing", 31);
  await report(BED, "paused", 31, { talk: true });
  h.advance(20_000);
  await report(KITCHEN, "playing", 51);
  await words();
  await report(BED, "playing", 31);
  assert.deepEqual(await words(), ["bedroom play 1 51"]);
});

test("one whose song had to wait for the end of a talk is in step with the others all the same", async (t) => {
  heldTimers(t);
  const { h, room, report, words, took } = await kitchenPlays(t);
  h.advance(30_000);
  await report(KITCHEN, "playing", 30);
  // "Spiel hier auch", said to the speaker itself: it gets the song once that's over.
  assert.equal(await room(BED, { action: "join" }), "done");
  assert.deepEqual(await words(), ["bedroom play 1 32"]);
  await report(BED, "buffering");
  h.advance(7000);
  await took();
  await report(BED, "playing", 0);
  assert.deepEqual(await words(), ["bedroom play 1 39"], "from where the others are by now");
  h.advance(1000);
  await took();
  await report(BED, "playing", 0);
  assert.deepEqual(await words(), []);
  // The talk isn't taken for how long this speaker takes: the next time it's a second.
  await room(BED, { action: "leave" });
  await words();
  await room(BED, { action: "join" });
  assert.deepEqual(await words(), ["bedroom play 1 39"]);
});

test("a speaker that plays and joins a paused room is silent with it, and plays with it", async (t) => {
  heldTimers(t);
  const { h, room, report, now, words, computerPlays } = await kitchenPlays(t);
  await room(KITCHEN, { action: "pause" });
  await report(KITCHEN, "paused", 0);
  await room(BED, { action: "playList", tracks: [songs[2]] });
  await report(BED, "playing", 0);
  await words();
  h.advance(30_000);
  assert.equal(await room(BED, { action: "join", to: KITCHEN }), "done");
  assert.deepEqual(await words(), ["bedroom stop"]);
  await report(BED, "idle");
  // The same for one that played along elsewhere.
  await room(BATH, { action: "playList", tracks: [songs[1]] });
  await room(BED, { action: "join", to: BATH });
  for (const entity of [BATH, BED]) await report(entity, "playing", 0);
  await words();
  assert.equal(await room(BED, { action: "join", to: KITCHEN }), "done");
  assert.deepEqual(await words(), ["bedroom stop"]);
  await room(KITCHEN, { action: "play" });
  const rooms = await now();
  assert.deepEqual([rooms[KITCHEN].playing, rooms[BED].playing, rooms[BED].follows, rooms[BATH].playing], [true, true, KITCHEN, false]);
  // And along with a computer that's paused.
  for (const entity of [KITCHEN, BED]) await report(entity, "playing", 0);
  await computerPlays(songs[0], false);
  await words();
  assert.equal(await room(BED, { action: "join", to: PC }), "done");
  assert.deepEqual(await words(), ["bedroom stop"]);
});

test("started again at any speaker of a paused group, they all go on; one that's only late with its news starts nothing", async (t) => {
  heldTimers(t);
  const { h, room, report, now, words } = await kitchenPlays(t, [BED]);
  h.advance(30_000);
  await room(KITCHEN, { action: "pause" });
  assert.deepEqual(await words(), ["kitchen pause", "bedroom pause"]);
  // This went out before the word got there.
  await report(BED, "playing", 30, { foreign: false });
  for (const entity of [KITCHEN, BED]) await report(entity, "paused", 30, { foreign: false });
  assert.deepEqual([(await now())[KITCHEN].playing, await words()], [false, []]);
  h.advance(60_000);
  await report(BED, "playing", 30, { foreign: false });
  assert.deepEqual(await words(), ["kitchen resume"]);
  const rooms = await now();
  assert.deepEqual([rooms[KITCHEN].playing, rooms[BED].playing, rooms[BED].follows], [true, true, KITCHEN]);
  // Silent only because somebody talked to it, it isn't started there.
  await report(KITCHEN, "playing", 30, { foreign: false });
  await report(BED, "paused", 31, { talk: true });
  await room(KITCHEN, { action: "pause" });
  await words();
  await report(BED, "playing", 31, { foreign: false });
  assert.deepEqual([(await now())[KITCHEN].playing, await words()], [false, []]);
});

for (const at of [0, undefined])
  test(`asked for everywhere, a list begins together, also where the speaker spoken to answers first (${at === 0 ? "they say where they are" : "they don't, as ESPHome's"})`, async (t) => {
    heldTimers(t);
    const { h, room, report, now, words, took } = await kitchenPlays(t, [BED]);
    h.advance(30_000);
    await room(KITCHEN, { action: "playList", tracks: [songs[2]] });
    assert.deepEqual(await words(), ["kitchen play 3 0", "bedroom play 3 0"]);
    await took();
    h.advance(1000);
    await report(BED, "playing", at);
    await report(KITCHEN, "buffering");
    h.advance(5000);
    await report(KITCHEN, "playing", at);
    assert.deepEqual(await words(), ["kitchen play 3 5"], "the kitchen from where the bedroom is, and only that one");
    await took();
    await report(KITCHEN, "playing", at);
    assert.deepEqual(await words(), []);
    const rooms = await now();
    assert.deepEqual([rooms[KITCHEN].positionMs, rooms[BED].follows], [5000, KITCHEN]);
  });

test("a speaker that always takes long isn't begun twice at every change of songs", async (t) => {
  heldTimers(t);
  const { h, room, report, words, took } = await kitchenPlays(t, [BED], [1, 2, 3, 4, 5, 6, 7].map((n) => track(n, { duration: 200 })));
  const begun = [];
  for (let n = 0; n < 6; n++) {
    h.advance(30_000);
    await room(KITCHEN, { action: "next" });
    begun.push(0);
    for (let said = await words(); said.some((w) => w.startsWith("bedroom play")); said = await words()) {
      begun[n]++;
      await took();
      h.advance(1000);
      await report(KITCHEN, "playing", 1);
      h.advance(5000);
      await report(BED, "playing", 0);
    }
  }
  assert.deepEqual(begun.slice(-4), [1, 1, 1, 1], `${begun}`);
});

test("paused while somebody talks to the speaker, the music doesn't go on after the talk", async (t) => {
  heldTimers(t);
  const { h, room, report, now, words } = await kitchenPlays(t, [BED]);
  h.advance(30_000);
  for (const entity of [KITCHEN, BED]) await report(entity, "playing", 30);
  // To the one that plays along; the music is paused in the kitchen meanwhile.
  await report(BED, "paused", 30, { talk: true });
  await room(KITCHEN, { action: "pause" });
  assert.deepEqual((await words()).sort(), ["bedroom pause", "kitchen pause"], "it would go on by itself");
  for (const entity of [KITCHEN, BED]) await report(entity, "paused", 30);
  await room(KITCHEN, { action: "play" });
  for (const entity of [KITCHEN, BED]) await report(entity, "playing", 30);
  await words();
  // To the room's own speaker: the others are silent with it, and all of them stay so.
  h.advance(10_000);
  for (const entity of [KITCHEN, BED]) await report(entity, "playing", 40);
  await report(KITCHEN, "paused", 40, { talk: true });
  assert.deepEqual(await words(), ["bedroom pause"]);
  await room(KITCHEN, { action: "pause" });
  assert.deepEqual(await words(), ["kitchen pause"]);
  await report(KITCHEN, "playing", 40);
  assert.equal((await now())[KITCHEN].playing, false);
});

test("music started again at the speaker itself is the one stream", async (t) => {
  const at = await kitchenPlays(t);
  await at.room(KITCHEN, { action: "pause" });
  await at.report(KITCHEN, "paused", 0);
  at.h.advance(60_000);
  await at.computerPlays(songs[1]);
  assert.deepEqual(await at.computerTold(), []);
  await at.report(KITCHEN, "playing", 0, { foreign: false });
  assert.equal((await at.now())[KITCHEN].playing, true);
  await until(async () => (await at.computerTold()).includes("yield"), "the computer told to stop");
});

for (const command of [{ action: "next" }, { action: "previous" }, { action: "jump", trackId: songs[2].id }, { action: "play" }]) {
  test(`"${command.action}" in a paused room while the computer plays: one stream`, async (t) => {
    const at = await kitchenPlays(t);
    await at.room(KITCHEN, { action: "pause" });
    await at.report(KITCHEN, "paused", 0);
    await at.computerPlays(songs[1]);
    await at.room(KITCHEN, command);
    assert.equal((await at.now())[KITCHEN].playing, true);
    await until(async () => (await at.computerTold()).includes("yield"), "the computer told to stop");
  });
}

test("what is changed in a paused room isn't said to be playing while the computer plays", async (t) => {
  const at = await kitchenPlays(t);
  await at.room(KITCHEN, { action: "pause" });
  await at.report(KITCHEN, "paused", 0);
  await at.computerPlays(songs[1]);
  for (const command of [{ action: "repeat", mode: "all" }, { action: "shuffle", on: true }, { action: "seek", positionMs: 9000 }, { action: "enqueue", tracks: [songs[2]] }]) {
    await at.room(KITCHEN, command);
    assert.equal((await at.doc("position")).device.id, "qa-computer", command.action);
    assert.equal((await at.doc("queue")).id, "qa-queue", command.action);
  }
  assert.equal((await at.now())[KITCHEN].repeat, "all");
  // The computer is silent as well: the room's list is the one shown.
  await at.computerPlays(songs[1], false);
  await at.room(KITCHEN, { action: "repeat", mode: "one" });
  assert.equal((await at.doc("position")).device.id, ROOM);
});

for (const bedroomHasAList of [false, true]) {
  test(`two rooms told at once to play along with each other${bedroomHasAList ? ", each with a list of its own" : ""}: neither waits for ever`, async (t) => {
    const { h, gate, room, report, now, words } = await kitchenPlays(t, [], songs, { catalogHeld: true });
    if (bedroomHasAList) {
      await room(BED, { action: "playList", tracks: [songs[1]] });
      await report(BED, "playing", 0);
      await room(BED, { action: "pause" });
      await report(BED, "paused", 0);
      await room(KITCHEN, { action: "play" });
      await report(KITCHEN, "playing", 0);
    }
    // The kitchen is busy with a list that has to be looked for on the server; both words come meanwhile.
    const list = room(KITCHEN, { action: "playList", tracks: [track(2, { id: "local:copy" })] });
    await new Promise((done) => setTimeout(done, 60));
    const kitchen = room(KITCHEN, { action: "join", to: BED });
    await new Promise((done) => setTimeout(done, 60));
    const bedroom = room(BED, { action: "join", to: KITCHEN });
    await new Promise((done) => setTimeout(done, 60));
    const began = performance.now();
    gate.release();
    assert.deepEqual(await Promise.all([list, kitchen, bedroom]), ["done", "done", "done"]);
    assert.ok(performance.now() - began < 3000, "nor for ten seconds");
    const rooms = await now();
    assert.ok((rooms[BED].follows === KITCHEN) !== (rooms[KITCHEN].follows === BED), "one of them leads");
    // Words still reach both, and so does the news of all speakers.
    await words();
    assert.equal(await room(BED, { action: "pause" }), "done");
    assert.deepEqual((await words()).sort(), ["bedroom pause", "kitchen pause"]);
    const said = await h.integration("POST", "/v1/ha/link/states", { players: [KITCHEN, BED, BATH].map((entity) => ({ entity, state: "idle" })) });
    assert.equal(said.status, 200);
  });
}
