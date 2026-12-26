// Names are compared by their letters, whatever script they're written in: "Кино" and "夜の傘" are names as "Night Ferry" is.
// Thrown away, two of them were alike or none at all: no facts, no cover and no moving cover for such an artist, and asked
// for by voice a list of that name was "nothing".
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { plain } from "../sync-server/playback.mjs";

const load = async (file) => {
  const out = await build({ entryPoints: [fileURLToPath(new URL(file, import.meta.url))], bundle: true, platform: "node", format: "esm", write: false, logLevel: "silent" });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
};
const facts = await load("../electron/artist-facts.ts");
const canvas = await load("../electron/canvas.ts");

test("an artist or album of any script is itself, and nobody else", () => {
  for (const name of ["Кино", "雨宮ゆき", "방탄소년단", "Ελευθερία Αρβανιτάκη", "أم كلثوم", "עידן רייכל", "ก้อง ห้วยไร่"]) {
    assert.ok(facts.norm(name), `${name} is a name`);
    assert.equal(facts.sameName(name, name.normalize("NFD")), true, name);
  }
  assert.equal(facts.sameName("Кино", "Ария"), false);
  assert.equal(facts.sameName("夜の傘", "千の門"), false);
  // Latin names as before.
  assert.equal(facts.norm("Beyoncé (Deluxe Edition)"), "beyonce");
  assert.equal(facts.sameName("Sigur Rós", "Sigur Ros"), true);
  assert.equal(facts.sameName("", "Кино"), false);
  assert.equal(facts.sameName("!!!", "???"), false);
});

test("a moving cover is looked for by names of any script", () => {
  assert.equal(canvas.normalizeForMatch("Группа крови (Remastered 2019)"), "группа крови");
  assert.equal(canvas.normalizeForMatch("Beyoncé feat. Jay-Z"), "beyonce");
  assert.notEqual(canvas.normalizeForMatch("夜の傘"), canvas.normalizeForMatch("千の門"));
  assert.equal(canvas.normalizeForMatch("…"), "");
});

test("a list with a name of any script can be asked for", () => {
  assert.equal(plain("  Мурзилка! "), "мурзилка");
  assert.equal(plain("Θάλασσα"), "θαλασσα");
  assert.equal(plain("ガラス"), plain("ガラス".normalize("NFD")));
  assert.equal(plain("Straße nach Süden"), "strasse nach suden");
  assert.equal(plain("Low_Orbit, Pt. 2"), "low orbit pt 2");
  assert.equal(plain("—"), "");
});
