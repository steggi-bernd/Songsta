// How the music goes on by itself once a list has been through (src/lib/queueAhead.ts): Autoplay's random
// songs and the endless run through the whole library stand in the queue a few ahead, behind what was asked for.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const out = await build({
  entryPoints: [fileURLToPath(new URL("../src/lib/queueAhead.ts", import.meta.url))],
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const ahead = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const { AHEAD, FEWEST_AHEAD, HEARD_KEPT } = ahead;

const t = (id, artist = `Artist ${id}`, album = `Album ${id}`) => ({ id, title: `Song ${id}`, artist, album, duration: 100, thumb: "" });
const songs = (...names) => names.map((n) => t(n));
const ids = (list) => list.map((s) => s.id);
const state = (names, more = {}) => ({ queue: songs(...names), index: 0, lineEnd: 0, unshuffled: null, ...more });
const library = (n, artists = n) => Array.from({ length: n }, (_, i) => t(`s${i}`, `Artist ${i % artists}`, `Album ${i % artists}-${i % 3}`));

/* ------------------------------------------------------------- whether it goes on */

test("it goes on by itself with Autoplay while nothing repeats, and in a run through the library whatever is set", () => {
  const on = (more) => ahead.goesOn({ run: null, autoplay: true, repeat: "off", skipEndsRepeatOne: true, ...more });
  assert.equal(on({}), true);
  assert.equal(on({ autoplay: false }), false);
  assert.equal(on({ repeat: "all" }), false, "the list goes round instead");
  assert.equal(on({ repeat: "one" }), false, "skipping makes the whole list repeat");
  assert.equal(on({ repeat: "one", skipEndsRepeatOne: false }), true, "skipping goes on as with repeat off");
  assert.equal(on({ run: { seed: "x", after: 0.4 }, autoplay: false, repeat: "all" }), true);
});

/* ------------------------------------------------------------- where the drawn songs stand */

test("the drawn songs are the last ones of the queue, behind what was asked for by hand", () => {
  const drawn = ["r1", "r2", "r3"];
  assert.equal(ahead.drawnFrom(state(["a", "b", "r1", "r2", "r3"]), drawn), 2);
  assert.equal(ahead.drawnFrom(state(["a", "b", "c"]), drawn), 3, "none there");
  assert.equal(ahead.drawnFrom(state(["a", "r1", "r2", "r3"], { index: 2 }), drawn), 3, "only what's still to come");
  assert.equal(ahead.drawnFrom(state(["a", "r1", "r2", "r3"], { lineEnd: 2 }), drawn), 2, "one put into the line was asked for");
  assert.equal(ahead.drawnFrom(state(["a", "r1", "x", "r2", "r3"]), drawn), 3, "a song dropped between them: from there on they're a list as it was made");
});

test("more are drawn once the list's last song is on and few are left, not while the list still goes on", () => {
  const drawn = Array.from({ length: FEWEST_AHEAD + 1 }, (_, i) => `r${i + 1}`);
  assert.equal(ahead.runsLow(state(["a", "b"]), []), false, "b is still to come");
  assert.equal(ahead.runsLow(state(["a", "b"], { index: 1 }), []), true);
  assert.equal(ahead.runsLow(state(["a", ...drawn]), drawn), false);
  assert.equal(ahead.runsLow(state(["a", ...drawn], { index: 1 }), drawn), true, `${FEWEST_AHEAD} left`);
  assert.equal(ahead.runsLow(state(["a", "x", "r1"], { lineEnd: 2 }), drawn), false, "x was asked for and comes first");
});

test("put behind the queue, and into the shuffled list's own order too; the line stays where it is", () => {
  const s = state(["b", "a"], { index: 1, lineEnd: 2, unshuffled: songs("a", "b") });
  const { state: next, gone } = ahead.putAhead(s, songs("r1", "r2"), []);
  assert.deepEqual(ids(next.queue), ["b", "a", "r1", "r2"]);
  assert.deepEqual(ids(next.unshuffled), ["a", "b", "r1", "r2"], "shuffle going off keeps them");
  assert.equal(next.index, 1);
  assert.equal(next.lineEnd, 2);
  assert.deepEqual(next.drawn, ["r1", "r2"]);
  assert.equal(gone, 0);
});

test("going on for days, the songs heard long ago leave the queue; what's known of the drawn ones goes with them", () => {
  const heard = Array.from({ length: 2 * HEARD_KEPT + 7 }, (_, i) => `h${i}`);
  const s = state([...heard, "now"], { index: heard.length, lineEnd: 3 });
  const { state: next, gone } = ahead.putAhead(s, songs("r1"), ["h0", "h300", "elsewhere"]);
  assert.equal(gone, HEARD_KEPT + 7);
  assert.equal(next.index, HEARD_KEPT);
  assert.equal(next.queue[next.index].id, "now", "the song on is the same one");
  assert.equal(next.queue[0].id, `h${HEARD_KEPT + 7}`);
  assert.equal(next.lineEnd, 0);
  assert.deepEqual(next.drawn, ["h300", "r1"]);
  // Not a few at every turn: only once there are twice as many.
  const fewer = state([...heard.slice(0, 2 * HEARD_KEPT), "now"], { index: 2 * HEARD_KEPT });
  assert.equal(ahead.putAhead(fewer, songs("r1"), []).gone, 0);
});

test("Autoplay off: the drawn songs still to come go, the heard ones and what was asked for stay", () => {
  const s = state(["a", "r1", "x", "r2", "r3"], { index: 1, lineEnd: 3, unshuffled: songs("a", "r1", "x", "r2", "r3") });
  const next = ahead.takeAhead(s, ["r1", "r2", "r3"]);
  assert.deepEqual(ids(next.queue), ["a", "r1", "x"]);
  assert.deepEqual(ids(next.unshuffled), ["a", "r1", "x"]);
  assert.equal(ahead.takeAhead(state(["a", "b"]), ["r1"]), null, "nothing to take out");
});

test("for another device: from where on the queue was drawn, the heard ones of them too", () => {
  assert.equal(ahead.drawnSince(songs("a", "b", "r1", "r2", "r3"), ["r1", "r2", "r3"]), 2);
  assert.equal(ahead.drawnSince(songs("a", "b"), ["r1"]), 2, "none");
  assert.equal(ahead.drawnSince(songs("r1", "r2"), ["r1", "r2"]), 0, "a run from its start");
});

/* ------------------------------------------------------------- Autoplay's songs */

test("Autoplay draws what the queue doesn't hold and what wasn't heard lately, each once", () => {
  const pool = library(60);
  const s = { queue: pool.slice(0, 10), index: 9 };
  for (let i = 0; i < 40; i++) {
    const got = ahead.drawAtRandom(pool, s, AHEAD, (x) => Number(x.id.slice(1)) >= 50);
    assert.equal(got.length, AHEAD);
    assert.equal(new Set(ids(got)).size, AHEAD);
    assert.ok(got.every((x) => Number(x.id.slice(1)) >= 10 && Number(x.id.slice(1)) < 50), ids(got).join(" "));
  }
});

test("Autoplay's songs are mixed: no artist fills them, and the first isn't by the artist just heard", () => {
  // Half the library by one artist.
  const pool = library(200).map((x, i) => (i % 2 ? { ...x, artist: "Everywhere", album: `E${i % 8}` } : x));
  const s = { queue: [t("a", "Everywhere", "E1")], index: 0 };
  for (let i = 0; i < 60; i++) {
    const got = ahead.drawAtRandom(pool, s, AHEAD, () => false);
    assert.equal(got.length, AHEAD);
    assert.notEqual(got[0].artist, "Everywhere");
    for (let k = 1; k < got.length; k++) assert.ok(got[k].artist !== got[k - 1].artist, got.map((x) => x.artist).join(" | "));
  }
});

test("everything heard: what was heard the longest ago comes again, never what's coming or on", () => {
  const pool = library(8);
  const s = { queue: pool, index: 5 };
  const got = ahead.drawAtRandom(pool, s, 3, () => true);
  assert.deepEqual(ids(got).sort(), ["s0", "s1", "s2"]);
  assert.deepEqual(ids(ahead.drawAtRandom([pool[0]], { queue: [pool[0]], index: 0 }, 3, () => false)), ["s0"], "a library of one song plays it again");
  assert.deepEqual(ahead.drawAtRandom([], { queue: [pool[0]], index: 0 }, 3, () => false), []);
});

test("another copy of a song in the queue is that song", () => {
  const key = (id) => id.replace(/^(local|jf):/, "");
  const pool = [t("local:a"), t("local:b"), t("local:c")];
  for (let i = 0; i < 20; i++) assert.deepEqual(ids(ahead.drawAtRandom(pool, { queue: [t("jf:a"), t("jf:c")], index: 1 }, 1, () => false, key)), ["local:b"]);
});

/* ------------------------------------------------------------- the whole library */

/** A run taken as the player takes it: some at a time, each behind the queue. */
function through(pool, count, { seed = "x", at = null, each = AHEAD } = {}) {
  let run = at ?? { seed, after: -1 };
  const queue = [];
  while (queue.length < count) {
    const got = ahead.drawFromRun(pool, run, { queue, index: queue.length - 1 }, Math.min(each, count - queue.length));
    if (!got.songs.length) break;
    run = got.run;
    queue.push(...got.songs);
  }
  return { queue, run };
}

test("a run plays the whole library, every song once before any comes again", () => {
  const pool = library(157, 23);
  const { queue } = through(pool, 157);
  assert.equal(new Set(ids(queue)).size, 157);
});

test("a run never ends, and what was just heard doesn't start the next time through", () => {
  const pool = library(40, 12);
  const { queue } = through(pool, 400);
  assert.equal(queue.length, 400);
  const seen = new Map();
  queue.forEach((x, i) => {
    if (seen.has(x.id)) assert.ok(i - seen.get(x.id) >= 10, `${x.id} again after ${i - seen.get(x.id)}`);
    seen.set(x.id, i);
  });
  for (const x of pool) assert.ok(queue.filter((y) => y.id === x.id).length >= 6, `${x.id} gets its turns`);
});

test("another run, another order; the same one goes on where it stood, after a restart too", () => {
  const pool = library(120, 30);
  assert.notDeepEqual(ids(through(pool, 30, { seed: "a" }).queue), ids(through(pool, 30, { seed: "b" }).queue));
  const whole = through(pool, 60, { seed: "a" });
  const first = through(pool, 30, { seed: "a" });
  const saved = JSON.parse(JSON.stringify(first.run));
  const rest = through(pool, 30, { at: saved });
  assert.deepEqual(new Set(ids([...first.queue, ...rest.queue])), new Set(ids(whole.queue)));
  assert.equal(new Set(ids([...first.queue, ...rest.queue])).size, 60);
});

test("a song that came to the library meanwhile gets its turn, one that left doesn't stop the run", () => {
  const pool = library(100, 20);
  const first = through(pool, 50);
  const now = [...pool.filter((x) => x.id !== "s3"), ...Array.from({ length: 30 }, (_, i) => t(`new${i}`))];
  const rest = through(now, 60, { at: first.run }).queue;
  assert.ok(rest.some((x) => x.id.startsWith("new")), "some of the new ones are still ahead of where it stands");
  assert.equal(new Set(ids([...first.queue, ...rest.slice(0, 50)])).size, 100, "and none comes twice");
});

test("a run on another device goes on the same way: songs are known by title, artist and album, not by their ids there", () => {
  const pool = library(90, 15);
  const there = pool.map((x) => ({ ...x, id: `jellyfin:${x.id}` }));
  const here = through(pool, 40, { seed: "q" });
  const onThere = through(there, 40, { at: here.run });
  const heard = new Set(ids(here.queue));
  assert.ok(onThere.queue.every((x) => !heard.has(x.id.slice("jellyfin:".length))));
});

test("a song asked for in between isn't played again by the run right after", () => {
  const pool = library(60, 60);
  const plain = through(pool, 20).queue;
  // The run's 12th song was asked for right at the start.
  const queue = [...plain.slice(0, 10), plain[11]];
  const got = ahead.drawFromRun(pool, through(pool, 10).run, { queue, index: 5 }, AHEAD);
  assert.ok(!ids(got.songs).includes(plain[11].id));
  assert.equal(got.songs.length, AHEAD);
});

test("a run keeps artists apart within what it puts ahead, the song before included", () => {
  const pool = library(300, 6);
  const { queue } = through(pool, 200);
  let same = 0;
  for (let i = 1; i < queue.length; i++) if (queue[i].artist === queue[i - 1].artist) same += 1;
  assert.ok(same <= 8, `${same} of 199 next to one by the same artist`);
});

test("a run read from disk or from another device is only taken when it is one", () => {
  assert.deepEqual(ahead.readRun({ seed: "abc", after: 0.25 }), { seed: "abc", after: 0.25 });
  assert.deepEqual(ahead.readRun({ seed: "abc", after: -1, more: 1 }), { seed: "abc", after: -1 });
  for (const bad of [null, undefined, "x", {}, { seed: "", after: 0 }, { seed: 5, after: 0 }, { seed: "a", after: "0" }, { seed: "a", after: Number.NaN }, { seed: "a", after: 7 }, { seed: "x".repeat(200), after: 0 }]) assert.equal(ahead.readRun(bad), null);
});
