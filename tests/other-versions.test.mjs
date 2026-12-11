// The same song found again (src/lib/otherVersions.ts; the user, 2026-12-04): a song by the same artist
// under the same name, or one Song DNA finds sharing most of itself, isn't something it "sounds like".
// It's this song on another release, another take of it, or a cover, and Klingt wie says which.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const lib = fileURLToPath(new URL("../src/lib/", import.meta.url));
const out = await build({ stdin: { contents: `export * from "./otherVersions";`, resolveDir: lib, loader: "ts" }, bundle: true, platform: "node", format: "esm", write: false });
const v = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let ids = 0;
const song = (title, artist = "Mira Kestrel", more = {}) => ({ id: `t${++ids}`, title, artist, duration: 240, ...more });

test("a song's name leaves out what its title says about the take and who's featured", () => {
  assert.equal(v.songName("Solar Wind (Live at the Harbor) - 2011 Remaster"), "solar wind");
  assert.deepEqual(v.takeWords("Solar Wind (Live at the Harbor) - 2011 Remaster"), ["Live at the Harbor", "2011 Remaster"]);
  assert.equal(v.songName("Keyhole (feat. Lumen Harbor)"), "keyhole");
  assert.equal(v.songName("Keyhole [Extended Mix]"), "keyhole");
  for (const take of ["Piano", "Slowed + Reverb", "Sped Up", "English", "Japanese Ver.", "Stripped"]) assert.deepEqual([v.songName(`Keyhole (${take})`), v.takeWords(`Keyhole (${take})`)], ["keyhole", [take]], take);
  assert.equal(v.songName("Keyhole - Piano"), "keyhole");
  // Brackets that belong to the name stay in it.
  assert.equal(v.songName("Keyhole (The Piano Upstairs)"), "keyhole the piano upstairs");
  assert.equal(v.songName("Goodbye (English Rain)"), "goodbye english rain");
  assert.equal(v.songName("Country Roads (Take Me Home)"), "country roads take me home");
  assert.equal(v.songName("Night Ferry (Part II)"), "night ferry part ii");
  assert.deepEqual(v.takeWords("Night Ferry"), []);
});

test("the same name and artist is the song on another release, unless a title names another take", () => {
  const plain = song("Solar Wind");
  assert.equal(v.otherVersionKind(plain, song("Solar Wind")), "release");
  assert.equal(v.otherVersionKind(plain, song("Solar Wind - 2011 Remaster")), "release");
  assert.equal(v.otherVersionKind(plain, song("Solar Wind (Album Version)")), "release");
  assert.equal(v.otherVersionKind(plain, song("Solar Wind (Live)")), "take");
  assert.equal(v.otherVersionKind(song("Solar Wind (Radio Edit)"), song("Solar Wind (Extended Mix)")), "take");
  assert.equal(v.otherVersionKind(plain, song("Solar Wind (Piano)")), "take");
  assert.equal(v.otherVersionKind(plain, song("Solar Wind (English)")), "take");
  assert.equal(v.otherVersionKind(plain, song("Solar Wind", "Mira Kestrel feat. Lumen Harbor")), "release");
});

test("another artist under the same name is a cover; Song DNA's 'version' makes it the song again whatever it's called", () => {
  const plain = song("Solar Wind");
  assert.equal(v.otherVersionKind(plain, song("Solar Wind", "Harbor Gulls")), "cover");
  assert.equal(v.otherVersionKind(plain, song("Sun Storm", "Harbor Gulls"), "version"), "take");
  assert.equal(v.otherVersionKind(plain, song("Sun Storm"), "version"), "take");
  assert.equal(v.otherVersionKind(plain, song("Sun Storm"), "similar"), null);
  assert.equal(v.otherVersionKind(plain, song("Sun Storm"), "transposed"), null);
  assert.equal(v.otherVersionKind(plain, song("Sun Storm")), null);
});

test("by name alone: the same artist and name, and either a take word or about the same length", () => {
  const seed = song("Solar Wind", "Mira Kestrel", { duration: 240 });
  const again = song("Solar Wind", "Mira Kestrel", { duration: 243 });
  const live = song("Solar Wind (Live)", "Mira Kestrel", { duration: 300 });
  const another = song("Solar Wind", "Mira Kestrel", { duration: 181 }); // two songs of one name
  const cover = song("Solar Wind", "Harbor Gulls", { duration: 240 });
  const copy = { ...seed }; // the song's own copy, told by `same`
  const byName = v.namesOf([seed, again, live, another, cover, copy, song("Keyhole")]);
  const found = v.namedVersions(seed, byName, (a, b) => a.id === b.id);
  assert.deepEqual(found.map((f) => [f.track.id, f.kind]), [[again.id, "release"], [live.id, "take"]]);
  assert.deepEqual(v.namedVersions(song(""), byName, () => false), []);
});

test("the words for each: the release's kind, the take's own words, cover or original by year", () => {
  const seed = song("Solar Wind", "Mira Kestrel", { year: 2015 });
  assert.equal(v.otherVersionLabel("release", song("Solar Wind"), seed, "album"), "On another album");
  assert.equal(v.otherVersionLabel("release", song("Solar Wind"), seed, "ep"), "On another EP");
  assert.equal(v.otherVersionLabel("release", song("Solar Wind"), seed, "single"), "As a single");
  assert.equal(v.otherVersionLabel("release", song("Solar Wind"), seed, "compilation"), "On a compilation");
  assert.equal(v.otherVersionLabel("release", song("Solar Wind"), seed), "On another release");
  assert.equal(v.otherVersionLabel("take", song("Solar Wind (Live at the Harbor)"), seed), "Another version · Live at the Harbor");
  assert.equal(v.otherVersionLabel("take", song("Sun Storm"), seed), "Another version");
  assert.equal(v.otherVersionLabel("cover", song("Solar Wind", "Harbor Gulls", { year: 2019 }), seed), "Cover");
  assert.equal(v.otherVersionLabel("cover", song("Solar Wind", "Harbor Gulls", { year: 2009 }), seed), "Original");
  assert.equal(v.otherVersionLabel("cover", song("Solar Wind", "Harbor Gulls", { year: 2019, originalYear: 2001 }), seed), "Original");
  assert.equal(v.otherVersionLabel("cover", song("Solar Wind", "Harbor Gulls"), seed), "Cover"); // no year: no original
});
