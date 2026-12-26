// Replay's rolling stretches (src/lib/replayWindow.ts): the last 7 days, 4 weeks and 12 months up to now, the
// ones before, each against the equally long one before it. Totals are measured per day; songs of a month the
// stretch cuts come from the listening history and never get more than the day was measured.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = await build({ stdin: { contents: `export * from "./src/lib/replayWindow"; export { addReplaySpan } from "./src/lib/replayStats"; export { summarizeBuckets } from "./src/lib/replaySummary";`, resolveDir: root, loader: "ts" }, bundle: true, platform: "node", format: "esm", write: false });
const { replayWindow, windowBefore, rollingSummary, albumRunIn, addReplaySpan, summarizeBuckets } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const MIN = 60_000;
const now = new Date(2026, 11, 22, 15, 0);
const at = (month, day, hour = 12, minute = 0, year = 2026) => new Date(year, month - 1, day, hour, minute).getTime();

/** A history as both stores keep it: every play measured in the month's bucket and written in the journal. */
function history() {
  const buckets = [];
  const listens = [];
  return {
    buckets,
    listens,
    play(when, id, { artist = "Band", album = "Album", length = 4 * MIN, heard = length, device, count = 1 } = {}) {
      for (let i = 0; i < count; i++) {
        const start = when + i * length;
        addReplaySpan(buckets, { id, title: id, artist, album, thumb: `art://${id}` }, heard, 1, start);
        listens.push({ at: start, id, title: id, artist, album, ms: length, ...(device ? { device, deviceName: device, deviceKind: "phone" } : {}) });
      }
      return this;
    },
  };
}

test("the week is the last 7 days up to today, whatever day it is; the ones before step back by 7", () => {
  const w = replayWindow("week", 0, now);
  assert.deepEqual([w.firstDay, w.lastDay, w.days, w.running], ["2026-12-16", "2026-12-22", 7, true]);
  const last = replayWindow("week", 1, now);
  assert.deepEqual([last.firstDay, last.lastDay, last.running], ["2026-12-09", "2026-12-15", false]);
  assert.equal(last.to, w.from, "no gap and nothing twice between them");
});

test("four weeks are 28 days, twelve months a year to the day", () => {
  const m = replayWindow("fourWeeks", 0, now);
  assert.deepEqual([m.firstDay, m.lastDay, m.days], ["2026-11-25", "2026-12-22", 28]);
  const y = replayWindow("twelveMonths", 0, now);
  assert.deepEqual([y.firstDay, y.lastDay, y.days], ["2025-12-23", "2026-12-22", 365]);
  assert.deepEqual([replayWindow("twelveMonths", 1, now).firstDay, replayWindow("twelveMonths", 1, now).lastDay], ["2024-12-23", "2025-12-22"]);
});

test("a change of the clocks doesn't move a day", () => {
  for (const day of [new Date(2026, 9, 27, 9), new Date(2026, 2, 31, 9)]) {
    const w = replayWindow("week", 0, day);
    assert.equal(w.days, 7);
    assert.equal(new Date(w.from).getHours(), 0);
  }
});

test("while it runs, the one before ends at the same time of day", () => {
  const before = windowBefore(replayWindow("week", 0, now), now);
  assert.equal(before.to, at(12, 15, 15) + 1);
  assert.equal(windowBefore(replayWindow("week", 1, now), now).to, replayWindow("week", 1, now).from, "one that's over is compared whole");
  assert.equal(windowBefore(replayWindow("all", 0, now), now), null);
});

test("a week counts its own days only, on both sides of a month's end", () => {
  const h = history().play(at(11, 28), "old").play(at(11, 30), "a").play(at(12, 1), "a").play(at(12, 3), "b");
  const s = rollingSummary(h.buckets, h.listens, "week", 0, new Date(2026, 11, 4, 12));
  assert.equal(s.totalMs, 16 * MIN - 0, "28 November to 4 December holds all four");
  const later = rollingSummary(h.buckets, h.listens, "week", 0, new Date(2026, 11, 6, 13));
  assert.equal(later.totalMs, 12 * MIN);
  assert.equal(later.plays, 3);
  assert.deepEqual(later.topPlayed.map((t) => [t.id, t.plays, t.ms]), [["a", 2, 8 * MIN], ["b", 1, 4 * MIN]]);
  assert.equal(later.topPlayed[0].thumb, "art://a", "the picture comes from the month's own count");
});

test("songs never get more than their day was measured", () => {
  // Two songs of ten minutes, but only ten minutes were heard that day.
  const h = history().play(at(12, 20), "a", { length: 10 * MIN, heard: 6 * MIN }).play(at(12, 20, 14), "b", { length: 10 * MIN, heard: 4 * MIN });
  const s = rollingSummary(h.buckets, h.listens, "week", 0, now);
  assert.equal(s.totalMs, 10 * MIN, "the total is the measured one");
  assert.equal(Math.round(s.tracks.reduce((sum, t) => sum + t.ms, 0)), 10 * MIN);
  assert.equal(Math.round(s.hours.reduce((a, b) => a + b, 0)), 10 * MIN);
  assert.equal(s.estimated, true);
});

test("skipped songs count in the total without becoming plays", () => {
  const h = history().play(at(12, 20), "a");
  addReplaySpan(h.buckets, { id: "skipped", title: "skipped", artist: "Band", album: "", thumb: "" }, 20_000, 0, at(12, 20, 13));
  const s = rollingSummary(h.buckets, h.listens, "week", 0, now);
  assert.equal(s.totalMs, 4 * MIN + 20_000);
  assert.equal(s.plays, 1);
});

test("the week before is compared at the same time of day, and only when it's covered", () => {
  const h = history().play(at(12, 1), "start").play(at(12, 15, 10), "morning").play(at(12, 15, 20), "evening").play(at(12, 22, 9), "today");
  const s = rollingSummary(h.buckets, h.listens, "week", 0, now);
  assert.equal(s.before.totalMs, 4 * MIN, "the evening of the 15th isn't held against an afternoon");
  assert.equal(s.before.plays, 1);
  assert.equal(s.before.detailed, true);
  const young = history().play(at(12, 12), "a").play(at(12, 20), "b");
  assert.equal(rollingSummary(young.buckets, young.listens, "week", 0, now).before, undefined, "nothing kept from the 9th on: no comparison");
  assert.equal(rollingSummary(young.buckets, young.listens, "week", 0, now).older, true);
});

test("twelve months: whole months as measured, the two cut Decembers from the history", () => {
  const h = history()
    .play(at(12, 10, 12, 0, 2025), "before", { count: 3 })
    .play(at(12, 28, 12, 0, 2025), "edge", { count: 2 })
    .play(at(7, 5), "summer", { artist: "Sun", album: "Beach", count: 10 })
    .play(at(12, 20), "now", { count: 1 });
  const s = rollingSummary(h.buckets, h.listens, "twelveMonths", 0, now);
  assert.equal(s.totalMs, 13 * 4 * MIN);
  assert.equal(s.plays, 13);
  assert.equal(s.monthRows.length, 13, "a December at each end");
  assert.deepEqual([s.monthRows[0].month, s.monthRows[0].days, s.monthRows[12].days], ["2025-12", 9, 22]);
  assert.equal(s.monthRows[7].album.name, "Beach");
  assert.equal(s.monthRows.reduce((sum, m) => sum + m.ms, 0), s.totalMs);
  assert.equal(s.monthRows.reduce((sum, m) => sum + m.days, 0), 365);
});

test("a song counted in the month but missing in the history isn't taken for new", () => {
  const h = history().play(at(12, 2), "known").play(at(12, 20), "known").play(at(12, 20, 13), "fresh");
  // The history lost its first line.
  const s = rollingSummary(h.buckets, h.listens.slice(1), "week", 0, now);
  assert.deepEqual(s.fresh.map((t) => t.id), ["fresh"]);
});

test("comebacks and new artists need history from well before the stretch", () => {
  const h = history().play(at(3, 1), "back", { artist: "Old" }).play(at(12, 20), "back", { artist: "Old" }).play(at(12, 21), "new", { artist: "New", count: 2 });
  const s = rollingSummary(h.buckets, h.listens, "week", 0, now);
  assert.deepEqual(s.comebacks.map((c) => c.id), ["back"]);
  assert.ok(s.comebacks[0].days > 270);
  assert.deepEqual(s.newFaces.map((a) => a.name), ["New"]);
  const young = history().play(at(12, 1), "x").play(at(12, 21), "new", { artist: "New", count: 2 });
  assert.equal(rollingSummary(young.buckets, young.listens, "week", 0, now).newFaces.length, 0);
});

test("the days: quiet ones stay in, the evening's share is told, each with its longest song", () => {
  const h = history().play(at(12, 8), "x").play(at(12, 16, 23), "late", { count: 2 }).play(at(12, 16, 12), "noon").play(at(12, 9, 12), "x");
  const s = rollingSummary(h.buckets, h.listens, "week", 0, now);
  assert.equal(s.dayRows.length, 7);
  assert.equal(s.dayRows[0].top.id, "late");
  assert.equal(Math.round(s.dayRows[0].nightMs / MIN), 8);
  assert.equal(s.dayRows[0].beforeMs, 4 * MIN);
  assert.equal(s.dayRows[1].ms, 0);
});

test("four weeks: who climbs, who comes back, who grows quieter", () => {
  const h = history()
    .play(at(8, 1), "r1", { artist: "Returned" })
    .play(at(11, 26), "q1", { artist: "Quiet", count: 6 })
    .play(at(12, 3), "s1", { artist: "Steady", count: 3 })
    .play(at(12, 10), "s2", { artist: "Steady", count: 3 })
    .play(at(12, 17), "s3", { artist: "Steady", count: 3 })
    .play(at(12, 18), "u1", { artist: "Climber", count: 9 })
    .play(at(12, 19), "r2", { artist: "Returned", count: 4 });
  const { movers } = rollingSummary(h.buckets, h.listens, "fourWeeks", 0, now);
  assert.deepEqual(movers.weeks.map((w) => [w.firstDay, w.lastDay]), [["2026-11-25", "2026-12-01"], ["2026-12-02", "2026-12-08"], ["2026-12-09", "2026-12-15"], ["2026-12-16", "2026-12-22"]]);
  assert.deepEqual(movers.risers.map((m) => m.name), ["Climber", "Steady"]);
  assert.deepEqual(movers.back.map((m) => m.name), ["Returned"]);
  assert.deepEqual(movers.quieter.map((m) => m.name), ["Quiet"]);
  const climber = movers.lines.find((m) => m.name === "Climber");
  assert.deepEqual(climber.ranks, [null, null, null, 1]);
  assert.ok(movers.lines.some((m) => m.name === "Quiet"), "who led the first week keeps a line");
});

test("an album in one go: different songs of it, one after the other, on one device", () => {
  const h = history();
  for (let i = 0; i < 6; i++) h.play(at(12, 20, 20) + i * 4 * MIN, `s${i}`, { album: "Night" });
  h.play(at(12, 20, 20, 1), "other", { album: "Else", device: "phone" });
  const run = albumRunIn(h.listens);
  assert.deepEqual([run.name, run.songs], ["Night", 6]);
  assert.equal(albumRunIn(h.listens.slice(0, 4)), undefined);
  const loop = history();
  for (let i = 0; i < 8; i++) loop.play(at(12, 20, 20) + i * 4 * MIN, "same", { album: "Night" });
  assert.equal(albumRunIn(loop.listens), undefined, "one song on repeat is no album");
});

test("all time is what the calendar view of it says", () => {
  const h = history().play(at(3, 1), "a").play(at(12, 20), "b", { count: 2 });
  const rolling = rollingSummary(h.buckets, h.listens, "all", 0, now);
  const all = summarizeBuckets(h.buckets, "all", now);
  for (const key of ["totalMs", "plays", "counts", "topPlayed", "days", "hours"]) assert.deepEqual(rolling[key], all[key], key);
  assert.equal(rolling.older, false);
  assert.equal(rolling.window.firstDay, "2026-03-01");
});

test("the 12 months, the weeks and all of it agree wherever they cover the same time", () => {
  const h = history();
  for (let d = 0; d < 28; d++) h.play(at(11, 25 + d, 8 + (d % 14)), `song${d % 9}`, { artist: `Artist ${d % 4}`, album: `Album ${d % 3}`, count: 1 + (d % 4) });
  const month = rollingSummary(h.buckets, h.listens, "fourWeeks", 0, now);
  const year = rollingSummary(h.buckets, h.listens, "twelveMonths", 0, now);
  assert.equal(month.totalMs, year.totalMs);
  assert.equal(month.plays, year.plays);
  assert.deepEqual(month.counts, year.counts);
  assert.deepEqual(month.days, year.days);
  assert.equal(month.dayRows.reduce((sum, d) => sum + d.ms, 0), month.totalMs);
});

test("nothing kept is an empty stretch, not an error", () => {
  for (const period of ["week", "fourWeeks", "twelveMonths", "all"]) {
    const s = rollingSummary([], [], period, 0, now);
    assert.equal(s.totalMs, 0);
    assert.equal(s.before, undefined);
    assert.equal(s.older, false);
  }
});
