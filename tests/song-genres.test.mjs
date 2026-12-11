// A song's genres chosen by hand (the user, 2026-12-05: "songs sollen individuell eingestuft werden können"):
// they win over the tags and the album's vote (src/lib/genreProfile.ts chosenProfile, applyChosenGenres), a name the
// genre graph doesn't know becomes a genre of the user's own, and they travel with the album edits
// (src/lib/librarySync.ts), the later choice for a song winning, so genre pages and mixes agree on every device.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const { outputFiles } = await build({
  stdin: {
    contents: 'export * from "./src/lib/genreProfile"; export { buildGenres } from "./src/lib/catalogBuild"; export * from "./src/lib/librarySync"; export { genreMixes } from "./src/lib/mixes";',
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const g = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64"));

const song = (id, genre, extra = {}) => ({ id, title: id, artist: `Artist ${id}`, album: `Album ${id}`, duration: 200, thumb: "", genre, ...extra });

test("a choice is the song's genre: the graph's genre by any spelling, a name of its own as given, nothing else", () => {
  const p = g.chosenProfile(["shoegaze", "Dream-Pop", "Krautgaze Deluxe", "Shoegaze", 7, ""]);
  assert.deepEqual(p.ranked.map((x) => x.name), ["Shoegaze", "Dream Pop", "Krautgaze Deluxe"]);
  assert.ok(p.ranked.every((x) => x.evidence[0].source === "user" && x.score === 1));
  assert.match(p.ranked[2].id, /^own:/, "a genre of the user's own");
  assert.deepEqual(p.unmapped, [], "the tags' other labels go");
  assert.equal(g.chosenProfile([]), null);
  assert.equal(g.chosenProfile(["  "]), null);
});

test("chosen genres win over tags and the album, under any copy's id, and move the song to its new genre page", () => {
  const tracks = [song("a", "Rock"), song("b", "Rock"), song("c", "Rock")];
  const local = { ...tracks[0], id: "local:a" };
  const profiles = g.applyChosenGenres(g.buildGenreProfiles(tracks), tracks, { "local:a": ["Shoegaze"], c: ["Krautgaze"] }, (t) => (t.id === "a" ? [t, local] : [t]));
  assert.deepEqual(g.profileNames(profiles.get("a")), ["Shoegaze"], "chosen under the other copy's id");
  assert.deepEqual(g.profileNames(profiles.get("b")), ["Rock"], "the others as found");
  const pages = g.buildGenres(tracks, profiles);
  const names = (key) => pages.find((p) => p.key === key)?.tracks.map((t) => t.id);
  assert.deepEqual(names("rock"), ["b"]);
  assert.deepEqual(names("shoegaze"), ["a"]);
  assert.deepEqual(names("krautgaze"), ["c"], "a genre of the user's own has its page");
  // Nothing chosen: the profiles as they were.
  const same = g.buildGenreProfiles(tracks);
  assert.equal(g.applyChosenGenres(same, tracks, {}), same);
});

test("a genre's mix follows the choices", () => {
  const tracks = Array.from({ length: 12 }, (_, i) => song(`s${i}`, "Rock"));
  const profiles = g.applyChosenGenres(g.buildGenreProfiles(tracks), tracks, Object.fromEntries(tracks.slice(0, 9).map((t) => [t.id, ["Shoegaze"]])));
  const mixes = g.genreMixes(tracks, 8, (t) => g.profileNames(profiles.get(t.id)));
  assert.deepEqual(mixes.map((m) => m.id), ["genre:shoegaze"], "nine songs make a mix; the three left in Rock don't");
  assert.equal(mixes[0].tracks.length, 9);
});

test("chosen genres travel with the album edits: read with care, the later choice for a song wins", () => {
  const doc = g.readAlbumEditsDoc({
    genres: {
      s1: { at: 10, v: ["shoegaze", "dream pop", "x".repeat(81), 3] },
      s2: { at: 20, v: [] },
      s3: { at: 30 },
      __proto__: { at: 1, v: ["Rock"] },
    },
  });
  assert.deepEqual(doc.genres.s1, { at: 10, v: ["shoegaze", "dream pop"] });
  assert.equal(doc.genres.s2, undefined, "an empty list says nothing");
  assert.deepEqual(doc.genres.s3, { at: 30 }, "taken back, with its moment");
  const merged = g.mergeAlbumEditsDocs({ genres: { s1: { at: 10, v: ["shoegaze"] }, s4: { at: 5, v: ["jazz"] } } }, { genres: { s1: { at: 12, v: ["ambient"] } } });
  assert.deepEqual(merged.genres, { s1: { at: 12, v: ["ambient"] }, s4: { at: 5, v: ["jazz"] } });
  // A store's copy and back.
  const { edits, stamps } = g.albumEditsFrom(merged);
  assert.deepEqual(edits.genres, { s1: ["ambient"], s4: ["jazz"] });
  assert.deepEqual(g.albumEditsDoc(edits, stamps, 0).genres, merged.genres);
  assert.ok(g.EDIT_FIELDS.includes("genres"));
});
