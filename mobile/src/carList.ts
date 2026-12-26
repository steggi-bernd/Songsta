/**
 * What a car shows of the library (Android Auto; native side: CarLibrary.kt): four pages, as short as a look from
 * the road allows. A tile on Home plays at a tap; on the other pages a tap opens the list, "Shuffle" on top. A
 * row's id says what a tap on it means, and comes back with it (asks.ts).
 */
import { withoutServer } from "./addresses";
import { whatWasAskedFor, type Nameable } from "./askedFor";
import { insideNow } from "./inside";
import { albumListKey, artistAlbums, azLetter, matchesQuery, playlistListKey, plural, splitCredits, T, type LibAlbum, type LibArtist, type Track } from "./shared";
import { useConnection } from "./stores/connection";
import { useDownloads } from "./stores/downloads";
import { useLibrary } from "./stores/library";
import { canPlayNow } from "./stores/player";
import { usePlaylists } from "./stores/playlists";
import { here } from "./stores/session";
import { useSettings } from "./stores/settings";
import { addedLast, factsOf, keyOfSubject, picturesOf, quickSubjects, subjectOfKey, type Subject } from "./subjects";

export interface CarRow {
  id: string;
  title: string;
  line?: string;
  /** one address, four for a square; drawn on the native side: "heart", "letter:M" */
  pictures?: string[];
  /** a drawn sign instead of a picture */
  icon?: "home" | "playlists" | "albums" | "artists" | "shuffle" | "downloads";
  /** a tap plays it; without either it only says something */
  plays?: boolean;
  /** drawn as a tile all the same */
  tile?: boolean;
  /** a tap shows what's in it */
  opens?: boolean;
  /** the heading it stands under */
  group?: string;
  kind: "folder" | "album" | "artist" | "playlist" | "song";
}

/** A page with more names than this is by letter first. */
const BY_LETTER_FROM = 40;
const SONGS_SHOWN = 200;
const TOP_SONGS = 10;
const SONGS_FOUND = 30;
const ON_HOME = 8;
const NEW_ALBUMS = 10;
/** Wide enough for a car's tile, and light on the road's connection. */
const PICTURE_WIDTH = 320;

export const rowId = (...parts: string[]): string => parts.map(encodeURIComponent).join("/");
export const partsOf = (id: string): string[] => id.split("/").map((part) => decodeURIComponent(part));

/** Where a picture is now: kept with a download, or on the server, small. */
export function pictureNow(url: string, width = PICTURE_WIDTH): string {
  if (!url || /^(?:data|file|content):/.test(url)) return url;
  return useDownloads.getState().covers[withoutServer(url)] ?? here(url).replace(/([?&]maxWidth=)\d+/, `$1${width}`);
}

const songsLine = (n: number): string => plural(n, T("song"), T("songs"));

function rowOf(subject: Subject, how: "play" | "in", group?: string): CarRow | null {
  const facts = factsOf(subject);
  if (!facts || !facts.tracks.some(canPlayNow())) return null;
  const pictures = picturesOf(subject, facts.tracks).map((p) => pictureNow(p));
  return {
    id: rowId(how, keyOfSubject(subject)),
    title: facts.title,
    line: facts.line,
    ...(subject.kind === "downloads" ? { icon: "downloads" as const } : { pictures: pictures.length || subject.kind !== "liked" ? pictures : ["heart"] }),
    ...(how === "play" ? { plays: true, tile: true } : { opens: true }),
    ...(group ? { group } : {}),
    kind: subject.kind === "album" || subject.kind === "artist" ? subject.kind : "playlist",
  };
}
const rowsOf = (subjects: Subject[], how: "play" | "in", group?: string): CarRow[] => subjects.flatMap((s) => rowOf(s, how, group) ?? []);

const albumRow = (a: LibAlbum, group?: string): CarRow => ({
  id: rowId("in", `album:${a.key}`),
  title: a.title,
  line: a.artist,
  pictures: a.thumb ? [pictureNow(a.thumb)] : [],
  opens: true,
  ...(group ? { group } : {}),
  kind: "album",
});
const artistRow = (a: LibArtist, group?: string): CarRow => ({
  id: rowId("in", `artist:${a.name.toLowerCase()}`),
  title: a.name,
  line: songsLine(a.trackCount),
  pictures: picturesOf({ kind: "artist", name: a.name }, [{ thumb: a.thumb } as Track]).map((p) => pictureNow(p)),
  opens: true,
  ...(group ? { group } : {}),
  kind: "artist",
});
const songRow = (t: Track, listKey: string, group?: string, picture = true): CarRow => ({
  id: rowId("song", listKey, t.id),
  title: t.title,
  line: t.artist,
  ...(picture && t.thumb ? { pictures: [pictureNow(t.thumb)] } : {}),
  plays: true,
  ...(group ? { group } : {}),
  kind: "song",
});

const says = (title: string): CarRow[] => [{ id: "says", title, kind: "folder" }];

function pages(): CarRow[] {
  return [
    { id: "home", title: T("Home"), icon: "home", opens: true, kind: "folder" },
    { id: "playlists", title: T("Playlists"), icon: "playlists", opens: true, kind: "folder" },
    { id: "albums", title: T("Albums"), icon: "albums", opens: true, kind: "folder" },
    { id: "artists", title: T("Artists"), icon: "artists", opens: true, kind: "folder" },
  ];
}

function home(): CarRow[] {
  const quick = quickSubjects(ON_HOME);
  const there = new Set(quick.map(keyOfSubject));
  const mixes = useLibrary.getState().mixes.map((m): Subject => ({ kind: "mix", id: m.id })).filter((s) => !there.has(keyOfSubject(s)));
  const added = addedLast(NEW_ALBUMS).map((a): Subject => ({ kind: "album", key: a.key })).filter((s) => !there.has(keyOfSubject(s)));
  const rows = [...rowsOf(quick, "play", T("Recently played")), ...rowsOf(mixes, "play", T("Made for you")), ...rowsOf(added, "play", T("Recently added"))];
  if (!rows.length) return [];
  return [{ id: "everything", title: T("Shuffle everything"), icon: "shuffle", plays: true, kind: "folder" }, ...rows];
}

function playlists(): CarRow[] {
  const { playlists: own } = usePlaylists.getState();
  const groups = useSettings.getState().libraryGroups.filter((g) => g.items.length);
  const filed = new Set(groups.flatMap((g) => g.items));
  const loose = own.filter((p) => !filed.has(playlistListKey(p.id)));
  const inGroups = groups.flatMap((g): CarRow[] => {
    const members = inGroup(g.id);
    return members.length ? [{ id: rowId("group", g.id), title: g.name, line: String(members.length), pictures: members.flatMap((m) => m.pictures?.slice(0, 1) ?? []).slice(0, 4), opens: true, kind: "folder" }] : [];
  });
  return [
    ...rowsOf([{ kind: "liked" }, { kind: "downloads" }], "in"),
    ...rowsOf([...loose.filter((p) => p.pinned), ...loose.filter((p) => !p.pinned)].map((p): Subject => ({ kind: "playlist", id: p.id })), "in"),
    ...inGroups,
    ...rowsOf(useLibrary.getState().mixes.map((m): Subject => ({ kind: "mix", id: m.id })), "in", T("Made for you")),
  ];
}

/** Albums and playlists put together on the computer or the phone. */
function inGroup(id: string): CarRow[] {
  const group = useSettings.getState().libraryGroups.find((g) => g.id === id);
  if (!group) return [];
  const { albums } = useLibrary.getState();
  const byKey = new Map<string, Subject>([
    ...albums.map((a): [string, Subject] => [albumListKey(a.key), { kind: "album", key: a.key }]),
    ...usePlaylists.getState().playlists.map((p): [string, Subject] => [playlistListKey(p.id), { kind: "playlist", id: p.id }]),
  ]);
  return rowsOf(group.items.flatMap((key) => byKey.get(key) ?? []), "in");
}

/** Names as they stand in a list from A to Z, or first the letters when there are many. */
function byLetter<A>(page: string, all: A[], nameOf: (a: A) => string, line: (n: number) => string, row: (a: A) => CarRow, letter?: string): CarRow[] {
  const sorted = [...all].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  if (letter) return sorted.filter((a) => azLetter(nameOf(a)) === letter).map(row);
  if (sorted.length <= BY_LETTER_FROM) return sorted.map(row);
  const counts = new Map<string, number>();
  for (const a of sorted) counts.set(azLetter(nameOf(a)), (counts.get(azLetter(nameOf(a))) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([at, n]) => ({ id: rowId(page, at), title: at, line: line(n), pictures: [`letter:${at}`], opens: true, group: "A–Z", kind: "folder" as const }));
}

function albumsPage(letter?: string): CarRow[] {
  const can = canPlayNow();
  const all = useLibrary.getState().albums.filter((a) => a.tracks.some(can));
  const rows = byLetter("albums", all, (a) => a.title, (n) => plural(n, T("album"), T("albums")), (a) => albumRow(a), letter);
  return letter || all.length <= BY_LETTER_FROM ? rows : [...addedLast(NEW_ALBUMS).filter((a) => a.tracks.some(can)).map((a) => albumRow(a, T("Recently added"))), ...rows];
}

function artistsPage(letter?: string): CarRow[] {
  const { artists, tracks, data } = useLibrary.getState();
  const can = canPlayNow();
  const plays = new Map<string, number>();
  const playable = new Set<string>();
  for (const t of tracks) {
    const plain = can(t);
    const n = data.counts[t.id]?.plays ?? 0;
    if (!plain && !n) continue;
    for (const name of splitCredits(t.artist)) {
      const key = name.toLowerCase();
      if (plain) playable.add(key);
      if (n) plays.set(key, (plays.get(key) ?? 0) + n);
    }
  }
  const all = artists.filter((a) => playable.has(a.name.toLowerCase()));
  const rows = byLetter("artists", all, (a) => a.name, (n) => plural(n, T("artist"), T("artists")), (a) => artistRow(a), letter);
  if (letter || all.length <= BY_LETTER_FROM) return rows;
  const top = all.filter((a) => plays.has(a.name.toLowerCase())).sort((a, b) => plays.get(b.name.toLowerCase())! - plays.get(a.name.toLowerCase())!).slice(0, ON_HOME);
  return [...top.map((a) => artistRow(a, T("Your top artists"))), ...rows];
}

/** A list opened: shuffled at a tap, or from the song that's tapped. */
function inside(key: string): CarRow[] {
  const subject = subjectOfKey(key);
  const facts = subject && factsOf(subject);
  if (!subject || !facts) return [];
  const can = canPlayNow();
  const songs = facts.tracks.filter(can);
  if (!songs.length) return [];
  const shuffle: CarRow = { id: rowId("shuffle", key), title: T("Shuffle"), line: facts.title, icon: "shuffle", plays: true, kind: "folder" };
  if (subject.kind === "artist") {
    const { own, appearsOn } = artistAlbums(useLibrary.getState().albums, subject.name);
    const albums = [...own, ...appearsOn].filter((a) => a.tracks.some(can));
    return [shuffle, ...songs.slice(0, TOP_SONGS).map((t) => songRow(t, key, T("Popular"))), ...albums.map((a) => albumRow(a, T("Albums")))];
  }
  // An album's songs all have its picture.
  return [shuffle, ...songs.slice(0, SONGS_SHOWN).map((t) => songRow(t, key, undefined, subject.kind !== "album"))];
}

/** What stands behind a row, or (root) the pages; without a way to the server only what's on the phone. */
export function carRows(parent: string): CarRow[] {
  const [what, rest] = partsOf(parent);
  if (!useLibrary.getState().tracks.length && what !== "root") return says(insideNow() ? T("No music on the server yet.") : T("Set up Songsta on your phone first"));
  const rows = ((): CarRow[] => {
    switch (what) {
      case "root":
        return pages();
      case "home":
        return home();
      case "playlists":
        return playlists();
      case "albums":
        return albumsPage(rest);
      case "artists":
        return artistsPage(rest);
      case "group":
        return inGroup(rest);
      case "in":
        return inside(rest);
      default:
        return [];
    }
  })();
  if (rows.length) return rows;
  return says(useConnection.getState().reach === "offline" ? T("Your server is out of reach, and this isn't downloaded") : T("Nothing here yet"));
}

/** One row by itself: a car asks for those it kept from last time. */
export function carRow(id: string): CarRow | null {
  const [what, key, songId] = partsOf(id);
  if (what === "song") {
    const song = useLibrary.getState().byId.get(songId);
    return song ? songRow(song, key) : null;
  }
  const subject = what === "in" || what === "play" ? subjectOfKey(key) : null;
  if (subject) return rowOf(subject, what === "in" ? "in" : "play");
  return [...pages(), ...home().slice(0, 1)].find((row) => row.id === id) ?? null;
}

/** The songs the last search found: tapped, one plays with the rest of them behind it, as from the app's own. */
let found: Track[] = [];
export const foundInCar = (): Track[] => found;

/** What a typed or spoken search finds, as the app's own does. */
export function carFinds(query: string): CarRow[] {
  const q = query.trim();
  if (!q) return [];
  const { artists, albums, tracks, mixes } = useLibrary.getState();
  const can = canPlayNow();
  found = tracks.filter((t) => matchesQuery(t, q) && can(t)).slice(0, SONGS_FOUND);
  const has = (name: string): boolean => matchesQuery({ title: name, artist: "" } as Track, q);
  const lists: Subject[] = [
    ...usePlaylists.getState().playlists.filter((p) => has(p.name)).map((p): Subject => ({ kind: "playlist", id: p.id })),
    ...mixes.filter((m) => has(m.title)).map((m): Subject => ({ kind: "mix", id: m.id })),
  ];
  return [
    ...artists.filter((a) => has(a.name)).slice(0, 4).map((a) => artistRow(a, T("Artists"))),
    ...rowsOf(lists.slice(0, 4), "in", T("Playlists")),
    ...albums.filter((a) => has(`${a.title} ${a.artist}`) && a.tracks.some(can)).slice(0, 6).map((a) => albumRow(a, T("Albums"))),
    ...found.map((t) => songRow(t, "", T("Songs"))),
  ];
}

/** The one thing a spoken wish means: a list, or a song. */
export function carMeans(query: string): { list: Subject } | { song: Track } | null {
  const { artists, albums, tracks, mixes, data } = useLibrary.getState();
  const can = canPlayNow();
  const names: Nameable<{ list: Subject } | { song: Track }>[] = [
    { kind: "liked", name: T("Liked Songs"), it: { list: { kind: "liked" } } },
    ...usePlaylists.getState().playlists.map((p) => ({ kind: "playlist" as const, name: p.name, it: { list: { kind: "playlist", id: p.id } as Subject } })),
    ...mixes.map((m) => ({ kind: "mix" as const, name: m.title, it: { list: { kind: "mix", id: m.id } as Subject } })),
    ...artists.map((a) => ({ kind: "artist" as const, name: a.name, it: { list: { kind: "artist", name: a.name } as Subject } })),
    ...albums.filter((a) => a.tracks.some(can)).map((a) => ({ kind: "album" as const, name: a.title, by: a.artist, it: { list: { kind: "album", key: a.key } as Subject } })),
    ...tracks.filter(can).map((t) => ({ kind: "song" as const, name: t.title, by: t.artist, plays: data.counts[t.id]?.plays ?? 0, it: { song: t } })),
  ];
  return whatWasAskedFor(query, names)?.it ?? null;
}
