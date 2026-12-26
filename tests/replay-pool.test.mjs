/** Replay's slides to choose from (src/lib/replayPool.ts) and what they're made of (src/lib/replayMoments.ts). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const dir = mkdtempSync(join(tmpdir(), "songsta-pool-"));
const outfile = join(dir, "pool.mjs");
await build({ stdin: { contents: `export * from "./src/lib/replayPool"; export { rollingSummary, replayWindow } from "./src/lib/replayWindow"; export { leadStories } from "./src/lib/replayLead"; export { replayFacts } from "./src/lib/replayLines"; export { addReplaySpan } from "./src/lib/replayStats";`, resolveDir: process.cwd(), loader: "ts" }, bundle: true, platform: "node", format: "esm", outfile, logLevel: "silent" });
const { slidePool, chooseSlides, slideRoom, energyThirds, songsByRow, rollingSummary, leadStories, replayFacts, addReplaySpan, CHARTS, TOLD } = await import(pathToFileURL(outfile).href);
test.after(() => rmSync(dir, { recursive: true, force: true }));

const NOW = new Date(2026, 11, 24, 21, 0);
const MIN = 60_000;
const at = (daysAgo, hour, minute = 0) => new Date(2026, 11, 24 - daysAgo, hour, minute).getTime();
const song = (id, artist, album = `${artist} LP`) => ({ id, title: `Song ${id}`, artist, album, thumb: "", source: "local" });
const play = (s, when, ms = 4 * MIN) => ({ ...s, at: when, ms, device: "" });
/** Every play measured in its month's bucket and written in the journal, as both stores keep it. */
const summaryOf = (listens, period = "fourWeeks") => {
  const buckets = [];
  for (const l of [...listens].sort((a, b) => a.at - b.at)) addReplaySpan(buckets, l, l.ms, 1, l.at);
  return rollingSummary(buckets, listens, period, 0, NOW);
};
const poolOf = (summary, more = {}) => {
  const stories = leadStories(summary, { here: "Here" });
  const facts = replayFacts({ totalMs: summary.totalMs, plays: summary.plays, tracks: summary.every, artists: summary.artists, albums: summary.albums, hours: summary.hours, days: summary.days, artistCount: summary.counts.artists, albumCount: summary.counts.albums, freshCount: summary.freshCount, genres: [], genreTotal: 0, formats: { hires: 0, lossless: 0, lossy: 0 }, sources: { local: 0, jf: 0, ss: 0 }, comebacks: summary.comebacks, comebackCount: summary.comebackCount, newFaces: summary.newFaces, newFaceCount: summary.newFaceCount, from: summary.window.from, to: summary.window.to - 1 });
  return slidePool({ summary, stories, facts, here: "Here", ...more });
};
const choice = (id, weight, about = [id]) => ({ id, weight, about });
const base = { period: "fourWeeks", totalMs: 600 * MIN, today: "2026-12-24", shown: [] };

test("nothing heard, no slides", () => {
  assert.deepEqual(poolOf(summaryOf([])), []);
});

test("every slide has an id of its own, a weight and, when told, words and a drawing", () => {
  const a = song("a", "Ann"), b = song("b", "Bob"), c = song("c", "Cid");
  const listens = [];
  for (let d = 0; d < 27; d++) for (let i = 0; i < 6; i++) listens.push(play([a, b, c][(d + i) % 3], at(d, 9 + i * 2)));
  const pool = poolOf(summaryOf(listens));
  assert.ok(pool.length > 10, `${pool.length} slides`);
  assert.equal(new Set(pool.map((x) => x.id)).size, pool.length);
  for (const x of pool) {
    assert.ok([...CHARTS, ...TOLD].includes(x.id), x.id);
    assert.ok(x.weight > 0 && x.weight < 1.3 && Number.isFinite(x.weight), `${x.id} ${x.weight}`);
    assert.equal(!!x.told, TOLD.includes(x.id), x.id);
    if (!x.told) continue;
    assert.ok(x.told.headline && x.told.body, x.id);
    assert.doesNotMatch(`${x.told.headline}${x.told.body}`, /[{}]|undefined|NaN|Invalid/, x.id);
  }
});

test("a song played on one day over and over tells of it, with that day lit", () => {
  const a = song("a", "Ann");
  const listens = Array.from({ length: 9 }, (_, i) => play(a, at(3, 10 + i)));
  listens.push(play(song("b", "Bob"), at(5, 10)));
  const x = poolOf(summaryOf(listens, "week")).find((s) => s.id === "oneDay");
  assert.equal(x.told.drawing.figure.value, 9);
  assert.deepEqual(x.told.drawing.days.filter((d) => d.on).map((d) => d.date), ["2026-12-21"]);
  assert.deepEqual(x.told.play.map((s) => s.id), ["a"]);
});

test("a song that went quiet is missed, one still played isn't", () => {
  const gone = song("g", "Gia"), here = song("h", "Hal");
  const listens = [];
  for (let i = 0; i < 12; i++) listens.push(play(gone, at(70 + i, 12)), play(here, at(70 + i, 14)));
  for (let i = 0; i < 6; i++) listens.push(play(here, at(i * 3, 14)));
  const x = poolOf(summaryOf(listens)).find((s) => s.id === "missed");
  assert.match(x.told.headline, /Song g/);
});

test("a row of days that ended counts what it had of the stretch, one still going all of it", () => {
  const a = song("a", "Ann");
  // Four weeks: from 27 November. Heard from the 15th to the 3rd of December, then now and then.
  const ended = [...Array.from({ length: 19 }, (_, i) => play(a, at(39 - i, 12))), play(a, at(6, 12))];
  const s = summaryOf(ended).moments.streak;
  assert.equal(s.firstDay, "2026-11-27");
  assert.equal(s.days, 7);
  const going = Array.from({ length: 40 }, (_, i) => play(a, at(i, 12)));
  assert.equal(summaryOf(going).moments.streak.days, 40);
});

test("the choice: the strongest, one about each thing, none under the line, as many as there's room", () => {
  const pool = [choice("album", 0.9), choice("repeat", 0.8, ["song:a"]), choice("oneDay", 0.7, ["song:a"]), choice("clock", 0.6), choice("sound", 0.2)];
  const { story, rest } = chooseSlides(pool, base);
  assert.deepEqual(story.map((x) => x.id), ["album", "repeat", "clock"]);
  assert.deepEqual(rest.map((x) => x.id), ["oneDay", "sound"]);
  const many = [...CHARTS].map((id, i) => choice(id, 0.9 - i / 100));
  assert.equal(chooseSlides(many, base).story.length, slideRoom("fourWeeks", base.totalMs));
  assert.equal(chooseSlides(many, { ...base, totalMs: 20 * MIN }).story.length, 2);
});

test("what the opening said isn't told again", () => {
  const pool = [choice("newFace", 0.9), choice("album", 0.5)];
  assert.deepEqual(chooseSlides(pool, { ...base, opening: "newArtist" }).story.map((x) => x.id), ["album"]);
});

test("today's slides stay while they're true; tomorrow others get their turn", () => {
  const pool = [...CHARTS].map((id, i) => choice(id, 0.9 - i / 50));
  const first = chooseSlides(pool, base);
  const ids = first.story.map((x) => x.id);
  // Later the same day another one got ahead: nothing jumps.
  const later = chooseSlides([choice("decades", 1.2), ...pool.filter((x) => x.id !== "decades")], { ...base, shown: first.shown });
  assert.deepEqual(later.story.map((x) => x.id), ids);
  assert.equal(later.shown, first.shown, "nothing to write when nothing changed");
  const next = chooseSlides(pool, { ...base, today: "2026-12-25", shown: first.shown });
  assert.ok(next.story.filter((x) => !ids.includes(x.id)).length >= 2, next.story.map((x) => x.id).join());
  assert.deepEqual(next.shown.map((x) => x.day), ["2026-12-25", "2026-12-24"]);
  // One that isn't true any more makes room for another.
  const gone = chooseSlides(pool.filter((x) => x.id !== ids[0]), { ...base, shown: first.shown });
  assert.equal(gone.story.length, ids.length);
});

test("the five songs come after what's about the stretch and before what's about single songs", () => {
  const { story, five } = chooseSlides([choice("clock", 0.9), choice("album", 0.8), choice("repeat", 0.7), choice("movers", 0.6)], base);
  assert.deepEqual(story.map((x) => x.id), ["movers", "album", "repeat", "clock"]);
  assert.equal(five, 2);
  assert.equal(chooseSlides([choice("album", 0.8)], base).five, 1);
});

test("the library's thirds need enough measured songs", () => {
  assert.equal(energyThirds(Array(29).fill(0.5)), undefined);
  assert.deepEqual(energyThirds([...Array.from({ length: 30 }, (_, i) => i / 30), undefined]), [10 / 30, 20 / 30]);
});

test("a song counted on another device is found here by its name", () => {
  const find = songsByRow([{ id: "jf:1", title: "Tide", artist: "Ann" }, { id: "local:x", title: "Other", artist: "Bob" }]);
  assert.equal(find({ id: "local:9", title: "tide", artist: "ann" }).id, "jf:1");
  assert.equal(find({ id: "jf:1", title: "Tide (renamed)", artist: "Ann" }).id, "jf:1", "renamed since: its id says it");
  assert.equal(find({ id: "local:x", title: "Tide", artist: "Ann" }).id, "jf:1", "the same path on another computer is another song");
  assert.equal(find({ id: "z", title: "No", artist: "One" }), undefined);
});

test("mostly quiet music says so, by the library's own thirds", () => {
  const listens = Array.from({ length: 30 }, (_, i) => play(song(`s${i % 6}`, `A${i % 4}`), at(i % 20, 12)));
  const energy = { s0: 0.1, s1: 0.1, s2: 0.15, s3: 0.1, s4: 0.9, s5: 0.5 };
  const x = poolOf(summaryOf(listens), { energyOf: (row) => energy[row.id], thirds: [0.3, 0.7] }).find((s) => s.id === "mood");
  assert.equal(x.told.drawing.rows[0].strong, true);
  assert.equal(Math.round(x.told.drawing.rows.reduce((sum, r) => sum + r.share, 0) * 100), 100);
});
