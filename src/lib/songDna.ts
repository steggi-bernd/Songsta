/**
 * Song DNA, put for people. The engine (electron/song-dna.ts) finds passages two songs share; a song with
 * several of them came up once per passage, and the page was a bar with spots (the user, 2026-11-27). Here
 * they become one entry per song with a word for the kinship, and the ways on from there: a family over
 * corners and an echo mix that changes songs at a shared passage.
 * Pure and without imports, so the page, the player and the tests share it.
 */

export interface DnaPassage {
  /** where it begins in the song the page is about, in seconds */
  a: number;
  /** where it begins in the other song */
  b: number;
  length: number;
  /** 0.76..1: how closely the two passages agree */
  strength: number;
  /** semitones the other song lies higher (+) or lower (−) there, −5..6 */
  shift: number;
}

export interface DnaMatchIn {
  id: string;
  a: number;
  b: number;
  length: number;
  strength: number;
  shift?: number;
}

/**
 * What the two songs are to each other, in the order it's decided:
 * - version: the shared passages cover most of both (a live take, a demo, a remaster);
 * - transposed: the same melody in another key;
 * - album: a motif that comes back on the same album;
 * - long: one long passage in common;
 * - similar: a like run of notes.
 */
export type Kinship = "version" | "transposed" | "album" | "long" | "similar";

export interface DnaRelative {
  id: string;
  /** in the order they come in this song, overlapping ones joined */
  passages: DnaPassage[];
  /** seconds of this song it shares, overlaps counted once */
  shared: number;
  /** how much of each song the shared passages cover, 0..1 */
  cover: number;
  coverOther: number;
  strength: number;
  /** 1..5 for the meter: how close and how much */
  level: number;
  kinship: Kinship;
  /** the shift most of the shared time lies at */
  shift: number;
  /** a short, faint likeness: folded away under the others */
  weak: boolean;
}

export interface SongFacts {
  seconds: number;
  /** the album it's on, as a key: the same key means the same album */
  album?: string;
}

/** The engine's 0..11 as the nearer way round: 10 is two lower. */
export function signedShift(shift = 0): number {
  const s = ((Math.round(shift) % 12) + 12) % 12;
  return s > 6 ? s - 12 : s;
}

/** How long the spans cover together, overlaps once. */
function covered(spans: [number, number][]): number {
  const sorted = [...spans].sort((x, y) => x[0] - y[0]);
  let total = 0;
  let start = 0;
  let end = -Infinity;
  for (const [from, to] of sorted) {
    if (from > end) {
      if (end > start) total += end - start;
      start = from;
      end = to;
    } else end = Math.max(end, to);
  }
  if (end > start) total += end - start;
  return total;
}

/** Passages that overlap in this song at the same offset into the other one (and the same key) are one. */
function joined(list: DnaPassage[]): DnaPassage[] {
  const sorted = [...list].sort((x, y) => x.a - y.a || x.b - y.b);
  const out: DnaPassage[] = [];
  for (const p of sorted) {
    // Another passage may lie between two parts of one (the same spot of this song matching elsewhere too).
    const same = out.find((q) => q.shift === p.shift && p.a <= q.a + q.length && Math.abs(p.b - p.a - (q.b - q.a)) <= 2);
    if (same) {
      same.length = Math.max(same.a + same.length, p.a + p.length) - same.a;
      same.strength = Math.max(same.strength, p.strength);
    } else out.push({ ...p });
  }
  return out.sort((x, y) => x.a - y.a || x.b - y.b);
}

/** The engine's matches as one entry per song, closest first. */
export function relativesOf(matches: readonly DnaMatchIn[], song: SongFacts, facts: (id: string) => SongFacts | undefined): DnaRelative[] {
  const byId = new Map<string, DnaPassage[]>();
  for (const m of matches) {
    const list = byId.get(m.id) ?? [];
    list.push({ a: m.a, b: m.b, length: m.length, strength: m.strength, shift: signedShift(m.shift) });
    byId.set(m.id, list);
  }
  const out: DnaRelative[] = [];
  for (const [id, raw] of byId) {
    // Short, faint passages next to clear ones are chance: only the clear ones count then.
    const all = joined(raw);
    const solid = all.filter((p) => p.strength >= 0.8 || p.length >= 14);
    const passages = solid.length ? solid : [all.reduce((x, y) => (y.strength > x.strength ? y : x))];
    const other = facts(id);
    const shared = covered(passages.map((p) => [p.a, p.a + p.length]));
    const sharedOther = covered(passages.map((p) => [p.b, p.b + p.length]));
    const cover = song.seconds > 0 ? Math.min(1, shared / song.seconds) : 0;
    const coverOther = other && other.seconds > 0 ? Math.min(1, sharedOther / other.seconds) : 0;
    const strength = Math.max(...passages.map((p) => p.strength));
    const byShift = new Map<number, number>();
    for (const p of passages) byShift.set(p.shift, (byShift.get(p.shift) ?? 0) + p.length);
    const shift = [...byShift].sort((x, y) => y[1] - x[1] || Math.abs(x[0]) - Math.abs(y[0]))[0][0];
    const longest = Math.max(...passages.map((p) => p.length));
    const kinship: Kinship =
      cover >= 0.5 && coverOther >= 0.5
        ? "version"
        : shift !== 0
          ? "transposed"
          : other?.album && song.album && other.album === song.album
            ? "album"
            : longest >= 20
              ? "long"
              : "similar";
    // The engine finds nothing shorter than 10 s and nothing weaker than 0.76: those are the floor.
    const score = Math.min(1, Math.max(0, (strength - 0.76) / 0.2)) * 0.55 + Math.min(1, Math.max(0, shared - 10) / 40) * 0.45;
    const level = Math.max(1, Math.min(5, 1 + Math.round(score * 4)));
    out.push({ id, passages, shared, cover, coverOther, strength, level, kinship, shift, weak: level <= 1 && shared < 14 });
  }
  return out.sort((x, y) => y.level - x.level || y.shared - x.shared || y.strength - x.strength || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
}

export interface FamilyMember {
  id: string;
  /** 1: shares a passage with the song itself; 2: only with one of those */
  depth: 1 | 2;
  /** the songs of depth 1 it's linked through */
  via: string[];
}

/** The song's family over one corner: its own relatives, and theirs that it doesn't share anything with itself. */
export function familyOf(seed: string, first: readonly DnaRelative[], second: ReadonlyMap<string, readonly DnaRelative[]>): FamilyMember[] {
  const members = new Map<string, FamilyMember>();
  const direct = first.filter((r) => !r.weak);
  for (const r of direct) members.set(r.id, { id: r.id, depth: 1, via: [] });
  for (const r of direct) {
    for (const s of second.get(r.id) ?? []) {
      if (s.weak || s.id === seed) continue;
      const known = members.get(s.id);
      if (known?.depth === 1) continue;
      if (known) {
        if (!known.via.includes(r.id)) known.via.push(r.id);
      } else members.set(s.id, { id: s.id, depth: 2, via: [r.id] });
    }
  }
  return [...members.values()];
}

/**
 * The next step of an echo mix: from the song heard since `enter`, the closest relative not in the mix yet
 * whose shared passage lies far enough on for the song to be heard first. The mix changes over where the
 * passage begins (`leave` in this song) to where it begins in the next one (`enterNext`), so the passage
 * goes on in the other song. Another take of the same song would only play it again: never one of those.
 */
export function nextLeg(
  enter: number,
  relatives: readonly DnaRelative[],
  used: ReadonlySet<string>,
  minPlay = 30
): { id: string; leave: number; enterNext: number } | null {
  for (const r of relatives) {
    if (r.weak || r.kinship === "version" || used.has(r.id)) continue;
    const p = r.passages.filter((x) => x.a >= enter + minPlay).sort((x, y) => y.strength - x.strength || y.length - x.length || x.a - y.a)[0];
    if (p) return { id: r.id, leave: p.a, enterNext: p.b };
  }
  return null;
}

/**
 * What an echo mix does as its change comes near (stores/songDna.ts): wait for the spot, change over into
 * the next song, or let go. Paused, it waits (Codex's review, 2026-11-30: a paused mix changed over and
 * played on by itself). It changes over only into the song it planned for, as the next one in the queue:
 * a song put in as next meanwhile isn't started at the other one's passage; the mix lets go, and that
 * song follows this one as asked.
 */
export function echoStep(s: { playing: boolean; position: number; leave: number; nextLeg: string | undefined; nextInQueue: string | undefined }): "wait" | "change" | "letGo" {
  if (!s.playing || s.position < s.leave - 0.03) return "wait";
  return s.nextLeg && s.nextInQueue === s.nextLeg ? "change" : "letGo";
}

/** Where `position` lies inside one of the passages, with the spot it is at in the other song. */
export function passageAt(relatives: readonly DnaRelative[], position: number): { relative: DnaRelative; passage: DnaPassage; there: number } | null {
  for (const relative of relatives) {
    if (relative.weak) continue;
    for (const passage of relative.passages) {
      if (position >= passage.a && position < passage.a + passage.length) return { relative, passage, there: passage.b + (position - passage.a) };
    }
  }
  return null;
}
