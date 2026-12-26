const made = new WeakMap<object, Map<string, unknown>>();

/** A library's songs by id, worked out once per list (no list is changed in place: every save brings a new one). */
export function songsById<T extends { id: string }>(tracks: T[]): Map<string, T> {
  let songs = made.get(tracks) as Map<string, T> | undefined;
  if (!songs) {
    songs = new Map();
    for (const t of tracks) if (!songs.has(t.id)) songs.set(t.id, t);
    made.set(tracks, songs);
  }
  return songs;
}
