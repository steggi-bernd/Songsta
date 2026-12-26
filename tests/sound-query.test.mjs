/** Searching by tempo and key (src/lib/soundQuery.ts): what counts as one, and that text stays text. */
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const out = await build({ stdin: { contents: `export * from "./src/lib/soundQuery"; export { setLanguage } from "./src/lib/i18n";`, resolveDir: process.cwd(), loader: "ts" }, bundle: true, platform: "node", format: "esm", write: false });
const { soundQuery, soundFits, songFilter, searchSongs, askedText, soundLine, setLanguage } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const Am = { key: 9, minor: true };
const bpmOf = (q) => soundQuery(q)?.bpm ?? null;
const keysOf = (q) => soundQuery(q)?.keys ?? [];

test("a tempo is a number that says bpm: one, a range, or an end", () => {
  for (const q of ["120-130 bpm", "120–130 bpm", "120 – 130 BPM", "120—130bpm", "bpm 120-130", "bpm: 120–130", "130-120 bpm", "120 bis 130 bpm", "120 to 130 bpm", "１２０～１３０ bpm"])
    assert.deepEqual(bpmOf(q), { from: 120, to: 130 }, q);
  assert.deepEqual(bpmOf("124 bpm"), { from: 124, to: 124 });
  assert.deepEqual(bpmOf("bpm 124"), { from: 124, to: 124 });
  assert.deepEqual(bpmOf("123,6 bpm"), { from: 124, to: 124 });
  for (const q of [">120 bpm", ">= 120 bpm", "ab 120 bpm", "über 120 bpm", "120+ bpm", "from 120 bpm"]) assert.deepEqual(bpmOf(q), { from: 120, to: Infinity }, q);
  for (const q of ["<100 bpm", "≤ 100 bpm", "bis 100 bpm", "under 100 bpm"]) assert.deepEqual(bpmOf(q), { from: 0, to: 100 }, q);
});

test("a key: its place on the wheel, or its name in English or German", () => {
  for (const q of ["8A", "8a", "08A", "A minor", "a-Moll", "a moll", "Amin", "amoll"]) assert.deepEqual(keysOf(q), [Am], q);
  assert.deepEqual(keysOf("8B"), [{ key: 0, minor: false }]);
  assert.deepEqual(keysOf("12a"), [{ key: 1, minor: true }]);
  for (const q of ["F# minor", "f♯ minor", "F sharp minor", "fis-Moll", "11A", "Gb min"]) assert.deepEqual(keysOf(q), [{ key: 6, minor: true }], q);
  for (const q of ["E♭ major", "Eb major", "E flat major", "Es-Dur", "es dur"]) assert.deepEqual(keysOf(q), [{ key: 3, minor: false }], q);
  // German B is English B♭, and H is English B.
  assert.deepEqual(keysOf("B-Dur"), [{ key: 10, minor: false }]);
  assert.deepEqual(keysOf("H-Dur"), keysOf("B major"));
  assert.deepEqual(keysOf("b minor"), [{ key: 11, minor: true }]);
  assert.deepEqual(keysOf("Bb minor"), [{ key: 10, minor: true }]);
  // Several: any of them.
  assert.deepEqual(keysOf("8A, 9A 8A"), [Am, { key: 4, minor: true }]);
});

test("both together, with words beside them", () => {
  const q = soundQuery("rock 120–130 bpm in a-Moll");
  assert.deepEqual(q, { bpm: { from: 120, to: 130 }, keys: [Am], words: "rock" });
  assert.equal(soundQuery("120-130 bpm, 8A").words, "");
});

test("what only looks like it stays text", () => {
  for (const q of ["99", "120-130", "am", "I am", "13A", "0A", "U2", "B", "minor swing", "bpm", "1979 bpm", "8 a day", "Blink-182", "", "   ", "abba", "18a", "7 rings", "major tom"]) assert.equal(soundQuery(q), null, q);
});

const song = (title, bpm, key, minor) => ({ title, facts: bpm === undefined ? undefined : { bpm, key, minor, energy: 0.5, loudness: -10 } });
const o = { factsOf: (s) => s.facts, textFits: (s, text) => text.toLowerCase().split(/\s+/).filter(Boolean).every((w) => s.title.toLowerCase().includes(w)) };

test("songs fit by the whole beats a list shows; one not measured never does", () => {
  const asked = soundQuery("120-130 bpm");
  assert.equal(soundFits(song("", 119.6, 0, false).facts, asked), true);
  assert.equal(soundFits(song("", 119.4, 0, false).facts, asked), false);
  assert.equal(soundFits(song("", 130.4, 0, false).facts, asked), true);
  assert.equal(soundFits(undefined, asked), false);
  assert.equal(soundFits(song("", 0, 0, false).facts, soundQuery("< 90 bpm")), false, "no tempo found isn't a slow one");
  assert.equal(soundFits(song("", 90, -1, true).facts, soundQuery("8A")), false);
});

test("results: the ones that say so first, then the measured ones by tempo; a list keeps its order", () => {
  const songs = [song("Fast", 129, 9, true), song("Slow", 121, 9, true), song("Studio 8A", 90, 2, false), song("Elsewhere", 125, 2, false), song("Unmeasured")];
  assert.deepEqual(searchSongs(songs, "120-130 bpm", o).map((s) => s.title), ["Slow", "Elsewhere", "Fast"]);
  assert.deepEqual(searchSongs(songs, "8A", o).map((s) => s.title), ["Studio 8A", "Fast", "Slow"]);
  assert.deepEqual(searchSongs(songs, "8A 120-130 bpm fast", o).map((s) => s.title), ["Fast"]);
  assert.deepEqual(searchSongs(songs, "slow", o).map((s) => s.title), ["Slow"]);
  assert.deepEqual(songs.filter(songFilter("120-130 bpm", o)).map((s) => s.title), ["Fast", "Slow", "Elsewhere"]);
  assert.deepEqual(songs.filter(songFilter("else", o)).map((s) => s.title), ["Elsewhere"]);
});

test("says how it was read, and what a song measures", () => {
  assert.equal(askedText(soundQuery("a-moll 130-120 bpm")), "120–130 BPM · 8A A minor");
  assert.equal(askedText(soundQuery("ab 120 bpm")), "≥ 120 BPM");
  assert.equal(askedText(soundQuery("bis 90 bpm")), "≤ 90 BPM");
  assert.equal(askedText(soundQuery("124 bpm")), "124 BPM");
  assert.equal(soundLine(song("", 123.6, 9, true).facts), "124 BPM · 8A");
  assert.equal(soundLine(song("", 0, 0, false).facts), "8B");
  assert.equal(soundLine(song("", 90, -1, false).facts), "90 BPM");
  assert.equal(soundLine(undefined), "");
  setLanguage("de");
  assert.equal(askedText(soundQuery("8a")), "8A a-Moll");
  setLanguage("en");
});
