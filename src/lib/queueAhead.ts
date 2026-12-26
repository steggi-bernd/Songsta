/**
 * How the music goes on by itself once a list has been through: with Autoplay, songs at random from the
 * library; in a run through the whole library ("Shuffle everything"), all of it in an order drawn once, each
 * song before any comes again, without an end. Either way the songs stand in the queue a few ahead, behind
 * everything asked for, so there's always a queue to look at and to put something into (the user,
 * 2026-12-11: after an album there was none).
 *
 * Which songs were put in this way is known by their ids (`drawn`): the queue says where they come from, and
 * they go when Autoplay is turned off.
 *
 * Pure, one copy for the computer and the phone. The stores apply what comes back and tell their players.
 */
import type { Track } from "../types";
import { lineEndOf, shuffleOn, type Mix, type QueueState } from "./queueCore";
import { orderWithout } from "./queueSections";
import { seededRandom, seededUnit, shuffleAfter, takeVaried } from "./variety";

/**
 * So many songs are put ahead at a time, and again once no more than these are left. Enough of them that a few
 * quick presses of Next on the lock screen don't come to the queue's end before the app has heard of the first
 * (with 3 left they did now and then, 2026-12-11).
 */
export const AHEAD = 12;
export const FEWEST_AHEAD = 6;
/** Going on by itself for days, the queue is cut to this many of the songs heard, each time there are twice as many. */
export const HEARD_KEPT = 200;
/** A run sent to another device takes this many songs along, for an app there that knows no runs. */
export const SENT_AHEAD = 200;

/** A way through the whole library: the order `seed` draws, and how far it has come in it (-1 at its start). */
export interface LibraryRun {
  seed: string;
  after: number;
}

type Key = (id: string) => string;
const sameId: Key = (id) => id;
type Ahead<T> = Pick<QueueState<T>, "queue" | "index" | "lineEnd" | "unshuffled">;

/**
 * Whether the music goes on by itself when the queue is through: a run always does, Autoplay while nothing
 * repeats. Repeat-one that ends with a skip turns into the whole list repeating, so that goes round instead.
 */
export function goesOn(o: { run: LibraryRun | null; autoplay: boolean; repeat: "off" | "all" | "one"; skipEndsRepeatOne: boolean }): boolean {
  if (o.run) return true;
  return o.autoplay && (o.repeat === "off" || (o.repeat === "one" && !o.skipEndsRepeatOne));
}

/** Where the drawn songs still to come begin, the queue's last ones, behind the line asked for by hand; the queue's end when there are none. */
export function drawnFrom<T extends { id: string }>(s: Pick<Ahead<T>, "queue" | "index" | "lineEnd">, drawn: readonly string[]): number {
  const first = lineEndOf(s);
  let at = s.queue.length;
  if (!drawn.length) return at;
  const ids = new Set(drawn);
  while (at > first && ids.has(s.queue[at - 1].id)) at -= 1;
  return at;
}

/** The list is through with the song playing, and few songs are left ahead: time to draw more. */
export function runsLow<T extends { id: string }>(s: Pick<Ahead<T>, "queue" | "index" | "lineEnd">, drawn: readonly string[]): boolean {
  return s.queue.length - s.index - 1 <= FEWEST_AHEAD && drawnFrom(s, drawn) === s.index + 1;
}

/** Songs drawn go behind everything. What was heard long ago leaves the queue's front: `gone` entries of it. */
export function putAhead<T extends { id: string }>(s: Ahead<T>, songs: T[], drawn: readonly string[]): { gone: number; state: Ahead<T> & { drawn: string[] } } {
  // All at once and seldom: a player takes a moment to hear of it, and until then its places are the old ones.
  const gone = s.index > 2 * HEARD_KEPT ? s.index - HEARD_KEPT : 0;
  const left = s.queue.slice(0, gone);
  const queue = [...s.queue.slice(gone), ...songs];
  const here = new Set(queue.map((t) => t.id));
  const order = s.unshuffled && gone ? orderWithout(s.unshuffled, left, queue) : s.unshuffled;
  return {
    gone,
    state: {
      queue,
      index: s.index - gone,
      lineEnd: Math.max(0, s.lineEnd - gone),
      unshuffled: order && [...order, ...songs],
      drawn: [...new Set([...drawn.filter((id) => here.has(id)), ...songs.map((t) => t.id)])],
    },
  };
}

/** Without the drawn songs still to come (Autoplay turned off, or the list repeats now); null when there are none. */
export function takeAhead<T extends { id: string }>(s: Ahead<T>, drawn: readonly string[]): Pick<Ahead<T>, "queue" | "unshuffled"> | null {
  const at = drawnFrom(s, drawn);
  if (at >= s.queue.length) return null;
  const queue = s.queue.slice(0, at);
  return { queue, unshuffled: s.unshuffled && orderWithout(s.unshuffled, s.queue.slice(at), queue) };
}

/** Shuffle on: the list is mixed (`mix`), the branches in what was asked for by hand too, and what comes by itself after the list stays after it. */
export function shuffleList<T extends { id: string }>(s: Ahead<T> & { branches?: QueueState<T>["branches"] }, drawn: readonly string[], mix: Mix<T>, key?: Key): Pick<QueueState<T>, "queue" | "unshuffled" | "branches"> {
  return shuffleOn(s, mix, key, drawnFrom(s, drawn));
}

/** From where on a queue was drawn, the songs heard of it too: what another device gets to know. */
export function drawnSince<T extends { id: string }>(queue: readonly T[], drawn: readonly string[]): number {
  const ids = new Set(drawn);
  let at = queue.length;
  while (at > 0 && ids.has(queue[at - 1].id)) at -= 1;
  return at;
}

/** `count` of them at random, each once. */
function sample<T>(items: readonly T[], count: number, random: () => number): T[] {
  const left = [...items];
  const out: T[] = [];
  while (out.length < count && left.length) {
    const at = Math.floor(random() * left.length);
    out.push(left[at]);
    left[at] = left[left.length - 1];
    left.pop();
  }
  return out;
}

/**
 * Autoplay's next songs: at random, what the queue doesn't hold and what wasn't `heard` lately first, no more
 * than two of an artist and one of an album where there are enough others, the first by somebody else than the
 * queue's last song. Everything heard: what was heard the longest ago comes again.
 */
export function drawAtRandom<T extends Track>(pool: readonly T[], s: { queue: readonly T[]; index: number }, count: number, heard: (t: T) => boolean, key: Key = sameId, random: () => number = Math.random): T[] {
  const place = new Map(s.queue.map((t, i) => [key(t.id), i]));
  const fresh = pool.filter((t) => !place.has(key(t.id)) && !heard(t));
  const some = sample(fresh, count * 4, random);
  const songs = takeVaried(some, count, { perAlbum: 1, perArtist: 2 });
  const has = new Set(songs);
  for (const t of some) {
    if (songs.length >= count) break;
    if (!has.has(t)) songs.push(t);
  }
  const out = shuffleAfter(s.queue[s.queue.length - 1], songs, random);
  if (out.length < count) {
    const here = new Set(out.map((t) => key(t.id)));
    const again = sample(
      pool.filter((t) => !here.has(key(t.id)) && (place.get(key(t.id)) ?? -1) < s.index),
      pool.length,
      random
    ).sort((a, b) => (place.get(key(a.id)) ?? -1) - (place.get(key(b.id)) ?? -1));
    out.push(...shuffleAfter(out[out.length - 1] ?? s.queue[s.queue.length - 1], again.slice(0, count - out.length), random));
  }
  // Nothing else in the whole library: the same song again.
  return out.length ? out : pool.slice(0, 1);
}

/** Where a song stands in a run: by its names, so a device that knows it by another id goes on in the same order. */
const placeInRun = (seed: string, t: Track): number => seededUnit(`${seed}|${t.title}|${t.artist}|${t.album ?? ""}`.toLowerCase());

/**
 * The next songs of a run through the library, and the run as it stands then. Songs the queue had lately (one
 * asked for in between) are left out this time round; through with the library, it begins again in another order.
 */
export function drawFromRun<T extends Track>(pool: readonly T[], run: LibraryRun, s: { queue: readonly T[]; index: number }, count: number, key: Key = sameId): { songs: T[]; run: LibraryRun } {
  let { seed, after } = run;
  const lately = Math.min(HEARD_KEPT, Math.floor(pool.length / 2));
  const out = new Set((lately ? s.queue.slice(-lately) : []).map((t) => key(t.id)));
  const random = seededRandom(`${seed}|${after}`);
  const songs: T[] = [];
  // What's left of this time through, and if that isn't enough the start of the next: each mixed for itself,
  // so no song comes again before the last of this time.
  for (let time = 0; time < 2; time++) {
    const left = pool
      .flatMap((t) => {
        if (out.has(key(t.id))) return [];
        const at = placeInRun(seed, t);
        return at > after ? [{ t, at }] : [];
      })
      .sort((a, b) => a.at - b.at || (a.t.id < b.t.id ? -1 : 1))
      .slice(0, count - songs.length);
    for (const { t, at } of left) {
      out.add(key(t.id));
      after = at;
    }
    songs.push(...shuffleAfter(songs[songs.length - 1] ?? s.queue[s.queue.length - 1], left.map((x) => x.t), random));
    if (songs.length >= count) break;
    if (!time) {
      seed = Math.floor(seededUnit(`${seed}|again`) * 1e12).toString(36);
      after = -1;
    }
  }
  return { songs, run: { seed, after } };
}

/** A run as it was kept or said by another device; null when it isn't one. */
export function readRun(value: unknown): LibraryRun | null {
  if (!value || typeof value !== "object") return null;
  const { seed, after } = value as Record<string, unknown>;
  if (typeof seed !== "string" || !seed || seed.length > 64 || typeof after !== "number" || !(after >= -1 && after <= 1)) return null;
  return { seed, after };
}
