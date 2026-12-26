// Dates, numbers and plurals (src/lib/formats.ts): each formatter is made once, and says what toLocale… says.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = await build({
  stdin: { contents: `export * from "./src/lib/formats"; export { setLanguage } from "./src/lib/i18n"; import "./tests/all-languages";`, resolveDir: root, loader: "ts" },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const F = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

test("in every language the words are toLocale…'s own", () => {
  const days = [{ day: "numeric", month: "short", year: "numeric" }, { month: "long", year: "numeric" }, { weekday: "long", day: "numeric", month: "long" }];
  for (const language of ["de", "en", "fr", "ja", "ru", "pt-BR", "zh-Hans", "it", "es"]) {
    F.setLanguage(language);
    for (const at of [0, 1e12, Date.now(), -5e11, NaN]) for (const options of days) assert.equal(F.dateText(at, options), new Date(at).toLocaleDateString(language, options));
    const clock = { hour: "2-digit", minute: "2-digit" };
    assert.equal(F.dateText(new Date(1e12), clock), new Date(1e12).toLocaleTimeString(language, clock));
    for (const n of [0, 1, 2, 5, 21, 1234.5, 1e7, -3]) {
      assert.equal(F.numberText(n), n.toLocaleString(language));
      assert.equal(F.pluralRule(n), new Intl.PluralRules(language).select(n));
    }
  }
});

test("a formatter is made once per language and kind, not once per row", () => {
  F.setLanguage("de");
  const Real = Intl.DateTimeFormat;
  let made = 0;
  Intl.DateTimeFormat = function (...args) {
    made++;
    return new Real(...args);
  };
  try {
    for (let i = 0; i < 2000; i++) F.dateText(1e12 + i * 86_400_000, { day: "2-digit", month: "2-digit", year: "2-digit" });
  } finally {
    Intl.DateTimeFormat = Real;
  }
  assert.equal(made, 1);
});
