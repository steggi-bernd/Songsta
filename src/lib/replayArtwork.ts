import type { Track } from "../types";

const key = (name: string, artist: string): string => `${name.trim().toLowerCase()}|${artist.trim().toLowerCase()}`;

/** Current library pictures first; historical addresses are only a last resort. */
export function replayArtworkIndex(tracks: Iterable<Pick<Track, "id" | "title" | "artist" | "album" | "albumArtist"> & { thumb?: string }>) {
  const ids = new Map<string, string[]>();
  const songs = new Map<string, string[]>();
  const albums = new Map<string, string[]>();
  const add = (map: Map<string, string[]>, k: string, thumb: string): void => {
    const values = map.get(k) ?? [];
    if (!values.includes(thumb)) values.push(thumb);
    map.set(k, values);
  };
  for (const t of tracks) {
    if (!t.thumb) continue;
    add(ids, t.id, t.thumb);
    add(songs, key(t.title, t.artist), t.thumb);
    if (t.album) {
      add(albums, key(t.album, t.artist), t.thumb);
      if (t.albumArtist) add(albums, key(t.album, t.albumArtist), t.thumb);
    }
  }
  const unique = (values: (string | undefined)[]): string[] => [...new Set(values.filter((v): v is string => !!v))];
  return {
    song: (t: { id?: string; title: string; artist: string; thumb?: string }): string[] =>
      unique([...(t.id ? ids.get(t.id) ?? [] : []), ...(songs.get(key(t.title, t.artist)) ?? []), t.thumb]),
    album: (a: { name: string; artist?: string; thumb?: string }): string[] =>
      unique([...(albums.get(key(a.name, a.artist || "Unknown artist")) ?? []), a.thumb]),
  };
}
