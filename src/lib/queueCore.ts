/**
 * The queue's rules, one copy for the computer and the phone: what comes after the song playing, the
 * songs asked for by hand (the line), branches of a list, the shuffled list's own order, and edits made
 * on another device. Every fix in these rules used to be made twice, once in each app's store.
 *
 * Pure: each function takes the queue as it stands and answers the fields that change. The stores apply
 * them and do their own part around them (the phone's native player, the computer's steering of another
 * device, the undo of branches). `key` says which ids are the same song: on the computer a song can stand
 * as a local file and as the server's copy (stores/catalog.ts songKey); on the phone an id is a song.
 */
import { bringBack } from "./bringBack";
import { branchOwners, branchPlaces, orderUpTo, orderWithout, putBack, tendedBranches, withoutSongs, type QueueBranch } from "./queueSections";

export interface QueueState<T> {
  queue: T[];
  index: number;
  /** where the songs asked for by hand end (0 when there are none) */
  lineEnd: number;
  /** the list's own order while shuffle is on */
  unshuffled: T[] | null;
  branches: QueueBranch[];
}

/** What a branch changed, kept while it can still be taken back. */
export interface BranchUndo<T> {
  before: T[];
  unshuffled: T[] | null;
}

/** How songs are shuffled; `before`: the one they come after. */
export type Mix<T> = (songs: T[], before?: T) => T[];

type Song = { id: string };
type Key = (id: string) => string;
const sameId: Key = (id) => id;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Where the songs asked for by hand end: the next one asked for goes here. */
export function lineEndOf(s: { queue: unknown[]; index: number; lineEnd: number }): number {
  return clamp(s.lineEnd, s.index + 1, s.queue.length);
}

/** Songs asked for, in the list's own order: right where they were asked for, once shuffle goes off. */
export function intoOrder<T extends Song>(order: T[], current: T | undefined, skip: number, tracks: T[]): T[] {
  const asked = new Set(tracks.map((t) => t.id));
  const from = order.findIndex((t) => t.id === current?.id) + 1 + skip;
  return [...order.slice(0, from).filter((t) => !asked.has(t.id)), ...tracks, ...order.slice(from).filter((t) => !asked.has(t.id))];
}

/**
 * Everything after the song playing goes, out of the list's own order too: shuffle going off brings none of it back.
 * `keepFrom`: what comes by itself from there on stays (lib/queueAhead.ts); nobody asked for it, so nobody clears it.
 */
export function clearComing<T extends Song>(s: QueueState<T>, keepFrom = s.queue.length): Pick<QueueState<T>, "queue" | "lineEnd" | "branches" | "unshuffled"> {
  const kept = s.queue.slice(Math.max(s.index + 1, keepFrom));
  return { queue: [...s.queue.slice(0, s.index + 1), ...kept], lineEnd: 0, branches: [], unshuffled: s.unshuffled && [...orderUpTo(s.unshuffled, s.queue, s.index), ...kept] };
}

/**
 * The songs asked for by hand go (their branches taken back first, by the caller), from the list's own
 * order as well: shuffle going off doesn't bring them back.
 */
export function clearHandMade<T extends Song>(s: QueueState<T>, key: Key = sameId): Pick<QueueState<T>, "queue" | "lineEnd" | "unshuffled"> {
  const end = lineEndOf(s);
  const rest = s.queue.slice(end);
  return {
    queue: [...s.queue.slice(0, s.index + 1), ...rest],
    lineEnd: 0,
    unshuffled: s.unshuffled && orderWithout(s.unshuffled, s.queue.slice(s.index + 1, end), rest, (t) => key(t.id)),
  };
}

/** A branch taken back: what it took out of what was coming goes back to where it was, unless it was heard meanwhile. */
export function takeBack<T extends Song>(s: QueueState<T>, branch: QueueBranch, undo: BranchUndo<T> | undefined, key: Key = sameId): Pick<QueueState<T>, "queue" | "lineEnd" | "unshuffled" | "branches"> {
  const { queue, index, unshuffled, branches } = s;
  const ids = new Set(branch.ids.map(key));
  const brought = (t: T): boolean => ids.has(key(t.id));
  const end = lineEndOf(s);
  const line = queue.slice(index + 1, end).filter((t) => !brought(t));
  const left = queue.slice(end).filter((t) => !brought(t));
  const heard = new Set(queue.slice(0, index + 1).map((t) => key(t.id)));
  const coming = undo ? putBack(undo.before, left, (t) => brought(t) && !heard.has(key(t.id)), (t) => key(t.id)) : left;
  const inOrder = new Set(undo?.unshuffled?.map((t) => key(t.id)));
  return {
    queue: [...queue.slice(0, index + 1), ...line, ...coming],
    lineEnd: index + 1 + line.length,
    unshuffled: undo?.unshuffled && unshuffled ? [...undo.unshuffled, ...unshuffled.filter((t) => !inOrder.has(key(t.id)) && !brought(t))] : unshuffled && unshuffled.filter((t) => !brought(t)),
    branches: branches.filter((b) => b.name !== branch.name),
  };
}

/**
 * Songs asked for by hand: behind the ones asked for before, first come, first played. One already in the
 * line stays where it is; one further down comes up from there instead of playing twice. Needs a song on.
 */
export function enqueue<T extends Song>(s: QueueState<T>, tracks: T[], key: Key = sameId): { at: number; fresh: T[]; state: Pick<QueueState<T>, "queue" | "lineEnd" | "unshuffled" | "branches"> } {
  const { queue, index, unshuffled, branches } = s;
  const at = lineEndOf(s);
  const waiting = new Set(queue.slice(index + 1, at).map((t) => key(t.id)));
  const fresh = tracks.filter((t) => !waiting.has(key(t.id)));
  const asked = new Set(fresh.map((t) => key(t.id)));
  return {
    at,
    fresh,
    state: {
      queue: [...queue.slice(0, at), ...fresh, ...queue.slice(at).filter((t) => !asked.has(key(t.id)))],
      lineEnd: at + fresh.length,
      unshuffled: unshuffled && intoOrder(unshuffled, queue[index], at - index - 1, fresh),
      branches: withoutSongs(branches, new Set(fresh.map((t) => t.id))),
    },
  };
}

/**
 * The list's own order (shuffle on) with a branch in it: right behind the song playing and the `before` songs
 * the branch comes after, its songs out of the rest. The song playing keeps its place, also when it's one
 * of the branch: shuffle going off goes on from it (Codex, 2026-11-21: the computer's rule took it out,
 * so the branch went to the front and shuffle off didn't bring the list back; the phone's had it right).
 */
function branchedOrder<T extends Song>(order: T[], current: T | undefined, before: number, next: T[], key: Key): T[] {
  const inBranch = new Set(next.map((t) => key(t.id)));
  const at = current ? order.findIndex((t) => key(t.id) === key(current.id)) : -1;
  if (at < 0) return [...order.filter((t) => !inBranch.has(key(t.id))), ...next];
  const after = order.slice(at + 1).filter((t) => !inBranch.has(key(t.id)));
  return [...order.slice(0, at + 1), ...after.slice(0, before), ...next, ...after.slice(before)];
}

/** Mixed so that it shows: a few songs often came out just as they were, as if shuffle had done nothing. */
function stirred<T>(songs: T[], mix: Mix<T>, before?: T): T[] {
  const next = mix(songs, before);
  return songs.length < 2 || next.some((t, i) => t !== songs[i]) ? next : [...next.slice(1), next[0]];
}

/**
 * A list's songs from one of them on, as a branch behind what was asked for by hand (or at `pos`): a song
 * of it already in the line plays with the branch, once; from the very song playing, the list just plays
 * on behind it. Needs a song on; another branch of the same list is taken back first, by the caller.
 * `mix`: shuffle is on, so behind the song chosen the branch comes mixed as well. `coming`: its songs as they
 * come now.
 */
export function branchOff<T extends Song>(s: QueueState<T>, rest: T[], name: string, key: Key = sameId, pos?: number, mix?: Mix<T>): { undo: BranchUndo<T>; startsHere: boolean; coming: T[]; state: Pick<QueueState<T>, "queue" | "lineEnd" | "unshuffled" | "branches"> } {
  const { queue, index, unshuffled, branches } = s;
  const current = queue[index];
  const startsHere = !!current && key(rest[0].id) === key(current.id);
  const own = startsHere ? rest.slice(1) : rest;
  const next = !mix ? own : startsHere ? stirred(own, mix, current) : [own[0], ...stirred(own.slice(1), mix, own[0])];
  const end = lineEndOf(s);
  const at = clamp(pos === undefined ? end : Math.round(pos), index + 1, queue.length);
  const keys = new Set(rest.map((t) => key(t.id)));
  const keep = (t: T): boolean => !keys.has(key(t.id));
  const head = queue.slice(index + 1, at).filter(keep);
  const gone = queue.slice(index + 1, end).filter((t) => !keep(t)).length;
  return {
    undo: { before: queue.slice(end), unshuffled },
    startsHere,
    coming: next,
    state: {
      queue: [...queue.slice(0, index + 1), ...head, ...next, ...queue.slice(at).filter(keep)],
      lineEnd: end - gone + (at <= end ? next.length : 0),
      unshuffled: unshuffled && branchedOrder(unshuffled, current, head.length, own, key),
      branches: [...withoutSongs(branches, new Set(rest.map((t) => t.id))), { name, trackId: rest[0].id, started: startsHere, ids: rest.map((t) => t.id), ...(mix ? { mixed: true } : {}) }],
    },
  };
}

/** A branch as another device sent it, its songs as they're to come, back in its list's own order; `places`: where each of them stands in it. */
export function inOwnOrder<T>(songs: readonly T[], places: unknown): T[] {
  if (!Array.isArray(places) || places.length !== songs.length || !places.every((at) => typeof at === "number" && Number.isFinite(at))) return [...songs];
  return songs.map((song, i) => ({ song, at: places[i] as number })).sort((a, b) => a.at - b.at).map(({ song }) => song);
}

/** These songs in the order of a list. One that's in it twice stands for its last copy: the first has been heard. */
function inOrderOf<T extends Song>(songs: T[], order: string[], key: Key): T[] {
  const places = new Map<string, number[]>();
  order.forEach((id, i) => places.set(id, [...(places.get(id) ?? []), i]));
  const left = new Map<string, number>();
  for (const t of songs) left.set(key(t.id), (left.get(key(t.id)) ?? 0) + 1);
  return songs
    .map((t) => {
      const copies = left.get(key(t.id)) ?? 1;
      left.set(key(t.id), copies - 1);
      const at = places.get(key(t.id)) ?? [];
      return { t, at: at[Math.max(0, at.length - copies)] ?? order.length };
    })
    .sort((a, b) => a.at - b.at)
    .map(({ t }) => t);
}

/** Where each branch's songs still to come stand (branchPlaces). */
const placesIn = <T extends Song>(s: Pick<QueueState<T>, "queue" | "index" | "lineEnd">, branches: readonly QueueBranch[], key: Key): Map<QueueBranch, number[]> => branchPlaces(s.queue, s.index, s.lineEnd, branches, key);

/**
 * The queue with the songs of some branches (`which`) mixed, or back in their lists' own order (`mix` null),
 * each branch within the places it has; what was asked for singly stays where it is. The song a branch was
 * chosen by keeps its place while it hasn't come on: it was asked for by name (the user, 2026-12-25: shuffle
 * mustn't lose the branch, its first song or where it stands).
 */
function arranged<T extends Song>(queue: T[], places: ReadonlyMap<QueueBranch, number[]>, which: (b: QueueBranch) => boolean, mix: Mix<T> | null, key: Key): T[] {
  const out = queue.slice();
  for (const [branch, all] of places) {
    if (!which(branch)) continue;
    const chosen = mix && !branch.started ? all.find((i) => key(queue[i].id) === key(branch.trackId)) : undefined;
    const free = all.filter((i) => i !== chosen);
    if (free.length < 2) continue;
    const songs = free.map((i) => queue[i]);
    const next = mix ? stirred(songs, mix, queue[free[0] - 1]) : inOrderOf(songs, branch.ids.map(key), key);
    free.forEach((place, n) => (out[place] = next[n]));
  }
  return out;
}

/** The same branches, these of them mixed or not; the very same list when nothing changes. */
function marked(branches: QueueBranch[], which: (b: QueueBranch) => boolean, mixed: boolean): QueueBranch[] {
  if (!branches.some((b) => which(b) && !!b.mixed !== mixed)) return branches;
  return branches.map((b) => {
    if (!which(b) || !!b.mixed === mixed) return b;
    const { mixed: _was, ...rest } = b;
    return mixed ? { ...rest, mixed: true } : rest;
  });
}

/** The branches with songs to come among those asked for by hand; not one dropped further down, nor one on its last song. */
export function branchesInLine<T extends Song>(s: Pick<QueueState<T>, "queue" | "index" | "lineEnd" | "branches">, key: Key = sameId): QueueBranch[] {
  const end = lineEndOf(s);
  return [...placesIn(s, s.branches, key)].flatMap(([branch, at]) => (at[0] < end ? [branch] : []));
}

/**
 * One branch mixed, or in its list's own order (`mix` null), whatever the rest of the queue does: by its
 * button in the queue. Null when there's no such branch.
 */
export function mixBranch<T extends Song>(s: Pick<QueueState<T>, "queue" | "index" | "lineEnd" | "branches">, name: string, mix: Mix<T> | null, key: Key = sameId): Pick<QueueState<T>, "queue" | "branches"> | null {
  const isIt = (b: QueueBranch): boolean => b.name === name;
  if (!s.branches.some(isIt)) return null;
  return { queue: arranged(s.queue, placesIn(s, s.branches, key), isIt, mix, key), branches: marked(s.branches, isIt, !!mix) };
}

/**
 * Shuffled, a song further down that's asked for comes up, and what it jumped stays to come. In a branch that
 * plays in its list's own order it doesn't: the branch goes on from there, as an unshuffled list does.
 */
export function comesUp<T extends Song>(s: Pick<QueueState<T>, "queue" | "index" | "lineEnd" | "branches">, at: number, key: Key = sameId): boolean {
  if (at <= s.index + 1) return false;
  for (const [branch, places] of placesIn(s, s.branches, key)) if (places.includes(at)) return !!branch.mixed;
  return true;
}

/**
 * The branches as the queue stands now (tendedBranches); null when they're the same. The songs of one that's
 * through leave the list's own order as well: shuffle going off doesn't play them again.
 */
export function tended<T extends Song>(s: QueueState<T>, key: Key = sameId): Pick<QueueState<T>, "branches" | "unshuffled"> | null {
  const { queue, index, unshuffled } = s;
  const branches = tendedBranches(s.branches, queue, index);
  if (branches === s.branches) return null;
  const through = s.branches.filter((b) => !branches.some((kept) => kept.name === b.name));
  if (!unshuffled || !through.length) return { branches, unshuffled };
  const brought = new Set(through.flatMap((b) => b.ids.map(key)));
  const heard = queue.slice(0, index).filter((t) => brought.has(key(t.id)));
  return { branches, unshuffled: orderWithout(unshuffled, heard, queue.slice(index), (t) => key(t.id)) };
}

/**
 * The copy of a song in the list's own order that an entry taken out of the queue was: on the same side of
 * the song playing (still to come, or heard), the first such copy coming, the last one heard. A song in
 * the list twice keeps its other copy (Codex, 2026-11-21: shuffle off took both out).
 */
function copyInOrder<T extends Song>(order: T[], queue: T[], index: number, at: number): number {
  const id = queue[at].id;
  const playing = order.findIndex((t) => t.id === queue[index]?.id);
  if (at === index && playing >= 0) return playing;
  const copies = order.flatMap((t, i) => (t.id === id ? [i] : []));
  if (playing < 0 || !copies.length) return copies[0] ?? -1;
  const side = at > index ? copies.filter((i) => i > playing) : copies.filter((i) => i < playing);
  if (!side.length) return copies[0];
  return at > index ? side[0] : side[side.length - 1];
}

/** One entry out: it stays out, also when shuffle goes off or a branch is taken back. */
export function removeEntry<T extends Song>(s: QueueState<T>, at: number): QueueState<T> {
  const { queue, index, lineEnd, unshuffled, branches } = s;
  const left = queue.filter((_, i) => i !== at);
  const gone = queue[at].id;
  const copy = unshuffled ? copyInOrder(unshuffled, queue, index, at) : -1;
  // Another copy still in the queue keeps the song in its branch.
  const stillThere = left.some((t) => t.id === gone);
  return {
    queue: left,
    index: at < index ? index - 1 : at === index ? Math.min(index, Math.max(left.length - 1, 0)) : index,
    lineEnd: at < lineEnd ? lineEnd - 1 : lineEnd,
    unshuffled: unshuffled && (copy >= 0 ? unshuffled.filter((_, i) => i !== copy) : unshuffled),
    branches: stillThere ? branches : withoutSongs(branches, new Set([gone])),
  };
}

/**
 * "Undo" for songs that went from what comes next (cleared, or one taken out). `before`: the queue before
 * that, `after`: right behind it. Nothing else happened since: exactly as it was, branches and all.
 * Otherwise the songs that went come back to their places among what's still to come (what was heard
 * meanwhile stays heard), those asked for by hand among those asked for by hand. Another queue plays by
 * now, without the song that played then: null, they'd be out of place in it.
 */
export function undoRemoval<T extends Song>(now: QueueState<T>, before: QueueState<T>, after: QueueState<T>, key: Key = sameId): QueueState<T> | null {
  if (now.queue === after.queue && now.index === after.index && now.lineEnd === after.lineEnd && now.unshuffled === after.unshuffled) {
    const { queue, index, lineEnd, unshuffled, branches } = before;
    return { queue, index, lineEnd, unshuffled, branches };
  }
  const keyOf = (t: T): string => key(t.id);
  const played = before.queue[before.index];
  if (!played || !now.queue.some((t) => keyOf(t) === keyOf(played))) return null;
  const heard = new Set(now.queue.slice(0, now.index + 1).map(keyOf));
  const parts = (s: QueueState<T>): [T[], T[]] => [s.queue.slice(s.index + 1, lineEndOf(s)), s.queue.slice(lineEndOf(s))];
  const [line, rest] = parts(now);
  const [askedThen, restThen] = parts(before);
  // Heard since, or by now in the other part: it's there already.
  const without = (songs: T[], elsewhere: T[]): T[] => {
    const there = new Set(elsewhere.map(keyOf));
    return songs.filter((t) => !heard.has(keyOf(t)) && !there.has(keyOf(t)));
  };
  const asked = bringBack(line, without(askedThen, rest), keyOf);
  return {
    queue: [...now.queue.slice(0, now.index + 1), ...asked, ...bringBack(rest, without(restThen, line), keyOf)],
    index: now.index,
    lineEnd: asked.length ? now.index + 1 + asked.length : 0,
    unshuffled: now.unshuffled && bringBack(now.unshuffled, before.unshuffled ?? [], keyOf),
    branches: now.branches,
  };
}

/**
 * One entry moved; moved out of the line or into it, the line grows or shrinks with it. The line is
 * counted from where the song playing stands after the move: moved across it, the line can't reach past
 * the end of the list (Codex, 2026-11-21: A of A-B with X and Y asked for, moved behind Y, left the line
 * ending at 5 in a list of 4).
 */
export function moveEntry<T>(s: Pick<QueueState<T>, "queue" | "index" | "lineEnd">, from: number, to: number): Pick<QueueState<T>, "queue" | "index" | "lineEnd"> {
  const { queue, index } = s;
  const end = lineEndOf(s);
  const next = [...queue];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  // Which entries are asked for by hand, the moved one out of its place.
  const marks = queue.map((_, i) => i > index && i < end);
  const [wasAsked] = marks.splice(from, 1);
  const newIndex = from === index ? to : from > index && to <= index ? index + 1 : from < index && to >= index ? index - 1 : index;
  if (from === index) marks.splice(to, 0, false);
  else {
    const playing = from < index ? index - 1 : index;
    let line = 0;
    while (marks[playing + 1 + line]) line += 1;
    // Within the line it's asked for by hand; one already asked for may also go right behind it.
    marks.splice(to, 0, to > playing && to <= playing + line + (wasAsked ? 1 : 0));
  }
  let count = 0;
  while (marks[newIndex + 1 + count]) count += 1;
  return { queue: next, index: newIndex, lineEnd: count ? newIndex + 1 + count : 0 };
}

/**
 * Songs into the queue at a place, after the song playing at the earliest (an edit from another device,
 * lib/queueEntries.ts): among the songs asked for by hand, or right at their end, they're asked for by
 * hand too. Shuffled, they go into the list's own order behind the song in front of them.
 */
export function insertAt<T extends Song>(s: QueueState<T>, tracks: T[], at: number, key: Key = sameId): { at: number; state: Pick<QueueState<T>, "queue" | "lineEnd" | "unshuffled"> } {
  const { queue, index, unshuffled } = s;
  const pos = clamp(Math.round(at), index + 1, queue.length);
  const end = lineEndOf(s);
  const before = queue[pos - 1];
  const behind = unshuffled && before ? unshuffled.findIndex((t) => key(t.id) === key(before.id)) : -1;
  return {
    at: pos,
    state: {
      queue: [...queue.slice(0, pos), ...tracks, ...queue.slice(pos)],
      lineEnd: pos <= end ? end + tracks.length : s.lineEnd,
      unshuffled: unshuffled && [...unshuffled.slice(0, behind + 1), ...tracks, ...unshuffled.slice(behind + 1)],
    },
  };
}

/**
 * A list's entries each one of a kind (a song in it twice: the later copies become copies of their own),
 * the one at `keep` left as it is, since it's what plays. The list's own order can then tell which of two
 * copies is playing when shuffle goes off (Codex, 2026-11-21: shuffled at the second X, the first one was
 * taken, and B came again).
 */
export function oneOfAKind<T extends object>(list: T[], keep: number): T[] {
  const out = list.slice();
  const seen = new Set<T>();
  if (out[keep]) seen.add(out[keep]);
  for (let i = 0; i < out.length; i++) {
    if (i === keep) continue;
    if (seen.has(out[i])) out[i] = { ...out[i] };
    seen.add(out[i]);
  }
  return out;
}

/**
 * Round again from the first song, with repeat: what was asked for by hand was heard, and is part of the list by now.
 * Null when there was nothing of it. (A list of its own, so the devices following hear of it.)
 */
export function roundAgain<T extends Song>({ queue, lineEnd, branches }: Pick<QueueState<T>, "queue" | "lineEnd" | "branches">): Pick<QueueState<T>, "queue" | "lineEnd" | "branches"> | null {
  return lineEnd || branches.length ? { queue: [...queue], lineEnd: 0, branches: [] } : null;
}

/**
 * Shuffle on: what was asked for by hand stays next, each branch in it mixed behind the song it was chosen by;
 * the rest is mixed, up to `keepFrom` (what comes by itself after the list, lib/queueAhead.ts). The list's own
 * order is kept for later.
 */
export function shuffleOn<T extends Song>(s: Pick<QueueState<T>, "queue" | "index" | "lineEnd"> & { branches?: QueueBranch[] }, mix: Mix<T>, key: Key = sameId, keepFrom = s.queue.length): Pick<QueueState<T>, "queue" | "unshuffled" | "branches"> {
  const branches = s.branches ?? [];
  const end = lineEndOf(s);
  const own = oneOfAKind(s.queue, s.index);
  const places = placesIn({ ...s, queue: own }, branches, key);
  const queue = arranged(own, places, () => true, mix, key);
  // The list around a branch dropped further down is mixed, the branch stays where it was put.
  const taken = new Set([...places.values()].flat());
  const free = own.flatMap((_, i) => (i >= end && i < keepFrom && !taken.has(i) ? [i] : []));
  const next = stirred(free.map((i) => own[i]), mix, queue[end - 1]);
  free.forEach((place, n) => (queue[place] = next[n]));
  return { unshuffled: own, queue, branches: marked(branches, () => true, true) };
}

/**
 * Shuffle off: the list's own order again from the song playing on, behind what was asked for by hand, whose
 * branches go back into their lists' order too, all of their songs still to come. Needs a song on.
 */
export function shuffleOff<T extends Song>(s: QueueState<T>, muted: (id: string) => boolean, key: Key = sameId): Pick<QueueState<T>, "queue" | "unshuffled" | "branches"> {
  const { index, unshuffled, branches } = s;
  const queue = arranged(s.queue, placesIn(s, branches, key), (b) => !!b.mixed, null, key);
  const current = queue[index];
  const end = lineEndOf(s);
  const list = unshuffled ?? queue;
  // The very entry playing, itself in the list's own order (made one of a kind when shuffle went on); else
  // (a list read back after a restart) the copy of its song as many times in as it's been heard up to here.
  let at = list.indexOf(current);
  if (at < 0 || list.indexOf(current, at + 1) >= 0) {
    const heard = queue.slice(0, index + 1).filter((t) => t.id === current.id).length;
    const copies = list.flatMap((t, i) => (t.id === current.id ? [i] : []));
    at = copies.length ? copies[Math.min(Math.max(1, heard), copies.length) - 1] : -1;
  }
  // Not in the list itself (back in a branch that was through): it goes on from the last song of it that was heard.
  for (let i = index - 1; at < 0 && i >= 0; i--) at = list.findIndex((t) => t.id === queue[i].id);
  const line = new Set(queue.slice(index + 1, end).map((t) => t.id));
  // Mixed, a branch's later songs may have been heard already: they're no part of the list behind it.
  const brought = branchOwners(branches);
  const heard = new Set(queue.slice(0, index + 1).flatMap((t) => (brought.has(t.id) ? [t.id] : [])));
  const upcoming = (at >= 0 ? list.slice(at + 1) : queue.slice(end)).filter((t) => !line.has(t.id) && !heard.has(t.id) && !muted(t.id));
  return { unshuffled: null, queue: [...queue.slice(0, end), ...upcoming], branches: marked(branches, () => true, false) };
}

/**
 * What another device edited: these songs come after the song playing, with `line` of them asked for by
 * hand. From `cut` on the queue stays as it is: what that device knew nothing of (queueSections keptFrom).
 * What it took out stays out, also from the list's own order and the branches; nothing coming at all is a
 * clear, as if made here (`cleared`: the caller drops its branch undo too).
 */
export function replaceComing<T extends Song>(s: QueueState<T>, tracks: T[], line: number, cut: number | undefined, key: Key = sameId): { cleared: boolean; state: Pick<QueueState<T>, "queue" | "lineEnd" | "unshuffled" | "branches"> } {
  const { queue, index, unshuffled, branches } = s;
  const at = cut === undefined ? queue.length : clamp(cut, index + 1, queue.length);
  const coming = [...tracks, ...queue.slice(at)];
  if (!coming.length) return { cleared: true, state: clearComing(s) };
  const left = queue.slice(index + 1, at);
  const stays = new Set(coming.map((t) => key(t.id)));
  return {
    cleared: false,
    state: {
      queue: [...queue.slice(0, index + 1), ...coming],
      lineEnd: line ? index + 1 + line : 0,
      // A song that's new here goes into the list's own order too, behind the one in front of it.
      unshuffled: unshuffled && bringBack(orderWithout(unshuffled, left, coming, (t) => key(t.id)), queue[index] ? [queue[index], ...coming] : coming, (t) => key(t.id)),
      branches: withoutSongs(branches, new Set(left.filter((t) => !stays.has(key(t.id))).map((t) => t.id))),
    },
  };
}
