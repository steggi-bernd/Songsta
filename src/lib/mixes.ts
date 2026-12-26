/**
 * Mixes built from the user's own library (Symfonium's "mixes", Spotify's
 * "Made for you"): one per big genre and decade, "On repeat" (most played),
 * "Rediscover" (never played yet) and one for this time of day and week
 * ("Sunday Evening", from the listening history). Each mix is drawn with a
 * seed of its id + today's date, so it stays put through the day and changes
 * daily. Where the songs are measured (the sound analysis), the day's pick plays
 * in an order that flows (lib/flowOrder.ts): close in key and tempo, the energy
 * rising and easing off, artists and albums kept apart.
 *
 * Variety (the user, 2026-12-05: "mixes sollen keine wände des gleichen albums sein"; lib/variety.ts): a mix
 * takes at most a few songs of one album and one artist, so a genre that is mostly one big album fills up from
 * its sub-genres and close genres instead; liked and often played songs come a little more often, songs never
 * played get their turn, songs skipped lately and the ones heard the days before less.
 */
import type { SoundFacts } from "../../electron/sound-analysis";
import type { Track } from "../types";
import { decadeOf, genresOf, type PlayCounts } from "./catalogBuild";
import { flowOrder } from "./flowOrder";
import { genreNeighbours } from "./genreGraph";
import { T } from "./i18n";
import { albumKeyOf } from "./libraryCore";
import { capsFor, pickVaried, seededRandom, spreadTracks, startOfDay, takeVaried, type Liveliness } from "./variety";

export interface Mix {
  id: string;
  title: string;
  subtitle: string;
  tracks: Track[];
}

const MIX_SIZE = 50;
const MIN_TRACKS = 8;

/** Today, as the clock on the wall says it: the mixes change at midnight here, not at midnight in London. */
const today = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

/** The day's pick of a pool, varied, in an order with artists and albums spread out; null with too few for a mix. */
function make(id: string, title: string, subtitle: string, pool: Track[], live: Liveliness = {}): Mix | null {
  const seed = `${id}|${today()}`;
  const picked = pickVaried(pool, MIX_SIZE, seed, live);
  if (picked.length < MIN_TRACKS) return null;
  return { id, title, subtitle, tracks: spreadTracks(picked, seededRandom(seed)) };
}

/** `genres`: a song's genres as the library shows them (lib/albumGenres.ts genresOfTrack), so a genre's mix holds its page's songs; its own tags without. */
export function genreMixes(tracks: Track[], limit = 8, genres: (t: Track) => string[] = genresOf, live: Liveliness = {}): Mix[] {
  const byGenre = new Map<string, { name: string; tracks: Track[] }>();
  for (const t of tracks) {
    for (const g of genres(t)) {
      const key = g.toLowerCase();
      const cur = byGenre.get(key) ?? { name: g, tracks: [] };
      cur.tracks.push(t);
      byGenre.set(key, cur);
    }
  }
  const names = [...byGenre.values()].map((v) => v.name);
  const out: Mix[] = [];
  const biggestFirst = [...byGenre.entries()].filter(([, v]) => v.tracks.length >= MIN_TRACKS).sort((a, b) => b[1].tracks.length - a[1].tracks.length);
  for (const [key, v] of biggestFirst) {
    if (out.length >= limit) break;
    const id = `genre:${key}`;
    const seed = `${id}|${today()}`;
    const own = pickVaried(v.tracks, MIX_SIZE, seed, live);
    if (own.length >= MIX_SIZE) {
      out.push({ id, title: `${v.name} Mix`, subtitle: T("{count} songs", { count: v.tracks.length }), tracks: spreadTracks(own, seededRandom(seed)) });
      continue;
    }
    // Too few songs for a whole mix, or too few albums: its own first, then its sub-genres', then its closest
    // related genres' (the genre graph, lib/genreGraph.ts), still with every album's and artist's share capped.
    // Those keep their genre; the subtitle says where they're from.
    const { under, near } = genreNeighbours(v.name, names);
    const taken = new Set(own.map((t) => t.id));
    const pool: Track[] = [];
    const genreOf = new Map<string, string>();
    for (const n of [...under, ...near.filter((g) => g.weight >= 0.6)]) {
      if (own.length + pool.length >= MIX_SIZE * 3) break;
      for (const t of byGenre.get(n.name.toLowerCase())?.tracks ?? []) {
        if (taken.has(t.id)) continue;
        taken.add(t.id);
        pool.push(t);
        genreOf.set(t.id, n.name);
      }
    }
    const extra = pickVaried(pool, MIX_SIZE - own.length, `${seed}|more`, live, capsFor(MIX_SIZE), own);
    if (own.length + extra.length < MIN_TRACKS) continue;
    const ordered = [...spreadTracks(own, seededRandom(seed)), ...spreadTracks(extra, seededRandom(`${seed}|more`))];
    if (!extra.length) {
      out.push({ id, title: `${v.name} Mix`, subtitle: T("{count} songs", { count: v.tracks.length }), tracks: ordered });
      continue;
    }
    const from = [...new Set(extra.map((t) => genreOf.get(t.id) as string))];
    out.push({ id, title: `${v.name} Mix`, subtitle: T("{count} songs · with {genres}", { count: ordered.length, genres: from.slice(0, 2).join(", ") }), tracks: ordered });
  }
  return out;
}

export function decadeMixes(tracks: Track[], live: Liveliness = {}): Mix[] {
  const byDecade = new Map<string, Track[]>();
  for (const t of tracks) {
    const d = decadeOf(t.year);
    if (!d) continue;
    const list = byDecade.get(d);
    if (list) list.push(t);
    else byDecade.set(d, [t]);
  }
  return [...byDecade.entries()]
    .filter(([, list]) => list.length >= MIN_TRACKS)
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([d, list]) => make(`decade:${d}`, `${d} Mix`, T("{count} songs from the {d}", { count: list.length, d }), list, live))
    .filter((m): m is Mix => !!m);
}

export function onRepeatMix(tracks: Track[], counts: PlayCounts): Mix | null {
  const played = tracks.filter((t) => (counts[t.id]?.plays ?? 0) >= 2);
  if (played.length < MIN_TRACKS) return null;
  const top = [...played].sort((a, b) => (counts[b.id]?.plays ?? 0) - (counts[a.id]?.plays ?? 0)).slice(0, MIX_SIZE);
  // Ranked, not shuffled: this one is literally your most played songs.
  return { id: "onrepeat", title: T("On Repeat"), subtitle: T("Your most played songs"), tracks: top };
}

export function rediscoverMix(tracks: Track[], counts: PlayCounts, live: Liveliness = {}): Mix | null {
  // Not played before today: a song heard from it today stays in it until tomorrow.
  const dayStart = live.dayStart ?? startOfDay();
  const unplayed = tracks.filter((t) => !counts[t.id]?.plays || (counts[t.id].lastAt >= dayStart && counts[t.id].plays <= 1));
  if (unplayed.length < MIN_TRACKS) return null;
  return make("rediscover", T("Rediscover"), T("Songs you haven't played yet"), unplayed, live);
}

const WEEKDAYS = [T("Sunday"), T("Monday"), T("Tuesday"), T("Wednesday"), T("Thursday"), T("Friday"), T("Saturday")];

/** "Sunday Evening": the weekday and the part of the day; past midnight it is still the night before. */
export function momentTitle(now: number): string {
  const d = new Date(now);
  const h = d.getHours();
  const part = h < 5 || h >= 22 ? T("Night") : h >= 18 ? T("Evening") : h >= 14 ? T("Afternoon") : h >= 11 ? T("Midday") : T("Morning");
  return `${WEEKDAYS[h < 5 ? (d.getDay() + 6) % 7 : d.getDay()]} ${part}`;
}

/**
 * What you usually play around now: the songs the listening history ties to
 * this time of day and week (scores from listens.ts scoreMoments), best
 * first, a few of one album and artist at most, in an order that holds through
 * this part of the day. `keyOf` turns a played copy's id into its song's (merged duplicates).
 */
export function momentMix(
  tracks: Track[],
  scores: readonly { id: string; score: number }[],
  keyOf: (id: string) => string = (id) => id,
  now = Date.now()
): Mix | null {
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const seen = new Set<string>();
  const best = function* (): Generator<Track> {
    for (const s of scores) {
      const t = byId.get(keyOf(s.id)) ?? byId.get(s.id);
      if (!t || seen.has(t.id)) continue;
      seen.add(t.id);
      yield t;
    }
  };
  const picked = takeVaried(best(), MIX_SIZE, capsFor(MIX_SIZE));
  if (picked.length < MIN_TRACKS) return null;
  const title = momentTitle(now);
  return { id: "moment", title, subtitle: T("What you usually play around now"), tracks: spreadTracks(picked, seededRandom(`moment|${title}|${today()}`)) };
}

/**
 * Two mixes by sound (the sound analysis' energy): the calmest and the most
 * energetic fifth of the measured songs — relative to this library, so a
 * loud collection still gets its calm mix. Both need eight songs each.
 */
export function moodMixes(tracks: Track[], energyOf: (t: Track) => number | undefined, live: Liveliness = {}): Mix[] {
  const measured = tracks
    .map((t) => ({ t, e: energyOf(t) }))
    .filter((x): x is { t: Track; e: number } => typeof x.e === "number")
    .sort((a, b) => a.e - b.e);
  if (measured.length < MIN_TRACKS * 2) return [];
  const fifth = Math.max(MIN_TRACKS, Math.floor(measured.length / 5));
  return [
    make("mood:calm", T("Calm Mix"), T("Quiet, gentle songs from your library"), measured.slice(0, fifth).map((x) => x.t), live),
    make("mood:upbeat", T("Upbeat Mix"), T("Your most energetic songs"), measured.slice(-fifth).map((x) => x.t), live),
  ].filter((m): m is Mix => !!m);
}

const noEnergy = (): undefined => undefined;

type SoundOf = (t: Track) => SoundFacts | undefined;

/** What the mixes may know about the songs beyond the library itself. */
export interface MixSense {
  /** a song's energy (the mood mixes) */
  energyOf?: (t: Track) => number | undefined;
  /** what the analysis measured (the order that flows) */
  sound?: SoundOf;
  /** how much a song was skipped lately: such songs come less often, and later */
  skips?: (t: Track) => number;
  /** a song's genres as the library shows them; its own tags without */
  genres?: (t: Track) => string[];
  /** a liked song: it comes a little more often */
  liked?: (t: Track) => boolean;
}

const livelinessOf = (counts: PlayCounts, sense: MixSense): Liveliness => ({ counts, skips: sense.skips, liked: sense.liked, dayStart: startOfDay(), weights: new Map() });

/**
 * A mix in an order that flows, where its songs are measured; as drawn where none are. Songs skipped
 * lately come later. On Repeat stays as it is: it's a ranking, your most played first.
 */
export function inFlow<M extends Mix | null>(mix: M, sound?: SoundOf, skips?: (t: Track) => number): M {
  if (!mix || mix.id === "onrepeat" || !sound || !mix.tracks.some((t) => sound(t))) return mix;
  return {
    ...mix,
    tracks: flowOrder(
      mix.tracks.map((t) => ({ item: t, facts: sound(t), artist: t.artist, album: albumKeyOf(t) ?? undefined, skips: skips?.(t) })),
      { arc: true }
    ),
  } as M;
}

/** Every mix for the home page, personal ones first. */
export function allMixes(tracks: Track[], counts: PlayCounts, sense: MixSense = {}): Mix[] {
  const live = livelinessOf(counts, sense);
  return [
    onRepeatMix(tracks, counts),
    rediscoverMix(tracks, counts, live),
    ...moodMixes(tracks, sense.energyOf ?? noEnergy, live),
    ...genreMixes(tracks, 8, sense.genres, live),
    ...decadeMixes(tracks, live),
  ]
    .filter((m): m is Mix => !!m)
    .map((m) => inFlow(m, sense.sound, sense.skips));
}

/** Rebuild one mix by id (the mix page). */
export function mixById(id: string, tracks: Track[], counts: PlayCounts, sense: MixSense = {}): Mix | null {
  const live = livelinessOf(counts, sense);
  const mix =
    id === "onrepeat"
      ? onRepeatMix(tracks, counts)
      : id === "rediscover"
        ? rediscoverMix(tracks, counts, live)
        : id.startsWith("mood:")
          ? (moodMixes(tracks, sense.energyOf ?? noEnergy, live).find((m) => m.id === id) ?? null)
          : id.startsWith("genre:")
            ? (genreMixes(tracks, Infinity, sense.genres, live).find((m) => m.id === id) ?? null)
            : id.startsWith("decade:")
              ? (decadeMixes(tracks, live).find((m) => m.id === id) ?? null)
              : null;
  return inFlow(mix, sense.sound, sense.skips);
}
