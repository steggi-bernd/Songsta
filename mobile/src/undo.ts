/**
 * Whatever goes from a list with one tap can come back: the note about it carries "Undo" for a few
 * seconds. Each function here does the thing, says so, and knows how to take it back: playlists, their
 * songs, the queue, muted songs, groups.
 */
import { plural, T, withGroupBack, withoutGroup, type Group, type Track } from "./shared";
import { useLibrary } from "./stores/library";
import { usePlayer } from "./stores/player";
import { usePlaylists } from "./stores/playlists";
import { showDialog, toast } from "./stores/popups";

/** Long enough to read the note, see what's missing and reach for it. */
export const UNDO_MS = 7000;

export function toastUndo(text: string, undo: () => void): void {
  toast(text, true, { label: T("Undo"), run: undo }, UNDO_MS);
}

/** Songs out of a playlist, by the ids it knows them by. */
export function takeOutOfPlaylist(id: string, entryIds: string[]): void {
  const store = usePlaylists.getState();
  const before = store.playlists.find((p) => p.id === id);
  if (!before || !entryIds.length) return;
  store.removeTracks(id, entryIds);
  toastUndo(entryIds.length === 1 ? T("Removed from playlist") : T("{songs} removed from the playlist", { songs: plural(entryIds.length, T("song"), T("songs")) }), () => usePlaylists.getState().bringTracksBack(id, before.tracks));
}

/** A playlist deleted: asked first, since it goes from every device; the note after it still brings it back. */
export function deletePlaylist(id: string): void {
  const playlist = usePlaylists.getState().playlists.find((p) => p.id === id);
  if (!playlist) return;
  showDialog(T("Delete “{name}”?", { name: playlist.name }), T("It goes from all your devices."), [
    { text: T("Cancel"), style: "cancel" },
    {
      text: T("Delete"),
      style: "destructive",
      onPress: () => {
        const { playlists, remove } = usePlaylists.getState();
        const at = playlists.findIndex((p) => p.id === id);
        if (at < 0) return;
        // As it stands now: another device may have changed it while the question was up.
        const gone = playlists[at];
        remove(id);
        toastUndo(T("“{name}” is deleted", { name: gone.name }), () => usePlaylists.getState().bringPlaylistBack(gone, at));
      },
    },
  ]);
}

export function clearQueue(): void {
  toastUndo(T("Queue cleared"), usePlayer.getState().clearUpcoming());
}

export function clearAskedFor(): void {
  toastUndo(T("Queue cleared"), usePlayer.getState().clearLine());
}

export function takeOutOfQueue(at: number): void {
  const track = usePlayer.getState().queue[at];
  if (!track) return;
  toastUndo(T("“{title}” is out of the queue", { title: track.title }), usePlayer.getState().removeAt(at));
}

/** Muted, or back from that. */
export function toggleMuted(track: Track): void {
  const nowMuted = useLibrary.getState().toggleMuted(track);
  if (!nowMuted) {
    toast(T("“{title}” plays again", { title: track.title }));
    return;
  }
  toastUndo(T("Muted: “{title}” is skipped from now on", { title: track.title }), () => {
    if (useLibrary.getState().muted.has(track.id)) useLibrary.getState().toggleMuted(track);
  });
}

/** A group dissolved, wherever it's kept: `now` reads the groups, `save` writes them. */
export function dissolveGroup(group: Group, now: () => Group[], save: (groups: Group[]) => void): void {
  const at = now().findIndex((g) => g.id === group.id);
  if (at < 0) return;
  save(withoutGroup(now(), group.id));
  toastUndo(T("What was in “{name}” stands on its own again", { name: group.name }), () => save(withGroupBack(now(), group, at)));
}
