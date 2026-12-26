/**
 * "Undo" on a list: what went from it comes back to where it stood. Not the old list as a whole: what
 * joined it or moved in it meanwhile, here or on another device, stays as it is now. Pure, one copy for
 * the computer and the phone (playlists, Liked Songs, the queue).
 */

/** Each entry by its key and which of that key's copies it is: a song in a list twice counts as two. */
function marks<T>(list: readonly T[], keyOf: (item: T) => string): string[] {
  const seen = new Map<string, number>();
  return list.map((item) => {
    const key = keyOf(item);
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return `${n}:${key}`;
  });
}

/**
 * `now` with everything back that `before` had and it lacks, each right behind the entry it stood
 * behind, as far as that one is still there; at the very top when nothing before it is.
 */
export function bringBack<T>(now: readonly T[], before: readonly T[], keyOf: (item: T) => string): T[] {
  const here = marks(now, keyOf);
  const has = new Set(here);
  const behind = new Map<string | null, T[]>();
  let anchor: string | null = null;
  marks(before, keyOf).forEach((mark, i) => {
    if (has.has(mark)) {
      anchor = mark;
      return;
    }
    const waiting = behind.get(anchor);
    if (waiting) waiting.push(before[i]);
    else behind.set(anchor, [before[i]]);
  });
  if (!behind.size) return [...now];
  const out: T[] = [...(behind.get(null) ?? [])];
  now.forEach((item, i) => {
    out.push(item, ...(behind.get(here[i]) ?? []));
  });
  return out;
}
