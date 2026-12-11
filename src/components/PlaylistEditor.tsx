/**
 * A playlist's name and picture, from the edit button on its page (the user, 2026-12-05: "über bearbeiten
 * soll man namen und bild der playlist ändern können"). Liked Songs keep the name the app gives them and
 * get a picture of their own, kept on this computer. Changes apply at once, as in the album editor.
 */
import { useEffect, useRef, useState } from "react";
import { ImageIcon, ImageOff, X } from "lucide-react";
import { upgradeArtwork } from "../lib/artwork";
import { T } from "../lib/i18n";
import { pickAlbumCover, pickPlaylistPicture } from "../lib/pickPicture";
import { useLibrary } from "../stores/library";
import { useSettings } from "../stores/settings";
import { useUI } from "../stores/ui";
import { LikedListCover } from "./LikedCover";
import { Artwork, Btn, IconBtn } from "./primitives";

export type EditedList = { kind: "playlist"; id: string } | { kind: "liked" };

export function PlaylistEditor({ list, onClose }: { list: EditedList; onClose: () => void }) {
  const playlist = useLibrary((s) => (list.kind === "playlist" ? s.playlists.find((p) => p.id === list.id) ?? null : null));
  const likedCover = useSettings((s) => s.likedCover);
  const toast = useUI((s) => s.toast);
  const liked = list.kind === "liked";
  const name = playlist?.name ?? "";
  const [title, setTitle] = useState(name);
  useEffect(() => setTitle(name), [name]);
  const picture = liked ? likedCover : playlist?.cover ?? null;
  const gone = !liked && !playlist;

  const saveTitle = (): void => {
    if (!playlist) return;
    const clean = title.trim();
    if (!clean) setTitle(playlist.name);
    else if (clean !== playlist.name) useLibrary.getState().renamePlaylist(playlist.id, clean);
  };
  // Esc closes like "Done": everything here applies at once, so a name just typed isn't lost either.
  const latestSave = useRef(saveTitle);
  latestSave.current = saveTitle;
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      latestSave.current();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  // Deleted on another device while open.
  useEffect(() => {
    if (gone) onClose();
  }, [gone, onClose]);
  if (gone) return null;
  const choosePicture = async (): Promise<void> => {
    try {
      if (liked) {
        const url = await pickAlbumCover();
        if (url) useSettings.getState().setLikedCover(url);
      } else if (playlist) {
        const cover = await pickPlaylistPicture();
        if (cover) useLibrary.getState().setPlaylistCover(playlist.id, cover);
      }
    } catch {
      toast(T("That picture can't be read"), "error");
    }
  };
  const removePicture = (): void => {
    if (liked) useSettings.getState().setLikedCover(null);
    else if (playlist) useLibrary.getState().setPlaylistCover(playlist.id, null);
  };
  const close = (): void => {
    saveTitle();
    onClose();
  };
  const shown = playlist ? playlist.cover ?? playlist.artistThumb ?? playlist.tracks[0]?.thumb ?? null : null;

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/60 animate-fade-in"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div role="dialog" aria-label={liked ? T("Edit Liked Songs") : T("Edit playlist")} className="w-[min(520px,94vw)] max-h-[86vh] flex flex-col rounded-2xl glass-strong-solid shadow-float">
        <div className="flex items-start gap-3 p-5 pb-2">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-faint">{liked ? T("Edit Liked Songs") : T("Edit playlist")}</div>
            <div className="text-[18px] font-bold text-ink-hi truncate">{liked ? T("Liked Songs") : name}</div>
          </div>
          <IconBtn icon={X} title={T("Close")} onClick={close} className="rounded-full" />
        </div>

        <div className="overflow-y-auto min-h-0 px-5 pb-5">
          <h3 className="text-[14px] font-bold text-ink-hi mt-2">{liked ? T("Picture") : T("Name and picture")}</h3>
          <div className="flex flex-wrap items-start gap-5 mt-3">
            {liked ? (
              <LikedListCover className="w-[136px] h-[136px] rounded-lg shrink-0 shadow-elev" heartClassName="w-12 h-12" />
            ) : (
              <Artwork src={shown ? upgradeArtwork(shown) : undefined} rounded="rounded-lg" className="w-[136px] h-[136px] shrink-0 shadow-elev" iconClassName="w-10 h-10" />
            )}
            <div className="min-w-[200px] flex-1 flex flex-col gap-3">
              {!liked && (
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  onBlur={saveTitle}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                  autoFocus
                  aria-label={T("Playlist name")}
                  placeholder={T("Playlist name")}
                  className="h-9 px-4 rounded-full bg-ink-hi/[0.07] text-[13.5px] text-ink-hi placeholder:text-ink-hi/45 outline-none focus:bg-ink-hi/[0.1]"
                />
              )}
              <div className="flex flex-wrap gap-2">
                <Btn variant="glass" size="md" icon={ImageIcon} onClick={() => void choosePicture()}>
                  {picture ? T("Change picture…") : T("Choose a picture…")}
                </Btn>
                {picture && (
                  <Btn variant="glass" size="md" icon={ImageOff} onClick={removePicture}>
                    {T("Remove picture")}
                  </Btn>
                )}
              </div>
              <p className="text-[12.5px] leading-snug text-ink-dim">
                {liked ? T("The name stays Songsta's own. The picture stays on this computer.") : T("Name and picture go with the playlist to your other devices.")}
              </p>
            </div>
          </div>
          <div className="flex justify-end mt-5">
            <Btn variant="white" size="md" onClick={close}>
              {T("Done")}
            </Btn>
          </div>
        </div>
      </div>
    </div>
  );
}
