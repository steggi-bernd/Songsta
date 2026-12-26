/** The A–Z rails' letters and where each begins (src/lib/azLetters.ts). */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";

const { outputFiles } = await build({ entryPoints: ["src/lib/azLetters.ts"], bundle: true, format: "cjs", write: false, platform: "node" });
const module = { exports: {} };
new Function("module", "exports", "require", outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
const { azLetter, azStops, nearestStop, stopAt } = module.exports;

test("a name files under its first letter without accents, digits and signs under #", () => {
  assert.equal(azLetter("Night Ferry"), "N");
  assert.equal(azLetter("  éclair"), "E");
  assert.equal(azLetter("Ärzte"), "A");
  assert.equal(azLetter("10cc"), "#");
  assert.equal(azLetter("...And Then"), "#");
  assert.equal(azLetter(""), "#");
  // What sorts among O and L stands under O and L, not in a "#" in the middle of them.
  assert.equal(azLetter("Øya"), "O");
  assert.equal(azLetter("Łódź"), "L");
  assert.equal(azLetter("Æther"), "A");
  // One letter, also where a capital is written as two.
  assert.equal(azLetter("ßig"), "S");
  assert.equal(azLetter("Кино"), "#");
});

test("each letter with where it begins, # where the list has it", () => {
  const stops = azStops(["10cc", "Abba", "Air", "Beck", "Zoe"]);
  assert.equal(stops[0].letter, "#");
  assert.equal(stops[0].at, 0);
  assert.deepEqual(stops[1], { letter: "A", at: 1 });
  assert.deepEqual(stops[2], { letter: "B", at: 3 });
  assert.deepEqual(stops[3], { letter: "C", at: null });
  assert.deepEqual(stops.at(-1), { letter: "Z", at: 4 });
  assert.equal(stops.length, 27);
  // Other scripts come after the letters, and a list can have both.
  const both = azStops(["10cc", "Abba", "Кино", "Мумий"]);
  assert.deepEqual([both[0], both.at(-1)], [{ letter: "#", at: 0 }, { letter: "#", at: 2 }]);
  assert.equal(both.length, 28);
  assert.equal(azStops(["Abba", "Beck"]).length, 26);
});

test("a # among the letters is no stretch of its own", () => {
  const stops = azStops(["Abba", "Þeyr", "Beck"]);
  assert.equal(stops.length, 26);
  assert.deepEqual(stops[1], { letter: "B", at: 2 });
});

test("a list that runs backwards has its rail run backwards", () => {
  const stops = azStops(["Zoe", "Beck", "Abba", "10cc"], true);
  assert.deepEqual(stops[0], { letter: "Z", at: 0 });
  assert.deepEqual(stops.at(-2), { letter: "A", at: 2 });
  assert.deepEqual(stops.at(-1), { letter: "#", at: 3 });
});

test("a letter without anything leads to the nearest one that has something", () => {
  const stops = azStops(["Abba", "Beck", "Frank", "Zoe"]);
  assert.equal(nearestStop(stops, 1), 1);
  assert.equal(nearestStop(stops, 2), 1); // C: B is nearer than F
  assert.equal(nearestStop(stops, 3), 1); // D: B and F just as near, the earlier one
  assert.equal(nearestStop(stops, 4), 5); // E: F
  assert.equal(nearestStop(stops, 25), 25);
  assert.equal(nearestStop([{ at: null }, { at: null }], 0), null);
});

test("the letter a list is at, going by what is at its top", () => {
  const stops = azStops(["Abba", "Air", "Beck", "Zoe"]);
  assert.equal(stopAt(stops, -1), null);
  assert.equal(stopAt(stops, 0), 0);
  assert.equal(stopAt(stops, 1), 0);
  assert.equal(stopAt(stops, 2), 1);
  assert.equal(stopAt(stops, 99), 25);
});
