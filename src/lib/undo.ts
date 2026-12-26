/**
 * Whatever goes from a list with one click can come back: the note about it carries "Undo" for a few
 * seconds. Each function here does the thing, says so, and knows how to take it back: playlists, their
 * songs, likes, the queue, muted songs, groups, folders, smart playlists.
 */
import { useLibrary, type LibraryFolder } from "../stores/library";
import { songKey } from "../stores/catalog";
import { useLibraryOrder } from "../stores/libraryOrder";
import { isMuted, useMuted } from "../stores/muted";
import { usePlayer } from "../stores/player";
import { useSmartPlaylists, type SmartPlaylist } from "../stores/smartPlaylists";
import { useUI } from "../stores/ui";
import type { Track } from "../types";
import { countText } from "./counts";
import { bringBack } from "./bringBack";
import { T } from "./i18n";
import { withGroupBack, withoutGroup, type Group } from "./libraryGroups";
import { useListDatesStore, type ListKey } from "./listDates";

/** Long enough to read the note, see what's missing and reach for it. */
export const UNDO_MS = 8000;

export function toastUndo(message: string, undo: () => void): void {
  useUI.getState().toast(message, "info", UNDO_MS, { label: T("Undo"), run: undo });
}

/** When a list's songs joined it, for songs that leave and come back: their day is still that day (lib/listDates.ts). */
function datesOf(list: ListKey): () => void {
  const before = useListDatesStore.getState().dates[list];
  return () => {
    const now = useListDatesStore.getState().dates;
    if (!before || !now[list]) return;
    const own = { ...now[list] };
    for (const id of Object.keys(own)) if (before[id] !== undefined) own[id] = before[id];
    useListDatesStore.setState({ dates: { ...now, [list]: own } });
  };
}

/** Songs out of a playlist, by their ids there. */
export function takeOutOfPlaylist(id: string, trackIds: string[], message?: string): void {
  const before = useLibrary.getState().getPlaylist(id)?.tracks;
  if (!before || !trackIds.length) return;
  const dates = datesOf(id);
  useLibrary.getState().removeAllFromPlaylist(id, trackIds);
  toastUndo(message ?? (trackIds.length === 1 ? T("Removed from playlist") : T("{songs} removed from the playlist", { songs: countText(trackIds.length, "song") })), () => {
    const now = useLibrary.getState().getPlaylist(id)?.tracks;
    if (!now) return;
    useLibrary.getState().setPlaylistTracks(id, bringBack(now, before, (t) => songKey(t.id)));
    dates();
  });
}

/** A playlist gone, from every device; its page goes with it, and comes back with it. */
export function deletePlaylist(id: string): void {
  const { playlists } = useLibrary.getState();
  const at = playlists.findIndex((p) => p.id === id);
  if (at < 0) return;
  const gone = playlists[at];
  const dates = datesOf(id);
  const { view, navigate } = useUI.getState();
  const onItsPage = view.name === "playlist" && view.param === id;
  useLibrary.getState().deletePlaylist(id);
  if (onItsPage) navigate({ name: "playlists" });
  toastUndo(T("“{name}” is deleted", { name: gone.name }), () => {
    useLibrary.getState().bringPlaylistBack(gone, at);
    dates();
    if (onItsPage) useUI.getState().navigate({ name: "playlist", param: id });
  });
}

export function deleteSmartPlaylist(sp: SmartPlaylist): void {
  const at = useSmartPlaylists.getState().playlists.findIndex((p) => p.id === sp.id);
  if (at < 0) return;
  const { view, navigate } = useUI.getState();
  const onItsPage = view.name === "smart" && view.param === sp.id;
  useSmartPlaylists.getState().remove(sp.id);
  if (onItsPage) navigate({ name: "home" });
  toastUndo(T("“{name}” is deleted", { name: sp.name }), () => {
    const { playlists } = useSmartPlaylists.getState();
    if (playlists.some((p) => p.id === sp.id)) return;
    useSmartPlaylists.setState({ playlists: [...playlists.slice(0, at), sp, ...playlists.slice(at)] });
    if (onItsPage) useUI.getState().navigate({ name: "smart", param: sp.id });
  });
}

/** A folder gone, its playlists on their own again. */
export function deleteFolder(id: string): void {
  const { folders, playlists } = useLibrary.getState();
  const at = folders.findIndex((f) => f.id === id);
  if (at < 0) return;
  const gone: LibraryFolder = folders[at];
  const held = playlists.filter((p) => p.folderId === id).map((p) => p.id);
  useLibrary.getState().deleteFolder(id);
  toastUndo(T("“{name}” is deleted", { name: gone.name }), () => useLibrary.getState().bringFolderBack(gone, at, held));
}

/** Songs out of Liked Songs. */
export function unlikeSongs(tracks: Track[]): void {
  if (!tracks.length) return;
  const before = useLibrary.getState().liked;
  const dates = datesOf("liked");
  const gone = new Set(tracks.map((t) => songKey(t.id)));
  useLibrary.getState().unlikeAll(tracks.map((t) => t.id));
  toastUndo(tracks.length === 1 ? T("Removed from Liked Songs") : T("{songs} removed from Liked Songs", { songs: countText(tracks.length, "song") }), () => {
    useLibrary.getState().bringLikesBack(before.filter((t) => gone.has(songKey(t.id)) || useLibrary.getState().isLiked(t.id)));
    dates();
  });
}

/** Muted, or back from that. */
export function toggleMuted(track: Track): void {
  if (!useMuted.getState().toggle(track)) {
    useUI.getState().toast(T("“{title}” plays again", { title: track.title }));
    return;
  }
  toastUndo(T("“{title}” is skipped from now on", { title: track.title }), () => {
    if (isMuted(track.id)) useMuted.getState().toggle(track);
  });
}

export function clearQueue(): void {
  toastUndo(T("Queue cleared"), usePlayer.getState().clearUpcoming());
}

export function clearAskedFor(): void {
  toastUndo(T("Queue cleared"), usePlayer.getState().clearLine());
}

/** A group dissolved, wherever it's kept: `now` reads the groups, `save` writes them. */
export function dissolveGroup(group: Group, now: () => Group[], save: (groups: Group[]) => void): void {
  const at = now().findIndex((g) => g.id === group.id);
  if (at < 0) return;
  save(withoutGroup(now(), group.id));
  toastUndo(T("What was in “{name}” stands on its own again", { name: group.name }), () => save(withGroupBack(now(), group, at)));
}

/** Your Library's own groups. */
export function dissolveLibraryGroup(group: Group): void {
  dissolveGroup(group, () => useLibraryOrder.getState().groups, (groups) => useLibraryOrder.getState().setGroups(groups));
}
