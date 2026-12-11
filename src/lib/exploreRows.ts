/**
 * Explore's lists: albums, artists and genres with their plays, the
 * playlists (the user's wish of 2026-12-05) with theirs, and the orders each
 * can be put in. Pure, shared by the desktop's table and the phone's rows;
 * how an order looks as a column or a line is theirs.
 */
import type { Track } from "../types";
import type { LibAlbum, LibArtist, LibGenre, PlayCounts } from "./catalogBuild";
import { splitCredits } from "./libraryCore";
import type { Filing, Standing } from "./libraryGroups";
import { compareReleases, type ReleaseKind } from "./releases";
import { T } from "./i18n";

export type ExploreTab = "albums" | "artists" | "genres" | "playlists";
/** an order's key on that tab's list, and whether it runs from the most / Z */
export interface ExploreSort {
  by: string;
  desc: boolean;
}

export const DEFAULT_EXPLORE_SORTS: Record<ExploreTab, ExploreSort> = {
  albums: { by: "title", desc: false },
  artists: { by: "name", desc: false },
  genres: { by: "songs", desc: true },
  playlists: { by: "name", desc: false },
};

export interface ExploreOrder<T> {
  key: string;
  label: string;
  /** counts and dates start from the most / the newest; text from A */
  numeric?: boolean;
  /** ascending */
  compare: (a: T, b: T) => number;
  /** what an order that runs A–Z runs by: the letters beside the list are its first ones */
  textOf?: (row: T) => string;
  /** rows without a value stay at the end, whichever way the column runs */
  missing?: (row: T) => boolean;
}

export interface AlbumRow {
  album: LibAlbum;
  plays: number;
}
export interface ArtistRow {
  artist: LibArtist;
  plays: number;
  addedAt: number;
}
export interface GenreRow {
  genre: LibGenre;
  plays: number;
}

/** A playlist as Explore lists it: one of the user's, Liked Songs, or a smart one (its songs worked out from its rules). */
export interface PlaylistEntry {
  /** what a group knows it by: "playlist:…", "liked" or "smart:…" (lib/libraryGroups.ts) */
  key: string;
  id: string;
  kind: "playlist" | "liked" | "smart";
  name: string;
  tracks: Track[];
  /** when it was made; 0 when that isn't known (Liked Songs) */
  createdAt: number;
  /** the picture chosen for it, or an artist drop's photo */
  cover?: string;
}
export interface PlaylistRow {
  list: PlaylistEntry;
  plays: number;
  /** all its songs, seconds */
  duration: number;
}

const text = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).compare;
const playsOf = (list: Track[], counts: PlayCounts): number => list.reduce((n, t) => n + (counts[t.id]?.plays ?? 0), 0);
const KIND_ORDER: ReleaseKind[] = ["album", "ep", "single", "compilation"];

export const albumRowsOf = (albums: LibAlbum[], counts: PlayCounts): AlbumRow[] =>
  albums.map((album) => ({ album, plays: playsOf(album.tracks, counts) }));

export function artistRowsOf(artists: LibArtist[], tracks: Track[], counts: PlayCounts): ArtistRow[] {
  // One pass over the songs: each credited artist's plays and newest song.
  const stats = new Map<string, { plays: number; addedAt: number }>();
  for (const t of tracks) {
    for (const name of splitCredits(t.artist)) {
      const cur = stats.get(name.toLowerCase()) ?? { plays: 0, addedAt: 0 };
      cur.plays += counts[t.id]?.plays ?? 0;
      cur.addedAt = Math.max(cur.addedAt, t.addedAt ?? 0);
      stats.set(name.toLowerCase(), cur);
    }
  }
  return artists.map((artist) => ({ artist, plays: stats.get(artist.name.toLowerCase())?.plays ?? 0, addedAt: stats.get(artist.name.toLowerCase())?.addedAt ?? 0 }));
}

export const genreRowsOf = (genres: LibGenre[], counts: PlayCounts): GenreRow[] =>
  genres.map((genre) => ({ genre, plays: playsOf(genre.tracks, counts) }));

export const playlistRowsOf = (lists: PlaylistEntry[], counts: PlayCounts): PlaylistRow[] =>
  lists.map((list) => ({ list, plays: playsOf(list.tracks, counts), duration: list.tracks.reduce((n, t) => n + (t.duration || 0), 0) }));

/** An order that runs A–Z by a text of each row's. */
const byText = <T>(key: string, label: string, textOf: (row: T) => string): ExploreOrder<T> => ({ key, label, textOf, compare: (a, b) => text(textOf(a), textOf(b)) });

export const albumOrders: ExploreOrder<AlbumRow>[] = [
  byText("title", T("Title"), (r) => r.album.title),
  byText("artist", T("Artist"), (r) => r.album.artist),
  {
    key: "released",
    label: T("Released"),
    numeric: true,
    // Ascending is oldest first; the same order as the discography, turned round.
    compare: (a, b) => compareReleases(b.album, a.album),
    missing: (r) => !r.album.year,
  },
  { key: "type", label: T("Type"), compare: (a, b) => KIND_ORDER.indexOf(a.album.kind) - KIND_ORDER.indexOf(b.album.kind) },
  { key: "songs", label: T("Songs"), numeric: true, compare: (a, b) => a.album.tracks.length - b.album.tracks.length },
  { key: "length", label: T("Length"), numeric: true, compare: (a, b) => a.album.duration - b.album.duration },
  { key: "added", label: T("Added"), numeric: true, compare: (a, b) => a.album.addedAt - b.album.addedAt, missing: (r) => !r.album.addedAt },
  { key: "plays", label: T("Plays"), numeric: true, compare: (a, b) => a.plays - b.plays },
];
export const artistOrders: ExploreOrder<ArtistRow>[] = [
  byText("name", T("Name"), (r) => r.artist.name),
  { key: "albums", label: T("Albums"), numeric: true, compare: (a, b) => a.artist.albumCount - b.artist.albumCount },
  { key: "songs", label: T("Songs"), numeric: true, compare: (a, b) => a.artist.trackCount - b.artist.trackCount },
  { key: "plays", label: T("Plays"), numeric: true, compare: (a, b) => a.plays - b.plays },
  { key: "added", label: T("Added"), numeric: true, compare: (a, b) => a.addedAt - b.addedAt, missing: (r) => !r.addedAt },
];
export const genreOrders: ExploreOrder<GenreRow>[] = [
  byText("name", T("Name"), (r) => r.genre.name),
  { key: "artists", label: T("Artists"), numeric: true, compare: (a, b) => a.genre.artistCount - b.genre.artistCount },
  { key: "albums", label: T("Albums"), numeric: true, compare: (a, b) => a.genre.albumCount - b.genre.albumCount },
  { key: "songs", label: T("Songs"), numeric: true, compare: (a, b) => a.genre.tracks.length - b.genre.tracks.length },
  { key: "plays", label: T("Plays"), numeric: true, compare: (a, b) => a.plays - b.plays },
];
export const playlistOrders: ExploreOrder<PlaylistRow>[] = [
  byText("name", T("Name"), (r) => r.list.name),
  { key: "songs", label: T("Songs"), numeric: true, compare: (a, b) => a.list.tracks.length - b.list.tracks.length },
  { key: "length", label: T("Length"), numeric: true, compare: (a, b) => a.duration - b.duration },
  { key: "created", label: T("Created"), numeric: true, compare: (a, b) => a.list.createdAt - b.list.createdAt, missing: (r) => !r.list.createdAt },
  { key: "plays", label: T("Plays"), numeric: true, compare: (a, b) => a.plays - b.plays },
];

export function sortRows<T>(rows: T[], orders: ExploreOrder<T>[], sort: ExploreSort): T[] {
  const order = orders.find((o) => o.key === sort.by) ?? orders[0];
  const first = orders[0];
  return [...rows].sort((a, b) => {
    const ma = order.missing?.(a) ?? false;
    const mb = order.missing?.(b) ?? false;
    if (ma !== mb) return ma ? 1 : -1;
    const c = order.compare(a, b);
    return (sort.desc ? -c : c) || first.compare(a, b);
  });
}

/**
 * Where a list in this order has its groups (lib/libraryGroups.ts arrangeGroups): running A–Z, each under
 * its own name, as the user looks for it (2026-12-11: called T…, it stood at A once an album with A went
 * in). By date, kind or number, where its first one in that order stands; level with others, by name again.
 */
export function groupFiling<T>(orders: ExploreOrder<T>[], sort: ExploreSort): Filing<T> {
  const order = orders.find((o) => o.key === sort.by) ?? orders[0];
  const nameOf = orders[0].textOf ?? ((): string => "");
  const byName = (a: Standing<T>, b: Standing<T>, textOf: (row: T) => string): number => text(a.group?.name ?? textOf(a.entry), b.group?.name ?? textOf(b.entry));
  /** called the same: the group first */
  const groupFirst = (a: Standing<T>, b: Standing<T>): number => Number(!!b.group) - Number(!!a.group);
  return {
    compare: (a, b) => {
      const ma = order.missing?.(a.entry) ?? false;
      const mb = order.missing?.(b.entry) ?? false;
      if (ma !== mb) return ma ? 1 : -1;
      const c = order.textOf ? byName(a, b, order.textOf) : order.compare(a.entry, b.entry);
      if (c) return sort.desc ? -c : c;
      return (order.textOf && groupFirst(a, b)) || byName(a, b, nameOf) || groupFirst(a, b);
    },
  };
}

/** A new order starts from the most (counts, dates) or from A (text); the same one again turns round. */
export const nextSort = (sort: ExploreSort, order: { key: string; numeric?: boolean }): ExploreSort =>
  sort.by === order.key ? { by: order.key, desc: !sort.desc } : { by: order.key, desc: !!order.numeric };

/** A local calendar day — new Date("2019-05-03") would be UTC midnight, the day before west of Greenwich. */
export function dayLabel(date: string | undefined, year: number | undefined): string {
  const [y, m, d] = (date ?? "").split("-").map(Number);
  if (y && m && d) return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  if (y && m) return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: "short", year: "numeric" });
  return year ? String(year) : "—";
}
export const addedLabel = (ms: number): string =>
  ms > 0 ? new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—";
