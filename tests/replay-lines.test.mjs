// Codex's Replay lines chosen from the period's facts (2026-11-28): the facts in one shape, a concrete
// story before a general one, placeholders that must be there, month lines only for months, the same line
// on every opening.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const out = await build({
  entryPoints: [fileURLToPath(new URL("../src/lib/replayLines.ts", import.meta.url))],
  bundle: true,
  format: "esm",
  write: false,
  logLevel: "silent",
  loader: { ".json": "json" },
});
const { replayFacts, replayLine, replayHas } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const MIN = 60_000;
const from = new Date(2026, 10, 1).getTime();
const to = new Date(2026, 10, 30).getTime();
function input(over = {}) {
  return {
    totalMs: 600 * MIN,
    plays: 100,
    tracks: [
      { id: "a", ms: 120 * MIN, plays: 30, year: 1975 },
      { id: "b", ms: 100 * MIN, plays: 12, year: 1988 },
      { id: "c", ms: 80 * MIN, plays: 10, year: 2004 },
      { id: "d", ms: 300 * MIN, plays: 48, year: 2021 },
    ],
    artists: [
      { name: "X", ms: 400 * MIN },
      { name: "Y", ms: 200 * MIN },
    ],
    albums: [{ name: "Alpha", ms: 300 * MIN }],
    hours: Array.from({ length: 24 }, (_, h) => (h === 21 ? 200 * MIN : h === 8 ? 50 * MIN : 0)),
    days: [
      { date: "2026-11-07", ms: 300 * MIN },
      { date: "2026-11-08", ms: 200 * MIN },
      { date: "2026-11-10", ms: 100 * MIN },
    ],
    freshCount: 0,
    genres: [],
    genreTotal: 0,
    formats: { hires: 0, lossless: 500 * MIN, lossy: 100 * MIN },
    sources: { local: 600 * MIN, jf: 0, ss: 0 },
    comebacks: [],
    comebackCount: 0,
    newFaces: [],
    newFaceCount: 0,
    from,
    to,
    ...over,
  };
}

test("the facts: shares, the day with the most, weekends against weekdays per day the month had", () => {
  const f = replayFacts(input());
  assert.equal(f.minutes, 600);
  assert.equal(f.activeDays, 3);
  assert.equal(f.topTrackPlays, 48);
  assert.equal(f.secondTrackPlays, 30);
  assert.equal(f.peakHour, 21);
  assert.equal(f.largestDay, "2026-11-07");
  // 500 min over the month's 9 weekend days against 100 over its 21 weekdays
  const weekend = 500 / 9;
  const weekday = 100 / 21;
  assert.ok(Math.abs(f.weekendShare - weekend / (weekend + weekday)) < 1e-9);
  assert.equal(f.bestDayIsWeekend, true);
  assert.equal(f.distinctDecades, 4);
  assert.equal(f.yearGap, 46);
  assert.ok(Math.abs(f.losslessShare - 500 / 600) < 1e-9);
});

test("a concrete story goes before a general one, filled in", () => {
  const f = replayFacts(input());
  const line = replayLine("topTrack", f, "2026-11", { song: "Night Ferry", artist: "Lumen Harbor", plays: 48 });
  // 48 plays: "repeat" (≥10) and "loyal" (48% of plays) are both true; never a plain base line
  assert.ok(["topTrack.repeat", "topTrack.loyal"].includes(line.id), line.id);
  assert.ok(!/\{/.test(line.headline + line.body));
  const evening = replayLine("timeOfDay", f, "2026-11", { time: "21:00" });
  assert.equal(evening.id, "timeOfDay.evening");
});

test("a line whose placeholder is missing stays out; month lines only for a month; the same on every opening", () => {
  const f = replayFacts(input());
  const noSong = replayLine("topTrack", f, "2026-11", {});
  assert.ok(!noSong || !/\{song\}/.test(noSong.headline + noSong.body));
  for (let i = 0; i < 3; i++) assert.deepEqual(replayLine("intro", f, "2026-11"), replayLine("intro", f, "2026-11"));
  for (const year of ["2025", "2026", "2027"]) {
    const line = replayLine("intro", f, year);
    assert.ok(!/Monat|month/i.test(line.headline + line.body), line.id);
  }
});

test("the small month and the quiet cards", () => {
  const small = replayFacts(input({ totalMs: 40 * MIN, plays: 5, tracks: [{ id: "a", ms: 40 * MIN, plays: 5 }], artists: [{ name: "X", ms: 40 * MIN }] }));
  assert.equal(replayLine("intro", small, "2026-11").id, "intro.low");
  assert.equal(replayHas("decades", replayFacts(input({ tracks: [{ id: "a", ms: 600 * MIN, plays: 9 }] }))), false);
  assert.equal(replayHas("comeback", replayFacts(input())), false);
  // the weekend card wants four days with music at least
  assert.equal(replayHas("weekend", replayFacts(input())), false);
  const four = input({ days: [...input().days, { date: "2026-11-14", ms: 100 * MIN }], totalMs: 700 * MIN });
  assert.equal(replayHas("weekend", replayFacts(four)), true);
});

// The period before (2026-11-28): Codex's "Wieder ganz vorne", "Ein neuer Klang an der Spitze" and the change
// card ("Was sich verändert hat"): only with enough music in both periods, amounts only when both are over,
// genres only when both periods' genres are trusted; the card stays away in a language without its lines.
const withLanguage = await build({
  stdin: { contents: `export * from "./replayLines"; export { setLanguage } from "./i18n";`, resolveDir: fileURLToPath(new URL("../src/lib/", import.meta.url)), loader: "ts" },
  bundle: true,
  format: "esm",
  write: false,
  logLevel: "silent",
  loader: { ".json": "json" },
});
const L = await import(`data:text/javascript;base64,${Buffer.from(withLanguage.outputFiles[0].text).toString("base64")}`);

function periodBefore(over = {}) {
  return {
    id: "2026-10",
    complete: true,
    totalMs: 300 * MIN,
    activeDays: 6,
    artists: [
      { name: "x", ms: 120 * MIN },
      { name: "Z", ms: 90 * MIN },
    ],
    genres: [
      ["Jazz", 150 * MIN],
      ["Rock", 90 * MIN],
    ],
    genreTotal: 240 * MIN,
    ...over,
  };
}
const genred = {
  genres: [
    ["Rock", 300 * MIN],
    ["Jazz", 120 * MIN],
    ["Ambient", 60 * MIN],
  ],
  genreTotal: 480 * MIN,
};
const months = Array.from({ length: 12 }, (_, m) => `2026-${String(m + 1).padStart(2, "0")}`);

test("the period before: the same top artist again and a new top genre, as lines that take their turn", () => {
  const f = L.replayFacts(input({ ...genred, before: periodBefore() }));
  assert.equal(f.topArtistAgain, true);
  assert.equal(f.topGenreNew, true);
  assert.equal(f.comparable, true);
  assert.equal(f.beforeMinutes, 300);
  const artistIds = new Set(months.map((p) => L.replayLine("topArtist", f, p, { artist: "X", count: 2 })?.id));
  assert.ok(artistIds.has("topArtist.return"), [...artistIds].join());
  const genreIds = new Set(months.map((p) => L.replayLine("genre", f, p, { genre: "Rock", genreA: "Rock", genreB: "Ambient" })?.id));
  assert.ok(genreIds.has("genre.fresh"), [...genreIds].join());
  // Rock 30 % → 50 %, Jazz 50 % → 20 %, Ambient 0 → 10 %: this period's leaders first
  assert.deepEqual(
    f.genreShifts.map((g) => [g.genre, Math.round(g.before * 100), Math.round(g.now * 100)]),
    [
      ["Rock", 30, 50],
      ["Jazz", 50, 20],
      ["Ambient", 0, 10],
    ]
  );
});

test("the period before: too little music, someone else on top, the same genre, untrusted genres", () => {
  const thin = L.replayFacts(input({ ...genred, before: periodBefore({ totalMs: 40 * MIN }) }));
  assert.equal(thin.topArtistAgain, false);
  assert.equal(thin.topGenreNew, false);
  assert.equal(thin.comparable, false);
  assert.equal(thin.beforeMinutes, 0);
  assert.equal(L.replayFacts(input({ ...genred, before: periodBefore({ activeDays: 2 }) })).topArtistAgain, false);
  assert.equal(L.replayFacts(input({ ...genred, before: periodBefore({ artists: [{ name: "Q", ms: 200 * MIN }] }) })).topArtistAgain, false);
  assert.equal(L.replayFacts(input({ ...genred, before: periodBefore({ genres: [["rock", 200 * MIN]], genreTotal: 200 * MIN }) })).topGenreNew, false);
  const untrusted = L.replayFacts(input({ ...genred, before: periodBefore({ genreTotal: 100 * MIN }) }));
  assert.equal(untrusted.topGenreNew, false);
  assert.deepEqual(untrusted.genreShifts, []);
  // a month still running: who led may be said, amounts aren't compared
  const running = L.replayFacts(input({ ...genred, before: periodBefore({ complete: false }) }));
  assert.equal(running.topArtistAgain, true);
  assert.equal(running.comparable, false);
  assert.deepEqual(running.genreShifts, []);
  assert.equal(L.replayChange(running, "2026-10", "October"), null);
  // nothing before: no comparison at all
  const none = L.replayFacts(input(genred));
  assert.equal(none.topArtistAgain || none.topGenreNew || none.comparable, false);
});

test("the change card: which way the time went, both numbers, German and English only", () => {
  const up = L.replayChange(L.replayFacts(input({ before: periodBefore() })), "2026-10", "September");
  assert.match(up.id, /^change\.up\d$/);
  assert.match(up.headline, /September/);
  assert.match(up.body, /600/);
  assert.match(up.body, /300/);
  assert.match(L.replayChange(L.replayFacts(input({ before: periodBefore({ totalMs: 900 * MIN }) })), "2026-10", "September").id, /^change\.down\d$/);
  assert.match(L.replayChange(L.replayFacts(input({ before: periodBefore({ totalMs: 560 * MIN }) })), "2026-10", "September").id, /^change\.same\d$/);
  // the same line on every opening of the period
  const facts = L.replayFacts(input({ before: periodBefore() }));
  assert.deepEqual(L.replayChange(facts, "2026-10", "September"), L.replayChange(facts, "2026-10", "September"));
  L.setLanguage("de");
  try {
    const de = L.replayChange(facts, "2026-10", "September");
    assert.match(de.headline + de.body, /September/);
    assert.match(de.body, /Minuten/);
    L.setLanguage("fr");
    assert.equal(L.replayChange(facts, "2026-10", "septembre"), null);
  } finally {
    L.setLanguage("en");
  }
});

// An album run (2026-11-28, Codex's "Ein Album am Stück"): an album's songs heard of all it has; never for a
// compilation, a single or an album of three songs; "Fast von vorne bis hinten." from four fifths on.
test("an album run: songs heard of all, only for albums and EPs of four songs or more", () => {
  const album = (kind, n) => ({ kind, tracks: Array.from({ length: n }, (_, i) => ({ id: `t${i}` })) });
  const played = new Set(["t0", "t1", "t2", "t3", "t4", "t5", "t6", "t7", "t8", "x"]);
  assert.deepEqual(L.albumRunOf(album("album", 10), played), { heard: 9, total: 10 });
  assert.deepEqual(L.albumRunOf(album("ep", 4), played), { heard: 4, total: 4 });
  assert.equal(L.albumRunOf(album("compilation", 12), played), undefined);
  assert.equal(L.albumRunOf(album("single", 5), played), undefined);
  assert.equal(L.albumRunOf(album("album", 3), played), undefined);
  assert.equal(L.albumRunOf(undefined, played), undefined);
  // the same song twice on the album counts once
  assert.deepEqual(L.albumRunOf({ kind: "album", tracks: [{ id: "t0" }, { id: "t0" }, { id: "t1" }, { id: "t2" }, { id: "t3" }] }, played), { heard: 4, total: 4 });
});

test("an album run's line: from four fifths of the album on, by its id", () => {
  const full = L.replayFacts(input({ albumRun: { heard: 9, total: 10 } }));
  assert.equal(full.albumCompletion, 0.9);
  const line = L.replayLineOf("topAlbum.full", full, { album: "Night Ferry" });
  assert.equal(line.id, "topAlbum.full");
  assert.match(line.body, /Night Ferry/);
  assert.equal(L.replayLineOf("topAlbum.full", L.replayFacts(input({ albumRun: { heard: 7, total: 10 } })), { album: "Night Ferry" }), null);
  assert.equal(L.replayLineOf("topAlbum.full", L.replayFacts(input()), { album: "Night Ferry" }), null);
  // its placeholder is needed
  assert.equal(L.replayLineOf("topAlbum.full", full, {}), null);
  const ids = new Set(months.map((p) => L.replayLine("topAlbum", full, p, { album: "Night Ferry" })?.id));
  assert.ok(ids.has("topAlbum.full"), [...ids].join());
});
