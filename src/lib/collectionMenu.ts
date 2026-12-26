/**
 * What an album, a playlist, a mix, an artist or Liked Songs offers on a right-click, the same wherever
 * it stands: Home, the library panel, Explore, an artist's page, the search. What only one place knows
 * (its groups) comes in as `between`.
 */
import { Download, ListMusic, ListPlus, ListStart, Pencil, Pin, PinOff, Play, Shuffle, Sparkles, Trash2, User } from "lucide-react";
import { useAlbumEditorRequest } from "../components/AlbumEditor";
import { useSmartEditor } from "../components/SmartPlaylistEditor";
import { versionsOf } from "../stores/catalog";
import { trackAvailable } from "../stores/availability";
import { useLibrary, type Playlist } from "../stores/library";
import { useLibraryOrder } from "../stores/libraryOrder";
import { usePlayer } from "../stores/player";
import { useSettings } from "../stores/settings";
import { useSmartPlaylists } from "../stores/smartPlaylists";
import { useUI, type MenuItem } from "../stores/ui";
import type { Track } from "../types";
import type { LibAlbum } from "./catalogIndex";
import { countText } from "./counts";
import { SERVER_SONG } from "./downloads";
import type { PlaylistEntry } from "./exploreRows";
import { T } from "./i18n";
import { albumListKey, LIKED_LIST, playlistListKey } from "./keptLists";
import { toggleKeptList } from "./keptListsWatch";
import { artistRoute, splitCredits } from "./libraryCore";
import { groupOf } from "./libraryGroups";
import { playlistFolderItems, playlistHeaderItems } from "./trackActions";
import { deleteSmartPlaylist } from "./undo";

/** Opens the menu where it was asked for. */
export const menuAt = (items: () => MenuItem[]) => (e: { preventDefault(): void; stopPropagation(): void; clientX: number; clientY: number }): void => {
  e.preventDefault();
  e.stopPropagation();
  useUI.getState().openContextMenu(e.clientX, e.clientY, items());
};

/** Several songs into a playlist, each once, saying how many are new in it. */
export function addSongsTo(playlist: Playlist, tracks: Track[]): void {
  const added = useLibrary.getState().addAllToPlaylist(playlist.id, tracks);
  useUI.getState().toast(
    !added
      ? tracks.length === 1
        ? T("Already in this playlist")
        : T("All of them are in “{name}” already", { name: playlist.name })
      : added === 1
        ? T("Added to \"{name}\"", { name: playlist.name })
        : T("{songs} added to “{name}”", { songs: countText(added, "song"), name: playlist.name })
  );
}

/** Several songs into Liked Songs, saying how many are new there. */
export function likeSongs(tracks: Track[]): void {
  const added = useLibrary.getState().likeAll(tracks);
  useUI.getState().toast(!added ? T("They're all in Liked Songs already") : added === 1 ? T("Added to Liked Songs") : T("{songs} added to Liked Songs", { songs: countText(added, "song") }));
}

/** "Add to playlist", with all of them beside it and a new one first. `name`: what the songs are, for the new one's name. */
export function addToPlaylistItem(tracks: Track[], name?: string, done?: () => void): MenuItem {
  const { playlists } = useLibrary.getState();
  return {
    label: T("Add to playlist"),
    icon: ListMusic,
    disabled: !tracks.length,
    children: [
      {
        label: T("New playlist…"),
        icon: ListPlus,
        action: () => {
          const suggested = name ?? `Playlist ${useLibrary.getState().playlists.length + 1}`;
          useUI.getState().openDialog({
            title: T("New playlist"),
            body: countText(tracks.length, "song"),
            initialValue: suggested,
            placeholder: T("Playlist name"),
            confirmLabel: T("Create"),
            onConfirm: (value) => {
              const playlist = useLibrary.getState().createPlaylist(value.trim() || suggested);
              useLibrary.getState().addAllToPlaylist(playlist.id, tracks);
              done?.();
              useUI.getState().toast(T("Saved as “{name}”", { name: playlist.name }), "success", undefined, {
                label: T("Open"),
                run: () => useUI.getState().navigate({ name: "playlist", param: playlist.id }),
              });
            },
          });
        },
      },
      ...playlists.map((p, i): MenuItem => ({
        label: p.name,
        separatorBefore: i === 0,
        action: () => {
          addSongsTo(p, tracks);
          done?.();
        },
      })),
    ],
  };
}

/** Into the queue, saying what went there. */
export function queueSongs(tracks: Track[], title?: string): void {
  if (!tracks.length) return;
  usePlayer.getState().addToQueue(tracks);
  useUI.getState().toast(title ? T("Added “{title}” to the queue", { title }) : T("{songs} added to the queue", { songs: countText(tracks.length, "song") }));
}

/** Play, Shuffle, the queue, a playlist: what every collection of songs can do. Songs out of reach right now stay out of the queue. */
function songItems(tracks: Track[], title: string): MenuItem[] {
  const playable = tracks.filter((t) => trackAvailable(t));
  const none = playable.length === 0;
  return [
    { label: T("Play"), icon: Play, disabled: none, action: () => usePlayer.getState().playAll(playable) },
    {
      label: T("Shuffle"),
      icon: Shuffle,
      disabled: none,
      action: () => {
        usePlayer.setState({ shuffle: true });
        usePlayer.getState().playAll(playable, true);
      },
    },
    { label: T("Add to queue"), icon: ListStart, disabled: none, action: () => queueSongs(playable, title) },
    addToPlaylistItem(tracks, title),
  ];
}

/** A server's album or list kept on this computer, whole, or not any longer. */
function keepItem(key: string, tracks: Track[]): MenuItem[] {
  const keeping = useSettings.getState().keptLists.includes(key);
  const onServer = tracks.some((t) => {
    const copies = versionsOf(t);
    return copies.some((v) => SERVER_SONG.test(v.id)) && !copies.some((v) => v.localPath);
  });
  return keeping || onServer ? [{ label: keeping ? T("Stop keeping offline") : T("Download for offline"), icon: Download, action: () => toggleKeptList(key, tracks) }] : [];
}

const inLibraryGroup = (key: string): boolean => !!groupOf(useLibraryOrder.getState().groups, key);

export function albumMenuItems(album: LibAlbum, between: MenuItem[] = []): MenuItem[] {
  const { pins, togglePin } = useLibraryOrder.getState();
  const pinned = pins.includes(album.route);
  const key = albumListKey(album.key);
  return [
    ...songItems(album.tracks, album.title),
    ...keepItem(key, album.tracks),
    // In one of Your Library's groups, its place is the group's: no pin.
    ...(inLibraryGroup(key) ? [] : [{ label: pinned ? T("Unpin album") : T("Pin album"), icon: pinned ? PinOff : Pin, separatorBefore: true, action: () => togglePin(album.route) }]),
    {
      label: T("Edit album…"),
      icon: Pencil,
      action: () => {
        useAlbumEditorRequest.setState({ key: album.key });
        useUI.getState().navigate({ name: "album", param: album.route });
      },
    },
    ...between,
    // One entry per credited artist: "A, B" are two artists, two pages.
    ...splitCredits(album.artist).map((name, i, all): MenuItem => ({
      label: all.length === 1 ? T("Go to artist") : T("Go to {name}", { name }),
      icon: User,
      separatorBefore: i === 0,
      action: () => useUI.getState().navigate({ name: "artist", param: artistRoute(name) }),
    })),
  ];
}

export function playlistTileItems(playlist: Playlist, between: MenuItem[] = []): MenuItem[] {
  const grouped = inLibraryGroup(playlistListKey(playlist.id));
  return [
    ...songItems(playlist.tracks, playlist.name),
    ...(grouped
      ? []
      : [
          {
            label: playlist.pinned ? T("Unpin playlist") : T("Pin playlist"),
            // slashed pin = "currently pinned, click to undo" (Spotify's model)
            icon: playlist.pinned ? PinOff : Pin,
            separatorBefore: true,
            action: () => {
              // Unpinning takes it out of the pinned order too: pinned again, it comes last.
              const order = useLibraryOrder.getState();
              if (playlist.pinned && order.pinOrder.includes(playlist.id)) order.setPinOrder(order.pinOrder.filter((x) => x !== playlist.id));
              useLibrary.getState().togglePinPlaylist(playlist.id);
            },
          },
        ]),
    ...playlistHeaderItems(playlist),
    ...playlistFolderItems(playlist),
    ...between,
  ];
}

export function smartMenuItems(id: string, tracks?: Track[]): MenuItem[] {
  const sp = useSmartPlaylists.getState().playlists.find((p) => p.id === id);
  if (!sp) return [];
  const { pins, togglePin } = useLibraryOrder.getState();
  const pinned = pins.includes(sp.id);
  return [
    ...(tracks ? songItems(tracks, sp.name) : []),
    { label: pinned ? T("Unpin") : T("Pin to top"), icon: pinned ? PinOff : Pin, separatorBefore: !!tracks, action: () => togglePin(sp.id) },
    { label: T("Edit rules"), icon: Sparkles, action: () => useSmartEditor.getState().open(sp, false) },
    { label: T("Delete smart playlist"), icon: Trash2, danger: true, action: () => deleteSmartPlaylist(sp) },
  ];
}

/** Songs without a page of their own to edit: a mix, a genre, an artist's. */
export const songsMenuItems = (tracks: Track[], title: string, between: MenuItem[] = []): MenuItem[] => [...songItems(tracks, title), ...between];

export const likedMenuItems = (): MenuItem[] => {
  const { liked } = useLibrary.getState();
  return [...songItems(liked, T("Liked Songs")), ...keepItem(LIKED_LIST, liked)];
};

/** One of Explore's playlists: the liked songs, a smart one, or a playlist. */
export function playlistEntryItems(list: PlaylistEntry, between: MenuItem[] = []): MenuItem[] {
  if (list.kind === "liked") return [...likedMenuItems(), ...between];
  if (list.kind === "smart") return [...smartMenuItems(list.id, list.tracks), ...between];
  const playlist = useLibrary.getState().getPlaylist(list.id);
  return playlist ? playlistTileItems(playlist, between) : between;
}
