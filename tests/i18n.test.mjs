// The interface's languages (src/lib/i18n.ts, src/locales): the English text is the key, a language
// says the same with the same placeholders, and what it doesn't have shows in English.
import assert from "node:assert/strict";
import { test, afterEach } from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const lib = fileURLToPath(new URL("../src/lib/", import.meta.url));
const out = await build({
  stdin: { contents: `
    export * from "./i18n";
    export * from "./counts";
    export * from "./replayCopy";
    export { plural } from "./format";
    export { REPLAY_HEADLINES } from "../locales/replay";
    export { COUNT_STATUS } from "../locales/countStatus";
    import { en } from "../locales/en";
    import { de } from "../locales/de";
    import { es } from "../locales/es";
    import { fr } from "../locales/fr";
    import { it } from "../locales/it";
    import { ja } from "../locales/ja";
    import { ptBR } from "../locales/pt-BR";
    import { ru } from "../locales/ru";
    import { zh } from "../locales/zh";
    export { de };
    export const dictionaries = { en, de, es, fr, it, ja, "pt-BR": ptBR, ru, "zh-Hans": zh };
  `, resolveDir: lib, loader: "ts" },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const { T, setLanguage, languageOf, currentLanguage, textLocale, de, LANGUAGES, storedLanguageChoice, storeLanguageChoice,
  dictionaries, countText, unitCount, plural, songCountStatus, REPLAY_HEADLINES, FIRST_HEARD, COUNT_STATUS, replayText, replayFirstHeard, replayWordLength, replayTextUnits, replayLineHeight,
} = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

afterEach(() => setLanguage("en"));

test("in English the text is its own key, with what's put into it", () => {
  assert.equal(T("Add to Liked Songs"), "Add to Liked Songs");
  assert.equal(T("Playing on {name}", { name: "Kitchen" }), "Playing on Kitchen");
  assert.equal(T("swipe.queue"), "Add to queue", "the few keys that aren't the text have their own English");
});

test("in German the same, and what it doesn't have shows in English", () => {
  setLanguage("de");
  assert.equal(currentLanguage(), "de");
  assert.equal(T("Add to Liked Songs"), "Zu den Lieblingssongs");
  assert.equal(T("Playing on {name}", { name: "Kitchen" }), "Läuft auf Kitchen");
  assert.equal(T("A text nobody translated {x}", { x: 1 }), "A text nobody translated 1");
  assert.equal(T("Second stream: what you start now plays here. {name} goes on by itself.", { name: "PC" }), "Zweiter Stream: Was du jetzt startest, spielt hier. PC läuft allein weiter.");
});

test("a value that isn't there leaves its place visible; a zero is a value", () => {
  assert.equal(T("Playing on {name}"), "Playing on {name}");
  assert.equal(T("Playing on {name}", { name: 0 }), "Playing on 0");
});

test("a system's locale means a language we have, or English", () => {
  assert.equal(languageOf("de_DE"), "de");
  assert.equal(languageOf("de-AT"), "de");
  assert.equal(languageOf("en-US"), "en");
  assert.equal(languageOf("fr_FR"), "fr");
  for (const [locale, expected] of Object.entries({ "es-MX": "es", "it-CH": "it", "ja-JP": "ja", "ru-RU": "ru", pt_BR: "pt-BR", pt: "pt-BR", "pt-PT": "en", zh_CN: "zh-Hans", "zh-SG": "zh-Hans", "zh-Hans": "zh-Hans", "zh-Hans-HK": "zh-Hans", "zh-Hant": "en", "zh-TW": "en", "zh-HK": "en", zh: "en", "sv-SE": "en" })) {
    assert.equal(languageOf(locale), expected, locale);
  }
  assert.equal(languageOf(""), "en");
  assert.equal(languageOf(null), "en");
});

test("dates in a sentence speak the interface's language, in the system's region when it speaks it too", () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const system = (language) => Object.defineProperty(globalThis, "navigator", { value: { language }, configurable: true, writable: true });
  try {
    system("en-GB");
    assert.equal(textLocale(), "en-GB");
    setLanguage("de");
    assert.equal(textLocale(), "de", "a German interface on an English system: German weekdays");
    system("de-AT");
    assert.equal(textLocale(), "de-AT");
    setLanguage("en");
    assert.equal(textLocale(), "en", "an English interface on a German system: English weekdays");
  } finally {
    if (real) Object.defineProperty(globalThis, "navigator", real);
    else delete globalThis.navigator;
  }
});

const holes = (s) => (s.match(/\{\w+\}/g) ?? []).sort();

test("a translation only uses placeholders its English text has", () => {
  for (const [language, dictionary] of Object.entries(dictionaries)) {
    for (const [key, text] of Object.entries(dictionary)) {
      assert.deepEqual(holes(text), holes(key), `${language}: ${key} -> ${text}`);
    }
  }
});

test("all nine language packs cover the imported key inventory, add only texts German has, without blanks or duplicate keys", () => {
  assert.equal(LANGUAGES.length, 9);
  assert.equal(Object.keys(dictionaries.en).length, 2045);
  const reference = Object.keys(dictionaries.en).sort();
  const imported = new Set(reference);
  for (const { id } of LANGUAGES) {
    const dictionary = dictionaries[id];
    assert.deepEqual(Object.keys(dictionary).filter(key => imported.has(key)).sort(), reference, id);
    // Texts newer than the import: German has every one, a translation may have them too, but none German lacks.
    assert.deepEqual(Object.keys(dictionary).filter(key => !imported.has(key) && !Object.hasOwn(de, key)), [], `${id}: texts German doesn't have`);
    assert.ok(Object.values(dictionary).every(value => typeof value === "string" && value.trim()), id);
    const path = new URL(`../src/locales/${id === "zh-Hans" ? "zh" : id}.ts`, import.meta.url);
    const keys = [...readFileSync(path, "utf8").matchAll(/^\s{2}"((?:[^"\\]|\\.)*)":/gm)].map(match => JSON.parse(`"${match[1]}"`));
    assert.equal(keys.length, new Set(keys).size, `${id}: duplicate keys`);
    setLanguage(id);
    assert.equal(T("Language"), dictionary.Language, `${id}: active dictionary`);
    assert.equal(T("No such message {count}", { count: 0 }), "No such message 0");
    assert.ok(!T("swipe.queue").startsWith("swipe."), id);
  }
  assert.ok(Object.keys(de).length > reference.length, "new local German messages survive the import");
});

test("every language choice persists, auto removes it, and unknown stored values stay automatic", () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const saved = new Map();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value), removeItem: key => saved.delete(key),
  } });
  try {
    for (const { id } of LANGUAGES) {
      storeLanguageChoice(id);
      assert.equal(storedLanguageChoice(), id);
    }
    storeLanguageChoice("auto");
    assert.equal(storedLanguageChoice(), "auto");
    saved.set("songsta.language", "unknown");
    assert.equal(storedLanguageChoice(), "auto");
    setLanguage("unknown");
    assert.equal(currentLanguage(), "en");
  } finally {
    if (real) Object.defineProperty(globalThis, "localStorage", real);
    else delete globalThis.localStorage;
  }
});

test("Brazilian and Simplified Chinese date formats follow only compatible system locales", () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const system = language => Object.defineProperty(globalThis, "navigator", { configurable: true, value: { language } });
  try {
    setLanguage("pt-BR");
    system("pt-PT");
    assert.equal(textLocale(), "pt-BR");
    system("pt_BR");
    assert.equal(textLocale(), "pt-BR");
    setLanguage("zh-Hans");
    system("zh-TW");
    assert.equal(textLocale(), "zh-Hans");
    system("zh-CN");
    assert.equal(textLocale(), "zh-CN");
    setLanguage("en");
    system("sv-SE");
    assert.equal(textLocale(), "en");
  } finally {
    if (real) Object.defineProperty(globalThis, "navigator", real);
    else delete globalThis.navigator;
  }
});

test("counts use full locale forms, including Russian, Chinese and Japanese", () => {
  setLanguage("ru");
  for (const [n, expected] of [[0, "0 треков"], [1, "1 трек"], [2, "2 трека"], [5, "5 треков"], [11, "11 треков"], [21, "21 трек"], [22, "22 трека"], [1.5, "1,5 трека"]]) {
    assert.equal(countText(n, "song"), expected);
    assert.equal(plural(n, T("song"), T("songs")), expected, "legacy callers use the same forms");
  }
  setLanguage("ja");
  assert.equal(countText(2, "song"), "2曲");
  assert.equal(plural(2, T("play"), T("plays")), "2回再生");
  setLanguage("zh-Hans");
  assert.equal(countText(2, "song"), "2 首歌曲");
  assert.equal(countText(2, "play"), "播放 2 次");
  setLanguage("fr");
  assert.equal(countText(0, "song"), `0 ${T("song")}`);
  setLanguage("en");
  assert.equal(unitCount(1, "minute"), "1 minute");
  assert.equal(unitCount(2, "minute"), "2 minutes");
  setLanguage("ru");
  assert.equal(unitCount(1, "minute"), "1 минута");
  assert.equal(unitCount(2, "minute"), "2 минуты");
  assert.equal(unitCount(5, "minute"), "5 минут");
});

test("Replay and count status catalogs have whole messages and matching placeholders in all languages", () => {
  for (const { id } of LANGUAGES) {
    for (const [key, message] of Object.entries(REPLAY_HEADLINES.en)) {
      assert.deepEqual(holes(REPLAY_HEADLINES[id][key]), holes(message), `${id}: ${key}`);
    }
    for (const [key, message] of Object.entries(COUNT_STATUS.en)) {
      assert.deepEqual(holes(COUNT_STATUS[id][key]), holes(message), `${id}: ${key}`);
    }
    for (const text of Object.values(FIRST_HEARD[id])) assert.deepEqual(holes(text), ["{count}"], id);
    setLanguage(id);
    assert.ok(!replayText("genreFocus", { genre: "Jazz" }).includes("{genre}"));
    assert.ok(!songCountStatus("imported", 2, { album: "A", name: "B" }).includes("{"));
    assert.ok(!replayFirstHeard(1).includes("{"));
    assert.ok(!replayFirstHeard(2).includes("{"));
  }
  setLanguage("en");
  assert.equal(replayFirstHeard(1), "1 song first heard here.");
  assert.equal(replayFirstHeard(2), "2 songs first heard here.");
  setLanguage("ru");
  assert.match(replayFirstHeard(21), /^21 трек впервые/);
  assert.match(replayFirstHeard(22), /^22 трека впервые/);
  assert.match(replayFirstHeard(25), /^25 треков впервые/);
  assert.ok(replayWordLength("你的音乐，你的故事。") < 5, "CJK can wrap between characters");
  assert.equal(replayTextUnits("你的音乐。"), 5, "CJK characters and punctuation take their full width");
  setLanguage("ja");
  assert.ok(replayLineHeight() > 1, "CJK fallback fonts need full line height");
});

test("every text of the screens has its German, apart from names that stay as they are", () => {
  const stays = new Set([
    "Automix", "Automix: {reason}", "Ctrl+F", "dB", "Discord", "Downloads", "Equalizer", "Esc", "Exportify", "exportify.net", "FFmpeg", "Genius", "HI-RES", "Hz",
    "Jellyfin", "Jellyfin{reach}", "MP3 192 kbps", "Navidrome", "Navidrome{reach}", "Playlist1.json", "RADIO", "Replay", "Songsta", "Songsta {APP_VERSION}", "Spotify",
    "Wikipedia", "YourLibrary.json", "{bandLabel} Hz", "+{range} dB", "−{range} dB", "AAC {kbps} kbps",
  ]);
  const root = fileURLToPath(new URL("..", import.meta.url));
  const files = [];
  (function walk(dir) {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(name) && !/\.d\.ts$/.test(name) && !p.includes("locales")) files.push(p);
    }
  })(join(root, "src"));
  (function walk(dir) {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(name)) files.push(p);
    }
  })(join(root, "mobile", "src"));
  const missing = new Set();
  for (const file of files) {
    for (const m of readFileSync(file, "utf8").matchAll(/\bT\("((?:[^"\\]|\\.)*)"/g)) {
      const key = JSON.parse(`"${m[1]}"`);
      if (!de[key] && !stays.has(key)) missing.add(key);
    }
  }
  assert.deepEqual([...missing], []);
});
