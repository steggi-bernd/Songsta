import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import fs from "node:fs";
import path from "node:path";
import { pureReplay, replayStatsHarness, song, timestamp, seeded, permutations, plain } from "./qa-replay-harness.mjs";

const qa = await pureReplay();
const bucketsOf = (ms, plays = 1, at = timestamp, t = song()) => { const buckets = []; qa.addReplaySpan(buckets, t, ms, plays, at); return buckets; };
const total = (buckets) => qa.summarizeBuckets(buckets, "all").totalMs;
const doc = (at, epoch, ms) => ({ devices: { pc: { at, epoch, name: "PC", buckets: bucketsOf(ms) } } });

test("Replay: 12,000 deterministic events agree with an independent calendar/album/hour oracle", () => {
  const random = seeded();
  const events = [];
  const buckets = [];
  for (let i = 0; i < 12_000; i++) {
    const date = new Date(2024 + Math.floor(random() * 3), Math.floor(random() * 12), 1 + Math.floor(random() * 28), Math.floor(random() * 24), Math.floor(random() * 60));
    const n = Math.floor(random() * 400);
    const event = { at: date.getTime(), ms: 1 + Math.floor(random() * 400_000), plays: random() > 0.25 ? 1 : 0, track: song(`jf:${n}`, { artist: `Artist ${n % 23}`, album: `Album ${n % 41}` }) };
    events.push(event); qa.addReplaySpan(buckets, event.track, event.ms, event.plays, event.at);
  }
  for (const now of [new Date(2024, 1, 29, 23), new Date(2025, 0, 1), new Date(2026, 11, 31)]) for (const period of ["month", "lastMonth", "year", "all"]) {
    const y = now.getFullYear(), m = now.getMonth();
    const from = period === "month" ? new Date(y, m, 1).getTime() : period === "lastMonth" ? new Date(y, m - 1, 1).getTime() : period === "year" ? new Date(y, 0, 1).getTime() : -Infinity;
    const to = period === "lastMonth" ? new Date(y, m, 1).getTime() : period === "year" ? new Date(y, m + 1, 1).getTime() : period === "month" ? new Date(y, m + 1, 1).getTime() : Infinity;
    const selected = events.filter((e) => e.at >= from && e.at < to);
    const hours = Array(24).fill(0), days = new Map(), albums = new Map();
    for (const e of selected) {
      const d = new Date(e.at); const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      hours[d.getHours()] += e.ms; days.set(day, (days.get(day) ?? 0) + e.ms);
      const key = `${e.track.album}|${e.track.artist}`; albums.set(key, (albums.get(key) ?? 0) + e.ms);
    }
    const s = qa.summarizeBuckets(buckets, period, now);
    assert.equal(s.totalMs, selected.reduce((n, e) => n + e.ms, 0), `${period} time`);
    assert.equal(s.plays, selected.reduce((n, e) => n + e.plays, 0), `${period} plays`);
    assert.deepEqual(plain(s.hours), hours);
    assert.deepEqual(plain(s.days), [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, ms]) => ({ date, ms })));
    for (const a of s.albums) assert.equal(a.ms, albums.get(`${a.name}|${a.artist}`));
    // The phone's slides take a counted stretch as it is, whatever days it holds.
    const phone = qa.phoneStory({ ...qa.rollingSummary(buckets, [], "all", 0, now), ...s }, () => undefined, now);
    assert.equal(phone.data.totalMs, s.totalMs); assert.equal(phone.input.plays, s.plays);
    assert.deepEqual(plain(phone.input.hours), hours);
  }
});

test("Replay: all 120 delivery orders preserve each epoch exactly once and use its latest version", () => {
  const versions = [doc(1, 1, 40), doc(2, 1, 50), doc(3, 2, 7), doc(4, 2, 10), doc(5, 3, 3)];
  for (const order of permutations(versions)) {
    const merged = order.reduce((state, update) => qa.mergeReplayDocs(state, update), { devices: {} });
    assert.equal(total(qa.snapshotBuckets(merged.devices.pc)), 63, `delivery order ${order.map((d) => d.devices.pc.at)}`);
    const twice = order.reduce((state, update) => qa.mergeReplayDocs(state, update), merged);
    assert.equal(total(qa.snapshotBuckets(twice.devices.pc)), 63, "retry is idempotent");
  }
});

test("Replay: 500 partition/merge/subtract trials conserve time, plays, hours and source objects", () => {
  const random = seeded(32);
  for (let trial = 0; trial < 500; trial++) {
    const a = bucketsOf(1 + Math.floor(random() * 500_000), Math.floor(random() * 4));
    const b = bucketsOf(1 + Math.floor(random() * 500_000), Math.floor(random() * 4));
    const before = JSON.stringify([a, b]);
    const combined = qa.combineBuckets(a, b);
    assert.equal(total(combined), total(a) + total(b));
    const restored = qa.summarizeBuckets(qa.combineBuckets(combined, b, -1), "all");
    const original = qa.summarizeBuckets(a, "all");
    assert.equal(restored.totalMs, original.totalMs); assert.equal(restored.plays, original.plays);
    assert.deepEqual(plain(restored.hours), plain(original.hours));
    assert.equal(JSON.stringify([a, b]), before);
  }
});

test("Replay: 2,000 malformed JSON shapes never throw and cannot introduce non-finite totals", () => {
  const random = seeded(99);
  const atoms = [null, true, false, 0, -1, "", "bad", [], {}];
  for (let i = 0; i < 2000; i++) {
    const pick = () => atoms[Math.floor(random() * atoms.length)];
    const raw = { devices: { pc: { at: timestamp, buckets: [{ month: i % 2 ? "2026-11" : pick(), tracks: pick(), artists: pick(), albums: pick(), hours: pick(), days: pick() }], previous: pick() } } };
    const read = qa.readReplayDoc(raw);
    const stats = qa.summarizeBuckets(qa.bucketsWithSnapshots([], [], read), "all");
    assert.ok(Number.isFinite(stats.totalMs) && stats.totalMs >= 0);
    assert.ok(stats.hours.every(Number.isFinite));
  }
});

test("Replay: dictionary-shaped names do not change prototypes or disappear from totals", async () => {
  const isolated = await pureReplay();
  const buckets = [];
  isolated.addReplaySpan(buckets, song("local:special", { artist: "constructor" }), 1000, 1, timestamp);
  assert.equal(total(buckets), 1000);
  assert.ok(Object.hasOwn(buckets[0].artists, "constructor"));
  assert.equal(buckets[0].artists.constructor.ms, 1000);
  assert.equal(vm.runInContext("Object.ms", isolated.context), undefined);
});

test("Replay: invalid span timestamps and play counts cannot poison an otherwise valid month", () => {
  const buckets = bucketsOf(1000);
  for (const invalid of [{ ms: NaN, plays: 1, at: timestamp }, { ms: 20, plays: Infinity, at: timestamp }, { ms: 20, plays: -1, at: timestamp }, { ms: 20, plays: 1, at: 1e100 }]) {
    assert.doesNotThrow(() => qa.addReplaySpan(buckets, song(), invalid.ms, invalid.plays, invalid.at));
  }
  assert.equal(total(buckets), 1000);
  assert.equal(qa.summarizeBuckets(buckets, "all").plays, 1);
  assert.ok(buckets.every((b) => /^\d{4}-\d{2}$/.test(b.month)));
});

test("Replay: a failed snapshot save is retried before publication and keeps its epoch on restart", async () => {
  const h = await replayStatsHarness();
  try {
    h.api.recordListening(song(), 1000); h.api.flushSync();
    h.failNextWrite();
    await assert.rejects(h.api.readReplay("service", "PC"), /disk failure/);
    const retry = await h.api.readReplay("service", "PC");
    assert.ok(h.data.has("replay-state"), "retry must persist the state that it publishes");
    const again = h.load();
    const next = await again.readReplay("service", "PC");
    assert.equal(next.epoch, retry.epoch);
    assert.equal(total(qa.snapshotBuckets(qa.mergeReplayDocs({ devices: { pc: retry } }, { devices: { pc: next } }).devices.pc)), 1000);
  } finally { h.close(); }
});

test("Replay: a pending save from a previous service cannot restore its totals after switching", async () => {
  const h = await replayStatsHarness(); let release;
  try {
    h.api.recordListening(song(), 1000); await h.api.readReplay("old", "PC");
    const gate = new Promise((resolve) => { release = resolve; }); h.gateWrites(gate);
    const take = h.api.takeReplay("old", doc(1, 1, 5000), "self");
    await Promise.resolve();
    const switchServer = h.api.readReplay("new", "PC");
    release(); await Promise.all([take, switchServer]);
    assert.equal(h.api.summary("all").totalMs, 1000, "old remote totals stay out of the new service");
    assert.equal(h.data.get("replay-state").server, "new");
  } finally { release?.(); h.close(); }
});

test("Replay: two simultaneous imports of the same snapshot do not double count archived epochs", async () => {
  const h = await replayStatsHarness();
  try {
    h.api.recordListening(song(), 1000); await h.api.readReplay("service", "PC");
    await h.api.takeReplay("service", doc(1, 1, 50), "self");
    const removed = { devices: { pc: { at: 2, epoch: 2, name: "PC", buckets: [], removed: true } } };
    await Promise.all([h.api.takeReplay("service", removed, "self"), h.api.takeReplay("service", removed, "self")]);
    assert.equal(h.api.summary("all").totalMs, 1050);
  } finally { h.close(); }
});

test("Replay: removals cannot be undone by stale uploads in any of 24 delivery orders", () => {
  const removed = { devices: { pc: { at: 3, epoch: 3, name: "PC", buckets: [], removed: true } } };
  for (const order of permutations([doc(1, 1, 40), doc(2, 1, 50), removed, doc(4, 4, 7)])) {
    const merged = order.reduce((state, update) => qa.mergeReplayDocs(state, update), { devices: {} });
    assert.equal(total(qa.snapshotBuckets(merged.devices.pc)), 7, `removal order ${order.map((d) => d.devices.pc.at)}`);
  }
});

test("Replay: a measured span crossing a month or year is split at the calendar boundary", async () => {
  for (const boundary of [new Date(2026, 11, 1).getTime(), new Date(2027, 0, 1).getTime()]) {
    const h = await replayStatsHarness();
    try {
      h.api.recordListening(song(), 5000, new Date(boundary + 2500));
      const byMonth = h.api.exportAll();
      assert.equal(byMonth.length, 2);
      assert.deepEqual(Array.from(byMonth, (b) => Object.values(b.days).reduce((a, n) => a + n, 0)), [2500, 2500]);
      assert.equal(h.api.summary("all").totalMs, 5000);
    } finally { h.close(); }
  }
});

test("Replay: the monthly play total is preserved when a 601st song prunes the track list", async () => {
  const h = await replayStatsHarness();
  try {
    for (let i = 0; i < 610; i++) h.api.recordListening(song(`local:${i}`, { duration: 60 }), 30_000);
    const all = h.api.summary("all");
    assert.equal(all.plays, 610);
    assert.equal(all.totalMs, 610 * 30_000);
    h.api.flushSync(); const again = h.load();
    assert.equal(again.summary("all").plays, 610);
  } finally { h.close(); }
});

test("Replay: a failed shutdown write is retried rather than marking unsaved listening as saved", async () => {
  const h = await replayStatsHarness();
  try {
    h.api.recordListening(song(), 12_345);
    h.failSync("listening-history");
    h.api.flushSync();
    assert.equal(h.data.has("listening-history"), false);
    h.api.flushSync();
    assert.equal(h.load().summary("all").totalMs, 12_345);
  } finally { h.close(); }
});

test("Replay: a failed scheduled save is retained for the next shutdown save", async () => {
  const h = await replayStatsHarness();
  try {
    h.api.recordListening(song(), 12_345);
    h.failAsync("listening-history");
    await h.tick();
    assert.equal(h.data.has("listening-history"), false);
    h.api.flushSync();
    assert.equal(h.load().summary("all").totalMs, 12_345);
  } finally { h.close(); }
});

test("Replay: failed legacy migration keeps its source files for a successful restart", async () => {
  const h = await replayStatsHarness();
  try {
    const dir = path.join(h.folder, "data", "stats");
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, "2026-11.json");
    fs.writeFileSync(file, JSON.stringify(bucketsOf(12_345)[0]));
    h.failSync("listening-history");
    h.load();
    assert.equal(fs.existsSync(file), true, "the only durable copy must survive a failed migration write");
    assert.equal(h.load().summary("all").totalMs, 12_345);
    assert.equal(fs.existsSync(dir), false, "successful migration consumes the old directory once");
  } finally { h.close(); }
});

test("Replay: the real recorder and imported plays accept artist names matching object property names", async () => {
  const h = await replayStatsHarness();
  try {
    for (const [i, artist] of ["constructor", "__proto__", "toString"].entries()) {
      h.api.recordListening(song(`local:${i}`, { artist, duration: 60 }), 30_000);
      h.api.recordRemotePlays([{ ...song(`remote:${i}`, { artist }), at: Date.now(), ms: 10_000 }]);
    }
    const s = h.api.summary("all");
    assert.equal(s.totalMs, 120_000); assert.equal(s.plays, 6);
    for (const artist of s.artists) { assert.equal(artist.ms, 40_000); assert.equal(artist.plays, 2); }
    assert.equal(s.artists.length, 3);
    h.api.flushSync(); assert.equal(h.load().summary("all").totalMs, 120_000);
  } finally { h.close(); }
});

test("Replay: local clock partitions match a per-second oracle through DST and fractional time zones", () => {
  const before = process.env.TZ;
  try {
    const dates = [Date.UTC(2026, 2, 29), Date.UTC(2026, 9, 25), Date.UTC(2026, 2, 8, 5), Date.UTC(2026, 10, 1, 4), Date.UTC(2026, 3, 4, 12), Date.UTC(2026, 9, 3, 12)];
    for (const zone of ["UTC", "Europe/Budapest", "America/New_York", "Australia/Adelaide", "Australia/Lord_Howe", "Asia/Kathmandu"]) {
      process.env.TZ = zone;
      for (const start of dates) {
        const ms = 6 * 3_600_000, hours = Array(24).fill(0), days = {};
        const dayOf = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
        for (let time = start; time < start + ms; time += 1000) {
          const date = new Date(time + 500), day = dayOf(date);
          hours[date.getHours()] += 1000; days[day] = (days[day] ?? 0) + 1000;
        }
        const spans = qa.listeningSpans(ms, start + ms), actualHours = Array(24).fill(0), actualDays = {};
        for (const span of spans) {
          const date = new Date(span.at), day = dayOf(date);
          actualHours[date.getHours()] += span.ms; actualDays[day] = (actualDays[day] ?? 0) + span.ms;
        }
        assert.equal(spans.reduce((sum, span) => sum + span.ms, 0), ms, zone);
        assert.deepEqual(actualHours, hours, `${zone} hourly ${new Date(start).toISOString()}`);
        assert.deepEqual(actualDays, days, `${zone} daily ${new Date(start).toISOString()}`);
      }
    }
  } finally { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; }
});
