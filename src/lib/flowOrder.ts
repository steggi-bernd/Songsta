/**
 * Mixes that flow (the user's wish for better playlists, 2026-11-15): songs in the order a DJ would
 * play them, by what the sound analysis measured (electron/sound-analysis.ts):
 *
 *  - the next song close on the Camelot wheel (the same key, or a neighbour: lib/soundMatch.ts);
 *  - the tempo moving by little (half and double time count as close);
 *  - the energy following an arc: rising to a peak about two thirds in, easing off at the end; or,
 *    without the arc, staying near the song before;
 *  - variety: an artist not twice in a row, and seldom within a few songs; an album's songs apart too; songs skipped
 *    lately later. How far apart depends on how many songs of theirs the list holds: a list that is half one artist
 *    has that artist every other song, spread over the whole list rather than left over for the end (2026-12-05).
 *    An artist is the lead credit, so "A feat. B" counts as A.
 *
 * Greedy: from the first song, always the cheapest next one. Songs the analysis hasn't measured keep
 * their order behind the measured ones, still kept apart by artist. Pure, for tests.
 */
import type { SoundFacts } from "../../electron/sound-analysis";
import { leadArtist } from "./libraryCore";
import { camelotOf, keyStep, tempoGap, type Camelot } from "./soundMatch";

export interface FlowSong<T> {
  item: T;
  /** what the analysis measured; none for a song not measured yet */
  facts?: SoundFacts;
  artist: string;
  /** the album it's on (an album key), so an album's songs keep apart too */
  album?: string;
  /** how much it was skipped lately (stores/skips.ts): such songs come later */
  skips?: number;
}

export interface FlowOptions<T> {
  /** the song to begin with, if any */
  first?: T;
  /** rise to a peak and ease off (a mix), else stay near the song before (more like this) */
  arc?: boolean;
}

const usable = (f: SoundFacts | undefined): f is SoundFacts => !!f && f.loudness > -70;

function quantile(values: number[], q: number): number {
  if (!values.length) return 0.5;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];
}

/** A measured song with what the comparisons need worked out once (they run for every pair). */
interface Prepared<T> {
  song: FlowSong<T>;
  facts: SoundFacts;
  camelot: Camelot | null;
  artist: string;
  album?: string;
}

/** Who a song is by when keeping artists apart: the lead credit, any case. */
const artistKey = (artist: string): string => leadArtist(artist || "").toLowerCase();

const prepare = <T>(s: FlowSong<T>): Prepared<T> => {
  const facts = s.facts as SoundFacts;
  return { song: s, facts, camelot: camelotOf(facts.key, facts.minor), artist: artistKey(s.artist), album: s.album };
};

/**
 * Keeping things apart (artists, albums): a song costs while the last one of its kind is closer than the distance
 * its kind should keep — the list shared out evenly among its songs, never more than `most` — and one whose kind
 * is behind its share so far is drawn forward a little. Right after one of its kind it costs twice and draws
 * nothing forward: side by side only where nothing else fits. `strict`: one with more songs left than every other
 * place still to fill can take is taken now, while it can (else its last songs come side by side at the end).
 */
function spacing(keys: readonly (string | undefined)[], weight: number, most: number, strict = false) {
  const total = new Map<string, number>();
  for (const k of keys) if (k) total.set(k, (total.get(k) ?? 0) + 1);
  const size = Math.max(1, keys.length);
  const last = new Map<string, number>();
  const placed = new Map<string, number>();
  return {
    cost(key: string | undefined, at: number): number {
      if (!key) return 0;
      const count = total.get(key) ?? 1;
      const gap = Math.min(most, size / count);
      const before = last.get(key);
      const next = before === at - 1;
      let cost = before === undefined ? 0 : weight * Math.max(0, 1 - (at - before) / gap);
      if (next) return cost + weight;
      const due = (at * count) / size - (placed.get(key) ?? 0);
      if (due > 0) cost -= weight * 0.45 * Math.min(3, due);
      if (strict && count - (placed.get(key) ?? 0) > Math.ceil((size - at - 1) / 2)) cost -= 50;
      return cost;
    },
    put(key: string | undefined, at: number): void {
      if (!key) return;
      last.set(key, at);
      placed.set(key, (placed.get(key) ?? 0) + 1);
    },
  };
}

/** How far a song is from the one before: key, tempo, and energy against where the mix should be. */
function stepCost(prev: Prepared<unknown> | null, next: Prepared<unknown>, targetEnergy: number): number {
  const f = next.facts;
  let cost = Math.abs(f.energy - targetEnergy) * 4;
  if (prev) {
    cost += prev.camelot && next.camelot ? [0, 1, 3][keyStep(prev.camelot, next.camelot)] : 2;
    const gap = tempoGap(prev.facts.bpm, f.bpm, true);
    cost += Number.isFinite(gap) ? Math.min(4, gap / 6) : 2;
  }
  return cost + Math.min(4, (next.song.skips ?? 0) * 1.5);
}

/** Unmeasured songs in their order, an artist not twice in a row where another can come between. */
export function apartByArtist<T>(songs: FlowSong<T>[], lastArtist = ""): FlowSong<T>[] {
  const rest = [...songs];
  const out: FlowSong<T>[] = [];
  let last = artistKey(lastArtist);
  while (rest.length) {
    const at = rest.findIndex((s) => artistKey(s.artist) !== last);
    const [next] = rest.splice(at === -1 ? 0 : at, 1);
    out.push(next);
    last = artistKey(next.artist);
  }
  return out;
}

/** The songs in an order that flows (see above). */
export function flowOrder<T>(songs: FlowSong<T>[], options: FlowOptions<T> = {}): T[] {
  const measured = songs.filter((s) => usable(s.facts)).map((s) => prepare(s));
  const unmeasured = songs.filter((s) => !usable(s.facts));
  const energies = measured.map((s) => s.facts.energy);
  const low = quantile(energies, 0.3);
  const peak = quantile(energies, 0.9);
  const out: Prepared<T>[] = [];
  const rest = [...measured];

  // The first: the one asked for, else for an arc a calm one, else the first given.
  let firstAt = options.first !== undefined ? rest.findIndex((s) => s.song.item === options.first) : -1;
  if (firstAt === -1 && options.arc && rest.length) {
    firstAt = rest.reduce((best, s, i) => (Math.abs(s.facts.energy - low) < Math.abs(rest[best].facts.energy - low) ? i : best), 0);
  }
  if (firstAt === -1 && rest.length) firstAt = 0;
  const artists = spacing(measured.map((s) => s.artist), 7, 5, true);
  const albums = spacing(measured.map((s) => s.album), 6, 6);
  if (firstAt !== -1) {
    const [first] = rest.splice(firstAt, 1);
    out.push(first);
    artists.put(first.artist, 0);
    albums.put(first.album, 0);
  }

  const total = measured.length;
  while (rest.length) {
    const prev = out[out.length - 1] ?? null;
    const i = out.length;
    let target: number;
    if (options.arc) {
      const climb = Math.max(1, Math.round(total * 0.65));
      target = i <= climb ? low + (peak - low) * (i / climb) : peak - ((peak - low) / 2) * ((i - climb) / Math.max(1, total - climb));
    } else target = prev ? prev.facts.energy : low;
    let best = 0;
    let bestCost = Infinity;
    for (let k = 0; k < rest.length; k++) {
      const cost = stepCost(prev, rest[k], target) + artists.cost(rest[k].artist, i) + albums.cost(rest[k].album, i);
      if (cost < bestCost) {
        bestCost = cost;
        best = k;
      }
    }
    const [next] = rest.splice(best, 1);
    out.push(next);
    artists.put(next.artist, i);
    albums.put(next.album, i);
  }
  // A first song asked for that wasn't measured still comes first.
  const firstUnmeasured = options.first !== undefined ? unmeasured.findIndex((s) => s.item === options.first) : -1;
  const lead = firstUnmeasured !== -1 ? unmeasured.splice(firstUnmeasured, 1) : [];
  const ordered = out.map((s) => s.song);
  return [...lead, ...ordered, ...apartByArtist(unmeasured, ordered[ordered.length - 1]?.artist ?? "")].map((s) => s.item);
}
