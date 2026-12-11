/**
 * Song DNA shared with the phone through the sync service (mockup E, the user's pick of 2026-12-04): the
 * songs a song shares passages with, as the computer's passage analysis found them (stores/songDna.ts).
 * The phone compares nothing itself; its Klingt wie shows these. One document of the service, "dna",
 * merged by the apps like the sound documents (lib/librarySync.ts, lib/syncEngine.ts): by song, its
 * relatives with their passages and the moment they were found. The later finding of a song wins, and the
 * DNA_SONGS_MAX songs found last stay. Songs are known by the keys of the sound documents (soundKeyOf in
 * lib/soundShare.ts), so every device finds them. Pure, one copy for the desktop and the phone.
 */
import type { DnaRelative, Kinship } from "./songDna";
import { soundKeyOf, soundKeysOf, type SongCopy } from "./soundShare";

/** The colours of a song's relatives, in their order: the same on the page, the seek bar and the phone. */
export const DNA_COLORS = ["#fbbf24", "#60a5fa", "#4ade80", "#f472b6", "#a78bfa", "#2dd4bf", "#fb923c", "#f87171"];

/** How many songs the document keeps: the ones found last. */
export const DNA_SONGS_MAX = 3000;
/** How many relatives of one song travel, and how many passages of each. */
const RELATIVES_MAX = 12;
const PASSAGES_MAX = 12;
const KEY_MAX = 300;

type WireKinship = "v" | "t" | "a" | "l" | "s";
const KINSHIP_WIRE: Record<Kinship, WireKinship> = { version: "v", transposed: "t", album: "a", long: "l", similar: "s" };
const KINSHIP_OF: Record<WireKinship, Kinship> = { v: "version", t: "transposed", a: "album", l: "long", s: "similar" };

/** A related song as it travels: short names, a few thousand songs fit a document. */
export interface WireRelative {
  /** the other song, by its sound key */
  k: string;
  /** what they are to each other (lib/songDna.ts Kinship) */
  n: WireKinship;
  /** semitones the other song lies higher (+) or lower (−) over most of the shared time; none for 0 */
  s?: number;
  /** 1..5 for the meter */
  l: number;
  /** a short, faint likeness */
  w?: 1;
  /** seconds of this song it shares */
  d: number;
  /** the passages: where in this song, where in the other, how long; seconds, to a tenth */
  p: [number, number, number][];
}

/** One song's relatives, and when the computer found them. */
export interface WireDna {
  at: number;
  r: WireRelative[];
}

export interface DnaDoc {
  /** by sound key */
  songs?: Record<string, WireDna>;
}

/** A related song as a device shows it: the song found there, and what it shares. */
export interface SharedRelative<T> {
  track: T;
  kinship: Kinship;
  shift: number;
  level: number;
  weak: boolean;
  shared: number;
  passages: { a: number; b: number; length: number }[];
}

const tenth = (v: number): number => Math.round(v * 10) / 10;
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const UNSAFE = new Set(["__proto__", "prototype", "constructor"]);
const usableKey = (key: unknown): key is string => typeof key === "string" && key.length > 0 && key.length <= KEY_MAX && !UNSAFE.has(key);
const level = (v: number): number => Math.max(1, Math.min(5, Math.round(v)));
const shiftOf = (v: number): number => {
  const s = ((Math.round(v) % 12) + 12) % 12;
  return s > 6 ? s - 12 : s;
};

function readRelative(raw: unknown): WireRelative | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!usableKey(r.k) || typeof r.n !== "string" || !Object.prototype.hasOwnProperty.call(KINSHIP_OF, r.n)) return null;
  if (!finite(r.l) || !finite(r.d) || !Array.isArray(r.p)) return null;
  const p = r.p
    .filter((x): x is [number, number, number] => Array.isArray(x) && x.length === 3 && x.every(finite) && x[0] >= 0 && x[1] >= 0 && x[2] > 0)
    .slice(0, PASSAGES_MAX)
    .map(([a, b, n]): [number, number, number] => [tenth(a), tenth(b), tenth(n)]);
  if (!p.length) return null;
  const shift = finite(r.s) ? shiftOf(r.s) : 0;
  return { k: r.k, n: r.n as WireKinship, ...(shift ? { s: shift } : {}), l: level(r.l), ...(r.w === 1 ? { w: 1 as const } : {}), d: Math.max(0, tenth(r.d)), p };
}

/** The songs found last, DNA_SONGS_MAX of them; two of one moment by their keys, so every device keeps the same. */
function newest(songs: Record<string, WireDna>): DnaDoc {
  const keys = Object.keys(songs);
  if (!keys.length) return {};
  if (keys.length <= DNA_SONGS_MAX) return { songs };
  keys.sort((x, y) => songs[y].at - songs[x].at || (x < y ? -1 : x > y ? 1 : 0));
  const kept: Record<string, WireDna> = {};
  for (const key of keys.slice(0, DNA_SONGS_MAX)) kept[key] = songs[key];
  return { songs: kept };
}

/** A document as it came: what doesn't fit is left out. */
export function readDnaDoc(raw: unknown): DnaDoc {
  const given = raw && typeof raw === "object" ? (raw as { songs?: unknown }).songs : undefined;
  const songs: Record<string, WireDna> = {};
  if (given && typeof given === "object" && !Array.isArray(given)) {
    for (const [key, value] of Object.entries(given as Record<string, unknown>)) {
      if (!usableKey(key) || !value || typeof value !== "object") continue;
      const v = value as { at?: unknown; r?: unknown };
      if (!finite(v.at) || v.at < 0 || !Array.isArray(v.r)) continue;
      songs[key] = { at: v.at, r: v.r.map(readRelative).filter((x): x is WireRelative => !!x).slice(0, RELATIVES_MAX) };
    }
  }
  return newest(songs);
}

/** Two copies as one: per song the later finding; two of the same moment by a fixed rule, so every device ends up with the same. */
export function mergeDnaDocs(a: DnaDoc, b: DnaDoc): DnaDoc {
  const songs: Record<string, WireDna> = { ...(a.songs ?? {}) };
  for (const [key, theirs] of Object.entries(b.songs ?? {})) {
    const ours = songs[key];
    if (!ours || theirs.at > ours.at || (theirs.at === ours.at && JSON.stringify(theirs.r) > JSON.stringify(ours.r))) songs[key] = theirs;
  }
  return newest(songs);
}

/** A song's relatives as they travel, named by the keys every device finds the songs by; one without a key stays home. */
export function wireRelatives(relatives: readonly DnaRelative[], copyOf: (id: string) => SongCopy | undefined): WireRelative[] {
  const out: WireRelative[] = [];
  for (const r of relatives) {
    const other = copyOf(r.id);
    const k = other ? soundKeyOf(other) : null;
    if (!k || !r.passages.length) continue;
    const shift = shiftOf(r.shift);
    out.push({
      k,
      n: KINSHIP_WIRE[r.kinship] ?? "s",
      ...(shift ? { s: shift } : {}),
      l: level(r.level),
      ...(r.weak ? { w: 1 as const } : {}),
      d: tenth(r.shared),
      p: r.passages.slice(0, PASSAGES_MAX).map((p): [number, number, number] => [tenth(p.a), tenth(p.b), tenth(p.length)]),
    });
    if (out.length === RELATIVES_MAX) break;
  }
  return out;
}

/** Whether two findings say the same: a song asked again with nothing new doesn't go out again. */
export function sameRelatives(a: readonly WireRelative[] | undefined, b: readonly WireRelative[] | undefined): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/**
 * What the document says of a song, the songs it names found here (`find`, by sound key); ones not found are
 * left out. None when the computer hasn't compared the song: then there's nothing to say about it either way.
 */
export function sharedRelativesOf<T>(song: SongCopy, doc: DnaDoc, find: (key: string) => T | undefined): SharedRelative<T>[] | null {
  for (const key of soundKeysOf(song)) {
    const entry = doc.songs?.[key];
    if (!entry) continue;
    return entry.r.flatMap((r) => {
      const track = find(r.k);
      return track === undefined
        ? []
        : [{ track, kinship: KINSHIP_OF[r.n], shift: r.s ?? 0, level: r.l, weak: r.w === 1, shared: r.d, passages: r.p.map(([a, b, length]) => ({ a, b, length })) }];
    });
  }
  return null;
}
