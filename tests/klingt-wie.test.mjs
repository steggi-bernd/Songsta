// Klingt wie's line of shared passages (src/stores/songDna.ts): it's about other songs. The song itself found
// again (another release, another take, a cover) is listed on the page under Other takes and colours nothing,
// on the page, in the side panel or at the player (the user, 2026-12-11). And every page opens at its top.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const lib = fileURLToPath(new URL("../src/lib/", import.meta.url));
const stub = (contents) => ({ contents, resolveDir: lib, loader: "ts" });
async function load(contents, stubs) {
  const out = await build({
    stdin: { contents, resolveDir: lib, loader: "ts" },
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
    logLevel: "silent",
    plugins: [{ name: "stubs", setup: (b) => stubs.forEach(([filter, code]) => b.onLoad({ filter }, () => stub(code))) }],
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
}

const { likeRelatives, passageHere, versionKindOf } = await load(`export { likeRelatives, passageHere, versionKindOf } from "../stores/songDna";`, [
  [/[\\/]lib[\\/]persist\.ts$/, `const none = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined }; export const storage = none; export const lazyJSONStorage = () => none;`],
  [/[\\/]stores[\\/]catalog\.ts$/, `export const useCatalog = { getState: () => globalThis.__catalog, subscribe: () => () => undefined }; export const songKey = (id) => globalThis.__catalog.keys?.[id] ?? id; export const versionsOf = (t) => [t];`],
  [/[\\/]stores[\\/]muted\.ts$/, `export const isMuted = () => false; export const useMuted = { getState: () => ({ at: 0, tracks: [] }), subscribe: () => () => undefined };`],
  [/[\\/]lib[\\/]audio\.ts$/, `export const getPlaybackPosition = () => 0;`],
]);

const song = (id, title, artist = "Mira Kestrel", more = {}) => ({ id, title, artist, album: "Harbor Lights", duration: 200, thumb: "", ...more });
const relative = (id, kinship, from, length, more = {}) => ({ id, kinship, passages: [{ a: from, b: 0, length, strength: 0.95, shift: 0 }], shared: length, cover: length / 200, coverOther: length / 200, strength: 0.95, level: 4, shift: 0, weak: false, ...more });
/** The library: `shown` as its pages name the songs (album edits), `files` as their files do. */
function library(files, shown = files, keys = {}) {
  globalThis.__catalog = { tracks: shown, byId: new Map(files.map((t) => [t.id, t])), keys, loaded: true };
}
const ids = (list) => list.map((r) => r.id);

const seed = song("seed", "Solar Wind");
const live = song("live", "Solar Wind (Live at the Harbor)");
const single = song("single", "Solar Wind");
const cover = song("cover", "Solar Wind", "Harbor Gulls");
const demo = song("demo", "Sun Storm Sketch");
const other = song("other", "Night Ferry", "Lumen Harbor");
const third = song("third", "Keyhole", "Lumen Harbor");

beforeEach(() => library([seed, live, single, cover, demo, other, third]));

test("another release, another take, a cover and a song sharing most of itself are the song again; what's left is other songs", () => {
  const found = [relative("single", "version", 0, 200), relative("live", "long", 5, 60), relative("cover", "transposed", 10, 90), relative("demo", "version", 0, 180), relative("other", "similar", 40, 12), relative("third", "long", 100, 25)];
  assert.deepEqual(ids(likeRelatives(seed, found)), ["other", "third"]);
  assert.deepEqual(found.map((r) => versionKindOf(seed, r)), ["release", "take", "cover", "take", null, null]);
});

test("a name given by an album edit counts as well: nothing is listed as another take and drawn as a likeness too", () => {
  // Its file calls it by a track number; the library shows it under its name.
  const raw = song("single", "01 Solar Wind WEB");
  library([seed, raw, other], [seed, { ...raw, title: "Solar Wind" }, other]);
  const found = [relative("single", "long", 0, 90), relative("other", "similar", 40, 12)];
  assert.equal(versionKindOf(seed, found[0]), "release");
  assert.deepEqual(ids(likeRelatives(seed, found)), ["other"]);
  // The other way round: the song the page is about carries the edited name, or the queue still has the old one.
  const mine = song("seed", "track 7");
  library([mine, single, other], [{ ...mine, title: "Solar Wind" }, single, other]);
  for (const asked of [mine, { ...mine, title: "Solar Wind" }]) assert.deepEqual(ids(likeRelatives(asked, found)), ["other"]);
});

test("another copy of a song goes by the name its song is listed under", () => {
  const server = song("jf:copy", "solar_wind_live");
  library([seed, live, server], [seed, live], { "jf:copy": "live" });
  assert.deepEqual(likeRelatives(seed, [relative("jf:copy", "long", 0, 90)]), []);
});

test("a song that left the library isn't drawn, and the answer follows the library", () => {
  const found = [relative("other", "similar", 40, 12), relative("gone", "similar", 60, 12)];
  assert.deepEqual(ids(likeRelatives(seed, found)), ["other"]);
  assert.equal(likeRelatives(seed, found), likeRelatives(seed, found), "worked out once");
  library([seed, other], [seed, { ...other, title: "Solar Wind", artist: "Mira Kestrel" }]);
  assert.deepEqual(likeRelatives(seed, found), [], "renamed meanwhile");
  assert.deepEqual(likeRelatives(null, found), []);
});

test("at the player too: inside another take's passage it says nothing, inside another song's it names that one, in its colour", () => {
  const entry = { indexed: true, compared: 5, round: 0, relatives: [relative("single", "version", 0, 200), relative("other", "similar", 40, 12), relative("third", "long", 100, 25)] };
  assert.equal(passageHere(entry, 20, seed), null);
  assert.equal(passageHere(entry, 45, seed).relative.id, "other");
  assert.equal(passageHere(entry, 45, seed).color, "#fbbf24", "the first colour, as on the page");
  assert.equal(passageHere(entry, 110, seed).relative.id, "third");
});

test("the page, its line, the side panel and the player all ask for the same songs", () => {
  const page = readFileSync(`${root}src/views/SoundsLikeView.tsx`, "utf8");
  const rail = readFileSync(`${root}src/components/RightRail.tsx`, "utf8");
  assert.match(page, /likeRelatives\(seed, dna\?\.relatives \?\? \[\]\)/);
  assert.match(page, /versionKindOf\(seed, r\)/);
  assert.match(rail, /likeRelatives\(track, dna\.relatives\)/);
  assert.doesNotMatch(rail, /dna\?\.relatives\.filter/);
});

/* ------------------------------------------------------------ every page opens at its top */

const scroller = { scrollTop: 0 };
globalThis.document = { getElementById: (id) => (id === "view-scroll" ? scroller : null) };
const { useUI } = await load(`export { useUI } from "../stores/ui";`, []);
const ui = () => useUI.getState();
/** What App does before it paints a page. */
const shown = () => {
  if (ui().pendingScroll === null) return;
  scroller.scrollTop = ui().pendingScroll;
  ui().clearPendingScroll();
};

test("a page opened from far down another starts at its top; back and forward go where they were left", () => {
  ui().navigate({ name: "explore" });
  shown();
  scroller.scrollTop = 4000;
  ui().navigate({ name: "soundslike", param: "a" });
  shown();
  assert.equal(scroller.scrollTop, 0);
  scroller.scrollTop = 900;
  ui().navigate({ name: "soundslike", param: "b" });
  shown();
  assert.equal(scroller.scrollTop, 0, "another song's page");
  ui().goBack();
  shown();
  assert.equal(scroller.scrollTop, 900);
  ui().goBack();
  shown();
  assert.equal(scroller.scrollTop, 4000);
  ui().goForward();
  shown();
  assert.equal(scroller.scrollTop, 900);
});

test("Klingt wie asked for again from further down its page goes to the top; other pages stay where they are", () => {
  ui().navigate({ name: "soundslike", param: "c" });
  shown();
  scroller.scrollTop = 700;
  const past = ui().navPast.length;
  ui().navigate({ name: "soundslike", param: "c" });
  shown();
  assert.equal(scroller.scrollTop, 0);
  assert.equal(ui().navPast.length, past, "no step of its own");
  ui().navigate({ name: "explore" });
  shown();
  scroller.scrollTop = 700;
  ui().navigate({ name: "explore" });
  shown();
  assert.equal(scroller.scrollTop, 700);
});
