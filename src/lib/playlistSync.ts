/**
 * The playlists as they travel between one person's devices: the document the
 * sync service stores, and how two copies of it become one. Pure, one copy for
 * the desktop and the phone.
 *
 * What gets deleted or added follows the membership versions of
 * deletion-sync.ts. The order is kept: a
 * playlist is a list somebody arranged, so it stays as on the side that last
 * edited it, and what only the other side has follows behind.
 */
import {
  canonical,
  compactDeletionSync,
  deletionKey,
  joinDeletionSync,
  membershipSurvives,
  mergeDeletionRecords,
  readDeletionSync,
  type DeletionSync,
} from "./deletion-sync";
import { sameSong, songIdentity } from "./duplicates";
import type { Track } from "../types";

/** A song as it is on any device: no covers or paths, those belong to one machine. */
export type WireTrack = Pick<Track, "id" | "title" | "artist" | "duration"> &
  Partial<Pick<Track, "album" | "albumId" | "albumArtist" | "source" | "year" | "trackNo" | "discNo" | "genre" | "albumTag">> & {
    /** in a queue or a list from a phone linked to a computer: where the phone hands out a song only it has */
    src?: string;
  };

export interface WirePlaylist {
  id: string;
  name: string;
  tracks: WireTrack[];
  createdAt: number;
  pinned?: boolean;
  folderId?: string;
  artistId?: string;
  artistThumb?: string;
  /** the picture chosen for it, as a small data: image, so it goes where the playlist goes */
  cover?: string;
}

export interface WireFolder {
  id: string;
  name: string;
  createdAt: number;
}

export interface PlaylistDoc {
  playlists: WirePlaylist[];
  folders: WireFolder[];
  deletionSync: DeletionSync;
}

const TRACK_FIELDS = ["album", "albumId", "albumArtist", "source", "year", "trackNo", "discNo", "genre"] as const;

/** A name given to an album stays on the computer it was given on: songs travel with what their tags say. */
export function toWireTrack(t: WireTrack): WireTrack {
  const wire: WireTrack = { id: t.id, title: t.title, artist: t.artist, duration: t.duration };
  for (const field of TRACK_FIELDS) if (t[field] !== undefined) (wire as any)[field] = t[field];
  if (t.albumTag !== undefined) wire.album = t.albumTag;
  return wire;
}

/** Roughly 200 KB of JPEG once written out; anything larger isn't one of ours. */
const MAX_COVER_CHARS = 400_000;

/** A playlist's picture from another device or a backup, if it is one. */
export const safeCover = (cover: unknown): string | undefined =>
  typeof cover === "string" && cover.length <= MAX_COVER_CHARS && /^data:image\/(jpeg|png|webp);base64,/.test(cover) ? cover : undefined;

const object = (value: unknown): Record<string, any> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, any>) : {};
const records = (value: unknown): Record<string, any>[] =>
  (Array.isArray(value) ? value : []).filter((item) => typeof object(item).id === "string" && object(item).id);

/** Only what concerns playlists travels: the desktop's versions cover its likes and history too. */
const SYNCED_GROUPS = new Set(["playlists", "tracks", "folders", "order", "cover", "pin", "folder"]);
function onlySynced(times: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(times).filter(([key]) => SYNCED_GROUPS.has(JSON.parse(key)[0])));
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");
/** A song from a document: one without its title or artist keeps its place, a library may know it by its id. */
const wireSong = (t: Record<string, any>): WireTrack =>
  toWireTrack((typeof t.title === "string" && typeof t.artist === "string" ? t : { ...t, title: text(t.title), artist: text(t.artist) }) as WireTrack);
/** With a name and a time, whatever the document says. */
const named = <E extends object>(entry: E & { name?: unknown; createdAt?: unknown }): E & { name: string; createdAt: number } => ({
  ...entry,
  name: text(entry.name),
  createdAt: typeof entry.createdAt === "number" ? entry.createdAt : 0,
});

/** A device's state, or an untrusted document, as a clean document. */
export function toPlaylistDoc(state: unknown): PlaylistDoc {
  const s = object(state);
  const meta = readDeletionSync(s.deletionSync);
  return {
    playlists: records(s.playlists).map((p) => {
      const { tracks, cover, ...rest } = p;
      const picture = safeCover(cover);
      return { ...named(rest), ...(picture ? { cover: picture } : {}), tracks: records(tracks).map(wireSong) } as WirePlaylist;
    }),
    folders: records(s.folders).map(named) as unknown as WireFolder[],
    deletionSync: { ...meta, adds: onlySynced(meta.adds), deletes: onlySynced(meta.deletes), edits: onlySynced(meta.edits), clears: {} },
  };
}

export const sameLikes = (a: WireTrack[], b: WireTrack[]): boolean => a.length === b.length && a.every((t, i) => t.id === b[i].id);

/**
 * The favorites in the arranged order. What the order doesn't know yet, liked
 * somewhere a moment ago, stands on top like any new like. A second copy of a
 * song the order knows (two items on the server, one song on the computer) is
 * no new like: `songOf` lets it stand with its song.
 */
export function likedInOrder(
  favorites: string[],
  order: WireTrack[],
  find: (wire: WireTrack) => Track | { id: string } | undefined,
  songOf?: (id: string) => Track | undefined
): string[] {
  const rank = new Map<string, number>();
  const ranked: { song: Track; at: number }[] = [];
  order.forEach((wire, i) => {
    const song = find(wire);
    if (song === undefined || rank.has(song.id)) return;
    rank.set(song.id, i);
    if ("title" in song) ranked.push({ song, at: i });
  });
  if (songOf) {
    for (const id of favorites) {
      if (rank.has(id)) continue;
      const own = songOf(id);
      const twin = own && ranked.find((r) => songIdentity(r.song) === songIdentity(own) && sameSong(r.song, own));
      if (twin) rank.set(id, twin.at + 0.5);
    }
  }
  const fresh = favorites.filter((id) => !rank.has(id));
  const known = favorites.filter((id) => rank.has(id)).sort((a, b) => (rank.get(a) as number) - (rank.get(b) as number));
  return [...fresh, ...known];
}

/**
 * A following device's own likes in the order all devices share (a phone; Codex's review, 2026-11-30: a
 * like of the phone's own file never reached the others). Each of its liked songs the order lacks comes
 * in right before the next older of its likes the order has, at the end when there's none. A song it put
 * there before, or a file only it has, that it no longer likes goes out; one it doesn't know stays, so it
 * never takes out what another device liked. `liked`: its likes, newest first; `mine`: what it put there
 * before. Gives the order and what it has put there, or null when nothing changes.
 *
 * `here`: this device's song with an id. A local file's id comes from its path, and another device's
 * different song can have the same one: that entry is the other device's and stays, and this device's own
 * song goes in beside it under an id of its own (otherFileId) instead of a second entry with that id
 * (Codex's second review, 2026-11-30: the computer's favourite went, or two titles had one id).
 */
export function withOwnLikes(
  order: readonly WireTrack[],
  liked: readonly Track[],
  mine: ReadonlySet<string>,
  ownFile: (id: string) => boolean,
  known: (id: string) => boolean,
  here?: (id: string) => Track | undefined
): { order: WireTrack[]; mine: Set<string> } | null {
  const likedIds = new Set(liked.map((t) => t.id));
  const putThere = new Set(mine);
  let changed = false;
  /** This device's own id for an entry: its id, its song's id under an id of its own, or null for another device's song. */
  const ownIdOf = (w: WireTrack): string | null => {
    if (!here) return w.id;
    const song = here(w.id);
    if (song) return sameIdFits(song, w) ? w.id : null;
    const apart = /^(local:[0-9a-f]+)-[0-9a-f]{8}$/.exec(w.id);
    const base = apart ? here(apart[1]) : undefined;
    return base && otherFileId(toWireTrack(base)) === w.id ? apart![1] : w.id;
  };
  const out: WireTrack[] = order.filter((t) => {
    const own = ownIdOf(t);
    if (own === null || likedIds.has(own)) return true;
    if ((own === t.id && !known(t.id)) || !(putThere.has(t.id) || ownFile(own))) return true;
    putThere.delete(t.id);
    changed = true;
    return false;
  });
  // Which of its likes the order has already, maybe as another copy of the song.
  const find = songFinder(out.map((w) => ({ thumb: "", ...w }) as Track));
  const present = new Map<string, string>();
  for (const t of liked) {
    const hit = find(toWireTrack(t));
    if (hit) present.set(t.id, hit.id);
  }
  liked.forEach((t, i) => {
    if (present.has(t.id)) return;
    const next = liked.slice(i + 1).find((x) => present.has(x.id));
    const at = next ? out.findIndex((w) => w.id === present.get(next.id)) : -1;
    let wire = toWireTrack(t);
    // Its id held by another device's song (the same path there): in under an id of its own, never twice one id.
    const holder = out.find((w) => w.id === wire.id);
    if (holder && !sameIdFits(t, holder)) wire = { ...wire, id: otherFileId(wire) };
    out.splice(at < 0 ? out.length : at, 0, wire);
    present.set(t.id, wire.id);
    putThere.add(wire.id);
    changed = true;
  });
  return changed ? { order: out, mine: putThere } : null;
}

/** A list of song ids with every song once: of two copies the first stays. */
export function oneCopyEach(ids: string[], songOf: (id: string) => Track | undefined): string[] {
  const seen = new Map<string, Track[]>();
  return ids.filter((id) => {
    const song = songOf(id);
    if (!song) return true;
    const key = songIdentity(song);
    const others = seen.get(key) ?? [];
    if (others.some((other) => sameSong(other, song))) return false;
    seen.set(key, [...others, song]);
    return true;
  });
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const byId = <T extends { id: string }>(list: T[]): T[] => [...list].sort((a, b) => compare(a.id, b.id));

/** The same content, whatever order the device keeps its playlists in. The clock alone isn't a change. */
export function sameDoc(a: PlaylistDoc, b: PlaylistDoc): boolean {
  const form = (doc: PlaylistDoc): string =>
    canonical({ playlists: byId(doc.playlists), folders: byId(doc.folders), deletionSync: { ...doc.deletionSync, clock: 0 } });
  return form(a) === form(b);
}

/** What survives, in the first list's order, then what only the second has. */
function inOrder<T extends { id: string }>(first: T[], second: T[], survivors: T[]): T[] {
  const alive = new Map(survivors.map((item) => [item.id, item]));
  const out: T[] = [];
  for (const item of [...first, ...second]) {
    const survivor = alive.get(item.id);
    if (survivor) {
      out.push(survivor);
      alive.delete(item.id);
    }
  }
  return out;
}

/**
 * Two different songs under one local id in a playlist: a local file's id comes from its path, and the same
 * path on two computers (or two phones) can hold two songs. Of the songs under such an id, the one described
 * first keeps it and every other goes under an id of its own (otherFileId), on both sides and with the time it
 * was put in, so neither is lost and every device makes the same of it (Codex's second review, 2026-11-30:
 * two songs added apart, and only the later one stayed).
 */
function apartById(local: PlaylistDoc, remote: PlaylistDoc): [PlaylistDoc, PlaylistDoc] {
  const look = (w: WireTrack): string => `${songIdentity({ thumb: "", ...w } as Track)}|${Math.round(w.duration || 0)}|${w.title}`;
  const fits = (a: WireTrack, b: WireTrack): boolean => sameIdFits({ thumb: "", ...a } as Track, b);
  /** per playlist, per local id held by more than one song: those songs, the one that keeps the id first */
  const shared = new Map<string, Map<string, WireTrack[]>>();
  for (const id of new Set([...local.playlists, ...remote.playlists].map((p) => p.id))) {
    const byId = new Map<string, WireTrack[]>();
    for (const doc of [local, remote]) {
      for (const w of doc.playlists.find((p) => p.id === id)?.tracks ?? []) {
        if (!w.id.startsWith("local:") || !w.title) continue;
        const songs = byId.get(w.id) ?? [];
        // One description per song, the same one on every device (the first by look), whatever came first.
        const same = songs.findIndex((s) => fits(s, w));
        if (same < 0) songs.push(w);
        else if (compare(look(w), look(songs[same])) < 0) songs[same] = w;
        byId.set(w.id, songs);
      }
    }
    for (const [trackId, songs] of byId) {
      if (songs.length < 2) continue;
      songs.sort((a, b) => compare(look(a), look(b)));
      if (!shared.has(id)) shared.set(id, new Map());
      shared.get(id)!.set(trackId, songs);
    }
  }
  if (!shared.size) return [local, remote];
  const apart = (doc: PlaylistDoc): PlaylistDoc => {
    const meta = readDeletionSync(doc.deletionSync);
    const adds = { ...meta.adds };
    const playlists = doc.playlists.map((p) => {
      const held = shared.get(p.id);
      if (!held) return p;
      return {
        ...p,
        tracks: p.tracks.map((w) => {
          const songs = held.get(w.id);
          const at = songs ? songs.findIndex((s) => fits(s, w)) : -1;
          if (!songs || at <= 0) return w;
          const id = otherFileId(songs[at]);
          // Put in when the id was, on this side: an entry without a time of its own could be lost to an old deletion.
          const was = adds[deletionKey("tracks", w.id, p.id)];
          const key = deletionKey("tracks", id, p.id);
          if (was !== undefined) adds[key] = Math.max(adds[key] ?? 0, was);
          return { ...w, id };
        }),
      };
    });
    return { ...doc, playlists, deletionSync: { ...meta, adds } };
  };
  return [apart(local), apart(remote)];
}

export function mergePlaylistDocs(localDoc: PlaylistDoc, remoteDoc: PlaylistDoc): PlaylistDoc {
  const [local, remote] = apartById(localDoc, remoteDoc);
  const am = readDeletionSync(local.deletionSync);
  const bm = readDeletionSync(remote.deletionSync);
  const joined = joinDeletionSync(am, bm);
  const idOf = (item: { id: string }): string => item.id;

  const folders = inOrder(
    local.folders,
    remote.folders,
    mergeDeletionRecords<WireFolder>(local.folders, remote.folders, am, bm, joined, "folders", idOf)
  );

  // Track lists are merged on their own: unioned children must not decide which name wins the next merge.
  const metadata = (list: WirePlaylist[]) => list.map(({ tracks: _tracks, ...rest }) => rest);
  const survivors = mergeDeletionRecords<Omit<WirePlaylist, "tracks">>(
    metadata(local.playlists),
    metadata(remote.playlists),
    am,
    bm,
    joined,
    "playlists",
    idOf
  ).map((p): WirePlaylist => {
    const mine = local.playlists.find((item) => item.id === p.id)?.tracks ?? [];
    const theirs = remote.playlists.find((item) => item.id === p.id)?.tracks ?? [];
    const alive = (list: WireTrack[], meta: DeletionSync): WireTrack[] => (membershipSurvives(meta, joined, "playlists", p.id) ? list : []);
    const a = alive(mine, am);
    const b = alive(theirs, bm);
    // Whoever put its songs in order last decides the order; on a tie the shared copy does, so devices agree.
    // The order has its own time apart from the name (Codex's review, 2026-11-30: a new order on one device
    // brought back the old name over a rename on another). Lists from before that go by the list's time.
    const orderKey = deletionKey("order", p.id);
    const ordered = am.edits[orderKey] !== undefined || bm.edits[orderKey] !== undefined;
    const key = ordered ? orderKey : deletionKey("playlists", p.id);
    const [first, second] = (am.edits[key] ?? 0) > (bm.edits[key] ?? 0) ? [a, b] : [b, a];
    const next: WirePlaylist = {
      ...p,
      tracks: inOrder(first, second, mergeDeletionRecords<WireTrack>(a, b, am, bm, joined, "tracks", idOf, p.id)),
    };
    // The cover, the pin and the folder have times of their own, apart from the name: whoever changed one last
    // decides it, on a tie the shared copy (Codex's second review, 2026-11-30: a new cover on one device
    // brought back the old name over a rename on another). Lists from before that go by the list's time.
    const here = local.playlists.find((item) => item.id === p.id);
    const there = remote.playlists.find((item) => item.id === p.id);
    for (const [group, field] of [["cover", "cover"], ["pin", "pinned"], ["folder", "folderId"]] as const) {
      const fieldKey = deletionKey(group, p.id);
      if (am.edits[fieldKey] === undefined && bm.edits[fieldKey] === undefined) continue;
      const from = (am.edits[fieldKey] ?? 0) > (bm.edits[fieldKey] ?? 0) ? (here ?? there) : (there ?? here);
      if (!from) continue;
      if (from[field] === undefined) delete next[field];
      else (next as unknown as Record<string, unknown>)[field] = from[field];
    }
    // Deleted folders unfile their playlists, never delete them.
    if (next.folderId && !folders.some((f) => f.id === next.folderId)) delete next.folderId;
    return next;
  });

  // The device's own order of its playlists stays; a new one from elsewhere goes on top, as a new one does.
  const known = new Set(local.playlists.map((p) => p.id));
  const fresh = remote.playlists.map((p) => p.id).filter((id) => !known.has(id));
  const rank = new Map([...fresh, ...local.playlists.map((p) => p.id)].map((id, i) => [id, i]));
  const playlists = [...survivors].sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));

  return { playlists, folders, deletionSync: compactDeletionSync(joined, { playlists, folders }) };
}

/**
 * The desktop's versions hold more than playlists: the merged ones replace
 * theirs, its likes and history stay. Compacting is left to the library's
 * next change, which sees all of it.
 */
export function withSyncedDeletions(own: unknown, merged: DeletionSync): DeletionSync {
  const meta = readDeletionSync(own);
  const others = (times: Record<string, number>): Record<string, number> =>
    Object.fromEntries(Object.entries(times).filter(([key]) => !SYNCED_GROUPS.has(JSON.parse(key)[0])));
  return {
    ...meta,
    clock: Math.max(meta.clock, merged.clock),
    floor: Math.max(meta.floor, merged.floor),
    adds: { ...others(meta.adds), ...merged.adds },
    deletes: { ...others(meta.deletes), ...merged.deletes },
    edits: { ...others(meta.edits), ...merged.edits },
  };
}

/**
 * Finds a song from another device in this one's library: by id where both
 * read the same server, else the way the library merges copies of a song, so a
 * local file in a desktop playlist finds its Jellyfin copy on the phone.
 */
export function songFinder<T extends Track>(tracks: T[]): (wire: WireTrack) => T | undefined {
  const ids = new Map<string, T>();
  const identities = new Map<string, T[]>();
  for (const t of tracks) {
    ids.set(t.id, t);
    const key = songIdentity(t);
    const list = identities.get(key);
    if (list) list.push(t);
    else identities.set(key, [t]);
  }
  return (wire) => {
    const exact = ids.get(wire.id);
    if (exact && sameIdFits(exact, wire)) return exact;
    const asTrack = { thumb: "", ...wire } as Track;
    return identities.get(songIdentity(asTrack))?.find((t) => sameSong(t, asTrack));
  };
}

/**
 * Whether a song here with the same id is the song another device meant: always for a server's song; for a
 * local file, whose id comes from its path, only when title, artist and length fit as well. The same path on
 * two computers can hold two different songs (Codex's review, 2026-11-30: C:\Music\Track01.mp3 put the
 * computer's own song into a copied playlist). A song said by its id alone is taken by its id.
 */
/**
 * An id of its own for another device's local file that isn't here but shares its id (its path) with one of
 * this device's: copied into a list here, it never plays as this device's song. The same song gets the same id.
 */
export function otherFileId(wire: WireTrack): string {
  let h = 0x811c9dc5;
  for (const ch of `${wire.title}|${wire.artist}|${Math.round(wire.duration || 0)}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${wire.id}-${h.toString(16).padStart(8, "0")}`;
}

export function sameIdFits(t: Pick<Track, "title" | "artist" | "albumArtist" | "duration">, wire: WireTrack): boolean {
  if (!wire.id.startsWith("local:") || !wire.title) return true;
  const w = { thumb: "", ...wire } as Track;
  if (songIdentity(t) !== songIdentity(w)) return false;
  return !(t.duration > 0 && w.duration > 0 && Math.abs(t.duration - w.duration) > 3);
}
