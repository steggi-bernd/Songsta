// The queue's rules (src/lib/queueCore.ts), one copy for the computer's and the phone's stores: each rule
// on its own, with the computer's way of knowing a song by several copies (`key`).
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const out = await build({
  entryPoints: [fileURLToPath(new URL("../src/lib/queueCore.ts", import.meta.url))],
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const rules = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const t = (id) => ({ id });
const songs = (...ids) => ids.map(t);
const ids = (list) => list.map((s) => s.id);
const state = (queue, more = {}) => ({ queue: songs(...queue), index: 0, lineEnd: 0, unshuffled: null, branches: [], ...more });
// On the computer "local:x" and "jf:x" are the same song x.
const key = (id) => id.replace(/^(local|jf):/, "");

test("asked for by hand: first come, first played; one already in the line stays, one further down comes up", () => {
  let s = state(["a", "b", "c", "d"]);
  const first = rules.enqueue(s, songs("x"));
  s = { ...s, ...first.state };
  assert.deepEqual(ids(s.queue), ["a", "x", "b", "c", "d"]);
  s = { ...s, ...rules.enqueue(s, songs("y", "x")).state };
  assert.deepEqual(ids(s.queue), ["a", "x", "y", "b", "c", "d"], "x stays where it was, y comes behind it");
  s = { ...s, ...rules.enqueue(s, songs("d")).state };
  assert.deepEqual(ids(s.queue), ["a", "x", "y", "d", "b", "c"], "d comes up instead of playing twice");
  assert.equal(s.lineEnd, 4);
});

test("on the computer another copy of a song is the same song", () => {
  const s = state(["local:a", "local:b", "local:c"]);
  const next = rules.enqueue(s, songs("jf:c"), key).state;
  assert.deepEqual(ids(next.queue), ["local:a", "jf:c", "local:b"], "the server's copy comes up, the local one doesn't play twice");
  const sameId = rules.enqueue(s, songs("jf:c")).state;
  assert.equal(sameId.queue.length, 4, "without the key they're two songs");
});

test("a branch goes behind the line and takes back what it took out; from the song playing, its list plays on", () => {
  let s = state(["a", "b", "c", "d"], { lineEnd: 2, queue: songs("a", "x", "b", "c", "d") });
  const { undo, startsHere, state: branched } = rules.branchOff(s, songs("c", "e"), "Mix");
  assert.equal(startsHere, false);
  s = { ...s, ...branched };
  assert.deepEqual(ids(s.queue), ["a", "x", "c", "e", "b", "d"], "behind x, and c only once");
  assert.deepEqual(s.branches.map((b) => b.name), ["Mix"]);
  s = { ...s, ...rules.takeBack(s, s.branches[0], undo) };
  assert.deepEqual(ids(s.queue), ["a", "x", "b", "c", "d"], "c back where it was");
  assert.deepEqual(s.branches, []);
  const here = rules.branchOff(state(["a", "b"]), songs("a", "f", "g"), "Album");
  assert.equal(here.startsHere, true);
  assert.deepEqual(ids(here.state.queue), ["a", "f", "g", "b"]);
});

test("an entry out stays out of the list's own order and its branch; moved, the line follows", () => {
  const s = state(["a", "b", "c", "d"], { index: 1, lineEnd: 3, unshuffled: songs("a", "b", "c", "d"), branches: [{ name: "Mix", trackId: "c", started: false, ids: ["c"] }] });
  const out = rules.removeEntry(s, 2);
  assert.deepEqual(ids(out.queue), ["a", "b", "d"]);
  assert.equal(out.lineEnd, 2);
  assert.deepEqual(ids(out.unshuffled), ["a", "b", "d"]);
  assert.deepEqual(out.branches, [], "a branch left with none goes");
  assert.equal(rules.removeEntry(s, 0).index, 0, "one before the song playing: the index follows");
  const playing = rules.removeEntry(state(["a", "b"], { index: 1 }), 1);
  assert.equal(playing.index, 0, "the song playing itself: the index stays in the list");
  const moved = rules.moveEntry(s, 3, 2);
  assert.deepEqual(ids(moved.queue), ["a", "b", "d", "c"]);
  assert.equal(moved.lineEnd, 4, "moved into the line, the line grows");
  assert.equal(rules.moveEntry(s, 1, 3).index, 3, "the song playing moved: the index goes with it");
});

test("shuffle keeps what was asked for next, and off brings the list's own order back from the song playing", () => {
  const s = state(["a", "x", "b", "c", "d"], { lineEnd: 2 });
  const on = { ...s, ...rules.shuffleOn(s, (list) => [...list].reverse()) };
  assert.deepEqual(ids(on.queue), ["a", "x", "d", "c", "b"]);
  assert.deepEqual(ids(on.unshuffled), ["a", "x", "b", "c", "d"]);
  const off = rules.shuffleOff({ ...on, unshuffled: songs("a", "b", "c", "d") }, (id) => id === "c");
  assert.deepEqual(ids(off.queue), ["a", "x", "b", "d"], "behind the line, without the muted c");
  assert.equal(off.unshuffled, null);
});

test("cleared, or the hand-made part cleared: shuffle off brings none of it back", () => {
  const s = state(["a", "x", "c", "b"], { lineEnd: 2, unshuffled: songs("a", "x", "b", "c"), branches: [{ name: "Mix", trackId: "c", started: false, ids: ["c"] }] });
  const cleared = { ...s, ...rules.clearComing(s) };
  assert.deepEqual(ids(cleared.queue), ["a"]);
  assert.deepEqual(cleared.branches, []);
  assert.deepEqual(ids(rules.shuffleOff(cleared, () => false).queue), ["a"]);
  const handMade = { ...s, ...rules.clearHandMade(s) };
  assert.deepEqual(ids(handMade.queue), ["a", "c", "b"]);
  assert.deepEqual(ids(handMade.unshuffled), ["a", "b", "c"], "x is out of the order too");
});

test("turning shuffle off after branching from the current song restores the album tail", () => {
  const original = state(["a", "b", "c", "d"], { index: 1 });
  const mixed = { ...original, ...rules.shuffleOn(original, (tail) => [...tail].reverse()) };
  const branched = { ...mixed, ...rules.branchOff(mixed, songs("b", "x"), "Mix").state };
  assert.deepEqual(ids(branched.queue), ["a", "b", "x", "d", "c"]);
  assert.deepEqual(ids(rules.shuffleOff(branched, () => false).queue), ["a", "b", "x", "c", "d"]);
});

test("edited on another device: what it took out stays out, the rest after the cut stays, nothing at all is a clear", () => {
  const s = state(["a", "b", "c", "d", "e"], { unshuffled: songs("a", "b", "c", "d", "e"), branches: [{ name: "Mix", trackId: "c", started: false, ids: ["c", "d"] }] });
  const edit = rules.replaceComing(s, songs("b", "d"), 0, 4);
  assert.equal(edit.cleared, false);
  assert.deepEqual(ids(edit.state.queue), ["a", "b", "d", "e"], "e after the cut stays");
  assert.deepEqual(ids(edit.state.unshuffled), ["a", "b", "d", "e"], "c out of the order");
  assert.deepEqual(edit.state.branches[0].ids, ["d"], "and out of its branch");
  const clear = rules.replaceComing(s, [], 0, undefined);
  assert.equal(clear.cleared, true);
  assert.deepEqual(ids(clear.state.queue), ["a"]);
  assert.deepEqual(ids(clear.state.unshuffled), ["a"]);
});

test("edited on another device while shuffled: a song new here has its place in the list's own order as well", () => {
  const s = state(["a", "d", "b", "c"], { unshuffled: songs("a", "b", "c", "d") });
  const edit = rules.replaceComing(s, songs("d", "new", "b", "c"), 0, undefined);
  assert.deepEqual(ids(edit.state.unshuffled), ["a", "b", "c", "d", "new"]);
  assert.deepEqual(ids(rules.shuffleOff({ ...s, ...edit.state }, () => false).queue), ["a", "b", "c", "d", "new"], "shuffle off doesn't lose it");
});

test("shuffled, a branch from the very song playing: the song keeps its place in the list's own order, the branch right behind it", () => {
  // The album's own order a, cur, b, c, d; shuffled, d comes next. Branching off from cur, with e and f after it.
  const s = state(["a", "cur", "d", "b", "c"], { index: 1, unshuffled: songs("a", "cur", "b", "c", "d") });
  const { state: branched } = rules.branchOff(s, songs("cur", "e", "f"), "Mix");
  assert.deepEqual(ids(branched.queue), ["a", "cur", "e", "f", "d", "b", "c"]);
  assert.deepEqual(ids(branched.unshuffled), ["a", "cur", "e", "f", "b", "c", "d"], "cur stays where it was, the branch behind it");
  const off = rules.shuffleOff({ ...s, ...branched }, () => false);
  assert.deepEqual(ids(off.queue), ["a", "cur", "e", "f", "b", "c", "d"], "shuffle off: the branch, then the list's own order");
});

test("shuffled, a branch behind songs asked for by hand: those stay ahead of it in the list's own order too, one taken by the branch moves with it", () => {
  const s = state(["a", "cur", "x", "y", "d", "b"], { index: 1, lineEnd: 4, unshuffled: songs("a", "cur", "x", "y", "b", "d") });
  const { state: branched } = rules.branchOff(s, songs("y", "e"), "Mix");
  assert.deepEqual(ids(branched.queue), ["a", "cur", "x", "y", "e", "d", "b"]);
  assert.deepEqual(ids(branched.unshuffled), ["a", "cur", "x", "y", "e", "b", "d"], "x asked for by hand first, then the branch with y");
  assert.equal(new Set(ids(branched.unshuffled)).size, branched.unshuffled.length, "no song twice");
});

test("shuffled, one of two copies of a song taken out: shuffle off keeps the other", () => {
  const s = state(["a", "x", "b", "x", "c"]);
  const on = { ...s, ...rules.shuffleOn(s, (list) => [...list].reverse()) };
  assert.deepEqual(ids(on.queue), ["a", "c", "x", "b", "x"]);
  const out = { ...on, ...rules.removeEntry(on, ids(on.queue).indexOf("x")) };
  assert.equal(ids(out.queue).filter((id) => id === "x").length, 1, "one x taken out, one left");
  assert.deepEqual(ids(rules.shuffleOff(out, () => false).queue), ["a", "b", "x", "c"], "shuffle off: the other x stays, in the list's own order");
});

test("moved across the song playing: the line is counted from where it stands now, never past the end", () => {
  // A-B with B playing, X and Y asked for by hand; A moved behind Y.
  const moved = rules.moveEntry(state(["a", "b", "x", "y"], { index: 1, lineEnd: 4 }), 0, 3);
  assert.deepEqual(ids(moved.queue), ["b", "x", "y", "a"]);
  assert.equal(moved.index, 0);
  assert.equal(moved.lineEnd, 3, "x and y asked for by hand, a not");
  // The song playing moved past its line: what was asked for is behind it now.
  const past = rules.moveEntry(state(["b", "x", "y", "c"], { lineEnd: 3 }), 0, 2);
  assert.deepEqual(ids(past.queue), ["x", "y", "b", "c"]);
  assert.equal(past.index, 2);
  assert.equal(past.lineEnd, 0);
  // Within the line and out of it, as before.
  assert.equal(rules.moveEntry(state(["cur", "x", "y", "c"], { lineEnd: 3 }), 1, 2).lineEnd, 3, "x behind y: still both asked for");
  assert.equal(rules.moveEntry(state(["cur", "x", "y", "c"], { lineEnd: 3 }), 1, 3).lineEnd, 2, "x behind c: out of the line");
});

/* ------------------------------------------------------------- shuffle off with two copies (Codex, section 15) */

test("shuffle off with the list's own order read back, its copies no longer one of a kind: the copy as many times in as it's been heard", () => {
  const order = songs("a", "x", "b", "x", "c");
  const s = state(["a", "x", "b", "x", "c"], { index: 3, unshuffled: order });
  assert.deepEqual(ids(rules.shuffleOff(s, () => false).queue), ["a", "x", "b", "x", "c"]);
  const first = state(["a", "x", "b", "x", "c"], { index: 1, unshuffled: order });
  assert.deepEqual(ids(rules.shuffleOff(first, () => false).queue), ["a", "x", "b", "x", "c"]);
});

test("shuffle on makes the list's entries one of a kind, the one playing left as it is", () => {
  const x = { id: "x" };
  const list = [{ id: "a" }, x, { id: "b" }, x];
  const on = rules.shuffleOn({ queue: list, index: 3, lineEnd: 0 }, (rest) => rest);
  assert.equal(on.queue[3], x, "the entry playing is the same object");
  assert.notEqual(on.unshuffled[1], on.unshuffled[3], "the other copy is one of its own");
  assert.equal(on.unshuffled[1].id, "x");
});

/* Shuffle and branches (the user, 2026-12-25): shuffle mixes a branch as well, and never loses it, the song it was
   chosen by or where it stands; one branch can play in its list's own order while the rest stays shuffled. */
const backwards = (list) => [...list].reverse();
const branch = (name, more, ...own) => ({ name, trackId: own[0], started: false, ids: own, ...more });
/** a is on, a branch x1–x4 waits, the list goes on with b c d */
const waiting = (more = {}) => state(["a", "x1", "x2", "x3", "x4", "b", "c", "d"], { lineEnd: 5, branches: [branch("Mix", {}, "x1", "x2", "x3", "x4")], ...more });

test("shuffle on while a branch waits: it stays next, the song chosen first, its others mixed among themselves; off, all in their own order", () => {
  const s = waiting();
  const on = { ...s, ...rules.shuffleOn(s, backwards) };
  assert.deepEqual(ids(on.queue), ["a", "x1", "x4", "x3", "x2", "d", "c", "b"]);
  assert.equal(on.branches[0].mixed, true);
  assert.deepEqual(on.branches[0].ids, ["x1", "x2", "x3", "x4"], "its own order is kept");
  const off = { ...on, ...rules.shuffleOff(on, () => false) };
  assert.deepEqual(ids(off.queue), ids(s.queue));
  assert.equal("mixed" in off.branches[0], false);
});

test("shuffle on: a song asked for singly keeps its place among a branch's songs, two branches don't mix with each other", () => {
  const s = state(["a", "q", "x1", "x2", "r", "x3", "y1", "y2", "y3", "b"], { lineEnd: 9, branches: [branch("One", {}, "x1", "x2", "x3"), branch("Two", {}, "y1", "y2", "y3")] });
  const on = rules.shuffleOn(s, backwards);
  assert.deepEqual(ids(on.queue), ["a", "q", "x1", "x3", "r", "x2", "y1", "y3", "y2", "b"]);
  assert.deepEqual(on.branches.map((b) => b.mixed), [true, true]);
});

test("shuffle on in the middle of a branch: only what's still to come of it is mixed", () => {
  const s = waiting({ index: 1, branches: [branch("Mix", { started: true }, "x1", "x2", "x3", "x4")] });
  assert.deepEqual(ids(rules.shuffleOn(s, backwards).queue), ["a", "x1", "x4", "x3", "x2", "d", "c", "b"]);
});

test("shuffle off in the middle of a mixed branch: the rest of it in its own order, and none of what was heard again", () => {
  const s = waiting();
  const on = { ...s, ...rules.shuffleOn(s, backwards), index: 2 };
  on.branches = [{ ...on.branches[0], started: true }];
  assert.deepEqual(ids(rules.shuffleOff(on, () => false).queue), ["a", "x1", "x4", "x2", "x3", "b", "c", "d"]);
});

test("a branch that's through doesn't come again when shuffle goes off", () => {
  const s = waiting();
  const on = { ...s, ...rules.shuffleOn(s, backwards), index: 6 };
  const tended = rules.tended(on);
  assert.deepEqual(tended.branches, []);
  assert.deepEqual(ids(tended.unshuffled), ["a", "b", "c", "d"]);
  // c is on: the list's own order goes on behind it.
  assert.deepEqual(ids(rules.shuffleOff({ ...on, ...tended }, () => false).queue), ["a", "x1", "x4", "x3", "x2", "d", "c", "d"]);
});

test("back in a branch that was through, shuffle off: what's left of it, then the list from its last song heard", () => {
  const s = waiting();
  const on = { ...s, ...rules.shuffleOn(s, backwards), index: 5 };
  const now = { ...on, ...rules.tended(on), index: 3 };
  assert.deepEqual(ids(rules.shuffleOff(now, () => false).queue), ["a", "x1", "x4", "x3", "x2", "b", "c", "d"], "behind a, which is the last one of the list before it");
});

test("a branch made while shuffle is on: the song chosen, then the others mixed; shuffle off puts both in their own order", () => {
  const s = state(["a", "d", "b", "c"], { unshuffled: songs("a", "b", "c", "d") });
  const { coming, state: next } = rules.branchOff(s, songs("x1", "x2", "x3", "x4"), "Mix", undefined, undefined, backwards);
  const now = { ...s, ...next };
  assert.deepEqual(ids(coming), ["x1", "x4", "x3", "x2"]);
  assert.deepEqual(ids(now.queue), ["a", "x1", "x4", "x3", "x2", "d", "b", "c"]);
  assert.equal(now.branches[0].mixed, true);
  assert.deepEqual(now.branches[0].ids, ["x1", "x2", "x3", "x4"]);
  assert.deepEqual(ids(rules.shuffleOff(now, () => false).queue), ["a", "x1", "x2", "x3", "x4", "b", "c", "d"]);
  // From the very song playing, all that's behind it is mixed.
  const here = rules.branchOff(s, songs("a", "x1", "x2", "x3"), "Mix", undefined, undefined, backwards);
  assert.deepEqual(ids(here.state.queue).slice(0, 4), ["a", "x3", "x2", "x1"]);
  // Without shuffle nothing says it's mixed.
  assert.equal("mixed" in rules.branchOff(s, songs("x1", "x2"), "Mix").state.branches[0], false);
});

test("one branch in its list's own order while the rest stays shuffled, and mixed again", () => {
  const s = waiting();
  const on = { ...s, ...rules.shuffleOn(s, backwards) };
  const own = { ...on, ...rules.mixBranch(on, "Mix", null) };
  assert.deepEqual(ids(own.queue), ["a", "x1", "x2", "x3", "x4", "d", "c", "b"], "what comes after it is shuffled as before");
  assert.equal("mixed" in own.branches[0], false);
  const again = rules.mixBranch(own, "Mix", backwards);
  assert.deepEqual(ids(again.queue), ids(on.queue));
  assert.equal(again.branches[0].mixed, true);
  assert.equal(rules.mixBranch(on, "Another", null), null);
});

test("one of two branches in order: the other stays mixed", () => {
  const s = state(["a", "x1", "x2", "x3", "y1", "y2", "y3", "b"], { lineEnd: 7, branches: [branch("One", {}, "x1", "x2", "x3"), branch("Two", {}, "y1", "y2", "y3")] });
  const on = { ...s, ...rules.shuffleOn(s, backwards) };
  const own = rules.mixBranch(on, "Two", null);
  assert.deepEqual(ids(own.queue), ["a", "x1", "x3", "x2", "y1", "y2", "y3", "b"]);
  assert.deepEqual(own.branches.map((b) => !!b.mixed), [true, false]);
});

test("a branch in its own order: a song twice in its list, one copy heard", () => {
  const twice = branch("Mix", { started: true, mixed: true }, "x1", "x2", "x1", "x3");
  // x1 is on; x3, x1 and x2 are to come: the x1 left is the later copy of the two.
  const s = state(["a", "x1", "x3", "x1", "x2", "b"], { index: 1, lineEnd: 5, branches: [twice] });
  assert.deepEqual(ids(rules.mixBranch(s, "Mix", null).queue), ["a", "x1", "x2", "x1", "x3", "b"]);
});

test("the song a branch was chosen by moved further down: it keeps the place it was given", () => {
  const s = waiting({ queue: songs("a", "x2", "x1", "x3", "x4", "b") });
  assert.deepEqual(ids(rules.shuffleOn(s, backwards).queue).slice(0, 5), ["a", "x4", "x1", "x3", "x2"]);
});

test("mixed, the chosen song taken out: the one that comes first now takes its mark", () => {
  const s = waiting();
  const on = { ...s, ...rules.shuffleOn(s, backwards) };
  const out = { ...on, ...rules.removeEntry(on, 1) };
  assert.deepEqual(ids(out.queue).slice(0, 4), ["a", "x4", "x3", "x2"]);
  assert.equal({ ...out, ...rules.tended(out) }.branches[0].trackId, "x4");
});

test("on the computer a branch's songs are known by any of their copies", () => {
  const s = state(["local:a", "jf:x1", "local:x2", "jf:x3", "b"], { lineEnd: 4, branches: [branch("Mix", {}, "local:x1", "local:x2", "local:x3")] });
  const on = { ...s, ...rules.shuffleOn(s, backwards, key) };
  assert.deepEqual(ids(on.queue), ["local:a", "jf:x1", "jf:x3", "local:x2", "b"]);
  assert.deepEqual(ids(rules.mixBranch(on, "Mix", null, key).queue), ids(s.queue));
});

test("what comes by itself after the list stays after it when it's shuffled", () => {
  const s = state(["a", "b", "c", "d", "auto1", "auto2"]);
  assert.deepEqual(ids(rules.shuffleOn(s, backwards, undefined, 4).queue), ["a", "d", "c", "b", "auto1", "auto2"]);
  // A branch reaching into it: nothing of what was asked for is lost.
  const line = waiting();
  assert.deepEqual(ids(rules.shuffleOn(line, backwards, undefined, 2).queue), ["a", "x1", "x4", "x3", "x2", "b", "c", "d"]);
});

test("shuffled, a song further down comes up; in a branch in its own order the list goes on from there", () => {
  const s = waiting({ branches: [branch("Mix", { mixed: true }, "x1", "x2", "x3", "x4")] });
  assert.equal(rules.comesUp(s, 1), false, "the next one is next either way");
  assert.equal(rules.comesUp(s, 3), true);
  assert.equal(rules.comesUp(s, 6), true, "behind the line");
  const own = { ...s, branches: [branch("Mix", {}, "x1", "x2", "x3", "x4")] };
  assert.equal(rules.comesUp(own, 3), false);
  assert.equal(rules.comesUp(own, 6), true);
});

test("a branch dropped further down in the list: it keeps its place there, the list around it is mixed", () => {
  const s = state(["a", "b", "c", "d", "e"]);
  const { state: next } = rules.branchOff(s, songs("x1", "x2", "x3"), "Mix", undefined, 3);
  const dropped = { ...s, ...next };
  assert.deepEqual(ids(dropped.queue), ["a", "b", "c", "x1", "x2", "x3", "d", "e"]);
  const on = { ...dropped, ...rules.shuffleOn(dropped, backwards) };
  assert.deepEqual(ids(on.queue), ["a", "e", "d", "x1", "x3", "x2", "c", "b"]);
  const own = { ...on, ...rules.mixBranch(on, "Mix", null) };
  assert.deepEqual(ids(own.queue), ["a", "e", "d", "x1", "x2", "x3", "c", "b"]);
  assert.equal(rules.comesUp(own, 5), false, "in its own order it's gone to where it stands");
  assert.equal(rules.comesUp(on, 5), true);
  assert.deepEqual(ids(rules.shuffleOff(on, () => false).queue), ids(dropped.queue));
  // Dropped while the list is shuffled: as many songs after the one playing, also once shuffle goes off.
  const shuffled = state(["a", "e", "c", "b", "d"], { unshuffled: songs("a", "b", "c", "d", "e") });
  const there = { ...shuffled, ...rules.branchOff(shuffled, songs("x1", "x2", "x3"), "Mix", undefined, 3, backwards).state };
  assert.deepEqual(ids(there.queue), ["a", "e", "c", "x1", "x3", "x2", "b", "d"]);
  assert.deepEqual(ids(rules.shuffleOff(there, () => false).queue), ["a", "b", "c", "x1", "x2", "x3", "d", "e"]);
});

test("a branch sent between devices as it's to come is read back into its list's own order", () => {
  assert.deepEqual(rules.inOwnOrder(["x1", "x4", "x3", "x2"], [0, 3, 2, 1]), ["x1", "x2", "x3", "x4"]);
  // Nothing said, or something that can't be: as it came.
  for (const order of [undefined, [0, 1], "0123", [0, 1, 2, "3"], [0, 1, 2, NaN]]) assert.deepEqual(rules.inOwnOrder(["x1", "x4", "x3", "x2"], order), ["x1", "x4", "x3", "x2"]);
});

test("shuffle with no song on, or an empty queue, breaks nothing", () => {
  const empty = state([]);
  assert.deepEqual(rules.shuffleOn(empty, backwards), { queue: [], unshuffled: [], branches: [] });
  assert.equal(rules.mixBranch(empty, "Mix", backwards), null);
  assert.equal(rules.tended(empty), null);
});
