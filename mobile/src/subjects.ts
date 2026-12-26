/**
 * An album, a playlist, a mix, an artist, Liked Songs or the downloads as one thing, wherever it's named: in
 * the menu of a held tile (components/TileMenu.tsx), on Home, in a car's lists (carList.ts) and on the widget.
 */
import { artistPhotoUrl } from "./jellyfin";
import { albumListKey, artistTracks, byPlays, coversOf, LIKED_KEY, LIKED_LIST, playlistListKey, plural, T, type LibAlbum, type Track } from "./shared";
import { useAlbumEdits } from "./stores/albumEdits";
import { useDownloads } from "./stores/downloads";
import { likedSongIds, useLibrary } from "./stores/library";
import { playedSince, usePlayed } from "./stores/played";
import { playlistTracks, usePlaylists } from "./stores/playlists";
import { useSession } from "./stores/session";

export type Subject =
  | { kind: "album"; key: string }
  | { kind: "playlist"; id: string }
  | { kind: "mix"; id: string }
  | { kind: "artist"; name: string }
  | { kind: "liked" }
  | { kind: "downloads" };

export interface Facts {
  title: string;
  line: string;
  tracks: Track[];
  /** what a play from it counts for (stores/played.ts); null for what isn't counted as a list */
  source: string | null;
  /** how the downloads know it as a list to keep whole; an artist or a mix isn't one */
  list?: string;
  /** how the pins know it; a playlist carries its own */
  pin?: string;
}

const songs = (n: number): string => plural(n, T("song"), T("songs"));

export function factsOf(subject: Subject): Facts | null {
  const { albums, mixes, tracks, data, byId } = useLibrary.getState();
  switch (subject.kind) {
    case "album": {
      const a = albums.find((x) => x.key === subject.key);
      return a ? { title: a.title, line: a.artist, tracks: a.tracks, source: `album:${a.key}`, list: albumListKey(a.key), pin: `album:${a.key}` } : null;
    }
    case "playlist": {
      const p = usePlaylists.getState().playlists.find((x) => x.id === subject.id);
      if (!p) return null;
      const here = playlistTracks(p).filter((t) => !t.missing);
      return { title: p.name, line: songs(here.length), tracks: here, source: `playlist:${p.id}`, list: playlistListKey(p.id) };
    }
    case "mix": {
      const m = mixes.find((x) => x.id === subject.id);
      return m ? { title: m.title, line: songs(m.tracks.length), tracks: m.tracks, source: `mix:${m.id}`, pin: `mix:${m.id}` } : null;
    }
    case "artist": {
      const own = artistTracks(tracks, subject.name);
      return own.length ? { title: subject.name, line: songs(own.length), tracks: byPlays(own, data.counts), source: `artist:${subject.name.toLowerCase()}`, pin: `artist:${subject.name}` } : null;
    }
    case "liked": {
      const liked = likedSongIds(data.favorites, byId).map((id) => byId.get(id)).filter((t): t is Track => !!t);
      return { title: T("Liked Songs"), line: songs(liked.length), tracks: liked, source: "liked", list: LIKED_LIST };
    }
    case "downloads": {
      const kept = Object.keys(useDownloads.getState().kept).map((id) => byId.get(id)).filter((t): t is Track => !!t);
      return { title: T("Downloads"), line: songs(kept.length), tracks: kept, source: null };
    }
  }
}

/** Its name in the played times, and back (stores/played.ts): "album:…", "artist:…" (lower case), "playlist:…", "mix:…", "liked". */
export function subjectOfKey(key: string): Subject | null {
  const at = key.indexOf(":");
  const rest = key.slice(at + 1);
  if (key === "liked" || key === "downloads") return { kind: key };
  if (at < 0) return null;
  switch (key.slice(0, at)) {
    case "album":
      return { kind: "album", key: rest };
    case "playlist":
      return { kind: "playlist", id: rest };
    case "mix":
      return { kind: "mix", id: rest };
    case "artist": {
      const name = useLibrary.getState().artists.find((a) => a.name.toLowerCase() === rest.toLowerCase())?.name;
      return name ? { kind: "artist", name } : null;
    }
    default:
      return null;
  }
}

export function keyOfSubject(subject: Subject): string {
  switch (subject.kind) {
    case "album":
      return `album:${subject.key}`;
    case "artist":
      return `artist:${subject.name.toLowerCase()}`;
    case "liked":
    case "downloads":
      return subject.kind;
    default:
      return `${subject.kind}:${subject.id}`;
  }
}

/** The pictures of the first four albums in a list, for the square a playlist or a mix without its own picture shows. */
function square(tracks: readonly Track[]): string[] {
  const covers = coversOf(tracks);
  return covers.length === 4 ? covers : covers.slice(0, 1);
}

/** The picture of a thing, for places that draw it themselves: one address, or four for a square; none: Liked Songs' own heart. */
export function picturesOf(subject: Subject, tracks: readonly Track[]): string[] {
  switch (subject.kind) {
    case "album": {
      const thumb = useLibrary.getState().albums.find((a) => a.key === subject.key)?.thumb;
      return thumb ? [thumb] : [];
    }
    case "artist": {
      const id = useLibrary.getState().data.artistIds[subject.name.toLowerCase()];
      const session = useSession.getState().session;
      const photo = id && session ? artistPhotoUrl(session, id) : null;
      return photo ? [photo] : square(tracks).slice(0, 1);
    }
    case "liked": {
      const own = useAlbumEdits.getState().covers[LIKED_KEY];
      return own ? [own] : [];
    }
    case "playlist": {
      const own = usePlaylists.getState().playlists.find((p) => p.id === subject.id)?.cover;
      return own ? [own] : square(tracks);
    }
    default:
      return square(tracks);
  }
}

/** The albums that joined last. */
export const addedLast = (count: number): LibAlbum[] => [...useLibrary.getState().albums].sort((a, b) => b.addedAt - a.addedAt).slice(0, count);

/**
 * Home's quick tiles, as on Spotify: what was played from last (an album, a playlist, Liked Songs, an artist,
 * a mix), not the albums of single songs; topped up with mixes and the albums that joined last.
 */
export function quickSubjects(count: number): Subject[] {
  const { at, homeSince } = usePlayed.getState();
  const out: Subject[] = [];
  const there = new Set<string>();
  const add = (subject: Subject | null): void => {
    if (!subject || out.length >= count) return;
    const key = keyOfSubject(subject);
    if (there.has(key) || !factsOf(subject)?.tracks.length) return;
    there.add(key);
    out.push(subject);
  };
  for (const key of playedSince(at, homeSince ?? Number.MAX_SAFE_INTEGER)) add(subjectOfKey(key));
  for (const mix of useLibrary.getState().mixes) add({ kind: "mix", id: mix.id });
  if (out.length < count) for (const album of addedLast(count)) add({ kind: "album", key: album.key });
  return out;
}
