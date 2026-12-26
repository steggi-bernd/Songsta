/** Shared Replay calculations. The phone and computer use the same measured buckets. */
import type { MonthBucket, NameEntry, TrackEntry, PeriodBefore, ReplayPeriod, ReplaySummary } from "../../electron/stats";
import { comebacksOf, newFacesOf } from "./replayStories";
import { bucketPlays } from "./replayStats";
/** Where a month key ("2026-11") starts, local time. */
export function monthStart(key: string): number {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, (m || 1) - 1, 1).getTime();
}

function monthKey(d: Date): string { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; }
function monthsForPeriod(period: ReplayPeriod, open: Map<string, MonthBucket>, now: Date): string[] {
  if (period === "month") return [monthKey(now)];
  if (period === "lastMonth") return [monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1))];
  if (period === "year") {
    const out: string[] = [];
    for (let m = 0; m <= now.getMonth(); m++) out.push(`${now.getFullYear()}-${String(m + 1).padStart(2, "0")}`);
    return out;
  }
  return [...open.keys()].sort();
}

/** The months of the period before: last month for this one, the one before for last month, last year for this year. */
function monthsBefore(period: ReplayPeriod, now = new Date()): string[] {
  const back = (n: number): string => monthKey(new Date(now.getFullYear(), now.getMonth() - n, 1));
  if (period === "month") return [back(1)];
  if (period === "lastMonth") return [back(2)];
  if (period === "year") return Array.from({ length: 12 }, (_, m) => `${now.getFullYear() - 1}-${String(m + 1).padStart(2, "0")}`);
  return [];
}

/**
 * The period before, when what's kept covers it whole: the history has to start before it, else its first
 * month may be only partly recorded (a gap in what's kept is no time without music).
 */
function periodBefore(period: ReplayPeriod, kept: string[], open: Map<string, MonthBucket>, now: Date): PeriodBefore | undefined {
  const months = monthsBefore(period, now);
  if (!months.length || !kept.length || kept[0] >= months[0]) return undefined;
  const tracks = new Map<string, number>();
  const artists = new Map<string, NameEntry>();
  let totalMs = 0;
  let activeDays = 0;
  for (const m of months) {
    const b = open.get(m);
    if (!b) continue;
    for (const [id, t] of Object.entries(b.tracks)) {
      tracks.set(id, (tracks.get(id) ?? 0) + t.ms);
    }
    totalMs += Object.values(b.days).reduce((sum, ms) => sum + ms, 0);
    for (const [k, a] of Object.entries(b.artists)) {
      if (k === "unknown artist") continue;
      const cur = artists.get(k) ?? { ...a, ms: 0, plays: 0 };
      cur.ms += a.ms;
      cur.plays += a.plays;
      artists.set(k, cur);
    }
    activeDays += Object.values(b.days).filter((ms) => ms > 0).length;
  }
  return {
    id: period === "year" ? months[0].slice(0, 4) : months[0],
    complete: period === "lastMonth",
    totalMs,
    activeDays,
    artists: [...artists.values()].sort((x, y) => y.ms - x.ms).slice(0, 10),
    every: [...tracks].map(([id, ms]) => ({ id, ms })),
  };
}

export function summarizeBuckets(keptBuckets: readonly MonthBucket[], period: ReplayPeriod, now = new Date()): ReplaySummary {
  const open = new Map(keptBuckets.map((b) => [b.month, b]));
  const months = monthsForPeriod(period, open, now);
  const kept = [...open.keys()].sort();
  return {
    ...sumUp({
      buckets: months.map((m) => open.get(m)).filter((b): b is MonthBucket => !!b),
      // Heard before the period? Any kept month before its first one that has the song.
      earlier: [...open.keys()].filter((m) => months.length > 0 && m < months[0]).map((m) => open.get(m)!),
      start: months.length ? monthStart(months[0]) : Date.now(),
      keptSince: kept.length ? monthStart(kept[0]) : undefined,
      everything: period === "all",
    }),
    period,
    months,
    before: periodBefore(period, kept, open, now),
  };
}

/** What one stretch of time holds: its own buckets, the ones from before it, and how far back they reach. */
export interface Stretch {
  buckets: readonly MonthBucket[];
  earlier: readonly MonthBucket[];
  /** when the stretch begins, and since when anything is kept, ms */
  start: number;
  keptSince?: number;
  /** all that's kept: nothing came before it, so nothing in it is new or back */
  everything: boolean;
}

/** The stretch, counted: for a calendar period here, for the last days, weeks or months in lib/replayWindow.ts. */
export function sumUp({ buckets, earlier, start, keptSince, everything }: Stretch): Omit<ReplaySummary, "period" | "months" | "before"> {
  const tracks = new Map<string, TrackEntry & { id: string }>();
  const artists = new Map<string, NameEntry>();
  const albums = new Map<string, NameEntry>();
  const hours = new Array(24).fill(0);
  const days = new Map<string, number>();
  let totalMs = 0;
  let plays = 0;

  for (const b of buckets) {
    for (const [id, t] of Object.entries(b.tracks)) {
      const cur = tracks.get(id) ?? { ...t, id, ms: 0, plays: 0 };
      cur.ms += t.ms;
      cur.plays += t.plays;
      if (t.lastAt > cur.lastAt) {
        cur.title = t.title;
        cur.artist = t.artist;
        cur.thumb = t.thumb || cur.thumb;
        cur.lastAt = t.lastAt;
      }
      tracks.set(id, cur);

    }
    totalMs += Object.values(b.days).reduce((sum, ms) => sum + ms, 0);
    plays += bucketPlays(b);
    for (const [k, a] of Object.entries(b.artists)) {
      // Untagged local files land here as a real artist — real listening, but
      // never an artist worth naming in a Top artists list.
      if (k === "unknown artist") continue;
      const cur = artists.get(k) ?? { ...a, ms: 0, plays: 0 };
      cur.ms += a.ms;
      cur.plays += a.plays;
      artists.set(k, cur);
    }
    for (const [k, al] of Object.entries(b.albums)) {
      const cur = albums.get(k) ?? { ...al, ms: 0, plays: 0 };
      if (!cur.thumb && al.thumb) cur.thumb = al.thumb;
      cur.ms += al.ms;
      cur.plays += al.plays;
      albums.set(k, cur);
    }
    for (let h = 0; h < 24; h++) hours[h] += b.hours[h] ?? 0;
    for (const [d, ms] of Object.entries(b.days)) days.set(d, (days.get(d) ?? 0) + ms);
  }

  const heardBefore = (id: string): boolean => earlier.some((b) => !!b.tracks[id]);
  const fresh = everything ? [] : [...tracks.values()].filter((t) => !heardBefore(t.id));
  const all = [...tracks.values()];
  // Stories that need what came before the period: kept history must reach back past the pause.
  const lastBefore = (id: string): number | undefined => {
    let last: number | undefined;
    for (const b of earlier) {
      const t = b.tracks[id];
      if (t && (last === undefined || t.lastAt > last)) last = t.lastAt;
    }
    return last;
  };
  const artistsBefore = new Set(earlier.flatMap((b) => Object.keys(b.artists)));
  const comebacks = everything ? [] : comebacksOf(all, lastBefore, start, keptSince, undefined, Infinity);
  const newFaces =
    everything
      ? []
      : newFacesOf([...artists.entries()].map(([key, a]) => ({ key, name: a.name, thumb: a.thumb, ms: a.ms })), (key) => artistsBefore.has(key), start, keptSince, undefined, Infinity);
  return {
    totalMs,
    plays,
    estimatedMs: buckets.reduce((sum, b) => sum + (b.estimatedMs ?? 0), 0),
    tracks: [...all].sort((x, y) => y.ms - x.ms).slice(0, 50),
    topPlayed: [...all].sort((x, y) => y.plays - x.plays || y.ms - x.ms).slice(0, 20),
    every: all.map((t) => ({ id: t.id, title: t.title, artist: t.artist, ms: t.ms, plays: t.plays })),
    counts: { tracks: tracks.size, artists: artists.size, albums: albums.size },
    fresh: fresh.sort((x, y) => y.ms - x.ms).slice(0, 8),
    freshCount: fresh.length,
    artists: [...artists.values()].sort((x, y) => y.ms - x.ms).slice(0, 50),
    albums: [...albums.values()].sort((x, y) => y.ms - x.ms).slice(0, 50),
    hours,
    days: [...days.entries()].sort((x, y) => x[0].localeCompare(y[0])).map(([date, ms]) => ({ date, ms })),
    comebacks: comebacks.slice(0, 6),
    newFaces: newFaces.slice(0, 5),
    comebackCount: comebacks.length,
    newFaceCount: newFaces.length,
  };
}

