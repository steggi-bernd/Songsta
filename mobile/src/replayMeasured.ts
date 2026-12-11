/** Adapt the shared measured Replay summary to the phone's slides. The journal remains the history. */
import type { MonthBucket, ReplayPeriod, ReplaySummary as MeasuredSummary } from "../../electron/stats";
import type { ReplayInput } from "../../src/lib/replayLines";
import { classifyGenre, creditGenres } from "../../src/lib/genreProfile";
import { summarizeBuckets } from "../../src/lib/replaySummary";
import { phoneReplayInput, pulseRows, storyFacts, type PulseRow, type SongFacts } from "./replayStory";
import type { PhoneListen, ReplaySummary, ReplayTop } from "./stores/listens";

const song = (t: { id: string; title: string; artist: string; thumb: string; ms: number; plays: number }): ReplayTop => ({ id: t.id, name: t.title, sub: t.artist, thumb: t.thumb, ms: t.ms, plays: t.plays });
export function measuredPhoneData(s: MeasuredSummary): ReplaySummary {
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

/** Monthly song totals are used only for genre/format metadata, never to invent daily events. */
export function measuredPhoneStory(buckets: MonthBucket[], period: ReplayPeriod, lookup: (id: string) => SongFacts | undefined, now = new Date()) {
  const s = summarizeBuckets(buckets, period, now);
  const rows: PhoneListen[] = buckets.flatMap((b) => Object.entries(b.tracks).map(([id, t]) => ({ id, title: t.title, artist: t.artist, thumb: t.thumb, ms: t.ms, plays: t.plays, at: new Date(`${b.month}-01T00:00:00`).getTime() })));
  const start = s.months.length ? new Date(`${s.months[0]}-01T00:00:00`).getTime() : now.getTime();
  const end = period === "lastMonth" ? new Date(now.getFullYear(), now.getMonth(), 1).getTime() : Infinity;
  const facts = storyFacts(rows, start, end, lookup);
  facts.fresh = s.fresh.map(song); facts.freshCount = s.freshCount;
  facts.comebacks = s.comebacks; facts.comebackCount = s.comebackCount;
  facts.newFaces = s.newFaces; facts.newFaceCount = s.newFaceCount;
  const input: ReplayInput = {
    ...phoneReplayInput(rows, start, end, lookup, facts),
    totalMs: s.totalMs, plays: s.plays,
    tracks: s.every.map((t) => ({ ...t, year: lookup(t.id)?.year })),
    artists: s.artists, albums: s.albums, hours: s.hours, days: s.days,
    artistCount: s.counts.artists, albumCount: s.counts.albums,
  };
  if (s.before) {
    const genres = new Map<string, number>();
    for (const t of s.before.every) creditGenres(genres, classifyGenre(lookup(t.id)?.genre), t.ms);
    input.before = { ...s.before, genres: [...genres].sort((a, b) => b[1] - a[1]), genreTotal: [...genres.values()].reduce((a, b) => a + b, 0) };
  }
  const pulse: PulseRow[] = pulseRows(s.days.map((d) => ({ at: new Date(`${d.date}T12:00:00`).getTime(), id: "replay:day", title: "", artist: "", ms: d.ms })), period, now).map(({ top: _top, ...row }) => row);
  return { summary: s, data: measuredPhoneData(s), facts, input, pulse };
}
