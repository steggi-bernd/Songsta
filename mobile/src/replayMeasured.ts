/** The shared Replay summary (src/lib/replayWindow.ts) in the shape the phone's slides read. The journal remains the history. */
import type { MonthBucket, ReplaySummary as MeasuredSummary } from "../../electron/stats";
import type { ReplayInput } from "../../src/lib/replayLines";
import { classifyGenre, creditGenres } from "../../src/lib/genreProfile";
import { dayKey, type Listened, type RollingSummary } from "../../src/lib/replayWindow";
import { pulseRows, storyFacts, type PulseRow, type SongFacts } from "./replayStory";
import type { ReplaySummary, ReplayTop } from "./stores/listens";

const song = (t: { id: string; title: string; artist: string; thumb: string; ms: number; plays: number }): ReplayTop => ({ id: t.id, name: t.title, sub: t.artist, thumb: t.thumb, ms: t.ms, plays: t.plays });
export function measuredPhoneData(s: Omit<MeasuredSummary, "period" | "months" | "before">): ReplaySummary {
  const weekdays = Array(7).fill(0);
  for (const d of s.days) weekdays[(new Date(`${d.date}T12:00:00`).getDay() + 6) % 7] += d.ms;
  return {
    totalMs: s.totalMs, plays: s.plays, estimatedMs: s.estimatedMs,
    tracks: s.topPlayed.slice(0, 20).map(song),
    albums: s.albums.slice(0, 7).map((a) => ({ name: a.name, sub: a.artist ?? "", thumb: a.thumb ?? "", ms: a.ms, plays: a.plays })),
    artists: s.artists.slice(0, 5).map((a) => ({ name: a.name, sub: "", thumb: a.thumb ?? "", ms: a.ms, plays: a.plays })),
    pulse: [], hours: s.hours, weekdays, counts: s.counts,
  };
}

/** A stretch as the slides tell it: what the library knows of its songs goes by their measured time, never as made-up daily events. */
export function phoneStory(s: RollingSummary, lookup: (id: string) => SongFacts | undefined, now = new Date()) {
  const { from, to } = s.window;
  const facts = storyFacts(s.every.map((t) => ({ id: t.id, title: "", artist: "", ms: t.ms, plays: t.plays, at: from })), from, Infinity, lookup);
  facts.fresh = s.fresh.map(song); facts.freshCount = s.freshCount;
  facts.comebacks = s.comebacks; facts.comebackCount = s.comebackCount;
  facts.newFaces = s.newFaces; facts.newFaceCount = s.newFaceCount;
  const input: ReplayInput = {
    totalMs: s.totalMs, plays: s.plays,
    tracks: s.every.map((t) => ({ ...t, year: lookup(t.id)?.year })),
    artists: s.artists, albums: s.albums, hours: s.hours, days: s.days,
    artistCount: s.counts.artists, albumCount: s.counts.albums,
    freshCount: s.freshCount, genres: facts.genres, genreTotal: facts.genreTotal, formats: facts.formats, sources: facts.sources,
    comebacks: s.comebacks, comebackCount: s.comebackCount, newFaces: s.newFaces, newFaceCount: s.newFaceCount,
    from, to: to - 1,
  };
  const before = s.before;
  if (before) {
    const genres = new Map<string, number>();
    for (const t of before.every) creditGenres(genres, classifyGenre(lookup(t.id)?.genre), t.ms);
    input.before = {
      id: before.id, complete: before.complete && before.detailed, totalMs: before.totalMs, activeDays: before.activeDays,
      artists: before.detailed ? before.artists : [],
      genres: [...genres].sort((a, b) => b[1] - a[1]), genreTotal: [...genres.values()].reduce((a, b) => a + b, 0),
    };
  }
  // Four weeks have a row for every day, all of it one for every month; the week and the year have slides of their own.
  const noon = (day: string): number => new Date(`${day}T12:00:00`).getTime();
  const pulse: PulseRow[] = s.window.period === "all"
    ? pulseRows(s.days.map((d) => ({ at: noon(d.date), id: "replay:day", title: "", artist: "", ms: d.ms })), "all", now).map(({ top: _top, ...row }) => row)
    : s.window.period === "fourWeeks"
      ? s.dayRows.map((d) => ({ at: noon(d.date), unit: "day" as const, ms: d.ms, ...(d.top ? { top: d.top } : {}) }))
      : [];
  return { summary: s, data: measuredPhoneData(s), facts, input, pulse };
}

/** How often an artist played in one part of a stretch: a day of the week, one of the four weeks, a month of the year. */
export interface ArtistStep {
  /** its first day */
  day: string;
  unit: "day" | "week" | "month";
  plays: number;
}

/** A new artist's way in, part by part; a year starts with the month before the first one that had them. */
export function artistSteps(s: RollingSummary, key: string, listens: readonly Listened[], buckets: readonly MonthBucket[]): ArtistStep[] {
  const { period, from, to, running } = s.window;
  const until = running ? Infinity : to;
  const own = listens.filter((l) => l.at >= from && l.at < until && l.artist.trim().toLowerCase() === key).map((l) => dayKey(new Date(l.at)));
  const between = (first: string, last: string): number => own.filter((day) => day >= first && day <= last).length;
  if (period === "week") return s.dayRows.map((d) => ({ day: d.date, unit: "day", plays: between(d.date, d.date) }));
  if (period === "fourWeeks")
    return Array.from({ length: Math.floor(s.dayRows.length / 7) }, (_, i) => {
      const week = s.dayRows.slice(i * 7, i * 7 + 7);
      return { day: week[0].date, unit: "week" as const, plays: between(week[0].date, week[6].date) };
    });
  if (period !== "twelveMonths") return [];
  const rows = s.monthRows.map((m, i): ArtistStep => {
    // A month lying in the stretch whole is counted; one it cuts is told by the history.
    const [y, n] = m.month.split("-").map(Number);
    const whole = m.days === new Date(y, n, 0).getDate() || (running && i === s.monthRows.length - 1);
    const counted = buckets.reduce((sum, b) => sum + (b.month === m.month ? b.artists[key]?.plays ?? 0 : 0), 0);
    return { day: `${m.month}-01`, unit: "month", plays: whole ? counted : between(`${m.month}-01`, `${m.month}-31`) };
  });
  const first = rows.findIndex((r) => r.plays > 0);
  return first < 0 ? [] : rows.slice(Math.max(0, first - 1));
}
