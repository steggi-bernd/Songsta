// Replay's new stories (2026-11-27, Codex's concept step 2): songs back after a long pause, artists heard for
// the first time — only when kept history reaches back past the pause — and headlines that take turns.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const out = await build({
  entryPoints: [fileURLToPath(new URL("../src/lib/replayStories.ts", import.meta.url))],
  bundle: true,
  format: "esm",
  write: false,
  logLevel: "silent",
});
const { comebacksOf, newFacesOf, historyReaches, variantIndex, periodId, PAUSE_DAYS } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

const DAY = 86_400_000;
const start = new Date(2026, 10, 1).getTime();
const song = (id, ms, plays = 3) => ({ id, title: id, artist: "A", thumb: "", ms, plays });

test("a song last heard 100 days before the month is back; one heard 30 days before isn't", () => {
  const last = { back: start - 100 * DAY, recent: start - 30 * DAY };
  const got = comebacksOf([song("back", 600_000), song("recent", 900_000), song("new", 900_000)], (id) => last[id], start, start - 400 * DAY);
  assert.deepEqual(got.map((c) => [c.id, c.days]), [["back", 100]]);
});

test("without history reaching back past the pause, nothing is a comeback and nobody is new", () => {
  const keptSince = start - 60 * DAY;
  assert.equal(historyReaches(keptSince, start), false);
  assert.deepEqual(comebacksOf([song("back", 600_000)], () => start - 50 * DAY, start, keptSince), []);
  assert.deepEqual(newFacesOf([{ key: "x", name: "X", ms: 3_600_000 }], () => false, start, keptSince), []);
  assert.deepEqual(newFacesOf([{ key: "x", name: "X", ms: 3_600_000 }], () => false, start, undefined), []);
  assert.equal(historyReaches(start - PAUSE_DAYS * DAY, start), true);
});

test("a brief listen isn't a comeback", () => {
  assert.deepEqual(comebacksOf([song("back", 40_000, 1)], () => start - 200 * DAY, start, start - 400 * DAY), []);
});

test("new faces: never heard before, with real time, ranked among all the period's artists", () => {
  const artists = [
    { key: "old", name: "Old", ms: 9_000_000 },
    { key: "fresh", name: "Fresh", ms: 4_000_000 },
    { key: "brief", name: "Brief", ms: 60_000 },
    { key: "unknown artist", name: "Unknown artist", ms: 8_000_000 },
  ];
  const got = newFacesOf(artists, (k) => k === "old", start, start - 365 * DAY);
  assert.deepEqual(got.map((a) => [a.name, a.rank]), [["Fresh", 2]]);
});

test("headlines take turns month by month and stay put on reopening; all of it keeps the first", () => {
  const nov = variantIndex("intro", "2026-11", 3);
  const dec = variantIndex("intro", "2026-12", 3);
  assert.notEqual(nov, dec);
  assert.equal(variantIndex("intro", "2026-11", 3), nov);
  assert.equal(variantIndex("intro", "all", 3), 0);
  assert.equal(variantIndex("intro", "2026-11", 1), 0);
  assert.notEqual(variantIndex("intro", "2026", 2), variantIndex("intro", "2027", 2));
});

test("the calendar period of each Replay period", () => {
  const now = new Date(2026, 0, 15);
  assert.equal(periodId("month", now), "2026-01");
  assert.equal(periodId("lastMonth", now), "2025-12");
  assert.equal(periodId("year", now), "2026");
  assert.equal(periodId("all", now), "all");
});
