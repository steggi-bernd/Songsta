/**
 * What an album, a playlist, a mix, an artist or Liked Songs offers when it's held, the same wherever it
 * stands: Home, Your Library, Explore, an artist's page, the search. What only one place knows (its
 * groups) comes in as `between`.
 */
import { CircleArrowDown, ListPlus, ListStart, Pencil, Pin, PinOff, Play, Shuffle, SquarePen, Trash2, User } from "lucide-react-native";
import { create } from "zustand";
import { groupOf, T } from "../shared";
import { useLibrary } from "../stores/library";
import { usePlayer } from "../stores/player";
import { usePlaylists } from "../stores/playlists";
import { toast } from "../stores/popups";
import { feel, useSettings } from "../stores/settings";
import { factsOf, type Subject } from "../subjects";
import { deletePlaylist } from "../undo";
import { AlbumMenu } from "./AlbumEditSheets";
import { NameDialog } from "./PlaylistSheets";
import { MenuSheet, type SheetRow } from "./Sheet";
import { listDownload, useSongMenu } from "./SongMenu";
import { glideList } from "./SwipeRow";
import { Cover, CoverGrid, LikedArt } from "./ui";

export type { Subject };

interface TileMenuState {
  subject: Subject | null;
  /** the playlist being given a new name, the album being edited: from this menu, or from a page's own */
  renaming: string | null;
  editing: string | null;
  /** the album's own menu is up; its sheets (name, artists, merging) stay after it */
  editMenu: boolean;
  open(subject: Subject): void;
}

export const useTileMenu = create<TileMenuState>((set) => ({
  subject: null,
  renaming: null,
  editing: null,
  editMenu: false,
  open: (subject) => {
    feel("press");
    set({ subject });
  },
}));

/** The menu's rows; `between` stand after the pin: a place's own, like its groups. */
export function tileRows(subject: Subject, between: SheetRow[] = []): SheetRow[] {
  const facts = factsOf(subject);
  if (!facts) return between;
  const { title, tracks, source, list, pin } = facts;
  const rows: SheetRow[] = [];
  if (tracks.length) {
    rows.push(
      { label: T("Play"), Icon: Play, run: () => usePlayer.getState().playAll(tracks, title, false, source) },
      { label: T("Shuffle"), Icon: Shuffle, run: () => usePlayer.getState().playAll(tracks, title, true, source) },
      { label: T("Add to queue"), Icon: ListStart, run: () => usePlayer.getState().addAllToQueue(tracks, title) },
      { label: T("Add to playlist"), Icon: ListPlus, run: () => usePlaylists.getState().setPicking(tracks, title) }
    );
    const download = list ? listDownload(tracks, list) : null;
    if (download) rows.push({ label: download.label, Icon: CircleArrowDown, run: download.run });
  }
  const pinRow = (pinned: boolean, toggle: () => void): SheetRow => ({
    label: pinned ? T("Unpin") : T("Pin to the top"),
    Icon: pinned ? PinOff : Pin,
    run: () => {
      glideList();
      toggle();
      toast(pinned ? T("Unpinned") : T("Pinned to the top"));
    },
  });
  // In one of Your Library's groups, its place is the group's: no pin.
  const grouped = !!list && !!groupOf(useSettings.getState().libraryGroups, list);
  if (subject.kind === "playlist" && !grouped) {
    const pinned = !!usePlaylists.getState().playlists.find((p) => p.id === subject.id)?.pinned;
    rows.push(pinRow(pinned, () => usePlaylists.getState().togglePin(subject.id)));
  } else if (pin && !grouped) rows.push(pinRow(useSettings.getState().pins.includes(pin), () => useSettings.getState().togglePin(pin)));
  rows.push(...between);
  if (subject.kind === "album") {
    const artist = useLibrary.getState().albums.find((a) => a.key === subject.key)?.artist;
    if (artist) rows.push({ label: T("Go to artist"), Icon: User, run: () => useSongMenu.getState().goTo?.("Artist", { name: artist }) });
    rows.push({ label: T("Edit album…"), Icon: SquarePen, run: () => useTileMenu.setState({ editing: subject.key, editMenu: true }) });
  }
  if (subject.kind === "playlist") {
    rows.push(
      { label: T("Rename"), Icon: Pencil, run: () => useTileMenu.setState({ renaming: subject.id }) },
      { label: T("Delete"), Icon: Trash2, danger: true, run: () => deletePlaylist(subject.id) }
    );
  }
  return rows;
}

function ArtOf({ subject }: { subject: Subject }) {
  const facts = factsOf(subject);
  if (subject.kind === "liked") return <LikedArt size={46} />;
  if (!facts) return null;
  if (subject.kind === "playlist") return <CoverGrid tracks={facts.tracks} size={46} cover={usePlaylists.getState().playlists.find((p) => p.id === subject.id)?.cover} />;
  if (subject.kind === "mix") return <CoverGrid tracks={facts.tracks} size={46} />;
  return <Cover uri={facts.tracks[0]?.thumb ?? ""} size={46} radius={subject.kind === "artist" ? 23 : 4} />;
}

/** The menu for `subject`, wherever a page wants to put it up with rows of its own. */
export function SubjectMenu({ subject, between, onClose }: { subject: Subject | null; between?: SheetRow[]; onClose: () => void }) {
  const facts = subject ? factsOf(subject) : null;
  return <MenuSheet visible={!!subject} art={subject ? <ArtOf subject={subject} /> : undefined} title={facts?.title} subtitle={facts?.line} rows={subject ? tileRows(subject, between) : []} onClose={onClose} />;
}

/** Mounted once, over every page: the menu, and what it opens. */
export function TileMenu() {
  const { subject, renaming, editing, editMenu } = useTileMenu();
  const playlist = usePlaylists((s) => (renaming ? s.playlists.find((p) => p.id === renaming) : undefined));
  const album = useLibrary((s) => (editing ? s.albums.find((a) => a.key === editing) : undefined));
  return (
    <>
      <SubjectMenu subject={subject} onClose={() => useTileMenu.setState({ subject: null })} />
      {!!album && <AlbumMenu key={album.key} album={album} visible={editMenu} onClose={() => useTileMenu.setState({ editMenu: false })} />}
      <NameDialog
        visible={!!playlist}
        title={T("Rename playlist")}
        placeholder={T("Name")}
        initial={playlist?.name}
        action={T("Save")}
        onCancel={() => useTileMenu.setState({ renaming: null })}
        onDone={(name) => {
          if (playlist) usePlaylists.getState().rename(playlist.id, name);
          useTileMenu.setState({ renaming: null });
        }}
      />
    </>
  );
}
