/** The queue saved as a playlist (src/lib/queueToKeep.ts): which songs that is. */
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const out = await build({ entryPoints: ["src/lib/queueToKeep.ts"], bundle: true, platform: "node", format: "esm", write: false });
const { queueToKeep } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const q = (names) => names.split("").map((id) => ({ id }));
const ids = (list) => list.map((t) => t.id).join("");

test("the song playing and what comes next, not what was heard before", () => {
  assert.equal(ids(queueToKeep({ queue: q("abcde"), index: 2, lineEnd: 0, drawn: [] })), "cde");
  assert.equal(ids(queueToKeep({ queue: q("abcde"), index: 0, lineEnd: 3, drawn: [] })), "abcde");
});

test("each song once, where it comes first", () => {
  assert.equal(ids(queueToKeep({ queue: q("abacb"), index: 0, lineEnd: 0, drawn: [] })), "abc");
});

test("what follows by itself stays out, unless the queue is only that", () => {
  assert.equal(ids(queueToKeep({ queue: q("abcxyz"), index: 1, lineEnd: 0, drawn: ["x", "y", "z"] })), "bc");
  assert.equal(ids(queueToKeep({ queue: q("abcxyz"), index: 2, lineEnd: 0, drawn: ["x", "y", "z"] })), "cxyz");
  assert.equal(ids(queueToKeep({ queue: q("wxyz"), index: 1, lineEnd: 0, drawn: ["w", "x", "y", "z"] })), "xyz");
});

test("an empty queue is nothing", () => {
  assert.deepEqual(queueToKeep({ queue: [], index: 0, lineEnd: 0, drawn: [] }), []);
});
