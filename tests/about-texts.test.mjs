// What Genius and the open databases say about a song and its artist, in the interface's language (src/lib/aboutTexts.ts).
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export { creditText, factsText, releasedText } from "./src/lib/aboutTexts"; export { countText } from "./src/lib/counts"; export { setLanguage } from "./src/lib/i18n"; import "./tests/all-languages";`, resolveDir: fileURLToPath(new URL("../", import.meta.url)), loader: "ts" },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const { creditText, factsText, releasedText, countText, setLanguage } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

test("kind, country and year in the interface's language; a person's year is the one they were born in", () => {
  setLanguage("de");
  assert.equal(factsText("Band · Germany · since 1994"), "Band · Deutschland · seit 1994");
  assert.equal(factsText("Artist · Netherlands · since 1989"), "Künstler · Niederlande · geboren 1989");
  assert.equal(factsText("Artist · United States · 1929–1988"), "Künstler · USA · 1929–1988");
  assert.equal(factsText("Band · Bergen"), "Band · Bergen", "a town keeps its name");
  assert.equal(factsText("since 2001"), "seit 2001");
  assert.equal(factsText(null), null);
  setLanguage("ja");
  assert.equal(factsText("Band · Japan · since 2001"), "バンド · 日本 · 2001年から");
  setLanguage("en");
  assert.equal(factsText("Band · Germany · since 1994"), "Band · Germany · since 1994");
  assert.equal(factsText("Artist · Germany · since 1994"), "Artist · Germany · born 1994");
});

test("singles and EPs counted in each language's way", () => {
  setLanguage("de");
  assert.equal(countText(1, "single or EP"), "1 Single oder EP");
  assert.equal(countText(3, "single or EP"), "3 Singles & EPs");
  setLanguage("ru");
  assert.equal(countText(2, "single or EP"), "2 сингла или EP");
  setLanguage("zh-Hans");
  assert.equal(countText(2, "single or EP"), "2 张单曲或 EP");
});

test("a release day and the credits' roles", () => {
  setLanguage("de");
  assert.equal(releasedText("March 8, 2024"), "8. März 2024");
  assert.equal(releasedText("May 1969"), "Mai 1969");
  assert.equal(releasedText("1969"), "1969");
  assert.equal(releasedText("Summer 1969"), "Summer 1969");
  assert.equal(releasedText(null), null);
  assert.equal(creditText("Written by"), "Geschrieben von");
  assert.equal(creditText("Mellotron"), "Mellotron", "a rare one as Genius says it");
  setLanguage("en");
  assert.equal(releasedText("March 8, 2024"), "March 8, 2024");
  assert.equal(creditText("Mixing Engineer"), "Mixing Engineer");
});
