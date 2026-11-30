// The phone's Replay story (mobile/src/replayStory.ts): new to you, mostly which genre, how it sounded
// and where it came from, as the computer's slides say it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const mobile = fileURLToPath(new URL("../mobile/src/", import.meta.url));
const out = await build({ stdin: { contents: `export * from "./replayStory";`, resolveDir: mobile, loader: "ts" }, bundle: true, platform: "node", format: "esm", write: false, external: ["./stores/listens"] });
const { storyFacts, shareParts, pulseRows } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 10, 1);
const l = (id, day, ms = 200_000) => ({ id, at: T0 + day * DAY, ms, title: id, artist: "Band" });

test("new to you: the songs first played in the period, most played first; one heard before isn't", () => {
  const listens = [l("old", -10), l("old", 3), l("new1", 2), l("new2", 4), l("new2", 5), l("later", 40)];
  const f = storyFacts(listens, T0, T0 + 30 * DAY, () => undefined);
  assert.deepEqual(Array.from(f.fresh, (x) => x.id), ["new2", "new1"]);
  assert.equal(f.freshCount, 2);
  assert.equal(f.fresh[0].plays, 2);
});

test("genres, formats and sources, by time listened", () => {
  const facts = {
    "jf:a": { genre: "Rock; Indie Rock", codec: "FLAC", bitsPerSample: 24, sampleRate: 96000 },
    "jf:b": { genre: "Jazz", codec: "FLAC", bitsPerSample: 16, sampleRate: 44100 },
    "local:c": { genre: "Rock", codec: "MPEG 1 Layer 3" },
  };
  const listens = [l("jf:a", 1, 300_000), l("jf:b", 2, 100_000), l("local:c", 3, 200_000), l("ss:d", 4, 50_000)];
  const f = storyFacts(listens, T0, T0 + 30 * DAY, (id) => facts[id]);
  assert.deepEqual(Array.from(f.genres, ([g, ms]) => [g, ms]), [["Rock", 350_000], ["Indie Rock", 150_000], ["Jazz", 100_000]]);
  assert.equal(f.genreTotal, 600_000);
  assert.deepEqual({ ...f.formats }, { hires: 300_000, lossless: 100_000, lossy: 200_000 });
  assert.deepEqual({ ...f.sources }, { local: 200_000, jf: 400_000, ss: 50_000 });
});

test("a share bar: four parts and the rest", () => {
  const parts = shareParts([["a", 40], ["b", 30], ["c", 10], ["d", 10], ["e", 5], ["f", 5]], 100, "Other");
  assert.deepEqual(Array.from(parts, (p) => [p.label, p.share]), [["a", 0.4], ["b", 0.3], ["c", 0.1], ["d", 0.1], ["Other", 0.1]]);
  assert.deepEqual(Array.from(shareParts([], 0, "Other")), []);
});

test("the pulse: every day of this month up to today, quiet days included, with the day's longest song", () => {
  const now = new Date(2026, 10, 16, 20, 0);
  const at = (month, day, hour = 12) => new Date(2026, month, day, hour).getTime();
  const listens = [
    { id: "a", at: at(10, 3), ms: 100_000, title: "A", artist: "Band", thumb: "a.jpg" },
    { id: "b", at: at(10, 3, 18), ms: 300_000, title: "B", artist: "Band" },
    { id: "a", at: at(10, 9), ms: 50_000, title: "A", artist: "Band" },
    { id: "old", at: at(9, 30), ms: 999_000, title: "Old", artist: "Band" },
  ];
  const rows = pulseRows(listens, "month", now);
  assert.equal(rows.length, 16, "the 1st to the 16th");
  assert.ok(rows.every((r) => r.unit === "day"));
  assert.equal(rows[2].ms, 400_000);
  assert.equal(rows[2].top.id, "b", "the song played longest that day");
  assert.equal(rows[8].ms, 50_000);
  assert.equal(rows[0].ms, 0, "a quiet day stays in");
  assert.equal(rows[0].top, undefined);
  const last = pulseRows(listens, "lastMonth", now);
  assert.equal(last.length, 31, "all of October");
  assert.equal(last[29].ms, 999_000);
});

test("the pulse of a year goes by month; of all of it, the last twelve months", () => {
  const now = new Date(2026, 10, 16);
  const listens = [
    { id: "a", at: new Date(2026, 1, 10).getTime(), ms: 60_000, title: "A", artist: "Band" },
    { id: "a", at: new Date(2024, 5, 1).getTime(), ms: 60_000, title: "A", artist: "Band" },
  ];
  const year = pulseRows(listens, "year", now);
  assert.equal(year.length, 11, "January to November");
  assert.ok(year.every((r) => r.unit === "month"));
  assert.equal(year[1].ms, 60_000);
  const all = pulseRows(listens, "all", now);
  assert.equal(all.length, 12);
  assert.equal(new Date(all[0].at).getMonth(), 11, "from last December on");
  assert.equal(pulseRows([], "all", now).length, 1, "nothing played: this month alone");
});

test("the phone tells a song back after a long pause and an artist heard for the first time (2026-11-27)", () => {
  const listens = [
    { id: "old", at: T0 - 300 * DAY, ms: 200_000, title: "Old", artist: "Band" },
    { id: "back", at: T0 - 120 * DAY, ms: 200_000, title: "Back", artist: "Band" },
    { id: "back", at: T0 + 2 * DAY, ms: 200_000, title: "Back", artist: "Band" },
    { id: "soon", at: T0 - 20 * DAY, ms: 200_000, title: "Soon", artist: "Band" },
    { id: "soon", at: T0 + 3 * DAY, ms: 200_000, title: "Soon", artist: "Band" },
    { id: "n1", at: T0 + 4 * DAY, ms: 200_000, title: "N1", artist: "Newcomer" },
    { id: "n2", at: T0 + 5 * DAY, ms: 400_000, title: "N2", artist: "Newcomer" },
  ];
  const f = storyFacts(listens, T0, T0 + 30 * DAY, () => undefined);
  assert.deepEqual(f.comebacks.map((c) => [c.id, c.days]), [["back", 120]]);
  assert.deepEqual(f.newFaces.map((a) => [a.name, a.rank]), [["Newcomer", 1]]);
  // A phone with only this month's listens knows nothing of before: nothing back, nobody new.
  const fresh = storyFacts(listens.filter((x) => x.at >= T0), T0, T0 + 30 * DAY, () => undefined);
  assert.deepEqual([fresh.comebacks.length, fresh.newFaces.length], [0, 0]);
});

// The period before on the phone (2026-11-28): from the listens kept, only when they reach back past its start.
const beforeBundle = await build({ stdin: { contents: `export { phoneBefore } from "./replayStory";`, resolveDir: mobile, loader: "ts" }, bundle: true, platform: "node", format: "esm", write: false, external: ["./stores/listens"] });
const { phoneBefore } = await import(`data:text/javascript;base64,${Buffer.from(beforeBundle.outputFiles[0].text).toString("base64")}`);

test("the period before on the phone: last month's month before, last year, and none without history before it", () => {
  const now = new Date(2026, 11, 15);
  const at = (m, d, h = 12) => new Date(2026, m, d, h).getTime();
  const listen = (time, artist, id = "s1", ms = 20 * 60_000) => ({ id, at: time, ms, title: "T", artist });
  const october = [listen(at(9, 3), "Vela Moss", "a"), listen(at(9, 3, 20), "Vela Moss", "b"), listen(at(9, 17), "Juno Ferrar", "c"), listen(at(9, 31, 23), "Vela Moss", "a")];
  const lookup = (id) => (id === "c" ? undefined : { genre: "Jazz" });
  const all = [listen(at(8, 20), "Someone", "z"), ...october, listen(at(10, 2), "Vela Moss", "a")];
  const b = phoneBefore(all, "lastMonth", now, lookup);
  assert.equal(b.id, "2026-10");
  assert.equal(b.complete, true);
  assert.equal(b.totalMs, 80 * 60_000);
  assert.equal(b.activeDays, 3);
  assert.deepEqual(
    b.artists.map((a) => [a.name, a.ms / 60_000]),
    [
      ["Vela Moss", 60],
      ["Juno Ferrar", 20],
    ]
  );
  assert.equal(b.genreTotal, 60 * 60_000);
  // without anything kept before October, its beginning may be missing: nothing to compare
  assert.equal(phoneBefore(october, "lastMonth", now, lookup), undefined);
  assert.equal(phoneBefore(all, "all", now, lookup), undefined);
  const month = phoneBefore(all, "month", now, lookup);
  assert.equal(month.id, "2026-11");
  assert.equal(month.complete, false);
  assert.equal(phoneBefore([listen(new Date(2024, 5, 1).getTime(), "Old"), ...all], "year", now, lookup).id, "2025");
});
