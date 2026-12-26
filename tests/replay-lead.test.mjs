// Replay's story of the day (src/lib/replayLead.ts): every story only when it's true of the stretch, another
// one the next day, the same one all day long; the year's chapters, the four weeks' climbers, and how a new
// artist's way in is counted on the phone (mobile/src/replayMeasured.ts).
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = await build({
  stdin: { contents: `import "./tests/all-languages"; export * from "./src/lib/replayLead"; export * from "./src/lib/replayWindow"; export { addReplaySpan } from "./src/lib/replayStats"; export { artistSteps, phoneStory } from "./mobile/src/replayMeasured"; export { setLanguage, LANGUAGES } from "./src/lib/i18n";`, resolveDir: root, loader: "ts" },
  bundle: true, platform: "node", format: "esm", write: false,
});
const R = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
afterEach(() => R.setLanguage("en"));

const MIN = 60_000;
const now = new Date(2026, 11, 22, 23, 30);
const at = (month, day, hour = 12, minute = 0, year = 2026) => new Date(year, month - 1, day, hour, minute).getTime();

function history() {
  const buckets = [];
  const listens = [];
  return {
    buckets,
    listens,
    play(when, id, { artist = "Band", album = "Album", length = 4 * MIN, count = 1, device } = {}) {
      for (let i = 0; i < count; i++) {
        const start = when + i * length;
        R.addReplaySpan(buckets, { id, title: id, artist, album, thumb: "" }, length, 1, start);
        listens.push({ at: start, id, title: id, artist, album, ms: length, ...(device ? { device, deviceName: device, deviceKind: "phone" } : {}) });
      }
      return this;
    },
    count(period, back = 0) {
      return R.rollingSummary(buckets, listens, period, back, now);
    },
  };
}
const kinds = (s, more) => R.leadStories(s, more).map((x) => x.kind);

test("an empty stretch has no story; any other ends its list with the plain one", () => {
  assert.deepEqual(R.leadStories(history().count("week")), []);
  const one = R.leadStories(history().play(at(12, 21, 12), "a").count("week"));
  assert.deepEqual(one.map((x) => x.kind), ["plain"]);
  assert.match(one[0].body, /Band/);
});

test("the night and the morning are told only when that much played then", () => {
  const night = history().play(at(12, 20, 22, 10), "a", { count: 15 }).play(at(12, 19, 15), "b", { count: 5 });
  const s = night.count("week");
  const story = R.leadStories(s).find((x) => x.kind === "night");
  assert.match(story.body, /^75%/);
  assert.ok(!kinds(s).includes("morning"));
  assert.ok(!kinds(history().play(at(12, 19, 15), "b", { count: 20 }).count("week")).includes("night"));
  assert.ok(kinds(history().play(at(12, 19, 6), "b", { count: 20 }).count("week")).includes("morning"));
});

test("a quiet day before and a loud one now: the big day needs three days with music", () => {
  const h = history().play(at(12, 17), "a", { count: 4 }).play(at(12, 18), "b", { count: 4 });
  assert.ok(!kinds(h.count("week")).includes("bigDay"));
  h.play(at(12, 20, 13), "c", { count: 30 });
  const story = R.leadStories(h.count("week")).find((x) => x.kind === "bigDay");
  assert.equal(story.day, "2026-12-20");
  assert.match(story.body, /Sunday/);
});

test("every day of the week, and one missing", () => {
  const h = history();
  for (let d = 16; d <= 21; d++) h.play(at(12, d), `s${d}`);
  assert.ok(!kinds(h.count("week")).includes("everyDay"));
  h.play(at(12, 22), "s22");
  assert.ok(kinds(h.count("week")).includes("everyDay"));
});

test("the tempo is told from six beats on, and only with both sides measured", () => {
  const s = history().play(at(12, 21), "a", { count: 5 }).count("week");
  const with_ = (tempo, tempoBefore) => R.leadStories(s, { tempo, tempoBefore, here: "PC" }).find((x) => x.kind === "tempo");
  assert.equal(with_(120, 117), undefined);
  assert.equal(with_(120, undefined), undefined);
  assert.equal(with_(128, 112).headline, "Faster than before.");
  assert.equal(with_(98, 112).headline, "Down a gear.");
  const songs = [{ id: "a", ms: 60 }, { id: "b", ms: 40 }];
  assert.equal(R.averageTempo(songs, (id) => (id === "a" ? 100 : undefined)), 100);
  assert.equal(R.averageTempo(songs, (id) => (id === "b" ? 100 : undefined)), undefined, "less than half of the time measured");
});

test("more or less is compared only with enough before it", () => {
  assert.equal(R.changeOf(10, undefined, 5), null);
  assert.equal(R.changeOf(10, 4, 5), null);
  assert.deepEqual(R.changeOf(15, 10, 5), { way: "up", percent: 50, by: 5 });
  assert.equal(R.changeOf(100, 101, 5).way, "same");
  assert.equal(R.changeOf(50, 100, 5).way, "down");
});

test("tomorrow another story opens, today the same one all day", () => {
  const story = (kind, weight) => ({ kind, weight, headline: kind, body: "" });
  const stories = [story("night", 0.9), story("climber", 0.7), story("repeat", 0.6), story("plain", 0)];
  let shown = [];
  const opened = [];
  for (const day of ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23"]) {
    const next = R.leadToday(stories, shown, day);
    const again = R.leadToday(stories, next.shown, day);
    assert.equal(again.first, next.first, "the same on every opening of a day");
    shown = next.shown;
    opened.push(stories[next.first].kind);
  }
  for (let i = 1; i < opened.length; i++) assert.notEqual(opened[i], opened[i - 1]);
  assert.equal(opened[0], "night", "the most striking one first");
  // What stopped being true gives way on the same day; the only one there may stay.
  const less = R.leadToday(stories.slice(1), [{ day: "2026-12-20", kind: "night" }], "2026-12-20");
  assert.equal(stories.slice(1)[less.first].kind, "climber");
  assert.equal(R.leadToday([story("plain", 0)], [{ day: "2026-12-19", kind: "plain" }], "2026-12-20").first, 0);
});

test("the days of a stretch: the year only where it's needed, and whole without ranges as on the phone", () => {
  const range = () => [R.rangeText("2026-12-16", "2026-12-22", now), R.rangeText("2025-12-23", "2026-12-22", now)];
  const [week, year] = range();
  assert.ok(!week.includes("2026"), week);
  assert.ok(year.includes("2025") && year.includes("2026"), year);
  const real = Intl.DateTimeFormat.prototype.formatRange;
  try {
    Intl.DateTimeFormat.prototype.formatRange = undefined;
    const [w, y] = range();
    assert.match(w, /16.*\s– .*22/);
    assert.match(y, /2025.*\s– .*2026/);
  } finally {
    Intl.DateTimeFormat.prototype.formatRange = real;
  }
});

test("a sentence ending in an abbreviation has one full stop", () => {
  R.setLanguage("de");
  const s = history().play(at(12, 21, 14), "a", { count: 40 }).count("week");
  const bodies = R.leadStories(s).map((x) => x.body);
  assert.ok(bodies.some((x) => /Std\.$/.test(x)), bodies.join(" | "));
  assert.ok(bodies.every((x) => !x.includes("..")), bodies.join(" | "));
});

test("the seasons, the other way round south of the equator", () => {
  assert.deepEqual([0, 3, 6, 9, 11].map((m) => R.seasonOf(m, "Europe/Berlin")), ["winter", "spring", "summer", "autumn", "winter"]);
  assert.deepEqual([0, 3, 6, 9, 11].map((m) => R.seasonOf(m, "Australia/Sydney")), ["summer", "autumn", "winter", "spring", "summer"]);
});

test("the year in chapters: runs of a season with their album; too little of the year has none", () => {
  const h = history();
  const albums = { 1: "Snow", 4: "Bloom", 7: "Heat", 10: "Leaves" };
  for (const [month, album] of Object.entries(albums)) h.play(at(Number(month), 10), album, { album, artist: album, count: Number(month) });
  const s = h.count("twelveMonths");
  const chapters = R.chaptersOf(s, "Europe/Berlin");
  assert.deepEqual(chapters.map((c) => c.season), ["winter", "spring", "summer", "autumn", "winter"]);
  assert.equal(chapters.reduce((n, c) => n + c.to - c.from, 0), s.monthRows.length, "every month in one of them");
  assert.deepEqual(chapters.slice(0, 4).map((c) => c.album?.name), ["Snow", "Bloom", "Heat", "Leaves"]);
  const text = R.chaptersText(s, chapters);
  assert.equal(text.headline, "Four seasons, four albums.");
  assert.match(text.body, /^October .*Leaves/);
  const little = history().play(at(12, 1), "a").count("twelveMonths");
  assert.equal(R.chaptersText(little, R.chaptersOf(little)), null);
});

test("the four weeks' headline and lines go by the places", () => {
  const mover = (name, from, to, rest = {}) => ({ key: name.toLowerCase(), name, thumb: "", from, to, ranks: [from, null, null, to], earlyMs: 10 * MIN, lateMs: 50 * MIN, ...rest });
  const movers = (rest) => ({ weeks: [], lines: [], risers: [], back: [], quieter: [], ...rest });
  assert.equal(R.moversHeadline(movers({ risers: [mover("Ada", 4, 1)] })), "Ada climbed to number 1.");
  assert.equal(R.moversHeadline(movers({ risers: [mover("Ada", null, 2)] })), "Ada came from nowhere to number 2.");
  assert.equal(R.moversHeadline(movers({ risers: [mover("Ada", null, 9)], back: [mover("Bo", null, 6)] })), "Bo is back.", "not in the top five is no climb");
  assert.equal(R.moversHeadline(movers({})), "Your top five held their places.");
  assert.equal(R.moverText("riser", mover("Ada", 4, 1)), "from number 4 to number 1");
  assert.equal(R.moverText("quieter", mover("Ada", 2, null)), "number 2 at first, lately not at all");
  assert.equal(R.moverText("riser", mover("Ada", 2, 2)), "10 min → 50 min", "the same place: the time says it");
});

test("a new artist's way in adds up to their plays, by day, by week and by month", () => {
  const h = history();
  for (let m = 1; m <= 11; m++) h.play(at(m, 5), "old", { artist: "Known" });
  h.play(at(12, 3), "n1", { artist: "New", count: 2 }).play(at(12, 18), "n2", { artist: "New", count: 3 }).play(at(12, 22), "n3", { artist: "New" });
  const steps = (period) => R.artistSteps(h.count(period), "new", h.listens, h.buckets);
  assert.deepEqual(steps("week").map((x) => x.plays), [0, 0, 3, 0, 0, 0, 1]);
  assert.deepEqual(steps("fourWeeks").map((x) => x.plays), [0, 2, 0, 4]);
  const year = steps("twelveMonths");
  assert.deepEqual(year.map((x) => [x.day.slice(0, 7), x.plays]), [["2026-11", 0], ["2026-12", 6]], "from the month before the first");
  assert.deepEqual(steps("all"), []);
});

test("the phone tells a stretch with its own rows: days for four weeks, months for all of it", () => {
  const h = history().play(at(10, 5), "a").play(at(12, 3), "b", { count: 2 }).play(at(12, 21), "c");
  const story = (period) => R.phoneStory(h.count(period), () => ({ codec: "FLAC", genre: "Rock" }), now);
  assert.equal(story("fourWeeks").pulse.length, 28);
  assert.equal(story("fourWeeks").pulse.reduce((n, r) => n + r.ms, 0), 12 * MIN);
  assert.ok(story("all").pulse.every((r) => r.unit === "month"));
  assert.deepEqual(story("week").pulse, []);
  assert.equal(story("week").data.plays, 1);
});

test("every language says every story without leaving a place open", () => {
  const h = history();
  for (let m = 1; m <= 11; m++) h.play(at(m, 5, 13), "old", { artist: "Known", album: "Old one", count: 20 });
  for (let d = 16; d <= 22; d++) h.play(at(12, d, 22), `n${d % 3}`, { artist: "New", album: "New one", count: d === 20 ? 40 : 8, device: d % 2 ? "Phone" : undefined });
  for (const { id } of R.LANGUAGES) {
    R.setLanguage(id);
    for (const period of R.ROLLING_PERIODS) {
      const s = h.count(period);
      const stories = R.leadStories(s, { tempo: 130, tempoBefore: 100, here: "PC" });
      assert.ok(stories.length > 2, `${id} ${period}`);
      for (const x of stories) assert.ok(x.headline.trim() && x.body.trim() && !/[{}]|undefined|NaN/.test(x.headline + x.body), `${id} ${x.kind}: ${x.headline} ${x.body}`);
      if (s.movers) assert.ok(!/[{}]/.test(R.moversHeadline(s.movers)));
    }
  }
});
