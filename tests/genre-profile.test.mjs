import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const { outputFiles } = await build({ stdin: { contents: 'export * from "./src/lib/genreProfile"; export * from "./electron/acoustic-genre"; export * from "./src/lib/genres"', resolveDir: root }, bundle: true, format: "esm", write: false });
const { genreTerm, genreKey, classifyGenre, buildGenreProfiles, profileNames, creditGenres, enoughGenreCoverage, soundTags, suggestGenre, joinGenreFields } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64"));

test("all editorial nodes, parents, related links and normalized aliases resolve unambiguously", () => {
  const graph = JSON.parse(fs.readFileSync(new URL("../src/lib/genre-graph.json", import.meta.url)));
  assert.equal(graph.genres.length, 684);
  const done = new Set(), visiting = new Set();
  function visit(id) {
    if (done.has(id)) return;
    assert.ok(!visiting.has(id), "cycle involving " + id);
    visiting.add(id);
    const n = genreTerm(id);
    assert.equal(n?.id, id);
    n.parents.forEach(visit);
    for (const edge of n.related) assert.equal(genreTerm(edge.id)?.id, edge.id);
    for (const raw of [n.name, ...n.aliases]) assert.equal(genreTerm(raw)?.id, id, genreKey(raw));
    visiting.delete(id);
    done.add(id);
  }
  graph.genres.forEach(n => visit(n.id));
});

test("separate track evidence, album context, graph neighbors and unmapped raw tags", () => {
  const tag = joinGenreFields(["Liquid DnB", "Eigenes Etikett", "Liquid DnB"]);
  const p = classifyGenre(tag, { mb: [{ name: "Electronic", count: 50 }], wikidata: ["Liquid Drum & Bass"], at: 10 });
  assert.deepEqual(p.ranked.map(g => g.id), ["liquid-drum-and-bass"]);
  assert.deepEqual(p.ranked[0].evidence.map(e => [e.source,e.raw]), [["track","Liquid DnB"],["wikidata","Liquid Drum & Bass"]]);
  assert.deepEqual(p.unmapped, ["Eigenes Etikett"]);
  assert.deepEqual(classifyGenre("Trip Hop").ranked.map(g => g.id), ["trip-hop"]);
  assert.equal(genreTerm("Filmmusik").id, "film-score");
  assert.equal(classifyGenre("Singer/Songwriter; R&B/Soul").ranked.length, 2);
});

test("album consensus applies only to a consistent album and never crosses compilation artists or track IDs", () => {
  const track = (id, artist, genre) => ({ id, artist, album: "Shared name", title: "Intro", genre, albumArtist: "Label" });
  const a = track("a","One","Jazz Rap"), b = track("b","One");
  assert.deepEqual(profileNames(buildGenreProfiles([a,b]).get("b")), ["Jazz Rap"]);
  const mixed = buildGenreProfiles([a,b,track("c","Two","House")], { "label|shared name": { wikidata: ["Pop"] } });
  assert.deepEqual(mixed.get("b").ranked, []);
  assert.deepEqual(profileNames(mixed.get("c")), ["House"]);
  assert.deepEqual(profileNames(mixed.get("a")), ["Jazz Rap"]);
});

test("Replay shares time only between credible labels and suppresses poor coverage", () => {
  const totals = new Map();
  creditGenres(totals, classifyGenre("Klassik; Jazz; Private tag"), 6000);
  creditGenres(totals, classifyGenre(undefined, { wikidata: ["House"] }), 6000);
  assert.deepEqual([...totals], [["Classical",3000],["Jazz",3000]]);
  assert.equal(enoughGenreCoverage(6000,13000),false);
  assert.deepEqual(soundTags(1994, { bpm: 140, energy: 0.8, loudness: -8 }), ["1990s","High energy","140 BPM"]);
});

test("acoustic suggestions need agreement from independently tagged artists and abstain on disagreement", () => {
  const target = { id: "t", artist: "Owner", vector: [0,0] };
  const ex = (i, label, delta) => ({ id: String(i), artist: "Band " + i, genre: label, vector: [delta,delta] });
  const refs = [ex(1,"Trip Hop",0.02),ex(2,"Triphop",0.03),ex(3,"Trip-Hop",0.04),ex(4,"Jazz",0.6),ex(5,"Jazz",0.8)];
  assert.equal(suggestGenre(target, refs).id, "trip-hop");
  assert.equal(suggestGenre(target, refs.map(e => ({ ...e, artist: "Same Band" }))), null);
  assert.equal(suggestGenre(target, refs.map((e,i) => ({ ...e, vector:[0,0], genre: i % 2 ? "Rock" : "Jazz" }))), null);
});
