/**
 * Liked Songs' own picture, chosen with Edit on its page. It travels like an album's picture does: in the
 * album pictures document (lib/libraryDocs.ts), under Liked Songs' key, so every device of the person shows it
 * (the user, 2026-12-18: "wenn man ein cover ändert, soll es sich überall ändern und nicht nur auf dem einen
 * gerät"). Until then it was this computer's own, in the settings. No album's key is without a "|", and older
 * apps carry the entry along like any album's.
 */
import { useAlbumEdits } from "../stores/albumEdits";
import { useSettings } from "../stores/settings";
import { LIKED_KEY } from "./librarySync";

export const LIKED_PICTURE = LIKED_KEY;

/** The picture: the shared one, else one chosen here before it travelled and not yet moved over. */
export function useLikedPicture(): string | null {
  const shared = useAlbumEdits((s) => s.covers?.[LIKED_PICTURE] ?? null);
  const kept = useSettings((s) => s.likedCover);
  return shared ?? kept ?? null;
}

export function setLikedPicture(url: string | null): void {
  useAlbumEdits.getState().setCover(LIKED_PICTURE, url);
  if (useSettings.getState().likedCover) useSettings.getState().setLikedCover(null);
}

/** A picture chosen before it travelled moves over once, as soon as both stores are read. */
export function moveKeptLikedPicture(): () => void {
  const go = (): void => {
    if (!useSettings.persist.hasHydrated() || !useAlbumEdits.persist.hasHydrated()) return;
    const kept = useSettings.getState().likedCover;
    if (!kept) return;
    if (!useAlbumEdits.getState().covers?.[LIKED_PICTURE]) useAlbumEdits.getState().setCover(LIKED_PICTURE, kept);
    useSettings.getState().setLikedCover(null);
  };
  go();
  const offSettings = useSettings.persist.onFinishHydration(go);
  const offEdits = useAlbumEdits.persist.onFinishHydration(go);
  return () => {
    offSettings();
    offEdits();
  };
}
