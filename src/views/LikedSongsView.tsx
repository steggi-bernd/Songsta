/**
 * Liked Songs: a page of its own, laid out like a playlist's, with nothing on it but the liked
 * songs. (It used to be one of three tabs on the library page, next to Playlists and Downloaded.)
 * Reached as the library route with `liked` (App), so the sidebar's row, "Playing from" and the
 * drop of songs onto the open page go on as before.
 */
import { FileDown, FileUp, Heart, ListPlus, Pencil } from "lucide-react";
import { useMemo, useState } from "react";
import { LikedCover } from "../components/LikedCover";
import { useCollectionPlayback } from "../components/LibraryCards";
import { ListDownloadButton } from "../components/ListDownloadButton";
import { PlaylistEditor } from "../components/PlaylistEditor";
import { HERO_ICON, PlaylistHero } from "../components/PlaylistHero";
import { TrackList } from "../components/TrackList";
import { Btn, EmptyState } from "../components/primitives";
import { upgradeArtwork } from "../lib/artwork";
import { fmtMinutes, plural } from "../lib/format";
import { useHomeSync } from "../lib/homeSync";
import { T } from "../lib/i18n";
import { useArtworkPalette } from "../lib/palette";
import { exportM3uPlaylist } from "../lib/playlistFiles";
import { useLikedPicture } from "../lib/likedPicture";
import { useListDates } from "../lib/listDates";
import { LIKED_ROUTE } from "../lib/recentlyPlayed";
import { LIKED_LIST } from "../lib/keptLists";
import { withLikesElsewhere } from "../lib/songPlace";
import { isElsewhere, useAvailabilityCheck } from "../stores/availability";
import { songKey } from "../stores/catalog";
import { useLibrary } from "../stores/library";
import { usePlayer } from "../stores/player";
import { useUI } from "../stores/ui";

export function LikedSongsView() {
  const liked = useLibrary((s) => s.liked);
  const likesOrder = useHomeSync((s) => s.likesOrder);
  const available = useAvailabilityCheck();
  const navigate = useUI((s) => s.navigate);
  const openContextMenu = useUI((s) => s.openContextMenu);
  const toast = useUI((s) => s.toast);
  const dates = useListDates("liked");
  // The picture chosen for the list (its edit button), else the newest like's album cover stands behind the
  // banner, as a playlist's does; the page tint reads from it too.
  const likedCover = useLikedPicture();
  const [editing, setEditing] = useState(false);
  const newestThumb = liked[0]?.thumb ?? null;
  const picture = likedCover ?? (newestThumb ? upgradeArtwork(newestThumb) : null);
  useArtworkPalette(likedCover ?? newestThumb);
  // Liked on another device of the person and only there (mockup D3): among them, as songs that play here
  // while that device is around and hands them out, skipped while it's away. None becomes a like here.
  const shown = useMemo(() => withLikesElsewhere(liked, likesOrder, songKey, (t) => isElsewhere(t)), [liked, likesOrder, available]);
  const fromElsewhere = shown.length > liked.length;

  const { active, playing } = useCollectionPlayback(shown, true, LIKED_ROUTE);
  const totalSec = shown.reduce((acc, t) => acc + (t.duration || 0), 0);
  const meta = [
    shown.length ? plural(shown.length, T("song"), T("songs")) : T("No songs yet"),
    fromElsewhere ? T("{count} playable now", { count: shown.filter(available).length }) : "",
    totalSec > 0 ? fmtMinutes(totalSec) : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const play = (shuffle: boolean): void => {
    if (!shown.length) return;
    if (shuffle) {
      usePlayer.setState({ shuffle: true });
      usePlayer.getState().playAll(shown, true);
    } else {
      usePlayer.getState().playAll(shown);
    }
  };

  const openMenu = (x: number, y: number): void => {
    openContextMenu(x, y, [
      ...(liked.length
        ? [
            {
              label: T("Add all to queue"),
              icon: ListPlus,
              action: () => {
                usePlayer.getState().addToQueue(shown);
                toast(T("Liked Songs added to queue"));
              },
            },
            { label: T("Export as M3U…"), icon: FileDown, action: () => void exportM3uPlaylist(T("Liked Songs"), liked) },
          ]
        : []),
      { label: T("Import from Spotify"), icon: FileUp, action: () => navigate({ name: "spotify" }), separatorBefore: liked.length > 0 },
    ]);
  };

  return (
    <div className="page-tint page-bleed -mt-5">
      <PlaylistHero
        art={
          picture ? (
            <img src={picture} alt="" className="w-full h-full object-cover" />
          ) : (
            <LikedCover className="w-full h-full" heartClassName="w-28 h-28 opacity-30" />
          )
        }
        title={T("Liked Songs")}
        meta={meta}
        playing={playing}
        onShuffle={() => play(true)}
        onPlay={() => (active ? usePlayer.getState().toggle() : play(false))}
        onMore={openMenu}
        actions={
          <>
            <button onClick={() => setEditing(true)} title={T("Edit Liked Songs")} aria-label={T("Edit Liked Songs")} className={HERO_ICON}>
              <Pencil className="w-5 h-5" />
            </button>
            <ListDownloadButton listKey={LIKED_LIST} tracks={liked} />
          </>
        }
      />
      {editing && <PlaylistEditor list={{ kind: "liked" }} onClose={() => setEditing(false)} />}
      <div className="page-pad pb-12 pt-2">
        {shown.length ? (
          <TrackList tracks={shown} showAlbum sourceName={T("Liked Songs")} emptyTitle={T("No liked songs yet")} addedDates={dates} listKey="liked" newestFirst searchLabel={T("Search in Liked Songs")} />
        ) : (
          <EmptyState
            icon={Heart}
            title={T("Songs you like will show up here")}
            body={T("Click the heart on any song — in the player, a playlist, or search — and it lands in this list. Or bring your Liked Songs over from Spotify.")}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Btn variant="white" icon={FileUp} onClick={() => navigate({ name: "spotify" })}>{T("Import from Spotify")}</Btn>
                <Btn variant="glass" onClick={() => navigate({ name: "search" })}>{T("Find something to like")}</Btn>
              </div>
            }
          />
        )}
      </div>
    </div>
  );
}
