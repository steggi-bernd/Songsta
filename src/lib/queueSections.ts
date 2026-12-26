/**
 * What the queue shows of the songs asked for by hand, on the computer and the
 * phone: one by one, first come, first played. A branch brings its whole list,
 * so it gets a line of its own, shows its first few songs and folds the rest into
 * one row until opened.
 */

/** A branch in a queue: the list it came from (one branch per list), its first song, and the songs it brought. */
export interface QueueBranch {
  name: string;
  trackId: string;
  /** its first song has come on: nothing is chosen any more, though it can still be taken back */
  started: boolean;
  /** its songs in the list's own order */
  ids: string[];
  /**
   * shuffled: they come mixed, the chosen one first. While shuffle is on, a branch without it plays in its list's
   * own order, by its button in the queue, and what comes after it is shuffled as before (the user, 2026-12-25).
   */
  mixed?: boolean;
}

/** Where a queue's hand-made part ends: at its mark, never before the song after the one playing, never past the end. */
const handEnd = (length: number, index: number, lineEnd: number): number => Math.min(length, Math.max(index + 1, lineEnd));

/** Whose each song is: the first branch that brought it. */
export function branchOwners(branches: readonly QueueBranch[], keyOf: (id: string) => string = (id) => id): Map<string, QueueBranch> {
  const owner = new Map<string, QueueBranch>();
  for (const b of branches) for (const id of b.ids) if (!owner.has(keyOf(id))) owner.set(keyOf(id), b);
  return owner;
}

/**
 * Where the songs of each branch still to come stand: among those asked for by hand, or, for one dropped further
 * down, in the list behind them. A song taken out of its branch and put further down is one of the list's by then.
 */
export function branchPlaces<T extends { id: string }>(queue: readonly T[], index: number, lineEnd: number, branches: readonly QueueBranch[], keyOf: (id: string) => string = (id) => id): Map<QueueBranch, number[]> {
  const places = new Map<QueueBranch, number[]>();
  if (!branches.length) return places;
  const owners = branchOwners(branches, keyOf);
  const end = handEnd(queue.length, index, lineEnd);
  const further = new Map<QueueBranch, number[]>();
  for (let i = index + 1; i < queue.length; i++) {
    const owner = owners.get(keyOf(queue[i].id));
    if (!owner) continue;
    const at = i < end ? places : further;
    const known = at.get(owner);
    if (known) known.push(i);
    else at.set(owner, [i]);
  }
  for (const [branch, at] of further) if (!places.has(branch)) places.set(branch, at);
  return places;
}

/** A branch begins, at its first song to come: how many there are, whether some of them fold, whether they're mixed, and whether there's anything to mix. */
export interface BranchRow {
  kind: "branch";
  branch: string;
  at: number;
  count: number;
  folds: boolean;
  mixed: boolean;
  mixes: boolean;
}

/** `first`: the song that comes first of them. The one chosen comes first either way, so two others at least make a difference. */
const branchRow = (branch: QueueBranch, at: number, first: string, count: number, folds: boolean): BranchRow => ({
  kind: "branch",
  branch: branch.name,
  at,
  count,
  folds,
  mixed: !!branch.mixed,
  mixes: (branch.started || first !== branch.trackId ? count : count - 1) > 1,
});

export type HandRow<T> =
  | { kind: "song"; track: T; at: number; branch: string | null }
  | BranchRow
  | { kind: "more"; branch: string; count: number };

/** A branch's songs shown before the rest folds. */
const SHOWN_OF_A_BRANCH = 3;

/** The rows of the queue's hand-made part, from the song after the one playing up to its end. */
export function handRows<T extends { id: string }>(queue: T[], index: number, lineEnd: number, branches: QueueBranch[], opened: ReadonlySet<string> = new Set()): HandRow<T>[] {
  return rowsBetween(queue, index + 1, handEnd(queue.length, index, lineEnd), branches, opened);
}

/** The rows of the list behind it. A branch dropped into it has a line of its own there as well, with all of its songs. */
export function listRows<T extends { id: string }>(queue: T[], index: number, lineEnd: number, branches: QueueBranch[]): HandRow<T>[] {
  const end = handEnd(queue.length, index, lineEnd);
  const here = [...branchPlaces(queue, index, lineEnd, branches)].flatMap(([branch, at]) => (at[0] >= end ? [branch] : []));
  return rowsBetween(queue, end, queue.length, here, null);
}

/**
 * The next few songs, for the "Next up" card: a branch has its line there as well, over the first of its songs,
 * and those that begin behind them are named (`waiting`). Without that nothing of a branch was to be seen
 * when something else was asked for before it (the user, 2026-12-25: "nicht sofort … angezeigt").
 */
export function nextRows<T extends { id: string }>(queue: T[], index: number, lineEnd: number, branches: QueueBranch[], songs: number): { rows: HandRow<T>[]; waiting: BranchRow[] } {
  const places = [...branchPlaces(queue, index, lineEnd, branches)];
  const end = Math.min(queue.length, index + 1 + songs);
  const rows: HandRow<T>[] = [];
  let on: QueueBranch | null = null;
  for (let at = index + 1; at < end; at++) {
    const mine = places.find(([, all]) => all.includes(at));
    const branch: QueueBranch | null = mine?.[0] ?? null;
    if (mine && branch !== on) rows.push(branchRow(mine[0], at, queue[at].id, mine[1].filter((p) => p >= at).length, false));
    on = branch;
    rows.push({ kind: "song", track: queue[at], at, branch: branch?.name ?? null });
  }
  const waiting = places.flatMap(([branch, all]) => (all[0] >= end ? [branchRow(branch, all[0], queue[all[0]].id, all.length, false)] : []));
  return { rows, waiting: waiting.sort((a, b) => a.at - b.at) };
}

/** How many other songs come before a branch's first one: what the note says when it's asked for. */
export function songsBeforeBranch<T extends { id: string }>(queue: T[], index: number, lineEnd: number, branches: QueueBranch[], name: string): number {
  for (const [branch, all] of branchPlaces(queue, index, lineEnd, branches)) if (branch.name === name) return Math.max(0, all[0] - index - 1);
  return 0;
}

/** `opened`: the branches shown in full; null for all of them. */
function rowsBetween<T extends { id: string }>(queue: T[], from: number, to: number, branches: QueueBranch[], opened: ReadonlySet<string> | null): HandRow<T>[] {
  const owners = branchOwners(branches);
  const rows: HandRow<T>[] = [];
  let at = from;
  while (at < to) {
    const owner = owners.get(queue[at].id);
    if (!owner) {
      rows.push({ kind: "song", track: queue[at], at, branch: null });
      at += 1;
      continue;
    }
    const branch = owner.name;
    let stop = at + 1;
    while (stop < to && owners.get(queue[stop].id) === owner) stop += 1;
    const count = stop - at;
    const folds = !!opened && count > SHOWN_OF_A_BRANCH;
    const shown = !folds || opened.has(branch) ? count : SHOWN_OF_A_BRANCH;
    rows.push(branchRow(owner, at, queue[at].id, count, folds));
    for (let i = 0; i < shown; i++) rows.push({ kind: "song", track: queue[at + i], at: at + i, branch });
    if (shown < count) rows.push({ kind: "more", branch, count: count - shown });
    at = stop;
  }
  return rows;
}

/**
 * The branches as the queue stands now. One whose songs are all behind goes. A
 * chosen song taken out hands its mark to the next one of the branch. `started`:
 * its first song is on or behind, so going back before it makes it chosen again.
 */
export function tendedBranches<T extends { id: string }>(branches: QueueBranch[], queue: T[], index: number): QueueBranch[] {
  if (!branches.length) return branches;
  const coming = queue.slice(index + 1).map((t) => t.id);
  const upcoming = new Set(coming);
  const current = queue[index]?.id;
  const ahead = (id: string): boolean => id === current || upcoming.has(id);
  let changed = false;
  const next: QueueBranch[] = [];
  for (const b of branches) {
    if (!b.ids.some(ahead)) {
      changed = true;
      continue;
    }
    let trackId = b.trackId;
    if (!trackId || (!b.started && !ahead(trackId))) {
      const own = new Set(b.ids);
      trackId = (current !== undefined && own.has(current) ? current : coming.find((id) => own.has(id))) ?? trackId;
    }
    const started = !upcoming.has(trackId);
    if (trackId !== b.trackId || started !== b.started) {
      changed = true;
      next.push({ ...b, trackId, started });
    } else {
      next.push(b);
    }
  }
  return changed ? next : branches;
}

/**
 * The branches as another device said them, by the copies of their songs known here: `wires` is its list,
 * `songs` the same one by one as found here. Without that a branch of a song's local file was gone on a
 * device that has it from the server. A song this device doesn't have is none of the branch's here.
 */
export function branchesHere(said: unknown, wires: readonly { id: string }[], songs: readonly ({ id: string } | undefined)[]): QueueBranch[] {
  if (!Array.isArray(said)) return [];
  const here = new Map(wires.map((w, i) => [w.id, songs[i]?.id ?? null]));
  const known = (id: string): string | null => (here.has(id) ? here.get(id)! : id);
  return said.flatMap((b: Partial<QueueBranch> | null) => {
    if (typeof b?.name !== "string" || typeof b.trackId !== "string" || !Array.isArray(b.ids)) return [];
    const ids = b.ids.flatMap((id) => (typeof id === "string" ? (known(id) ?? []) : []));
    // Its first song isn't here: whoever knows the queue says which one is (tendedBranches).
    return ids.length ? [{ name: b.name, trackId: known(b.trackId) ?? "", started: b.started === true, ids, ...(b.mixed === true ? { mixed: true } : {}) }] : [];
  });
}

/** These songs aren't a branch's any more: asked for by hand, taken out, or in a newer branch. A branch left with none goes. */
export function withoutSongs(branches: QueueBranch[], songs: ReadonlySet<string>): QueueBranch[] {
  let changed = false;
  const next: QueueBranch[] = [];
  for (const b of branches) {
    if (!b.ids.some((id) => songs.has(id))) {
      next.push(b);
      continue;
    }
    changed = true;
    const ids = b.ids.filter((id) => !songs.has(id));
    // Mixed, the next one of the list isn't the next one to come: whoever knows the queue says which (tendedBranches).
    if (ids.length) next.push({ ...b, ids, trackId: ids.includes(b.trackId) ? b.trackId : b.mixed ? "" : ids[0] });
  }
  return changed ? next : branches;
}

/**
 * What's coming, with what a branch took out of it back: each song behind the one it
 * came after back then, what's there now staying as it stands. `before` is what was
 * coming when the branch was made.
 */
export function putBack<T>(before: T[], now: T[], taken: (song: T) => boolean, keyOf: (song: T) => string): T[] {
  const here = new Set(now.map(keyOf));
  const behind = new Map<string, T[]>();
  let anchor = "";
  for (const song of before) {
    const key = keyOf(song);
    if (here.has(key)) {
      anchor = key;
    } else if (taken(song)) {
      const list = behind.get(anchor);
      if (list) list.push(song);
      else behind.set(anchor, [song]);
    }
  }
  const out = [...(behind.get("") ?? [])];
  for (const song of now) {
    out.push(song);
    const more = behind.get(keyOf(song));
    if (more) out.push(...more);
  }
  return out;
}

/**
 * Where a song asked for by name stands in the queue. It can be there twice: heard
 * already, and asked for again. `by`: how far from the playing song it was seen,
 * which settles it; else its nearest copy, ahead rather than behind.
 */
export function placeOf<T extends { id: string }>(queue: T[], id: string, index: number, by?: number, keyOf: (song: T) => string = (song) => song.id): number {
  if (by !== undefined && queue[index + by] && keyOf(queue[index + by]) === id) return index + by;
  let best = -1;
  queue.forEach((song, i) => {
    if (keyOf(song) !== id) return;
    if (best < 0 || Math.abs(i - index) <= Math.abs(best - index)) best = i;
  });
  return best;
}

/**
 * The song a device is asked to go to, in its own queue. One step along the list needs no name to
 * agree on: two devices can know one song by different copies.
 */
export function jumpTarget<T extends { id: string }>(queue: T[], id: string, index: number, by?: number, keyOf: (song: T) => string = (song) => song.id): number {
  const at = placeOf(queue, id, index, by, keyOf);
  if (at >= 0) return at;
  return (by === 1 || by === -1) && queue[index + by] ? index + by : -1;
}

/** The part of a list around a song that goes along to another device. */
export function listAround<T extends { id: string }>(list: T[], id: string, behind: number, ahead: number): T[] {
  const at = Math.max(0, list.findIndex((t) => t.id === id));
  return list.slice(Math.max(0, at - behind), at + ahead);
}

/** A queue's hand-made part as it goes between devices: in the list that's sent, whose start may be cut off. */
export function lineInList(lineEnd: number, from: number): number {
  return Math.max(0, lineEnd - from);
}

/**
 * A shuffled list's own order once everything after the song playing is cleared: nothing after that
 * song, so turning shuffle off brings none of it back. Turning it off finds the song the same way.
 */
export function orderUpTo<T extends { id: string }>(order: T[], queue: T[], index: number): T[] {
  const at = order.findIndex((t) => t.id === queue[index]?.id);
  return at >= 0 ? order.slice(0, at + 1) : queue.slice(0, index + 1);
}

/** Songs that left what's to come leave the shuffled list's own order too, unless they're still to come. */
export function orderWithout<T extends { id: string }>(order: T[], left: readonly T[], coming: readonly T[], keyOf: (song: T) => string = (song) => song.id): T[] {
  const stays = new Set(coming.map(keyOf));
  const gone = new Set(left.map(keyOf).filter((key) => !stays.has(key)));
  return gone.size ? order.filter((t) => !gone.has(keyOf(t))) : order;
}

/**
 * Where the song an edit was anchored to (syncEngine KeepAfter) stands in the queue now: at its place, else the
 * nearest copy around it (songs played on since, or added in front), else -1.
 */
export function anchorPlace<T>(queue: readonly T[], index: number, ahead: number, isIt: (t: T) => boolean, reach = ANCHOR_REACH): number {
  const at = index + Math.max(1, ahead);
  if (at < queue.length && isIt(queue[at])) return at;
  for (let d = 1; d <= reach; d++) {
    if (at - d > index && at - d < queue.length && isIt(queue[at - d])) return at - d;
    if (at + d < queue.length && isIt(queue[at + d])) return at + d;
  }
  return -1;
}

/** How far around its place the song an edit was anchored to is looked for. */
export const ANCHOR_REACH = 64;

/**
 * From where a queue stays as it is after an edit anchored to a song (syncEngine KeepAfter): right after that
 * song. When it isn't there any more (another device took it out meanwhile), what came after it stands
 * at its place now and stays, except songs that are among the last ones just sent (Codex's review of
 * these fixes: the song after a removed anchor went too).
 */
export function keptFrom<T>(queue: readonly T[], index: number, keep: { ahead: number }, isAnchor: (t: T) => boolean, sent: readonly T[], keyOf: (t: T) => string): number {
  const at = anchorPlace(queue, index, keep.ahead, isAnchor);
  if (at >= 0) return at + 1;
  const justSent = new Set(sent.slice(-ANCHOR_REACH).map(keyOf));
  let from = Math.min(queue.length, index + Math.max(1, keep.ahead));
  while (from < queue.length && justSent.has(keyOf(queue[from]))) from += 1;
  return from;
}
