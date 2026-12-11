/**
 * What the phone's Replay story says beyond the counts of stores/listens.ts summarize, as the
 * computer's slides do (src/views/ReplayView.tsx): the songs new to you in the period, mostly which
 * genre, how it sounded (hi-res, lossless, lossy) and where it came from (your server, your folders),
 * and the pulse day by day. Pure, for tests.
 */
import { classifyGenre, creditGenres } from "../../src/lib/genreProfile";
import { comebacksOf, newFacesOf, type Comeback, type NewFace, type PeriodArtist, type PeriodSong } from "../../src/lib/replayStories";
import type { ReplayBefore, ReplayInput } from "../../src/lib/replayLines";
import type { PhoneListen, ReplayTop } from "./stores/listens";

/** What the library knows about a song, by its id (this phone's library; the computer's songs where the ids match). */
export interface SongFacts {
  genre?: string;
  codec?: string;
  lossless?: boolean;
  bitsPerSample?: number;
  sampleRate?: number;
  year?: number;
}

export interface StoryFacts {
  /** songs whose first play anywhere was in the period, most played first */
  fresh: ReplayTop[];
  freshCount: number;
  /** genre → time listened, most first */
  genres: [string, number][];
  genreTotal: number;
  formats: { hires: number; lossless: number; lossy: number };
  sources: { local: number; jf: number; ss: number };
  /** songs back after a long pause (src/lib/replayStories.ts) */
  comebacks: Comeback[];
  /** artists heard for the first time in the period */
  newFaces: NewFace[];
  /** how many of each in all (the lists hold the first few) */
  comebackCount: number;
  newFaceCount: number;
}

const LOSSLESS = /FLAC|ALAC|WAV|AIFF|APE|WV|DSD|PCM/;

/** The period's facts from every listen kept (all of them: whether a song is new needs what came before). */
export function storyFacts(listens: readonly PhoneListen[], from: number, to: number, lookup: (id: string) => SongFacts | undefined): StoryFacts {
  const firstAt = new Map<string, number>();
  for (const l of listens) {
    const seen = firstAt.get(l.id);
    if (seen === undefined || l.at < seen) firstAt.set(l.id, l.at);
  }
  const fresh = new Map<string, ReplayTop>();
  const genres = new Map<string, number>();
  const formats = { hires: 0, lossless: 0, lossy: 0 };
  const sources = { local: 0, jf: 0, ss: 0 };
  for (const l of listens) {
    if (l.at < from || l.at >= to) continue;
    const first = firstAt.get(l.id) ?? l.at;
    if (first >= from && first < to) {
      const row = fresh.get(l.id) ?? { name: l.title, sub: l.artist, thumb: l.thumb ?? "", ms: 0, plays: 0, id: l.id };
      row.ms += l.ms;
      row.plays += l.plays ?? 1;
      if (!row.thumb && l.thumb) row.thumb = l.thumb;
      fresh.set(l.id, row);
    }
    if (l.id.startsWith("jf:")) sources.jf += l.ms;
    else if (l.id.startsWith("ss:")) sources.ss += l.ms;
    else if (l.id.startsWith("local:")) sources.local += l.ms;
    const facts = lookup(l.id);
    if (!facts) continue;
    creditGenres(genres, classifyGenre(facts.genre), l.ms);
    const name = (facts.codec ?? "").toUpperCase();
    const lossless = facts.lossless || LOSSLESS.test(name);
    if (lossless && ((facts.bitsPerSample ?? 16) > 16 || (facts.sampleRate ?? 44100) > 48000)) formats.hires += l.ms;
    else if (lossless) formats.lossless += l.ms;
    else if (name) formats.lossy += l.ms;
  }
  // What came before the period: when each song was last heard, which artists were, how far back it's kept.
  let keptSince: number | undefined;
  const lastBefore = new Map<string, number>();
  const artistsBefore = new Set<string>();
  const songs = new Map<string, PeriodSong>();
  const artists = new Map<string, PeriodArtist>();
  for (const l of listens) {
    if (keptSince === undefined || l.at < keptSince) keptSince = l.at;
    const key = (l.artist ?? "").trim().toLowerCase();
    if (l.at < from) {
      if ((lastBefore.get(l.id) ?? -Infinity) < l.at) lastBefore.set(l.id, l.at);
      if (key) artistsBefore.add(key);
      continue;
    }
    if (l.at >= to) continue;
    const song = songs.get(l.id) ?? { id: l.id, title: l.title, artist: l.artist, thumb: l.thumb ?? "", ms: 0, plays: 0 };
    song.ms += l.ms;
    song.plays += l.plays ?? 1;
    if (!song.thumb && l.thumb) song.thumb = l.thumb;
    songs.set(l.id, song);
    if (key) {
      const artist = artists.get(key) ?? { key, name: l.artist, ms: 0 };
      artist.ms += l.ms;
      artists.set(key, artist);
    }
  }
  const comebacks = comebacksOf([...songs.values()], (id) => lastBefore.get(id), from, keptSince, undefined, Infinity);
  const newFaces = newFacesOf([...artists.values()], (key) => artistsBefore.has(key), from, keptSince, undefined, Infinity);
  const freshList = [...fresh.values()].sort((a, b) => b.plays - a.plays || b.ms - a.ms);
  const genreList = [...genres.entries()].sort((a, b) => b[1] - a[1]);
  return {
    fresh: freshList.slice(0, 24),
    freshCount: freshList.length,
    genres: genreList,
    genreTotal: genreList.reduce((sum, [, ms]) => sum + ms, 0),
    formats,
    sources,
    comebacks: comebacks.slice(0, 6),
    newFaces: newFaces.slice(0, 5),
    comebackCount: comebacks.length,
    newFaceCount: newFaces.length,
  };
}

/**
 * The period before (last month for this one, the one before for last month, last year for this year; none
 * for all of it), when the listens kept reach back past its start: the oldest are dropped first, so without
 * that its beginning may be missing, and a gap in what's kept is no time without music.
 */
export function phoneBefore(listens: readonly PhoneListen[], period: "month" | "lastMonth" | "year" | "all", now: Date, lookup: (id: string) => SongFacts | undefined): ReplayBefore | undefined {
  const y = now.getFullYear();
  const m = now.getMonth();
  const range =
    period === "month"
      ? [new Date(y, m - 1, 1), new Date(y, m, 1)]
      : period === "lastMonth"
        ? [new Date(y, m - 2, 1), new Date(y, m - 1, 1)]
        : period === "year"
          ? [new Date(y - 1, 0, 1), new Date(y, 0, 1)]
          : null;
  if (!range) return undefined;
  const [from, to] = range.map((d) => d.getTime());
  if (!listens.some((l) => l.at < from)) return undefined;
  let totalMs = 0;
  const days = new Set<string>();
  const artists = new Map<string, { name: string; ms: number }>();
  const genres = new Map<string, number>();
  for (const l of listens) {
    if (l.at < from || l.at >= to) continue;
    totalMs += l.ms;
    const d = new Date(l.at);
    if (l.ms > 0) days.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
    const key = (l.artist ?? "").trim().toLowerCase();
    if (key) {
      const a = artists.get(key) ?? { name: l.artist, ms: 0 };
      a.ms += l.ms;
      artists.set(key, a);
    }
    const facts = lookup(l.id);
    if (facts) creditGenres(genres, classifyGenre(facts.genre), l.ms);
  }
  const genreList = [...genres.entries()].sort((a, b) => b[1] - a[1]);
  const start = range[0];
  return {
    id: period === "year" ? String(y - 1) : `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}`,
    complete: period === "lastMonth",
    totalMs,
    activeDays: days.size,
    artists: [...artists.values()].sort((a, b) => b.ms - a.ms).slice(0, 10),
    genres: genreList,
    genreTotal: genreList.reduce((sum, [, ms]) => sum + ms, 0),
  };
}

/** The period in the shape Codex's lines read (src/lib/replayLines.ts), from every listen kept. */
export function phoneReplayInput(listens: readonly PhoneListen[], from: number, to: number, lookup: (id: string) => SongFacts | undefined, story: StoryFacts, before?: ReplayBefore): ReplayInput {
  const tracks = new Map<string, { id: string; ms: number; plays: number; year?: number }>();
  const artists = new Map<string, { name: string; ms: number }>();
  const albums = new Map<string, { name: string; ms: number }>();
  const hours = new Array(24).fill(0);
  const days = new Map<string, number>();
  let totalMs = 0;
  let plays = 0;
  for (const l of listens) {
    if (l.at < from || l.at >= to) continue;
    totalMs += l.ms;
    plays += l.plays ?? 1;
    const t = tracks.get(l.id) ?? { id: l.id, ms: 0, plays: 0, year: lookup(l.id)?.year };
    t.ms += l.ms;
    t.plays += l.plays ?? 1;
    tracks.set(l.id, t);
    const key = (l.artist ?? "").trim().toLowerCase();
    if (key) {
      const a = artists.get(key) ?? { name: l.artist, ms: 0 };
      a.ms += l.ms;
      artists.set(key, a);
    }
    if (l.album) {
      const b = albums.get(`${l.album}|${key}`) ?? { name: l.album, ms: 0 };
      b.ms += l.ms;
      albums.set(`${l.album}|${key}`, b);
    }
    const d = new Date(l.at);
    hours[d.getHours()] += l.ms;
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    days.set(day, (days.get(day) ?? 0) + l.ms);
  }
  return {
    totalMs,
    plays,
    tracks: [...tracks.values()],
    artists: [...artists.values()],
    albums: [...albums.values()],
    hours,
    days: [...days].map(([date, ms]) => ({ date, ms })),
    freshCount: story.freshCount,
    genres: story.genres,
    genreTotal: story.genreTotal,
    formats: story.formats,
    sources: story.sources,
    comebacks: story.comebacks,
    comebackCount: story.comebackCount,
    newFaces: story.newFaces,
    newFaceCount: story.newFaceCount,
    from: Math.max(from, listens.reduce((m, l) => Math.min(m, l.at), Date.now())),
    to: Math.min(to - 1, Date.now()),
    before,
  };
}

/** One row of the pulse: a day of a month, or a month of a longer period. */
export interface PulseRow {
  /** where the day or month starts */
  at: number;
  unit: "day" | "month";
  ms: number;
  /** the song played longest then */
  top?: { id: string; title: string; artist: string; thumb: string };
}

/**
 * The pulse, row by row: every day of a month (this one up to today), or every month of the year so far,
 * or the last twelve months of all of it. Quiet days and months stay in, so the gaps show.
 */
export function pulseRows(listens: readonly PhoneListen[], period: "month" | "lastMonth" | "year" | "all", now: Date): PulseRow[] {
  const y = now.getFullYear();
  const m = now.getMonth();
  const rows: PulseRow[] = [];
  if (period === "month" || period === "lastMonth") {
    const month = period === "month" ? m : m - 1;
    const days = period === "month" ? now.getDate() : new Date(y, m, 0).getDate();
    for (let d = 1; d <= days; d++) rows.push({ at: new Date(y, month, d).getTime(), unit: "day", ms: 0 });
  } else {
    let first = new Date(y, 0, 1);
    if (period === "all") {
      const earliest = listens.reduce((min, l) => Math.min(min, l.at), Infinity);
      const start = Number.isFinite(earliest) ? new Date(earliest) : now;
      first = new Date(Math.max(new Date(start.getFullYear(), start.getMonth(), 1).getTime(), new Date(y, m - 11, 1).getTime()));
    }
    for (let d = first; d.getTime() <= now.getTime(); d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) rows.push({ at: d.getTime(), unit: "month", ms: 0 });
  }
  if (!rows.length) return rows;
  const unit = rows[0].unit;
  const keyOf = (at: number): string => {
    const d = new Date(at);
    return unit === "day" ? `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` : `${d.getFullYear()}-${d.getMonth()}`;
  };
  const index = new Map(rows.map((r, i) => [keyOf(r.at), i]));
  const songs = rows.map(() => new Map<string, { ms: number; listen: PhoneListen }>());
  for (const l of listens) {
    const i = index.get(keyOf(l.at));
    if (i === undefined) continue;
    rows[i].ms += l.ms;
    const song = songs[i].get(l.id) ?? { ms: 0, listen: l };
    song.ms += l.ms;
    songs[i].set(l.id, song);
  }
  rows.forEach((row, i) => {
    let best: { ms: number; listen: PhoneListen } | undefined;
    for (const song of songs[i].values()) if (!best || song.ms > best.ms) best = song;
    if (best) row.top = { id: best.listen.id, title: best.listen.title, artist: best.listen.artist, thumb: best.listen.thumb ?? "" };
  });
  return rows;
}

/** A share bar's parts: the first four by size, the rest as one. */
export function shareParts(entries: [string, number][], total: number, other: string): { label: string; share: number }[] {
  if (!total) return [];
  const parts = entries.slice(0, 4).map(([label, ms]) => ({ label, share: ms / total }));
  const rest = entries.slice(4).reduce((sum, [, ms]) => sum + ms, 0);
  return rest > 0 ? [...parts, { label: other, share: rest / total }] : parts;
}
