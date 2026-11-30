// Song DNA put for people (the user, 2026-11-27): a song with several matching passages comes up once,
// with a word for what the two songs are to each other; a family over one corner; the steps of an echo mix.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const out = await build({
  entryPoints: [fileURLToPath(new URL("../src/lib/songDna.ts", import.meta.url))],
  bundle: true,
  format: "esm",
  write: false,
  logLevel: "silent",
});
const { relativesOf, familyOf, nextLeg, passageAt, signedShift } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

const song = { seconds: 312, album: "aurora" };
const facts = new Map([
  ["var2", { seconds: 262, album: "vesper" }],
  ["weight", { seconds: 236, album: "orbit" }],
  ["green", { seconds: 274, album: "aurora" }],
  ["live", { seconds: 320, album: "live" }],
  ["faint", { seconds: 200, album: "paper" }],
]);
const of = (id) => facts.get(id);

test("a song with several passages comes up once, its passages inside in order", () => {
  const rel = relativesOf(
    [
      { id: "var2", a: 118, b: 151, length: 18, strength: 0.95, shift: 10 },
      { id: "weight", a: 125, b: 48, length: 22, strength: 0.9, shift: 0 },
      { id: "var2", a: 42, b: 70, length: 14, strength: 0.9, shift: 10 },
      { id: "var2", a: 200, b: 242, length: 12, strength: 0.88, shift: 10 },
    ],
    song,
    of
  );
  assert.deepEqual(rel.map((r) => r.id).sort(), ["var2", "weight"]);
  const var2 = rel.find((r) => r.id === "var2");
  assert.deepEqual(var2.passages.map((p) => p.a), [42, 118, 200]);
  assert.equal(var2.shared, 44);
});

test("overlapping matches at the same offset are one passage; at another offset they stay two", () => {
  const [r] = relativesOf(
    [
      { id: "weight", a: 100, b: 40, length: 12, strength: 0.85 },
      { id: "weight", a: 106, b: 46, length: 12, strength: 0.92 },
      { id: "weight", a: 104, b: 160, length: 10, strength: 0.8 },
    ],
    song,
    of
  );
  assert.equal(r.passages.length, 2);
  const long = r.passages.find((p) => p.b === 40);
  assert.equal(long.length, 18);
  assert.equal(long.strength, 0.92);
  // the shared time of this song counts the overlap once: 100..118
  assert.equal(r.shared, 18);
});

test("the kinship: another take, another key, the same album, one long passage, a like run of notes", () => {
  const rel = relativesOf(
    [
      { id: "live", a: 0, b: 4, length: 200, strength: 0.9, shift: 0 },
      { id: "var2", a: 42, b: 70, length: 14, strength: 0.9, shift: 10 },
      { id: "green", a: 0, b: 220, length: 16, strength: 0.86, shift: 0 },
      { id: "weight", a: 125, b: 48, length: 22, strength: 0.88, shift: 0 },
      { id: "faint", a: 160, b: 95, length: 10, strength: 0.8, shift: 0 },
    ],
    song,
    of
  );
  const kin = Object.fromEntries(rel.map((r) => [r.id, r.kinship]));
  assert.deepEqual(kin, { live: "version", var2: "transposed", green: "album", weight: "long", faint: "similar" });
  assert.equal(rel.find((r) => r.id === "var2").shift, -2, "10 semitones up is two down");
  assert.equal(rel[0].id, "live", "the closest comes first");
});

test("a short faint likeness is folded away", () => {
  const rel = relativesOf([{ id: "faint", a: 10, b: 20, length: 10, strength: 0.77 }], song, of);
  assert.equal(rel[0].weak, true);
  assert.equal(rel[0].level, 1);
});

test("shifts read the nearer way round", () => {
  assert.deepEqual([0, 1, 5, 6, 7, 10, 11, 12, -1].map(signedShift), [0, 1, 5, 6, -5, -2, -1, 0, -1]);
});

test("the family over one corner: relatives of relatives, not the song itself, linked through who", () => {
  const first = relativesOf(
    [
      { id: "var2", a: 42, b: 70, length: 14, strength: 0.9 },
      { id: "weight", a: 125, b: 48, length: 22, strength: 0.88 },
    ],
    song,
    of
  );
  const second = new Map([
    ["var2", [{ id: "seed", weak: false }, { id: "theme", weak: false }, { id: "weight", weak: false }, { id: "faint", weak: true }]],
    ["weight", [{ id: "theme", weak: false }, { id: "reentry", weak: false }]],
  ]);
  const family = familyOf("seed", first, second);
  const byId = Object.fromEntries(family.map((m) => [m.id, m]));
  assert.equal(byId.var2.depth, 1);
  assert.equal(byId.weight.depth, 1, "a relative of the song stays at depth 1 even if a relative also links it");
  assert.equal(byId.theme.depth, 2);
  assert.deepEqual([...byId.theme.via].sort(), ["var2", "weight"]);
  assert.equal(byId.reentry.depth, 2);
  assert.equal(byId.seed, undefined);
  assert.equal(byId.faint, undefined);
});

test("an echo mix steps on at a strong passage far enough into the song, never to another take or one it had", () => {
  const rel = relativesOf(
    [
      { id: "live", a: 0, b: 0, length: 250, strength: 0.95 },
      { id: "var2", a: 20, b: 50, length: 14, strength: 0.95 },
      { id: "var2", a: 118, b: 151, length: 18, strength: 0.9 },
      { id: "weight", a: 125, b: 48, length: 22, strength: 0.88 },
    ],
    song,
    of
  );
  // var2's passage at 20 s comes too soon after the start; the one at 118 s is taken
  assert.deepEqual(nextLeg(0, rel, new Set()), { id: "var2", leave: 118, enterNext: 151 });
  assert.deepEqual(nextLeg(0, rel, new Set(["var2"])), { id: "weight", leave: 125, enterNext: 48 });
  assert.equal(nextLeg(0, rel, new Set(["var2", "weight"])), null, "only another take is left");
  assert.equal(nextLeg(110, rel, new Set()), null, "nothing far enough after the song was entered");
});

test("where the playhead is inside a passage, the same spot in the other song", () => {
  const rel = relativesOf([{ id: "weight", a: 125, b: 48, length: 22, strength: 0.9 }], song, of);
  const at = passageAt(rel, 130.5);
  assert.equal(at.relative.id, "weight");
  assert.equal(at.there, 53.5);
  assert.equal(passageAt(rel, 147), null, "the passage's end is outside it");
});

test("short faint passages next to clear ones are left out; alone, the best of them stays", () => {
  const [r] = relativesOf(
    [
      { id: "weight", a: 30, b: 0, length: 60, strength: 1 },
      { id: "weight", a: 35, b: 4, length: 10, strength: 0.77, shift: 11 },
      { id: "weight", a: 48, b: 17, length: 10, strength: 0.78, shift: 9 },
    ],
    song,
    of
  );
  assert.deepEqual(r.passages.map((p) => [p.a, p.length]), [[30, 60]]);
  const [alone] = relativesOf(
    [
      { id: "faint", a: 35, b: 4, length: 10, strength: 0.77 },
      { id: "faint", a: 48, b: 17, length: 10, strength: 0.79 },
    ],
    song,
    of
  );
  assert.deepEqual(alone.passages.map((p) => p.a), [48]);
});

test("an echo mix at its change: paused it waits, and it goes over only into the song it planned for (Codex, 2026-11-30)", async () => {
  const { echoStep } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
  const at = (over) => echoStep({ playing: true, position: 80, leave: 80, nextLeg: "b", nextInQueue: "b", ...over });
  assert.equal(at({ position: 78 }), "wait");
  assert.equal(at({}), "change");
  // Paused right at the change, or moved there while paused: nothing happens till it plays again.
  assert.equal(at({ playing: false }), "wait");
  assert.equal(at({ playing: false, position: 95 }), "wait");
  // "Play next" put another song in between: that one isn't started at the other's passage.
  assert.equal(at({ nextInQueue: "c" }), "letGo");
  assert.equal(at({ nextInQueue: undefined }), "letGo");
  // The planned song isn't in the library any more.
  assert.equal(at({ nextLeg: undefined }), "letGo");
});
