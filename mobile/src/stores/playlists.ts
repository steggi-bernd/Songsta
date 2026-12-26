/**
 * The playlists on this phone: the same ones as on the desktop, in the form
 * the sync service carries them (lib/playlistSync.ts). A song in a playlist is
 * only a description; which song of this library it means is worked out when
 * it is shown, and one the server doesn't have stays in the list, greyed out,
 * so the playlist stays whole on the desktop.
 */
import { create } from "zustand";
import {
  bringBack,
  otherFileId,
  recordDeletionChanges,
  sameIdFits,
  songFinder,
  toPlaylistDoc,
  toWireTrack,
  type DeletionChange,
  type PlaylistDoc,
  type Track,
  type WirePlaylist,
  type WireTrack,
} from "../shared";
import { readJson, removeJson, writeJson } from "../storage";
import { useLibrary } from "./library";
import { T } from "../shared";

const FILE = "playlists.json";

/**
 * A song of a playlist as shown here: this library's song, which plays under
 * its own id. `entryId` is the id the playlist knows it by; `missing` when this
 * library doesn't have it.
 */
export type PlaylistTrack = Track & { entryId?: string; missing?: boolean };

interface PlaylistsState extends PlaylistDoc {
  /** what the "Add to playlist" sheet is open for: one song, or several picked in a list or a whole album (`name`) */
  picking: { tracks: Track[]; name?: string } | null;
  setPicking(tracks: Track[] | null, name?: string): void;
  restore(): Promise<void>;
  /** A new playlist, with its songs and picture when it has them, in one change (one write, however long). */
  create(name: string, tracks?: Track[], cover?: string): string;
  rename(id: string, name: string): void;
  /** The picture chosen for it, here and on the computer; null goes back to its songs' covers. */
  setCover(id: string, cover: string | null): void;
  /** On top of Your Library, here and on the computer. */
  togglePin(id: string): void;
  remove(id: string): void;
  /** "Undo" for a playlist deleted: itself again, where it stood, on all devices. */
  bringPlaylistBack(playlist: WirePlaylist, at: number): void;
  addTrack(id: string, track: Track): void;
  /** Several at the end, each once, in one change; answers how many are new in it. */
  addTracks(id: string, tracks: Track[]): number;
  removeTrack(id: string, trackId: string): void;
  /** Several, by the ids the playlist knows them by (entryId). */
  removeTracks(id: string, trackIds: string[]): void;
  /** "Undo" for songs taken out: back to where they stood in `before` (src/lib/bringBack.ts). */
  bringTracksBack(id: string, before: WireTrack[]): void;
  /** One entry to another place, before or after the one there: the order is the same on all devices. */
  moveTrack(id: string, trackId: string, to: string, after: boolean): void;
  /** What the sync worked out; not a change of its own. */
  applyDoc(doc: PlaylistDoc): void;
  clear(): void;
}

const EMPTY = toPlaylistDoc(null);

let restored: Promise<void> | null = null;

const uid = (): string => `pl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

export const usePlaylists = create<PlaylistsState>((set, get) => {
  /** A change made here: membership and its version go together, as in the desktop's store. */
  const change = (next: Partial<PlaylistDoc>, changes: DeletionChange[]): void => {
    set({ ...next, deletionSync: recordDeletionChanges(get(), next, changes) });
    save();
  };
  const save = (): void => {
    const { playlists, folders, deletionSync } = get();
    writeJson(FILE, { playlists, folders, deletionSync });
  };
  const edit = (id: string, fn: (p: WirePlaylist) => WirePlaylist): WirePlaylist[] => get().playlists.map((p) => (p.id === id ? fn(p) : p));

  return {
    ...EMPTY,
    picking: null,
    setPicking: (tracks, name) => set({ picking: tracks?.length ? { tracks, name } : null }),

    restore() {
      restored ??= readJson<PlaylistDoc>(FILE).then((saved) => {
        if (saved) set(toPlaylistDoc(saved));
      });
      return restored;
    },

    create(name, tracks = [], cover) {
      const id = uid();
      // Each song once, all of them in this one change (Codex's review, 2026-11-30: a copy of 500 songs wrote the file 501 times).
      const seen = new Set<string>();
      const wires = tracks.map(toWireTrack).filter((t) => !seen.has(t.id) && !!seen.add(t.id));
      change({ playlists: [{ id, name: name.trim() || T("New Playlist"), tracks: wires, createdAt: Date.now(), ...(cover ? { cover } : {}) }, ...get().playlists] }, [
        { kind: "add", group: "playlists", id },
        ...wires.map((t): DeletionChange => ({ kind: "add", group: "tracks", id: t.id, parent: id })),
      ]);
      return id;
    },

    rename(id, name) {
      change({ playlists: edit(id, (p) => ({ ...p, name: name.trim() || p.name })) }, [{ kind: "edit", group: "playlists", id }]);
    },

    setCover(id, cover) {
      change(
        {
          playlists: edit(id, (p) => {
            const { cover: _old, ...rest } = p;
            return cover ? { ...rest, cover } : rest;
          }),
        },
        // The cover's own change, not the list's: a rename elsewhere stays (lib/deletion-sync.ts "cover").
        [{ kind: "edit", group: "cover", id }]
      );
    },

    togglePin(id) {
      change({ playlists: edit(id, (p) => ({ ...p, pinned: !p.pinned })) }, [{ kind: "edit", group: "pin", id }]);
    },

    remove(id) {
      const gone = get().playlists.find((p) => p.id === id);
      change({ playlists: get().playlists.filter((p) => p.id !== id) }, [
        { kind: "delete", group: "playlists", id },
        // Its songs too, in case the same id ever comes back.
        ...(gone?.tracks ?? []).map((t): DeletionChange => ({ kind: "delete", group: "tracks", id: t.id, parent: id })),
      ]);
    },

    bringPlaylistBack(playlist, at) {
      const { playlists, folders } = get();
      if (playlists.some((p) => p.id === playlist.id)) return;
      // Its folder may have gone meanwhile.
      const filed = !!playlist.folderId && folders.some((f) => f.id === playlist.folderId);
      const next = [...playlists];
      next.splice(Math.max(0, Math.min(at, next.length)), 0, filed || !playlist.folderId ? playlist : { ...playlist, folderId: undefined });
      // Newer than its deletion, all of it: the other devices take it back as well (lib/deletion-sync.ts).
      change({ playlists: next }, [
        { kind: "add", group: "playlists", id: playlist.id },
        { kind: "edit", group: "order", id: playlist.id },
        ...(playlist.cover ? [{ kind: "edit", group: "cover", id: playlist.id } as DeletionChange] : []),
        ...(playlist.pinned ? [{ kind: "edit", group: "pin", id: playlist.id } as DeletionChange] : []),
        ...(filed ? [{ kind: "edit", group: "folder", id: playlist.id } as DeletionChange] : []),
        ...playlist.tracks.map((t): DeletionChange => ({ kind: "add", group: "tracks", id: t.id, parent: playlist.id })),
      ]);
    },

    addTrack(id, track) {
      get().addTracks(id, [track]);
    },

    addTracks(id, tracks) {
      const target = get().playlists.find((p) => p.id === id);
      if (!target) return 0;
      const byId = new Map(target.tracks.map((t) => [t.id, t]));
      // In it already, maybe under another device's id for it.
      const inIt = new Set(target.tracks.map((t) => findSong(t)?.id));
      const fresh: WireTrack[] = [];
      for (const track of tracks) {
        if (inIt.has(track.id)) continue;
        let wire = toWireTrack(track);
        const holder = byId.get(wire.id);
        if (holder) {
          if (sameIdFits(track, holder)) continue;
          // Its id held by another device's song (the same path there): in under an id of its own (Codex, 2026-11-30).
          wire = { ...wire, id: otherFileId(wire) };
          if (byId.has(wire.id)) continue;
        }
        byId.set(wire.id, wire);
        fresh.push(wire);
      }
      if (!fresh.length) return 0;
      change({ playlists: edit(id, (p) => ({ ...p, tracks: [...p.tracks, ...fresh] })) }, fresh.map((t): DeletionChange => ({ kind: "add", group: "tracks", id: t.id, parent: id })));
      return fresh.length;
    },

    removeTrack(id, trackId) {
      get().removeTracks(id, [trackId]);
    },

    removeTracks(id, trackIds) {
      const ids = new Set(trackIds);
      change({ playlists: edit(id, (p) => ({ ...p, tracks: p.tracks.filter((t) => !ids.has(t.id)) })) }, [...ids].map((trackId): DeletionChange => ({ kind: "delete", group: "tracks", id: trackId, parent: id })));
    },

    bringTracksBack(id, before) {
      const target = get().playlists.find((p) => p.id === id);
      if (!target) return;
      const had = new Set(target.tracks.map((t) => t.id));
      const next = bringBack(target.tracks, before, (t) => t.id);
      if (next.length === target.tracks.length) return;
      change({ playlists: edit(id, (p) => ({ ...p, tracks: next })) }, [
        // Their places, too: added alone they'd stand at the end on the other devices.
        { kind: "edit", group: "order", id },
        ...next.filter((t) => !had.has(t.id)).map((t): DeletionChange => ({ kind: "add", group: "tracks", id: t.id, parent: id })),
      ]);
    },

    moveTrack(id, trackId, to, after) {
      const target = get().playlists.find((p) => p.id === id);
      const moved = target?.tracks.find((t) => t.id === trackId);
      if (!target || !moved || trackId === to) return;
      const rest = target.tracks.filter((t) => t.id !== trackId);
      const at = rest.findIndex((t) => t.id === to);
      if (at < 0) return;
      rest.splice(after ? at + 1 : at, 0, moved);
      if (rest.every((t, i) => t.id === target.tracks[i].id)) return;
      // A new order is its own change, not the list's: a rename elsewhere stays (lib/deletion-sync.ts "order").
      change({ playlists: edit(id, (p) => ({ ...p, tracks: rest })) }, [{ kind: "edit", group: "order", id }]);
    },

    applyDoc(doc) {
      set(doc);
      save();
    },

    clear() {
      removeJson(FILE);
      restored = null;
      set({ ...EMPTY, picking: null });
    },
  };
});

let finder: { tracks: Track[]; find: (wire: WireTrack) => Track | undefined } | null = null;

/** The song of this library a description from another device means. */
export function findSong(wire: WireTrack): Track | undefined {
  const tracks = useLibrary.getState().data.tracks;
  if (finder?.tracks !== tracks) finder = { tracks, find: songFinder(tracks) };
  return finder.find(wire);
}

export function playlistTracks(p: WirePlaylist): PlaylistTrack[] {
  return p.tracks.map((wire): PlaylistTrack => {
    const song = findSong(wire);
    return song ? { ...song, entryId: wire.id } : { thumb: "", ...wire, entryId: wire.id, missing: true };
  });
}

/** This song's entry in a playlist, under whichever id the playlist knows it. */
export const entryOf = (p: WirePlaylist, track: Track): WireTrack | undefined =>
  // By the id only where it's the same song: another device's file can have this one's id (its path).
  p.tracks.find((t) => (t.id === track.id && sameIdFits(track, t)) || findSong(t)?.id === track.id);
