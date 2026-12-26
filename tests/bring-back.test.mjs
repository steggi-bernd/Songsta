// "Undo" (src/lib/bringBack.ts, queueCore.ts undoRemoval, libraryGroups.ts withGroupBack; one copy for both
// apps): what went comes back to its place, and nothing that happened since is lost.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const load = async (file) => {
  const out = await build({ entryPoints: [fileURLToPath(new URL(`../src/lib/${file}`, import.meta.url))], bundle: true, platform: "node", format: "esm", write: false });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
};
const [{ bringBack }, { undoRemoval }, { withGroupBack, withoutGroup, withNewGroup }] = await Promise.all(["bringBack.ts", "queueCore.ts", "libraryGroups.ts"].map(load));

const list = (s) => [...s];
const back = (now, before) => bringBack(list(now), list(before), (x) => x).join("");

test("what went stands where it stood", () => {
  assert.equal(back("ace", "abcde"), "abcde");
  assert.equal(back("bc", "abc"), "abc", "the first one, at the top");
  assert.equal(back("ab", "abc"), "abc", "the last one, at the end");
  assert.equal(back("", "abc"), "abc", "the whole list");
  assert.equal(back("abc", "abc"), "abc", "nothing went");
});

test("what joined or moved since stays as it is now", () => {
  assert.equal(back("acx", "abc"), "abcx");
  assert.equal(back("xca", "abc"), "xcab", "behind the one it stood behind, wherever that is now");
  assert.equal(back("cx", "abc"), "abcx", "nothing before it is left: the top");
});

test("a song in the list twice counts as two", () => {
  assert.equal(back("ab", "aba"), "aba");
  assert.equal(back("a", "aa"), "aa");
});

const songs = (s) => list(s).map((id) => ({ id }));
const state = (queue, more = {}) => ({ queue: songs(queue), index: 0, lineEnd: 0, unshuffled: null, branches: [], ...more });
const ids = (s) => s.queue.map((t) => t.id).join("");

test("the queue cleared and brought back at once is the queue as it was", () => {
  const before = state("abcde", { index: 1, lineEnd: 3, branches: [{ at: 1 }] });
  const after = { ...before, queue: songs("ab"), lineEnd: 0, branches: [] };
  assert.deepEqual(undoRemoval(after, before, after), before);
});

test("brought back later: what was asked for since stays first, by hand among by hand, and what was heard stays heard", () => {
  const before = state("abcd", { lineEnd: 2 }); // b was asked for
  const after = state("a");
  const now = state("ax", { lineEnd: 2 }); // x asked for since
  const undone = undoRemoval(now, before, after);
  assert.equal(ids(undone), "abxcd");
  assert.equal(undone.lineEnd, 3, "b and x, the two asked for");
  // Two songs on: b was heard in the meantime and doesn't come a second time.
  const later = undoRemoval({ ...state("abz"), index: 1 }, before, after);
  assert.equal(ids(later), "abcdz");
  assert.equal(later.index, 1);
});

test("another queue plays by now: nothing comes back into it", () => {
  assert.equal(undoRemoval(state("xyz"), state("abc"), state("a")), null);
});

test("a shuffled queue gets its own order back too", () => {
  const before = state("acb", { unshuffled: songs("abc") });
  const after = state("a", { unshuffled: songs("a") });
  const undone = undoRemoval(state("aq", { unshuffled: songs("aq") }), before, after);
  assert.deepEqual(undone.unshuffled.map((t) => t.id).sort(), list("abcq"));
});

test("a group dissolved comes back to its place, without what another group took in since", () => {
  let groups = withNewGroup(withNewGroup([], "g1", "One", ["album:a", "album:b"]), "g2", "Two", ["album:c", "album:d"]);
  const gone = groups[0];
  groups = withoutGroup(groups, "g1");
  assert.deepEqual(withGroupBack(groups, gone, 0).map((g) => g.id), ["g1", "g2"]);
  const taken = withNewGroup(groups, "g3", "Three", ["album:a", "album:x"]);
  assert.deepEqual(withGroupBack(taken, gone, 0)[0].items, ["album:b"]);
  assert.equal(withGroupBack(withGroupBack(groups, gone, 0), gone, 0).length, 2, "not twice");
  const all = withNewGroup(groups, "g3", "Three", ["album:a", "album:b"]);
  assert.equal(withGroupBack(all, gone, 0).length, 2, "nothing of it is left to bring back");
});
