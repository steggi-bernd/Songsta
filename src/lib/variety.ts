/**
 * Variety for mixes and shuffle (the user, 2026-12-05: "intelligente mixes mit abwechselung … mixes sollen
 * keine wände des gleichen albums sein"):
 *
 *  - pickVaried draws a mix's songs by a seed, with at most a few from one album and from one artist (the
 *    lead credit, so "A feat. B" is A's): a big album can't fill a mix. Liked songs and the ones played often
 *    come a little more often, never-played ones get their turn, songs skipped lately and the ones heard the
 *    days before less. Each song draws its own lot, so a song more or less in the pool leaves the rest of the
 *    mix as it was: a mix stays put through the day;
 *  - spreadShuffle spreads each artist's songs over the whole list at about even distances, and within an
 *    artist its albums taking turns, instead of leaving runs to chance.
 *
 * Pure, one copy for the desktop and the phone.
 */
import type { Track } from "../types";
import type { PlayCounts } from "./catalogBuild";
import { albumKeyOf, leadArtist } from "./libraryCore";

const DAY = 86_400_000;

/** A text's sum, to go on with from another text's. */
function sumOf(text: string, from = 2166136261): number {
  let h = from;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h;
}
/** A number in [0, 1) for a sum: close ones land far apart. */
function unitOf(sum: number): number {
  let h = sum;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** A number in [0, 1) for a text: the same text, the same number; close texts land far apart. */
export const seededUnit = (text: string): number => unitOf(sumOf(text));

/** Numbers in [0, 1) one after another from a seed: a shuffle that comes out the same for the same seed. */
export function seededRandom(seedText: string): () => number {
  let seed = sumOf(seedText);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Who a song is by, for keeping artists apart: its lead credit. */
export const artistOf = (t: Pick<Track, "artist">): string => leadArtist(t.artist || "").toLowerCase();
/** The album a song is on, for keeping albums apart; a song on none is its own. */
export const albumOf = (t: Track): string => albumKeyOf(t) ?? `song:${t.id}`;

/** What a mix may know about the listening, to be lively. */
export interface Liveliness {
  counts?: PlayCounts;
  /** how much a song was skipped lately */
  skips?: (t: Track) => number;
  liked?: (t: Track) => boolean;
  /** when today began, ms: songs heard the days before rest a little; today's own plays don't, so a mix holds through the day */
  dayStart?: number;
  /** the weights worked out so far, for several mixes drawn from the same songs */
  weights?: Map<Track, number>;
}

/** How much a song is wanted in today's mix, about 0.2 to 3.4. */
export function songWeight(t: Track, live: Liveliness = {}): number {
  const known = live.weights?.get(t);
  if (known !== undefined) return known;
  const w = weigh(t, live);
  live.weights?.set(t, w);
  return w;
}
function weigh(t: Track, live: Liveliness): number {
  const c = live.counts?.[t.id];
  const plays = c?.plays ?? 0;
  let w = plays > 0 ? 1 + Math.min(1, Math.log2(1 + plays) / 4) : 1.15;
  if (live.liked?.(t)) w *= 1.6;
  const skips = live.skips?.(t) ?? 0;
  if (skips > 0) w /= 1 + skips;
  const at = c?.lastAt ?? 0;
  if (at && live.dayStart && at < live.dayStart) {
    const ago = live.dayStart - at;
    if (ago < DAY) w *= 0.45;
    else if (ago < 3 * DAY) w *= 0.75;
  }
  return w;
}

export interface VarietyCaps {
  perAlbum: number;
  perArtist: number;
}

/** At most this many songs of one album and of one artist in a mix: 4 and 6 of 50. */
export function capsFor(size: number): VarietyCaps {
  return { perAlbum: Math.max(2, Math.round(size * 0.08)), perArtist: Math.max(3, Math.round(size * 0.12)) };
}

/**
 * Songs taken in the order given, up to `size`, leaving out those whose album or artist has had its share.
 * `already`: songs the mix holds before these, counted against the shares too.
 */
export function takeVaried<T extends Track>(ordered: Iterable<T>, size: number, caps: VarietyCaps, already: readonly Track[] = []): T[] {
  const byAlbum = new Map<string, number>();
  const byArtist = new Map<string, number>();
  const count = (t: Track): void => {
    const album = albumOf(t);
    const artist = artistOf(t);
    byAlbum.set(album, (byAlbum.get(album) ?? 0) + 1);
    byArtist.set(artist, (byArtist.get(artist) ?? 0) + 1);
  };
  for (const t of already) count(t);
  const out: T[] = [];
  if (size <= 0) return out;
  for (const t of ordered) {
    if ((byAlbum.get(albumOf(t)) ?? 0) >= caps.perAlbum || (byArtist.get(artistOf(t)) ?? 0) >= caps.perArtist) continue;
    count(t);
    out.push(t);
    if (out.length >= size) break;
  }
  return out;
}

/**
 * Up to `size` songs of `pool` by lots drawn from `seed`, each lot weighted by songWeight, with each album's
 * and artist's share capped (takeVaried). In the order drawn.
 */
export function pickVaried(pool: readonly Track[], size: number, seed: string, live: Liveliness = {}, caps = capsFor(size), already: readonly Track[] = []): Track[] {
  // A weighted draw where every song has its own lot (Efraimidis–Spirakis): the highest lots win.
  const start = sumOf(`${seed}|`);
  const lots = new Float64Array(pool.length);
  for (let i = 0; i < pool.length; i++) lots[i] = Math.log(Math.max(1e-12, unitOf(sumOf(pool[i].id, start)))) / Math.max(1e-6, songWeight(pool[i], live));
  return takeVaried(highestFirst(pool, lots), size, caps, already);
}

/**
 * The items by their lots, the highest first, equal ones as they stand, put in order only as far as somebody
 * looks: a mix takes some fifty out of thousands, and there are a good dozen mixes.
 */
function* highestFirst<T>(items: readonly T[], lots: Float64Array): Generator<T> {
  let left = items.length;
  const heap = new Uint32Array(left);
  for (let i = 0; i < left; i++) heap[i] = i;
  const before = (a: number, b: number): boolean => lots[a] > lots[b] || (lots[a] === lots[b] && a < b);
  const sink = (from: number): void => {
    const moving = heap[from];
    let at = from;
    for (;;) {
      let next = 2 * at + 1;
      if (next >= left) break;
      if (next + 1 < left && before(heap[next + 1], heap[next])) next += 1;
      if (!before(heap[next], moving)) break;
      heap[at] = heap[next];
      at = next;
    }
    heap[at] = moving;
  };
  for (let i = (left >> 1) - 1; i >= 0; i--) sink(i);
  while (left > 0) {
    const top = heap[0];
    left -= 1;
    heap[0] = heap[left];
    if (left > 1) sink(0);
    yield items[top];
  }
}

function plainShuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** In the order given, but no two of one group side by side where another can come between. */
function apart<T>(items: readonly T[], groupOf: (t: T) => string): T[] {
  const rest = [...items];
  const out: T[] = [];
  let last: string | null = null;
  while (rest.length) {
    const at = rest.findIndex((t) => groupOf(t) !== last);
    const [next] = rest.splice(at === -1 ? 0 : at, 1);
    out.push(next);
    last = groupOf(next);
  }
  return out;
}

/**
 * A shuffle that spreads things out: the items of each group (`groupOf`) over the whole list at even
 * distances, each group starting somewhere else, and within a group its sub-groups (`subGroupOf`) taking turns.
 * Groups with only a song or two share one turn among them, apart from each other: on their own, many single
 * songs would bunch up by chance and leave the big groups side by side. With one group it's a plain shuffle.
 * `random` for one that comes out the same (seededRandom).
 */
export function spreadShuffle<T>(items: readonly T[], groupOf: (t: T) => string, subGroupOf?: (t: T) => string, random: () => number = Math.random): T[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = groupOf(item);
    const list = groups.get(key);
    if (list) list.push(item);
    else groups.set(key, [item]);
  }
  if (groups.size < 2 && !subGroupOf) return plainShuffle(items, random);
  const fewest = Math.max(1, Math.floor(items.length / 20));
  const lanes: T[][] = [];
  const small: T[] = [];
  for (const list of groups.values()) {
    if (list.length <= fewest && groups.size > 1) small.push(...list);
    else lanes.push(subGroupOf && list.length > 2 ? spreadShuffle(list, subGroupOf, undefined, random) : plainShuffle(list, random));
  }
  if (small.length) lanes.push(apart(plainShuffle(small, random), groupOf));
  if (lanes.length < 2) return lanes[0] ?? [];
  const placed: { item: T; at: number }[] = [];
  for (const lane of lanes) {
    const n = lane.length;
    const start = random() / n;
    lane.forEach((item, k) => placed.push({ item, at: start + k / n }));
  }
  return placed.sort((a, b) => a.at - b.at).map((p) => p.item);
}

/** Songs shuffled with their artists spread over the list and each artist's albums taking turns. */
export function spreadTracks<T extends Track>(tracks: readonly T[], random: () => number = Math.random): T[] {
  return spreadShuffle(tracks, artistOf, albumOf, random);
}

/** The songs to come after `first`, shuffled with variety (spreadTracks), the next one by another artist where there's one. */
export function shuffleAfter<T extends Track>(first: T | undefined, rest: readonly T[], random: () => number = Math.random): T[] {
  const out = spreadTracks(rest, random);
  if (first && out.length > 1 && artistOf(out[0]) === artistOf(first)) {
    const at = out.findIndex((t) => artistOf(t) !== artistOf(first));
    if (at > 0) out.unshift(...out.splice(at, 1));
  }
  return out;
}

/** Where today began here, ms (the mixes change at midnight on the wall's clock). */
export function startOfDay(now = Date.now()): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
