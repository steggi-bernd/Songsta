/**
 * Replay's rolling stretches (the user, 2026-12-22: "bei woche soll nicht immer ab montag zusammengefasst
 * werden, sondern immer die letzten 7 tage. bei monat die letzten 4 wochen usw"): the last 7 days, 4 weeks
 * or 12 months up to today, the ones before by stepping back, and each against the equally long one before it.
 *
 * What's kept is by month (electron/stats.ts): time per day is measured exactly, songs, artists and hours
 * only per month. A month that lies in the stretch whole is taken as measured; one that's cut by it is put
 * together from the listening history, song by song. A listen there knows the song's length, not how long it
 * ran, so on every day the songs together never get more than was measured that day.
 *
 * Pure and shared by the computer and the phone.
 */
import type { MonthBucket, NameEntry, PeriodBefore, ReplaySummary } from "../../electron/stats";
import { addReplaySpan, emptyBucket, listeningSpans } from "./replayStats";
import { momentsOf, type Moments } from "./replayMoments";
import { monthStart, sumUp } from "./replaySummary";

export type RollingPeriod = "week" | "fourWeeks" | "twelveMonths" | "all";
export const ROLLING_PERIODS = ["week", "fourWeeks", "twelveMonths", "all"] as const satisfies readonly RollingPeriod[];

/** A listen of the history: when it began and the song's length. */
export interface Listened {
  at: number;
  id: string;
  title: string;
  artist: string;
  album?: string;
  ms: number;
  /** another device's: which, and what it's called and is */
  device?: string;
  deviceName?: string;
  deviceKind?: "phone" | "computer";
}

export interface ReplayWindow {
  period: RollingPeriod;
  /** 0 = up to today, 1 = the one before, … */
  back: number;
  /** from midnight of its first day up to `to` (now, when it still runs), ms */
  from: number;
  to: number;
  running: boolean;
  /** "2026-12-16" and "2026-12-22" */
  firstDay: string;
  lastDay: string;
  days: number;
}

export interface ReplayDay {
  date: string;
  /** measured */
  ms: number;
  /** of it after 22:00 or before 5:00 */
  nightMs: number;
  plays: number;
  /** the song heard longest */
  top?: { id: string; title: string; artist: string; album?: string; thumb: string };
  /** the same day of the stretch before, when that's kept whole */
  beforeMs?: number;
}

export interface ReplayMonth {
  /** "2026-07" */
  month: string;
  /** how many of its days lie in the stretch */
  days: number;
  ms: number;
  album?: NameEntry;
  artist?: NameEntry;
}

/** An artist's way through the four weeks. */
export interface Mover {
  key: string;
  name: string;
  thumb?: string;
  /** the place among the week's artists by time, null in a week without them */
  ranks: (number | null)[];
  /** time in the first two weeks and in the last two: who rises and who grows quieter goes by these */
  earlyMs: number;
  lateMs: number;
  /** the place in the first week with music and in the last one: what the chart shows and the words say */
  from: number | null;
  to: number | null;
  plays: number;
}

export interface Movers {
  /** first and last day of each week, its measured time */
  weeks: { firstDay: string; lastDay: string; ms: number }[];
  /** the chart's lines: who led the first week heard and who leads the last */
  lines: Mover[];
  risers: Mover[];
  /** heard before these weeks, not in their first two, and now again */
  back: Mover[];
  quieter: Mover[];
}

/** Songs of one album, one after the other. */
export interface AlbumRun {
  name: string;
  artist: string;
  songs: number;
  at: number;
  ms: number;
}

export interface WindowBefore extends PeriodBefore {
  firstDay: string;
  lastDay: string;
  /** plays, songs and artists are known too: the listening history reaches back over it */
  detailed: boolean;
  plays: number;
  tracks: number;
  artistCount: number;
}

export interface RollingSummary extends Omit<ReplaySummary, "period" | "months" | "before"> {
  window: ReplayWindow;
  /** there's something from before this stretch: stepping back leads somewhere */
  older: boolean;
  /** some songs' times are worked out from their lengths (the total is always measured) */
  estimated: boolean;
  before?: WindowBefore;
  /** every day, quiet ones too, for a week and four weeks; else empty */
  dayRows: ReplayDay[];
  /** every month touched, for twelve months; else empty */
  monthRows: ReplayMonth[];
  movers?: Movers;
  albumRun?: AlbumRun;
  /** what only the listening history can tell (lib/replayMoments.ts) */
  moments: Moments;
  /** which devices played it, the most first ("" is this one) */
  devices: { name: string; kind?: "phone" | "computer"; ms: number }[];
}

const DAY = 86_400_000;
const LENGTH = { week: 7, fourWeeks: 28 } as const;
const pad = (n: number): string => String(n).padStart(2, "0");
export const dayKey = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const startOf = (day: string): number => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
};
/** Midnight `n` days on: by the calendar, so a change of the clocks doesn't move it. */
const daysOn = (at: number, n: number): number => {
  const d = new Date(at);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
};
const monthEnd = (month: string): number => {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m, 1).getTime();
};

/** The stretch `back` steps before the running one. `since`: where all that's kept begins. */
export function replayWindow(period: RollingPeriod, back: number, now: Date, since = now.getTime()): ReplayWindow {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const step = period === "all" ? 0 : Math.max(0, Math.floor(back) || 0);
  let last = today.getTime();
  let from: number;
  if (period === "all") from = Math.min(daysOn(since, 0), last);
  else if (period === "twelveMonths") {
    last = new Date(today.getFullYear() - step, today.getMonth(), today.getDate()).getTime();
    from = new Date(today.getFullYear() - step - 1, today.getMonth(), today.getDate() + 1).getTime();
  } else {
    last = daysOn(last, -step * LENGTH[period]);
    from = daysOn(last, 1 - LENGTH[period]);
  }
  const end = daysOn(last, 1);
  return { period, back: step, from, to: step ? end : now.getTime() + 1, running: !step, firstDay: dayKey(new Date(from)), lastDay: dayKey(new Date(last)), days: Math.round((end - from) / DAY) };
}

/** The equally long one before it. While this one runs, that one ends at the same time of day: a day still going isn't held against a whole one. */
export function windowBefore(w: ReplayWindow, now: Date): ReplayWindow | null {
  if (w.period === "all") return null;
  const before = replayWindow(w.period, w.back + 1, now);
  if (!w.running) return before;
  const last = new Date(startOf(before.lastDay));
  return { ...before, to: new Date(last.getFullYear(), last.getMonth(), last.getDate(), now.getHours(), now.getMinutes(), now.getSeconds(), now.getMilliseconds()).getTime() + 1 };
}

interface Timed {
  l: Listened;
  day: string;
  ms: number;
}

/** The listens with the time each gets: the song's length, on each day together no more than was measured. `rows` holds whole days. */
function timed(rows: readonly Listened[], measured: (day: string) => number | undefined): Timed[] {
  const out = rows.map((l) => ({ l, day: dayKey(new Date(l.at)), ms: Math.max(0, l.ms) }));
  const sums = new Map<string, number>();
  for (const r of out) sums.set(r.day, (sums.get(r.day) ?? 0) + r.ms);
  for (const r of out) {
    const had = measured(r.day);
    const sum = sums.get(r.day) ?? 0;
    if (had !== undefined && sum > had) r.ms *= had / sum;
  }
  return out;
}

const artistKey = (artist: string): string => (artist || "Unknown artist").toLowerCase();

/** Of a month the stretch cuts: the part inside it and the part before, from the listening history. */
function cut(b: MonthBucket, listens: readonly Listened[], from: number, to: number): { inside: MonthBucket; before: MonthBucket; listens: number } {
  const start = monthStart(b.month);
  const end = monthEnd(b.month);
  const inside = emptyBucket(b.month);
  const before = emptyBucket(b.month);
  const said = new Map<string, number>();
  const daysSaid = new Set<string>();
  let count = 0;
  for (const { l, day, ms } of timed(listens.filter((l) => l.at >= start && l.at < end), (d) => b.days[d])) {
    said.set(l.id, (said.get(l.id) ?? 0) + 1);
    daysSaid.add(day);
    if (l.at >= to) continue;
    const part = l.at >= from ? inside : before;
    if (part === inside) count++;
    const hours = [...part.hours];
    addReplaySpan([part], { id: l.id, title: l.title, artist: l.artist, album: l.album, thumb: b.tracks[l.id]?.thumb ?? "" }, ms, 1, l.at);
    // The time goes to the hours it ran through, not all to the one it began in.
    for (const span of listeningSpans(ms, l.at + ms)) hours[new Date(span.at).getHours()] += span.ms;
    part.hours = hours;
  }
  // Time per day is measured; only the day the stretch ends in the middle of is worked out like the songs.
  for (const [day, ms] of Object.entries(b.days)) {
    const at = startOf(day);
    if (at >= to) continue;
    const part = at < from ? before : inside;
    part.days[day] = part === inside && daysOn(at, 1) > to && daysSaid.has(day) ? Math.min(ms, inside.days[day] ?? 0) : ms;
  }
  // What the month counted beyond the history was heard at some time in it: enough to know it isn't new.
  for (const [id, t] of Object.entries(b.tracks)) {
    if (t.plays <= (said.get(id) ?? 0)) continue;
    before.tracks[id] ??= { ...t, ms: 0, plays: 0, lastAt: from - 1 };
    before.artists[artistKey(t.artist)] ??= { name: t.artist, ms: 0, plays: 0 };
  }
  return { inside, before, listens: count };
}

/** The months split at a stretch: what lies in it and what came before. */
function splitAt(kept: readonly MonthBucket[], listens: readonly Listened[], from: number, to: number): { inside: MonthBucket[]; before: MonthBucket[]; estimated: boolean } {
  const inside: MonthBucket[] = [];
  const before: MonthBucket[] = [];
  let estimated = false;
  for (const b of kept) {
    const start = monthStart(b.month);
    const end = monthEnd(b.month);
    if (start >= to) continue;
    if (end <= from) before.push(b);
    else if (start >= from && end <= to) inside.push(b);
    else {
      const parts = cut(b, listens, from, to);
      inside.push(parts.inside);
      before.push(parts.before);
      if (parts.listens) estimated = true;
    }
  }
  return { inside, before, estimated };
}

/** The share of a listen after 22:00 or before 5:00. */
function nightPart(at: number, ms: number): number {
  let night = 0;
  for (const span of listeningSpans(ms, at + ms)) {
    const h = new Date(span.at).getHours();
    if (h >= 22 || h < 5) night += span.ms;
  }
  return night;
}

function dayRowsOf(w: ReplayWindow, rows: readonly Timed[], measured: (day: string) => number | undefined, compare: boolean, thumbOf: (id: string) => string): ReplayDay[] {
  const byDay = new Map<string, Timed[]>();
  for (const r of rows) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);
  return Array.from({ length: w.days }, (_, i) => {
    const at = daysOn(w.from, i);
    const date = dayKey(new Date(at));
    const day = byDay.get(date) ?? [];
    const said = day.reduce((sum, r) => sum + r.ms, 0);
    const ms = measured(date) ?? said;
    const songs = new Map<string, { ms: number; l: Listened }>();
    let night = 0;
    for (const r of day) {
      night += nightPart(r.l.at, r.ms);
      const song = songs.get(r.l.id) ?? { ms: 0, l: r.l };
      song.ms += r.ms;
      songs.set(r.l.id, song);
    }
    const top = [...songs.values()].sort((a, b) => b.ms - a.ms)[0]?.l;
    return {
      date,
      ms,
      nightMs: said > 0 ? Math.min(ms, (night / said) * ms) : 0,
      plays: day.length,
      ...(top ? { top: { id: top.id, title: top.title, artist: top.artist, album: top.album, thumb: thumbOf(top.id) } } : {}),
      ...(compare ? { beforeMs: measured(dayKey(new Date(daysOn(at, -w.days)))) ?? 0 } : {}),
    };
  });
}

/** What a move needs to be told: a quarter of an hour in one half of the weeks at least. */
const MOVE_MS = 15 * 60_000;

/** Who went up, came back or grew quieter over the four weeks, from the listens. */
export function moversOf(rows: readonly Timed[], heardBefore: (artist: string) => boolean, days: readonly ReplayDay[]): Movers | undefined {
  const weeks = Array.from({ length: 4 }, (_, i) => {
    const own = days.slice(i * 7, i * 7 + 7);
    return { firstDay: own[0].date, lastDay: own[own.length - 1].date, ms: own.reduce((sum, d) => sum + d.ms, 0) };
  });
  const people = new Map<string, { name: string; ms: number[]; plays: number }>();
  for (const { l, day, ms } of rows) {
    const key = artistKey(l.artist);
    if (key === "unknown artist") continue;
    const week = weeks.findIndex((x) => day >= x.firstDay && day <= x.lastDay);
    if (week < 0) continue;
    const p = people.get(key) ?? { name: l.artist, ms: [0, 0, 0, 0], plays: 0 };
    p.ms[week] += ms;
    p.plays += 1;
    people.set(key, p);
  }
  const placesBy = (time: (p: { ms: number[] }) => number): Map<string, number> =>
    new Map([...people].filter(([, p]) => time(p) > 0).sort((a, b) => time(b[1]) - time(a[1]) || a[0].localeCompare(b[0])).map(([key], i) => [key, i + 1]));
  const perWeek = [0, 1, 2, 3].map((i) => placesBy((p) => p.ms[i]));
  const heard = perWeek.map((places, i) => (places.size ? i : -1)).filter((i) => i >= 0);
  // One week alone moves nobody.
  if (heard.length < 2) return undefined;
  const first = heard[0];
  const last = heard[heard.length - 1];
  const all: Mover[] = [...people].map(([key, p]) => ({
    key,
    name: p.name,
    ranks: perWeek.map((places) => places.get(key) ?? null),
    earlyMs: p.ms[0] + p.ms[1],
    lateMs: p.ms[2] + p.ms[3],
    from: perWeek[first].get(key) ?? null,
    to: perWeek[last].get(key) ?? null,
    plays: p.plays,
  }));
  const place = (rank: number | null): number => rank ?? Infinity;
  const leading = all.filter((m) => place(m.to) <= 5).sort((a, b) => place(a.to) - place(b.to));
  const left = all.filter((m) => place(m.to) > 5 && place(m.from) <= 5).sort((a, b) => place(a.from) - place(b.from));
  const back = all.filter((m) => m.earlyMs === 0 && m.lateMs >= MOVE_MS && heardBefore(m.key)).sort((a, b) => b.lateMs - a.lateMs);
  return {
    weeks,
    lines: [...leading, ...left.slice(0, 3)],
    risers: all.filter((m) => m.lateMs >= MOVE_MS && m.lateMs >= m.earlyMs * 1.5 && !back.includes(m)).sort((a, b) => b.lateMs - b.earlyMs - (a.lateMs - a.earlyMs)).slice(0, 3),
    back: back.slice(0, 3),
    quieter: all.filter((m) => m.earlyMs >= MOVE_MS && m.lateMs <= m.earlyMs * 0.5).sort((a, b) => b.earlyMs - b.lateMs - (a.earlyMs - a.lateMs)).slice(0, 3),
  };
}

/** The longest run of one album's songs, each a different one, on one device without a long break. */
export function albumRunIn(rows: readonly Listened[]): AlbumRun | undefined {
  const sorted = [...rows].sort((a, b) => (a.device ?? "").localeCompare(b.device ?? "") || a.at - b.at);
  let best: AlbumRun | undefined;
  let run: { key: string; device: string; ids: Set<string>; first: Listened; ms: number; until: number } | null = null;
  for (const l of sorted) {
    const key = l.album ? `${l.album.toLowerCase()}|${l.artist.toLowerCase()}` : "";
    const device = l.device ?? "";
    if (run && key && run.key === key && run.device === device && !run.ids.has(l.id) && l.at <= run.until + 10 * 60_000) {
      run.ids.add(l.id);
      run.ms += l.ms;
      run.until = l.at + l.ms;
    } else run = key ? { key, device, ids: new Set([l.id]), first: l, ms: l.ms, until: l.at + l.ms } : null;
    if (run && run.ids.size >= 5 && run.ids.size > (best?.songs ?? 0)) best = { name: run.first.album!, artist: run.first.artist, songs: run.ids.size, at: run.first.at, ms: run.ms };
  }
  return best;
}

/** A stretch of listening up to now or before, counted, with what the slides tell of it. */
export function rollingSummary(keptBuckets: readonly MonthBucket[], listens: readonly Listened[], period: RollingPeriod, back = 0, now = new Date()): RollingSummary {
  const kept = [...keptBuckets].sort((a, b) => a.month.localeCompare(b.month));
  const measuredDays = new Map<string, number>();
  for (const b of kept) for (const [day, ms] of Object.entries(b.days)) measuredDays.set(day, (measuredDays.get(day) ?? 0) + ms);
  const firstMeasured = [...measuredDays].filter(([, ms]) => ms > 0).reduce((min, [day]) => (day < min ? day : min), "9999");
  const journalSince = listens.reduce((min, l) => Math.min(min, l.at), Infinity);
  const since = Math.min(firstMeasured === "9999" ? Infinity : startOf(firstMeasured), journalSince);
  const w = replayWindow(period, back, now, Number.isFinite(since) ? since : now.getTime());
  const open = w.running ? Infinity : w.to;
  const { inside, before, estimated } = period === "all" ? { inside: kept, before: [], estimated: false } : splitAt(kept, listens, w.from, open);
  const counted = sumUp({ buckets: inside, earlier: before, start: w.from, keptSince: Number.isFinite(since) ? since : undefined, everything: period === "all" });
  const own = listens.filter((l) => l.at >= w.from && l.at < open);

  // The stretch before, only when what's kept covers it whole: a gap in what's kept is no time without music.
  let compared: WindowBefore | undefined;
  const past = windowBefore(w, now);
  if (past && since < past.from + DAY) {
    const split = splitAt(kept, listens, past.from, past.to);
    const s = sumUp({ buckets: split.inside, earlier: split.before, start: past.from, keptSince: undefined, everything: true });
    compared = {
      id: past.lastDay,
      complete: true,
      firstDay: past.firstDay,
      lastDay: past.lastDay,
      detailed: !split.inside.some((b) => !kept.includes(b)) || journalSince < Math.max(past.from, startOf(firstMeasured)) + DAY,
      totalMs: s.totalMs,
      activeDays: s.days.filter((d) => d.ms > 0).length,
      plays: s.plays,
      tracks: s.counts.tracks,
      artistCount: s.counts.artists,
      artists: s.artists,
      every: s.every.map(({ id, ms }) => ({ id, ms })),
    };
  }

  const thumbs = new Map<string, string>();
  for (const b of inside) for (const [id, t] of Object.entries(b.tracks)) if (t.thumb) thumbs.set(id, t.thumb);
  const measured = (day: string): number | undefined => measuredDays.get(day);
  const short = period === "week" || period === "fourWeeks";
  const everyRow = timed(own, measured);
  const rows = short ? everyRow : [];
  const dayRows = short ? dayRowsOf(w, rows, measured, !!compared, (id) => thumbs.get(id) ?? "") : [];
  const artistsBefore = new Set(before.flatMap((b) => Object.keys(b.artists)));
  const movers = period === "fourWeeks" ? moversOf(rows, (key) => artistsBefore.has(key), dayRows) : undefined;
  const people = new Map(inside.flatMap((b) => Object.entries(b.artists)).filter(([, a]) => a.thumb).map(([key, a]) => [key, a.thumb]));
  if (movers) for (const list of [movers.lines, movers.risers, movers.back, movers.quieter]) for (const m of list) m.thumb ??= people.get(m.key);

  const most = (record: Record<string, NameEntry>): NameEntry | undefined => Object.entries(record).filter(([key, e]) => key !== "unknown artist" && e.ms > 0).sort((a, b) => b[1].ms - a[1].ms)[0]?.[1];
  const monthRows: ReplayMonth[] = [];
  if (period === "twelveMonths") {
    const byMonth = new Map(inside.map((b) => [b.month, b]));
    for (let at = w.from; at < daysOn(startOf(w.lastDay), 1); ) {
      const d = new Date(at);
      const month = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
      const until = Math.min(monthEnd(month), daysOn(startOf(w.lastDay), 1));
      const b = byMonth.get(month);
      monthRows.push({ month, days: Math.round((until - at) / DAY), ms: b ? Object.values(b.days).reduce((sum, ms) => sum + ms, 0) : 0, album: b && most(b.albums), artist: b && most(b.artists) });
      at = until;
    }
  }

  const devices = new Map<string, { name: string; kind?: "phone" | "computer"; ms: number }>();
  for (const l of own) {
    const key = l.device ?? "";
    const d = devices.get(key) ?? { name: l.device ? l.deviceName || "?" : "", kind: l.deviceKind, ms: 0 };
    d.ms += l.ms;
    devices.set(key, d);
  }

  return {
    ...counted,
    window: w,
    older: period !== "all" && since < w.from,
    estimated,
    before: compared,
    dayRows,
    monthRows,
    movers,
    albumRun: albumRunIn(own),
    moments: momentsOf({ window: w, own: everyRow, listens, inside, before, kept, days: measuredDays, thumbOf: (id) => thumbs.get(id) ?? "" }),
    devices: [...devices.values()].sort((a, b) => b.ms - a.ms),
  };
}
