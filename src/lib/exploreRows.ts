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
import { fileFormat, fileFormatRank, fileFormatText, isHiRes, type FileFormat } from "./playbackFormat";
import { compareReleases, type ReleaseKind } from "./releases";
import { countText, unitCount, type CountNoun } from "./counts";
import { T } from "./i18n";
import { dateText, numberText } from "./formats";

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
  /**
   * What a row stands under on the tiles' timeline in this order, for orders that run by neither name nor
   * year: its kind, or the stretch its count, length or date falls in ("2–4 songs", "March 2026"). The
   * stretches follow the order, so each heading comes once.
   */
  section?: (row: T) => string;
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
const KIND_NAME: Record<ReleaseKind, string> = { album: "Album", ep: "EP", single: "Single", compilation: "Compilation" };

/* ------------------------------------------------------------------ the timeline's headings (the user, 2026-12-18) */

const number = (n: number): string => numberText(n);
/** A count's text with its number put as a stretch: "4 songs" → "2–4 songs", in each language's own form. */
const asStretch = (text: string, n: number, shown: string): string => text.replace(number(n), shown);

/** Where `n` falls among stretches that start at `starts` (ascending, the first 0): its start and the next. */
function stretchOf(n: number, starts: readonly number[]): [number, number | undefined] {
  let i = 0;
  while (i + 1 < starts.length && n >= starts[i + 1]) i++;
  return [starts[i], starts[i + 1]];
}

/** "1 song", "2–4 songs", "500+ songs" */
function countStretch(n: number, starts: readonly number[], noun: CountNoun): string {
  const [from, next] = stretchOf(n, starts);
  if (next === undefined) return asStretch(countText(from, noun), from, `${number(from)}+`);
  const to = next - 1;
  return from === to ? countText(from, noun) : asStretch(countText(to, noun), to, `${number(from)}–${number(to)}`);
}

const ALBUM_SONGS = [0, 1, 2, 5, 8, 11, 14, 17, 21, 31];
const MANY_SONGS = [0, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
const FEW = [0, 1, 2, 3, 5, 10, 20, 50, 100, 200];
const PLAYS = [0, 1, 2, 5, 10, 25, 50, 100, 250, 500, 1000];
/** minutes */
const LENGTHS = [0, 10, 20, 30, 40, 50, 60, 90, 120, 180, 300, 600];

const songStretch = (starts: readonly number[]) => (n: number): string => countStretch(n, starts, "song");
const playStretch = (n: number): string => (n > 0 ? countStretch(n, PLAYS, "play") : T("Never played"));

/** "Under 10 minutes", "30–40 minutes", "1–1.5 hours", "Over 10 hours" */
export function lengthStretch(seconds: number): string {
  const [from, next] = stretchOf(seconds / 60, LENGTHS);
  if (next === undefined) return T("Over {length}", { length: unitCount(from / 60, "hour") });
  if (from === 0) return T("Under {length}", { length: unitCount(next, "minute") });
  if (next <= 60) return asStretch(unitCount(next, "minute"), next, `${number(from)}–${number(next)}`);
  return asStretch(unitCount(next / 60, "hour"), next / 60, `${number(from / 60)}–${number(next / 60)}`);
}

/** kbps */
const BITRATES = [0, 128, 192, 256, 320];

/** What an album's files are in, as good as the worst of them: that's what one might want to replace. */
export interface AlbumFormat {
  /** ascending from the worst; -1 when no file says what it is */
  rank: number;
  /** "FLAC 24/96", "MP3 245", and "MP3 320 + FLAC" where better ones are among them */
  text: string;
  /** the stretch it falls in: "192–255 kbps", "CD quality", "Hi-Res" */
  section: string;
}

const albumFormats = new WeakMap<LibAlbum, AlbumFormat>();

/** An album's lossy songs count with their bitrates' mean: one encoded with a variable rate is a single thing. */
function readAlbumFormat(tracks: Track[]): AlbumFormat {
  const files = tracks.map(fileFormat).filter((f): f is FileFormat => !!f);
  if (!files.length) return { rank: -1, text: "—", section: T("Format unknown") };
  const lossy = files.filter((f) => !f.lossless);
  const best = files.reduce((a, b) => (fileFormatRank(b) > fileFormatRank(a) ? b : a));
  if (lossy.length) {
    const rates = lossy.map((f) => f.kbps ?? 0).filter((n) => n > 0);
    const kbps = rates.length ? Math.round(rates.reduce((n, r) => n + r, 0) / rates.length) : undefined;
    const names = [...new Set(lossy.map((f) => f.name))];
    const text = [fileFormatText({ name: names.join("/"), lossless: false, kbps }), ...(best.lossless ? [best.name] : [])].join(" + ");
    if (!kbps) return { rank: 0, text, section: T("Lossy") };
    const [from, next] = stretchOf(kbps, BITRATES);
    const section = from === 0 ? T("Under {length}", { length: `${next} kbps` }) : next ? `${from}–${next - 1} kbps` : `${from} kbps`;
    return { rank: kbps, text, section };
  }
  const worst = files.reduce((a, b) => (fileFormatRank(b) < fileFormatRank(a) ? b : a));
  const hiRes = isHiRes(true, worst.bits, worst.rate) || worst.name === "DSD";
  return { rank: fileFormatRank(worst), text: fileFormatText(worst), section: hiRes ? T("Hi-Res") : T("CD quality") };
}

export function albumFormat(album: LibAlbum): AlbumFormat {
  let format = albumFormats.get(album);
  if (!format) albumFormats.set(album, (format = readAlbumFormat(album.tracks)));
  return format;
}

/** The month something came in: "March 2026". */
export const monthStretch = (ms: number): string =>
  ms > 0 ? dateText(ms, { month: "long", year: "numeric" }) : T("No date");

/** A release kind as a heading: "Album", "EP", "Single", "Compilation". */
export const kindName = (kind: ReleaseKind): string => (kind === "ep" ? "EP" : T(KIND_NAME[kind]));

export const albumRowsOf = (albums: LibAlbum[], counts: PlayCounts): AlbumRow[] =>
  albums.map((album) => ({ album, plays: playsOf(album.tracks, counts) }));

export function artistRowsOf(artists: LibArtist[], tracks: Track[], counts: PlayCounts): ArtistRow[] {
  type Stats = { plays: number; addedAt: number };
  let stats: Map<string, Stats> | null = null;
  /** One pass over the songs: each credited artist's plays and newest song. Only once somebody asks: a list by name doesn't. */
  const statsOf = (artist: LibArtist): Stats | undefined => {
    if (!stats) {
      stats = new Map();
      for (const t of tracks) {
        for (const credit of splitCredits(t.artist)) {
          const name = credit.toLowerCase();
          const cur = stats.get(name);
          const plays = counts[t.id]?.plays ?? 0;
          if (!cur) stats.set(name, { plays, addedAt: Math.max(0, t.addedAt ?? 0) });
          else {
            cur.plays += plays;
            cur.addedAt = Math.max(cur.addedAt, t.addedAt ?? 0);
          }
        }
      }
    }
    return stats.get(artist.name.toLowerCase());
  };
  return artists.map((artist) => ({
    artist,
    get plays() {
      return statsOf(artist)?.plays ?? 0;
    },
    get addedAt() {
      return statsOf(artist)?.addedAt ?? 0;
    },
  }));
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
  { key: "type", label: T("Type"), compare: (a, b) => KIND_ORDER.indexOf(a.album.kind) - KIND_ORDER.indexOf(b.album.kind), section: (r) => kindName(r.album.kind) },
  // From the worst on, so the albums one might want in a better quality come first (the user's wish, 2026-12-25).
  {
    key: "format",
    label: T("Format"),
    compare: (a, b) => albumFormat(a.album).rank - albumFormat(b.album).rank,
    missing: (r) => albumFormat(r.album).rank < 0,
    section: (r) => albumFormat(r.album).section,
  },
  { key: "songs", label: T("Songs"), numeric: true, compare: (a, b) => a.album.tracks.length - b.album.tracks.length, section: (r) => songStretch(ALBUM_SONGS)(r.album.tracks.length) },
  { key: "length", label: T("Length"), numeric: true, compare: (a, b) => a.album.duration - b.album.duration, section: (r) => lengthStretch(r.album.duration) },
  { key: "added", label: T("Added"), numeric: true, compare: (a, b) => a.album.addedAt - b.album.addedAt, missing: (r) => !r.album.addedAt, section: (r) => monthStretch(r.album.addedAt) },
  { key: "plays", label: T("Plays"), numeric: true, compare: (a, b) => a.plays - b.plays, section: (r) => playStretch(r.plays) },
];
export const artistOrders: ExploreOrder<ArtistRow>[] = [
  byText("name", T("Name"), (r) => r.artist.name),
  { key: "albums", label: T("Albums"), numeric: true, compare: (a, b) => a.artist.albumCount - b.artist.albumCount, section: (r) => countStretch(r.artist.albumCount, FEW, "album") },
  { key: "songs", label: T("Songs"), numeric: true, compare: (a, b) => a.artist.trackCount - b.artist.trackCount, section: (r) => songStretch(MANY_SONGS)(r.artist.trackCount) },
  { key: "plays", label: T("Plays"), numeric: true, compare: (a, b) => a.plays - b.plays, section: (r) => playStretch(r.plays) },
  { key: "added", label: T("Added"), numeric: true, compare: (a, b) => a.addedAt - b.addedAt, missing: (r) => !r.addedAt, section: (r) => monthStretch(r.addedAt) },
];
export const genreOrders: ExploreOrder<GenreRow>[] = [
  byText("name", T("Name"), (r) => r.genre.name),
  { key: "artists", label: T("Artists"), numeric: true, compare: (a, b) => a.genre.artistCount - b.genre.artistCount, section: (r) => countStretch(r.genre.artistCount, FEW, "artist") },
  { key: "albums", label: T("Albums"), numeric: true, compare: (a, b) => a.genre.albumCount - b.genre.albumCount, section: (r) => countStretch(r.genre.albumCount, FEW, "album") },
  { key: "songs", label: T("Songs"), numeric: true, compare: (a, b) => a.genre.tracks.length - b.genre.tracks.length, section: (r) => songStretch(MANY_SONGS)(r.genre.tracks.length) },
  { key: "plays", label: T("Plays"), numeric: true, compare: (a, b) => a.plays - b.plays, section: (r) => playStretch(r.plays) },
];
export const playlistOrders: ExploreOrder<PlaylistRow>[] = [
  byText("name", T("Name"), (r) => r.list.name),
  { key: "songs", label: T("Songs"), numeric: true, compare: (a, b) => a.list.tracks.length - b.list.tracks.length, section: (r) => songStretch(MANY_SONGS)(r.list.tracks.length) },
  { key: "length", label: T("Length"), numeric: true, compare: (a, b) => a.duration - b.duration, section: (r) => lengthStretch(r.duration) },
  { key: "created", label: T("Created"), numeric: true, compare: (a, b) => a.list.createdAt - b.list.createdAt, missing: (r) => !r.list.createdAt, section: (r) => monthStretch(r.list.createdAt) },
  { key: "plays", label: T("Plays"), numeric: true, compare: (a, b) => a.plays - b.plays, section: (r) => playStretch(r.plays) },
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
  if (y && m && d) return dateText(new Date(y, m - 1, d), { day: "numeric", month: "short", year: "numeric" });
  if (y && m) return dateText(new Date(y, m - 1, 1), { month: "short", year: "numeric" });
  return year ? String(year) : "—";
}
export const addedLabel = (ms: number): string =>
  ms > 0 ? dateText(ms, { day: "numeric", month: "short", year: "numeric" }) : "—";
