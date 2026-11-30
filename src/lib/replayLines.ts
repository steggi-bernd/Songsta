/**
 * Which of Codex's Replay lines a card says (docs/REPLAY-KONZEPT.md, steps 1 and 2; the user, 2026-11-28:
 * "befasse dich intensiv mit codex's konzepten"). The period's facts in one shape for both apps, a check for
 * each line's condition (Codex's `when` texts are descriptions, these are the rules), and a choice that
 * stays put for a period: a concrete story before a general one, and from equals the one whose turn it is.
 * German and English have the lines; another language keeps its translated headlines until it has them all,
 * so no story mixes languages. Pure apart from the language: the computer and the phone share it.
 */
import { REPLAY_VARIANTS, type ReplayVariant } from "../locales/replayCopyV2";
import { enoughGenreCoverage } from "./genreProfile";
import { currentLanguage, textLocale } from "./i18n";
import { variantIndex, type Comeback, type NewFace } from "./replayStories";

/**
 * The period before (the month or the year before; none for all of it), for Codex's comparisons: only when
 * what's kept covers it whole, since a gap in what's kept is no time without music.
 */
export interface ReplayBefore {
  /** "2026-10", or "2025" for a year */
  id: string;
  /** this period and the one before are both over: only then are amounts compared, never a whole month against one still running */
  complete: boolean;
  totalMs: number;
  activeDays: number;
  /** the most listened artists, most first */
  artists: { name: string; ms: number }[];
  /** genre → time, most first; `genreTotal`: the time with a trusted genre */
  genres: [string, number][];
  genreTotal: number;
}

/** What a platform knows about a period, in one shape. */
export interface ReplayInput {
  totalMs: number;
  plays: number;
  /** every song heard in the period; `year` where the library knows when it came out */
  tracks: { id: string; ms: number; plays: number; year?: number }[];
  artists: { name: string; ms: number }[];
  albums: { name: string; ms: number }[];
  /** how many there were in all, when the lists above are only the top ones */
  artistCount?: number;
  albumCount?: number;
  /** time per hour of the day, 0–23 */
  hours: number[];
  /** time per calendar day, "YYYY-MM-DD" */
  days: { date: string; ms: number }[];
  freshCount: number;
  /** genre → time, most first; `genreTotal`: the time with a trusted genre */
  genres: [string, number][];
  genreTotal: number;
  formats: { hires: number; lossless: number; lossy: number };
  sources: { local: number; jf: number; ss: number };
  comebacks: Comeback[];
  comebackCount: number;
  newFaces: NewFace[];
  newFaceCount: number;
  /** the period's first day and its last (today for one still running), for days of the week it had */
  from: number;
  to: number;
  /** the period before, when there is one and what's kept covers it */
  before?: ReplayBefore;
  /** the top album's songs heard in the period, of all it has (`albumRunOf`) */
  albumRun?: { heard: number; total: number };
}

/**
 * How much of an album a period heard, for Codex's "Ein Album am Stück": its songs played at least once, of
 * all it has. Only for an album or an EP of four songs or more: a compilation's songs aren't one album's run,
 * and a single is no run at all. Matched by the songs' ids, so another copy of a song doesn't count it twice.
 */
export function albumRunOf(album: { kind?: string; tracks: { id: string }[] } | undefined, played: ReadonlySet<string>): { heard: number; total: number } | undefined {
  if (!album || album.kind === "compilation" || album.kind === "single") return undefined;
  const ids = [...new Set(album.tracks.map((t) => t.id))];
  if (ids.length < 4) return undefined;
  return { heard: ids.filter((id) => played.has(id)).length, total: ids.length };
}

export interface ReplayFacts {
  minutes: number;
  plays: number;
  activeDays: number;
  distinctTracks: number;
  distinctArtists: number;
  distinctAlbums: number;
  topTrackPlays: number;
  secondTrackPlays: number;
  topTrackShare: number;
  top5TrackShare: number;
  topAlbumShare: number;
  secondAlbumShare: number;
  topArtistShare: number;
  secondArtistShare: number;
  topArtistMinutes: number;
  firstListens: number;
  firstListensRatio: number;
  genreCoverage: number;
  distinctGenres: number;
  topGenreShare: number;
  peakHour: number;
  peakHourRatio: number;
  bestWeekday: number;
  bestDayIsWeekend: boolean;
  weekdayTopTwoDiff: number;
  largestDay: string;
  largestDayMinutes: number;
  medianActiveDayMinutes: number;
  losslessShare: number;
  hiresShare: number;
  formatCoverage: number;
  localShare: number;
  serverShare: number;
  sourceCoverage: number;
  comebacks90: number;
  comebacks180: number;
  comebackReplayed: number;
  firstTimeArtists: number;
  newArtistInTop5: boolean;
  /** of the time listened, how much has a known release year */
  yearCoverage: number;
  distinctDecades: number;
  topDecade: number;
  topDecadeShare: number;
  yearGap: number;
  /** time per weekend day against per weekday, of the days the period had: 0.5 is even */
  weekendShare: number;
  /** minutes on an average weekday and weekend day of the period */
  weekdayMinutes: number;
  weekendMinutes: number;
  /** each decade with time (its first year), in order */
  decadeList: [number, number][];
  /** the period before's minutes, when it and this one both had enough music; else 0 */
  beforeMinutes: number;
  /** this period and the one before are both over, with enough music each: amounts may be compared */
  comparable: boolean;
  /** this period's top artist led the one before as well */
  topArtistAgain: boolean;
  /** this period's top genre leads clearly and didn't lead the one before (both periods' genres trusted) */
  topGenreNew: boolean;
  /** the leading genres' shares of all the time listened, before and now (comparable periods, trusted genres) */
  genreShifts: { genre: string; before: number; now: number }[];
  /** the top album's songs heard and all it has (0 when it's no album to run through), and the share heard */
  albumHeard: number;
  albumTracks: number;
  albumCompletion: number;
}

const share = (n: number, d: number): number => (d > 0 ? n / d : 0);
const DAY = 86_400_000;
/** What a period needs before it's compared with another: an hour of music on three days at least. */
const ENOUGH_MS = 60 * 60_000;
const ENOUGH_DAYS = 3;
/** An artist who "led" a period had half an hour of it at least. */
const LEAD_ARTIST_MS = 30 * 60_000;
const sameName = (a?: string, b?: string): boolean => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

export function replayFacts(i: ReplayInput): ReplayFacts {
  const byPlays = [...i.tracks].sort((a, b) => b.plays - a.plays || b.ms - a.ms);
  const plays = i.plays || byPlays.reduce((s, t) => s + t.plays, 0);
  const albums = [...i.albums].sort((a, b) => b.ms - a.ms);
  const artists = [...i.artists].sort((a, b) => b.ms - a.ms);
  const active = i.days.filter((d) => d.ms > 0);
  const dayMinutes = active.map((d) => d.ms / 60000).sort((a, b) => a - b);
  const largest = active.reduce<{ date: string; ms: number } | null>((best, d) => (!best || d.ms > best.ms ? d : best), null);
  const hourOrder = i.hours.map((ms, h) => [h, ms] as const).sort((a, b) => b[1] - a[1]);
  // The days of the week: time on each, and how many of each the period had so far.
  const perDay = new Array(7).fill(0);
  for (const d of i.days) perDay[new Date(`${d.date}T12:00:00`).getDay()] += d.ms;
  const had = new Array(7).fill(0);
  const first = new Date(i.from).setHours(12, 0, 0, 0);
  const count = Math.max(0, Math.round((new Date(i.to).setHours(12, 0, 0, 0) - first) / DAY) + 1);
  const startDay = new Date(first).getDay();
  for (let d = 0; d < 7; d++) had[(startDay + d) % 7] = Math.floor(count / 7) + (d < count % 7 ? 1 : 0);
  const weekendMs = perDay[0] + perDay[6];
  const weekendDays = had[0] + had[6];
  const weekdayDays = had.reduce((s, n) => s + n, 0) - weekendDays;
  const weekendRate = share(weekendMs, weekendDays);
  const weekdayRate = share(i.totalMs - weekendMs, weekdayDays);
  const dayOrder = perDay.map((ms, d) => [d, ms] as const).sort((a, b) => b[1] - a[1]);
  // Decades, from the songs whose year is known.
  let dated = 0;
  const decades = new Map<number, number>();
  let oldest = Infinity;
  let newest = -Infinity;
  for (const t of i.tracks) {
    if (!t.year || t.year < 1900) continue;
    dated += t.ms;
    const dec = Math.floor(t.year / 10) * 10;
    decades.set(dec, (decades.get(dec) ?? 0) + t.ms);
    oldest = Math.min(oldest, t.year);
    newest = Math.max(newest, t.year);
  }
  const topDecade = [...decades].sort((a, b) => b[1] - a[1])[0];
  const formatTotal = i.formats.hires + i.formats.lossless + i.formats.lossy;
  const sourceTotal = i.sources.local + i.sources.jf + i.sources.ss;
  // The period before (Codex's "Was sich verändert hat"): both with enough music; amounts only when both are
  // over; genres only when both periods' genres are trusted.
  const before = i.before && i.before.totalMs >= ENOUGH_MS && i.before.activeDays >= ENOUGH_DAYS && i.totalMs >= ENOUGH_MS && active.length >= ENOUGH_DAYS ? i.before : undefined;
  const beforeArtist = before ? [...before.artists].sort((a, b) => b.ms - a.ms)[0] : undefined;
  const trusted = !!before && enoughGenreCoverage(i.genreTotal, i.totalMs) && enoughGenreCoverage(before.genreTotal, before.totalMs);
  const lead = i.genres[0];
  const comparable = !!before?.complete;
  const genreShifts: ReplayFacts["genreShifts"] = [];
  if (before && comparable && trusted) {
    const then = new Map(before.genres.map(([g, ms]) => [g.toLowerCase(), ms]));
    const now = new Map(i.genres.map(([g, ms]) => [g.toLowerCase(), ms]));
    const names = new Map<string, string>();
    for (const [g] of [...i.genres.slice(0, 3), ...before.genres.slice(0, 3)]) if (!names.has(g.toLowerCase())) names.set(g.toLowerCase(), g);
    for (const [key, genre] of names) genreShifts.push({ genre, before: share(then.get(key) ?? 0, before.totalMs), now: share(now.get(key) ?? 0, i.totalMs) });
    genreShifts.sort((a, b) => b.now - a.now || b.before - a.before);
  }
  return {
    minutes: Math.round(i.totalMs / 60000),
    plays,
    activeDays: active.length,
    distinctTracks: i.tracks.length,
    distinctArtists: i.artistCount ?? artists.length,
    distinctAlbums: i.albumCount ?? albums.length,
    topTrackPlays: byPlays[0]?.plays ?? 0,
    secondTrackPlays: byPlays[1]?.plays ?? 0,
    topTrackShare: share(byPlays[0]?.plays ?? 0, plays),
    top5TrackShare: share(byPlays.slice(0, 5).reduce((s, t) => s + t.plays, 0), plays),
    topAlbumShare: share(albums[0]?.ms ?? 0, i.totalMs),
    secondAlbumShare: share(albums[1]?.ms ?? 0, i.totalMs),
    topArtistShare: share(artists[0]?.ms ?? 0, i.totalMs),
    secondArtistShare: share(artists[1]?.ms ?? 0, i.totalMs),
    topArtistMinutes: Math.round((artists[0]?.ms ?? 0) / 60000),
    firstListens: i.freshCount,
    firstListensRatio: share(i.freshCount, i.tracks.length),
    genreCoverage: share(i.genreTotal, i.totalMs),
    distinctGenres: i.genres.length,
    topGenreShare: share(i.genres[0]?.[1] ?? 0, i.totalMs),
    peakHour: hourOrder[0]?.[0] ?? 0,
    peakHourRatio: (hourOrder[1]?.[1] ?? 0) > 0 ? hourOrder[0][1] / hourOrder[1][1] : Infinity,
    bestWeekday: dayOrder[0][0],
    bestDayIsWeekend: dayOrder[0][0] === 0 || dayOrder[0][0] === 6,
    weekdayTopTwoDiff: share(dayOrder[0][1] - dayOrder[1][1], i.totalMs),
    largestDay: largest?.date ?? "",
    largestDayMinutes: Math.round((largest?.ms ?? 0) / 60000),
    medianActiveDayMinutes: dayMinutes.length ? dayMinutes[Math.floor(dayMinutes.length / 2)] : 0,
    losslessShare: share(i.formats.hires + i.formats.lossless, formatTotal),
    hiresShare: share(i.formats.hires, formatTotal),
    formatCoverage: share(formatTotal, i.totalMs),
    localShare: share(i.sources.local, sourceTotal),
    serverShare: share(i.sources.jf + i.sources.ss, sourceTotal),
    sourceCoverage: share(sourceTotal, i.totalMs),
    comebacks90: i.comebackCount,
    comebacks180: i.comebacks.filter((c) => c.days >= 180).length,
    comebackReplayed: Math.max(0, ...i.comebacks.map((c) => c.plays)),
    firstTimeArtists: i.newFaceCount,
    newArtistInTop5: i.newFaces.some((a) => a.rank <= 5),
    yearCoverage: share(dated, i.totalMs),
    distinctDecades: decades.size,
    topDecade: topDecade?.[0] ?? 0,
    topDecadeShare: share(topDecade?.[1] ?? 0, dated),
    yearGap: dated > 0 ? newest - oldest : 0,
    weekendShare: share(weekendRate, weekendRate + weekdayRate),
    weekdayMinutes: Math.round(weekdayRate / 60000),
    weekendMinutes: Math.round(weekendRate / 60000),
    decadeList: [...decades].sort((a, b) => a[0] - b[0]),
    beforeMinutes: before ? Math.round(before.totalMs / 60000) : 0,
    comparable,
    topArtistAgain: !!artists[0] && !!beforeArtist && artists[0].ms >= LEAD_ARTIST_MS && beforeArtist.ms >= LEAD_ARTIST_MS && sameName(artists[0].name, beforeArtist.name),
    topGenreNew:
      trusted &&
      !!lead &&
      !!before?.genres[0] &&
      share(lead[1], i.totalMs) >= 0.15 &&
      share(lead[1] - (i.genres[1]?.[1] ?? 0), i.totalMs) >= 0.03 &&
      !sameName(lead[0], before.genres[0][0]),
    genreShifts,
    albumHeard: i.albumRun?.heard ?? 0,
    albumTracks: i.albumRun?.total ?? 0,
    albumCompletion: share(i.albumRun?.heard ?? 0, i.albumRun?.total ?? 0),
  };
}

/** When a line is true. Lines not listed are always true; `false` ones need facts Songsta doesn't keep yet. */
const WHEN: Record<string, (f: ReplayFacts) => boolean> = {
  "intro.active": (f) => f.minutes >= 1000,
  "intro.repeat": (f) => f.topTrackShare >= 0.15 && f.topTrackPlays >= 8,
  "intro.discover": (f) => f.firstListens >= 20 && f.firstListensRatio >= 0.35,
  "intro.low": (f) => f.minutes < 60,
  "listeningTime.high": (f) => f.minutes >= 1500,
  "listeningTime.steady": (f) => f.activeDays >= 20,
  "listeningTime.few": (f) => f.activeDays <= 5,
  "topTrack.repeat": (f) => f.topTrackPlays >= 10,
  "topTrack.close": (f) => f.secondTrackPlays >= 3 && f.topTrackPlays - f.secondTrackPlays <= 2,
  "topTrack.loyal": (f) => f.topTrackShare >= 0.2 && f.topTrackPlays >= 7,
  "topTrack.varied": (f) => f.top5TrackShare < 0.3 && f.plays >= 25,
  "topAlbum.dominant": (f) => f.topAlbumShare >= 0.25,
  "topAlbum.variety": (f) => f.distinctAlbums >= 25,
  "topAlbum.close": (f) => f.secondAlbumShare > 0 && f.topAlbumShare - f.secondAlbumShare < 0.03,
  "topAlbum.full": (f) => f.albumTracks >= 4 && f.albumCompletion >= 0.8,
  "topArtist.loyal": (f) => f.topArtistShare >= 0.25 && f.topArtistMinutes >= 60,
  "topArtist.varied": (f) => f.distinctArtists >= 50,
  "topArtist.close": (f) => f.secondArtistShare > 0 && f.topArtistShare - f.secondArtistShare <= 0.03,
  "topArtist.return": (f) => f.topArtistAgain,
  "discoveries.base1": (f) => f.firstListens >= 2,
  "discoveries.base2": (f) => f.firstListens >= 2,
  "discoveries.base3": (f) => f.firstListens >= 2,
  "discoveries.many": (f) => f.firstListens >= 20,
  "discoveries.mostly": (f) => f.firstListensRatio >= 0.5 && f.firstListens >= 15,
  "discoveries.none": (f) => f.firstListens === 0 && f.plays >= 3,
  "discoveries.one": (f) => f.firstListens === 1,
  "discoveries.returning": (f) => f.firstListens > 0 && f.firstListensRatio < 0.1,
  "genre.base1": (f) => f.genreCoverage >= 0.5,
  "genre.base2": (f) => f.genreCoverage >= 0.5,
  "genre.base3": (f) => f.genreCoverage >= 0.5,
  "genre.diverse": (f) => f.genreCoverage >= 0.7 && f.distinctGenres >= 8,
  "genre.clear": (f) => f.genreCoverage >= 0.7 && f.topGenreShare >= 0.5,
  "genre.neighbors": () => false,
  "genre.fresh": (f) => f.topGenreNew,
  "genre.focus": (f) => f.genreCoverage >= 0.8 && f.distinctGenres <= 2,
  "timeOfDay.morning": (f) => f.peakHour >= 5 && f.peakHour < 11,
  "timeOfDay.midday": (f) => f.peakHour >= 11 && f.peakHour < 17,
  "timeOfDay.evening": (f) => f.peakHour >= 17 && f.peakHour < 23,
  "timeOfDay.night": (f) => f.peakHour >= 23 || f.peakHour < 5,
  "timeOfDay.close": (f) => f.peakHourRatio < 1.2,
  "weekday.weekend": (f) => f.bestDayIsWeekend,
  "weekday.weekday": (f) => !f.bestDayIsWeekend,
  "weekday.close": (f) => f.weekdayTopTwoDiff < 0.05,
  "pulse.steady": (f) => f.activeDays >= 22,
  "pulse.spike": (f) => f.activeDays >= 3 && f.largestDayMinutes >= 3 * f.medianActiveDayMinutes,
  "pulse.quiet": (f) => f.activeDays <= 7,
  "sound.lossless": (f) => f.formatCoverage >= 0.5 && f.losslessShare >= 0.7,
  "sound.mixed": (f) => f.formatCoverage >= 0.5 && f.losslessShare >= 0.2 && f.losslessShare < 0.7,
  "sound.hires": (f) => f.formatCoverage >= 0.5 && f.hiresShare >= 0.2,
  "sound.unknown": (f) => f.formatCoverage < 0.5,
  "sources.local": (f) => f.sourceCoverage >= 0.5 && f.localShare >= 0.7,
  "sources.server": (f) => f.sourceCoverage >= 0.5 && f.serverShare >= 0.7,
  "sources.mixed": (f) => f.localShare >= 0.2 && f.serverShare >= 0.2,
  "sources.unknown": (f) => f.sourceCoverage < 0.5,
  "comeback.base1": (f) => f.comebacks90 >= 1,
  "comeback.base2": (f) => f.comebacks90 >= 1,
  "comeback.base3": (f) => f.comebacks90 >= 2,
  "comeback.base4": (f) => f.comebacks180 >= 1,
  "comeback.base5": (f) => f.comebackReplayed >= 3,
  "decades.base1": (f) => f.yearCoverage >= 0.6 && f.distinctDecades >= 3,
  "decades.base2": (f) => f.yearCoverage >= 0.6 && f.distinctDecades >= 4,
  // One decade alone is no journey through time: the card wants two at least.
  "decades.base3": (f) => f.yearCoverage >= 0.7 && f.distinctDecades >= 2 && f.topDecadeShare >= 0.45,
  "decades.base4": (f) => f.yearCoverage >= 0.6 && f.distinctDecades >= 2,
  "decades.base5": (f) => f.yearCoverage >= 0.7 && f.yearGap >= 35,
  "newArtist.base1": (f) => f.firstTimeArtists >= 2,
  "newArtist.base2": (f) => f.firstTimeArtists >= 5,
  "newArtist.base3": (f) => f.newArtistInTop5,
  "newArtist.base4": (f) => f.firstTimeArtists === 1,
  "newArtist.base5": (f) => f.firstTimeArtists >= 10,
  "weekend.base1": (f) => f.activeDays >= 4 && f.weekendShare >= 0.6,
  "weekend.base2": (f) => f.activeDays >= 8 && 1 - f.weekendShare >= 0.8,
  "weekend.base3": (f) => f.activeDays >= 8 && Math.abs(f.weekendShare - 0.5) < 0.05,
  "weekend.base4": (f) => f.activeDays >= 4 && f.weekendShare >= 0.7,
  "weekend.base5": (f) => f.activeDays >= 8 && 1 - f.weekendShare >= 0.7,
};

/** Lines that only describe, as general as a card's plain ones: they never push a plain one aside. */
const PLAIN = /\.base\d$|^weekday\.(weekend|weekday)$|^topTrack\.recap$/;

export type ReplayCategory =
  | "intro"
  | "listeningTime"
  | "topTrack"
  | "topAlbum"
  | "topArtist"
  | "discoveries"
  | "genre"
  | "timeOfDay"
  | "weekday"
  | "pulse"
  | "sound"
  | "sources"
  | "closing"
  | "comeback"
  | "decades"
  | "newArtist"
  | "weekend";

export interface ReplayLine {
  id: string;
  headline: string;
  body: string;
}

/** A decade as people say it: the 80s, the 2000s ("80", "2000" for the lines' {decade}). */
export function decadeName(start: number): string {
  return start < 2000 ? String(start % 100).padStart(2, "0") : String(start);
}

/** Whether any line of the category is true for these facts (a card can stay away when none is). */
export function replayHas(category: ReplayCategory, facts: ReplayFacts): boolean {
  return REPLAY_VARIANTS.some((v) => v.id.startsWith(`${category}.`) && (WHEN[v.id]?.(facts) ?? true));
}

/**
 * The card's line for this period, or null when the language has no lines yet (the card keeps its own
 * headline then) or none fits. `values` fills the placeholders; a line needing one that's missing stays out.
 */
export function replayLine(
  category: ReplayCategory,
  facts: ReplayFacts,
  period: string,
  values: Record<string, string | number | undefined> = {},
  avoid: readonly string[] = []
): ReplayLine | null {
  const lang = currentLanguage();
  if (lang !== "de" && lang !== "en") return null;
  const month = /^\d{4}-\d{2}$/.test(period);
  const fits = (v: ReplayVariant): boolean => {
    if (!v.id.startsWith(`${category}.`) || avoid.includes(v.id) || (v.month && !month)) return false;
    if (!(WHEN[v.id]?.(facts) ?? true)) return false;
    const text = v[lang].headline + v[lang].body;
    return [...text.matchAll(/\{(\w+)\}/g)].every((m) => values[m[1]] !== undefined && values[m[1]] !== "");
  };
  const fitting = REPLAY_VARIANTS.filter(fits);
  const concrete = fitting.filter((v) => !PLAIN.test(v.id));
  const pool = concrete.length ? concrete : fitting;
  if (!pool.length) return null;
  const v = pool[variantIndex(category, period, pool.length)];
  const fill = (s: string): string =>
    s.replace(/\{(\w+)\}/g, (_, k: string) => {
      const x = values[k];
      return typeof x === "number" ? x.toLocaleString(textLocale()) : String(x ?? "");
    });
  return { id: v.id, headline: fill(v[lang].headline), body: fill(v[lang].body) };
}

/**
 * Whether the interface's language has Replay's new words (German and English for now): a card's extra
 * that has no translation yet stays away, so no story mixes languages.
 */
export function replayLinesSpoken(): boolean {
  const lang = currentLanguage();
  return lang === "de" || lang === "en";
}

/** One line by its id, when it holds for these facts and has what it needs (else null); German and English. */
export function replayLineOf(id: string, facts: ReplayFacts, values: Record<string, string | number | undefined> = {}): ReplayLine | null {
  const lang = currentLanguage();
  const v = REPLAY_VARIANTS.find((x) => x.id === id);
  if (!v || (lang !== "de" && lang !== "en") || !(WHEN[id]?.(facts) ?? true)) return null;
  const text = v[lang].headline + v[lang].body;
  if (![...text.matchAll(/\{(\w+)\}/g)].every((m) => values[m[1]] !== undefined && values[m[1]] !== "")) return null;
  const fill = (s: string): string =>
    s.replace(/\{(\w+)\}/g, (_, k: string) => {
      const x = values[k];
      return typeof x === "number" ? x.toLocaleString(textLocale()) : String(x ?? "");
    });
  return { id, headline: fill(v[lang].headline), body: fill(v[lang].body) };
}

type Said = { headline: string; body: string };

/**
 * The change card's lines. Codex named the card ("Was sich verändert hat": two months that are over, the
 * same footing, an honest comparison of time or genres) and gave it no lines; these are written like his,
 * German and English, by which way the time went. Plain about it: more or less music is no judgement.
 */
const CHANGE: Record<"up" | "down" | "same", { de: Said; en: Said }[]> = {
  up: [
    { de: { headline: "Mehr Musik als im {month}.", body: "Diesmal {minutes} Minuten, im {month} waren es {before}." }, en: { headline: "More music than in {month}.", body: "{minutes} minutes this time, {before} in {month}." } },
    { de: { headline: "Der {month} war ruhiger.", body: "Von {before} auf {minutes} Minuten." }, en: { headline: "{month} was quieter.", body: "From {before} to {minutes} minutes." } },
  ],
  down: [
    { de: { headline: "Etwas ruhiger als im {month}.", body: "Diesmal {minutes} Minuten, im {month} waren es {before}." }, en: { headline: "A little quieter than in {month}.", body: "{minutes} minutes this time, {before} in {month}." } },
    { de: { headline: "Weniger Minuten als im {month}.", body: "Von {before} auf {minutes} Minuten." }, en: { headline: "Fewer minutes than in {month}.", body: "From {before} to {minutes} minutes." } },
  ],
  same: [
    { de: { headline: "Ungefähr so viel wie im {month}.", body: "Diesmal {minutes} Minuten, im {month} waren es {before}." }, en: { headline: "About as much as in {month}.", body: "{minutes} minutes this time, {before} in {month}." } },
    { de: { headline: "Ganz ähnlich wie im {month}.", body: "{minutes} Minuten diesmal, {before} im {month}." }, en: { headline: "Much like {month}.", body: "{minutes} minutes this time, {before} in {month}." } },
  ],
};

/**
 * The change card's line (`month`: the month before, named), or null: the periods aren't comparable, or the
 * language has no lines for the card yet. The card stays away then, so no story mixes languages.
 */
export function replayChange(facts: ReplayFacts, period: string, month: string): ReplayLine | null {
  const lang = currentLanguage();
  if ((lang !== "de" && lang !== "en") || !facts.comparable || facts.beforeMinutes <= 0) return null;
  const ratio = facts.minutes / facts.beforeMinutes - 1;
  const way = ratio >= 0.15 ? "up" : ratio <= -0.15 ? "down" : "same";
  const list = CHANGE[way];
  const n = variantIndex(`change.${way}`, period, list.length);
  const values: Record<string, string> = { month, minutes: facts.minutes.toLocaleString(textLocale()), before: facts.beforeMinutes.toLocaleString(textLocale()) };
  const fill = (s: string): string => s.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? "");
  return { id: `change.${way}${n + 1}`, headline: fill(list[n][lang].headline), body: fill(list[n][lang].body) };
}
