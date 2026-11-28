/**
 * Songs that follow their files (the user's wish, 2026-11-23): an MP3 swapped for a FLAC bought later
 * left a hole in every playlist it was in, and Songsta should notice by itself both when a song is
 * there in better quality and when a song was deleted.
 *
 * Each time the catalogue is built anew, the songs of Liked Songs and the playlists that came from a
 * file of this computer or a server are looked at:
 *  - still there, but a better copy of the same song is too (lib/duplicates.ts merged them, the
 *    better one first): the better one takes the list's place;
 *  - gone, while its folder is there and still in the library: the same recording in a file still
 *    there or on a server (title, lead artist, album, length) takes its place. The place in the list
 *    and the day it was added stay;
 *  - gone with nothing to stand in: it shows greyed out (stores/availability.ts) and a note says how
 *    many songs are gone.
 * A folder that's away (an unplugged drive) or taken out of the library isn't a deletion.
 * Incoming synced/imported list entries are checked as well as catalogue rebuilds.
 */
import type { Track } from "../types";
import { isUnderPath } from "../../electron/local-paths";
import { useCatalog } from "../stores/catalog";
import { useLibrary } from "../stores/library";
import { setGoneSongs, useAvailability } from "../stores/availability";
import { useUI } from "../stores/ui";
import { planRelink } from "./relinkPlan";
import { T } from "./i18n";
import { localFoldersRead } from "./libraryTracks";
import { useListDatesStore } from "./listDates";
import { useSpotifyImport } from "../stores/spotifyImport";

/** The day a song joined a list goes over to the song taking its place. */
function carryDates(swaps: Map<string, Track>): void {
  const { dates } = useListDatesStore.getState();
  let changed = false;
  const next: typeof dates = {};
  for (const [list, byId] of Object.entries(dates)) {
    let copy = byId;
    for (const [from, to] of swaps) {
      if (byId[from] === undefined || byId[to.id] !== undefined) continue;
      if (copy === byId) copy = { ...byId };
      copy[to.id] = byId[from];
      changed = true;
    }
    next[list] = copy;
  }
  if (changed) useListDatesStore.setState({ dates: next });
}

/** Mount once (App): looks again after every build of the catalogue. */
export function watchRelink(): () => void {
  let previous: unknown[] = [];
  let looking = false;
  let pending = false;
  const told = new Set<string>();
  const look = (): void => {
    if (looking) { pending = true; return; }
    const catalog = useCatalog.getState();
    if (!catalog.loaded || !useLibrary.persist.hasHydrated() || !useListDatesStore.persist.hasHydrated() || !useSpotifyImport.persist.hasHydrated()) return;
    const { liked, playlists } = useLibrary.getState();
    const away = useAvailability.getState().offlineFolders;
    const read = localFoldersRead();
    const inputs = [catalog.tracks, catalog.versions, catalog.byId, liked, playlists, away, read];
    if (inputs.every((input, i) => input === previous[i])) return;
    previous = inputs;
    looking = true;
    try {
      // Only a folder the last scan found songs in can tell a deleted file: a drive just pulled out reads
      // as empty before the check of what's away has caught up, and its songs aren't gone.
      const reached = new Set<string>();
      for (const t of catalog.byId.values()) {
        if (!t.localPath || reached.size === (read?.length ?? 0)) continue;
        const folder = read?.find((f) => !reached.has(f) && isUnderPath(t.localPath!, f));
        if (folder) reached.add(folder);
      }
      const folders = (read ?? []).filter((f) => reached.has(f) && !away.some((a) => isUnderPath(f, a) || isUnderPath(a, f)));
      const inLibrary = (t: Track): boolean => !!t.localPath && folders.some((f) => isUnderPath(t.localPath!, f));
      const plan = planRelink([...liked, ...playlists.flatMap((p) => p.tracks)], catalog.tracks, catalog.versions, catalog.byId, inLibrary, catalog.base);
      setGoneSongs(new Set(plan.gone.map((t) => t.id)));
      if (plan.swaps.size) {
        carryDates(plan.swaps);
        useSpotifyImport.getState().replaceTrackIds(new Map([...plan.swaps].map(([from, to]) => [from, to.id])));
        useLibrary.getState().swapSongs(plan.swaps);
      }
      const fresh = plan.gone.filter((t) => !told.has(t.id));
      for (const t of fresh) told.add(t.id);
      const toast = useUI.getState().toast;
      const swapped = plan.swaps.size;
      if (swapped) toast(swapped === 1 ? T("A song in your lists now plays from its new or better file") : T("{count} songs in your lists now play from their new or better file", { count: swapped }), "success", 6000);
      if (fresh.length) toast(fresh.length === 1 ? T("A song in your lists is gone from your music folder and shows greyed out") : T("{count} songs in your lists are gone from your music folder and show greyed out", { count: fresh.length }), "warning", 8000);
    } finally {
      looking = false;
      if (pending) { pending = false; look(); }
    }
  };
  const off = useCatalog.subscribe(look);
  const offLibrary = useLibrary.subscribe(look);
  const offAvailability = useAvailability.subscribe(look);
  const offHydrated = [useLibrary.persist.onFinishHydration(look), useListDatesStore.persist.onFinishHydration(look), useSpotifyImport.persist.onFinishHydration(look)];
  look();
  return () => {
    off();
    offLibrary();
    offAvailability();
    offHydrated.forEach(stop => stop());
  };
}
