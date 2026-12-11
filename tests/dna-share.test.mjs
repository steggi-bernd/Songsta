// Song DNA shared with the phone (src/lib/dnaShare.ts, the "dna" document): a song's relatives travel short,
// named by the keys every device finds songs by; a document is read with care; two copies become the same
// one on every device, the later finding of a song winning; and the phone finds the songs it names.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const lib = fileURLToPath(new URL("../src/lib/", import.meta.url));
const out = await build({ stdin: { contents: `export * from "./dnaShare"; export { LIBRARY_DOC_KINDS, LIBRARY_DOCS, REQUIRED_LIBRARY_DOCS } from "./librarySync";`, resolveDir: lib, loader: "ts" }, bundle: true, platform: "node", format: "esm", write: false });
const d = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const SONGS = {
  "jf:aaa": { id: "jf:aaa", title: "Solar Wind", artist: "Mira Kestrel", duration: 251 },
  "jf:bbb": { id: "jf:bbb", title: "Keyhole", artist: "Mira Kestrel", duration: 203 },
  "local:ccc": { id: "local:ccc", title: "Night Ferry", artist: "Lumen Harbor", duration: 213.4 },
  "local:nameless": { id: "local:nameless", title: "", artist: "", duration: 0 },
};
const copyOf = (id) => SONGS[id];
const relative = (over = {}) => ({ id: "jf:bbb", passages: [{ a: 12.34, b: 40.06, length: 8.25, strength: 0.8, shift: 0 }], shared: 8.25, strength: 0.8, level: 4, kinship: "similar", shift: 0, weak: false, ...over });

test("a song's relatives travel short, named by sound keys; one without a key or a passage stays home", () => {
  const wire = d.wireRelatives(
    [
      relative(),
      relative({ id: "local:ccc", kinship: "transposed", shift: 7, level: 9, weak: true, shared: 20.04 }),
      relative({ id: "local:nameless" }),
      relative({ id: "jf:gone" }),
      relative({ id: "jf:aaa", passages: [] }),
    ],
    copyOf
  );
  assert.deepEqual(wire, [
    { k: "jf:bbb", n: "s", l: 4, d: 8.3, p: [[12.3, 40.1, 8.3]] },
    { k: "~lumen harbor|night ferry|213", n: "t", s: -5, l: 5, w: 1, d: 20, p: [[12.3, 40.1, 8.3]] },
  ]);
  assert.equal(d.wireRelatives(Array.from({ length: 20 }, () => relative()), copyOf).length, 12, "a dozen at most");
  assert.ok(d.sameRelatives(wire, JSON.parse(JSON.stringify(wire))));
  assert.ok(!d.sameRelatives(wire, wire.slice(1)));
  assert.ok(d.sameRelatives(undefined, undefined));
});

test("a document is read with care: what doesn't fit is left out", () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ k: `jf:r${i}`, n: "a", l: 3, d: 4, p: Array.from({ length: 30 }, (_, j) => [j, j, 1]) }));
  const doc = d.readDnaDoc({
    songs: {
      "jf:aaa": {
        at: 5,
        r: [
          { k: "jf:bbb", n: "v", s: 13, l: 0, w: 1, d: 3.333, p: [[1.04, 2.06, 3.01], [-1, 2, 3], [1, 2, 0], "x"] },
          { k: "jf:bbb", n: "q", l: 3, d: 1, p: [[1, 2, 3]] },
          { k: "", n: "s", l: 3, d: 1, p: [[1, 2, 3]] },
          { k: "jf:bbb", n: "s", l: 3, d: 1, p: [] },
        ],
      },
      "jf:many": { at: 6, r: many },
      ["__proto__"]: { at: 1, r: [] },
      ["x".repeat(400)]: { at: 1, r: [] },
      "jf:noat": { r: [] },
      "jf:negative": { at: -1, r: [] },
      "jf:norelatives": { at: 1, r: "no" },
    },
  });
  assert.deepEqual(Object.keys(doc.songs).sort(), ["jf:aaa", "jf:many"]);
  assert.deepEqual(doc.songs["jf:aaa"], { at: 5, r: [{ k: "jf:bbb", n: "v", s: 1, l: 1, w: 1, d: 3.3, p: [[1, 2.1, 3]] }] });
  assert.equal(doc.songs["jf:many"].r.length, 12);
  assert.equal(doc.songs["jf:many"].r[0].p.length, 12);
  assert.deepEqual(d.readDnaDoc(null), {});
  assert.deepEqual(d.readDnaDoc({ songs: [] }), {});
  assert.equal(Object.getPrototypeOf(doc.songs), Object.prototype, "nothing slipped into the prototype");
});

test("two copies become one: per song the later finding, the same on every device", () => {
  const a = { songs: { "jf:aaa": { at: 5, r: [{ k: "jf:bbb", n: "s", l: 3, d: 4, p: [[1, 2, 4]] }] }, "jf:x": { at: 1, r: [] } } };
  const b = { songs: { "jf:aaa": { at: 9, r: [] }, "jf:y": { at: 2, r: [] } } };
  const ab = d.mergeDnaDocs(a, b);
  assert.deepEqual(ab, d.mergeDnaDocs(b, a));
  assert.deepEqual(Object.keys(ab.songs).sort(), ["jf:aaa", "jf:x", "jf:y"]);
  assert.deepEqual(ab.songs["jf:aaa"], { at: 9, r: [] }, "found again later: the later finding");
  // Two findings of one moment: a fixed rule picks the same one on both sides.
  const p = { songs: { "jf:aaa": { at: 7, r: [{ k: "jf:bbb", n: "s", l: 2, d: 1, p: [[0, 0, 1]] }] } } };
  const q = { songs: { "jf:aaa": { at: 7, r: [{ k: "jf:bbb", n: "s", l: 4, d: 1, p: [[0, 0, 1]] }] } } };
  assert.deepEqual(d.mergeDnaDocs(p, q), d.mergeDnaDocs(q, p));
  assert.deepEqual(d.mergeDnaDocs({}, {}), {});
});

test("the document keeps the songs found last", () => {
  const songs = {};
  for (let i = 0; i < d.DNA_SONGS_MAX + 10; i++) songs[`jf:s${i}`] = { at: i, r: [] };
  const kept = d.mergeDnaDocs({ songs }, {});
  assert.equal(Object.keys(kept.songs).length, d.DNA_SONGS_MAX);
  assert.ok(!("jf:s0" in kept.songs) && !("jf:s9" in kept.songs), "the first ten found go");
  assert.ok(`jf:s${d.DNA_SONGS_MAX + 9}` in kept.songs);
  assert.deepEqual(d.readDnaDoc({ songs }), kept, "read or merged, the same songs stay");
});

test("the phone finds the songs a document names: by the server song's id, else by artist, title and length", () => {
  const phone = [
    { id: "jf:aaa", title: "Solar Wind", artist: "Mira Kestrel", duration: 251 },
    { id: "jf:bbb", title: "Keyhole", artist: "Mira Kestrel", duration: 203 },
    { id: "jf:ccc", title: "Night Ferry", artist: "Lumen Harbor", duration: 213 },
  ];
  const byKey = new Map();
  for (const t of phone) byKey.set(t.id, t);
  byKey.set("~lumen harbor|night ferry|213", phone[2]);
  const r = d.wireRelatives([relative(), relative({ id: "local:ccc", kinship: "transposed", shift: -2, weak: true }), relative({ id: "jf:gone-from-phone" })], (id) => SONGS[id] ?? { id });
  // The computer compared Solar Wind as a file of its own: the phone's server copy finds it by name.
  const doc = d.readDnaDoc({ songs: { "~mira kestrel|solar wind|251": { at: 3, r } } });
  const found = d.sharedRelativesOf(phone[0], doc, (key) => byKey.get(key));
  assert.deepEqual(
    found.map((x) => [x.track.id, x.kinship, x.shift, x.weak, x.level]),
    [
      ["jf:bbb", "similar", 0, false, 4],
      ["jf:ccc", "transposed", -2, true, 4],
    ],
    "a song the phone doesn't have is left out"
  );
  assert.deepEqual(found[0].passages, [{ a: 12.3, b: 40.1, length: 8.3 }]);
  assert.equal(d.sharedRelativesOf(phone[1], doc, (key) => byKey.get(key)), null, "not compared: nothing to say either way");
  // Found under its own id too, that one comes first.
  const both = d.mergeDnaDocs(doc, { songs: { "jf:aaa": { at: 1, r: [] } } });
  assert.deepEqual(d.sharedRelativesOf(phone[0], both, (key) => byKey.get(key)), []);
});

test("the dna document is one of the library's, merged like the others, and not one a service must have", () => {
  assert.ok(d.LIBRARY_DOCS.includes("dna"));
  assert.ok(![...d.REQUIRED_LIBRARY_DOCS].includes("dna"), "a service from before it isn't too old for the rest");
  const kind = d.LIBRARY_DOC_KINDS.dna;
  const read = kind.read({ songs: { "jf:aaa": { at: 2, r: [{ k: "jf:bbb", n: "l", l: 5, d: 30, p: [[0, 10, 30]] }] }, "": { at: 1, r: [] } } });
  assert.deepEqual(Object.keys(read.songs), ["jf:aaa"]);
  assert.deepEqual(kind.merge(read, { songs: { "jf:aaa": { at: 1, r: [] } } }), read, "the older finding loses");
});
