/**
 * Playlists recovered from Spotify finish themselves: each remembers the songs
 * of its export, and whenever the library grows or a song to check gets its
 * answer, those found since go into it in their place (lib/spotifyImport.ts
 * completePlaylist). Nothing needs opening or adding again.
 */
import { useMemo } from "react";
import { songKey, useCatalog } from "../stores/catalog";
import { useLibrary } from "../stores/library";
import { useSpotifyImport } from "../stores/spotifyImport";
import { useUI } from "../stores/ui";
import type { Track } from "../types";
import { T } from "./i18n";
import {
  applyDecisions,
  completePlaylist,
  entryKey,
  importOrder,
  matchEntries,
  mergeImportedPlaylist,
  missingAcross,
  type FilePlaylist,
  type ImportDecisions,
  type ImportRow,
  type SpotifyEntry,
} from "./spotifyImport";

/** A hand-picked id may be a copy the catalogue merged into another song: that song, then. */
function songById(id: string): Track | undefined {
  const { tracks, versions, byId } = useCatalog.getState();
  const primary = versions.get(id)?.[0]?.id ?? id;
  return tracks.find((t) => t.id === primary) ?? byId.get(id);
}

export function rowsOf(entries: SpotifyEntry[], tracks: Track[], decisions: ImportDecisions): ImportRow[] {
  return applyDecisions(matchEntries(entries, tracks), decisions, songById);
}

function completeAll(): void {
  const imp = useSpotifyImport.getState();
  const catalog = useCatalog.getState();
  if (!catalog.loaded || !useSpotifyImport.persist.hasHydrated() || !useLibrary.persist.hasHydrated()) return;
  const lib = useLibrary.getState();
  // Recovered before playlists remembered their export: the one still open has it.
  const open = imp.playlist;
  if (open?.playlistId && !imp.recovered[open.playlistId] && open.entries.length) {
    imp.rememberRecovered(open.playlistId, { name: open.name, fileName: open.fileName, entries: open.entries, added: [] });
  }
  for (const [id, recovered] of Object.entries(useSpotifyImport.getState().recovered)) {
    const playlist = lib.playlists.find((p) => p.id === id);
    if (!playlist) {
      useSpotifyImport.getState().forgetRecovered(id);
      continue;
    }
    const rows = rowsOf(recovered.entries, catalog.tracks, { verdicts: imp.verdicts, picks: imp.picks });
    const { tracks, done, added } = completePlaylist(playlist.tracks, rows, new Set(recovered.added), songKey);
    if (done.length) useSpotifyImport.getState().noteRecoveredAdded(id, done);
    if (tracks === playlist.tracks) continue;
    lib.setPlaylistTracks(id, tracks);
    if (added) useUI.getState().toast(T("Added {added} {value} to “{name}”, in Spotify's order", { added, value: added === 1 ? T("song") : T("songs"), name: playlist.name }), "success");
  }
  completeLiked();
}

/**
 * Liked Songs brought over from Spotify finish themselves the same way: once the export's songs
 * were added to Liked Songs, every song of it found later (bought since, or answered "same song")
 * joins them in its Spotify place. A song laid out before and taken out by hand stays out.
 */
function completeLiked(): void {
  const imp = useSpotifyImport.getState();
  const catalog = useCatalog.getState();
  if (!imp.entries.length || !imp.likedIds.length) return;
  const lib = useLibrary.getState();
  const rows = rowsOf(imp.entries, catalog.tracks, { verdicts: imp.verdicts, picks: imp.picks });
  const likedSongs = new Set(lib.liked.map((t) => songKey(t.id)));
  const broughtBefore = new Set(imp.likedIds.map(songKey));
  const order = importOrder(rows, likedSongs, songKey).filter((t) => likedSongs.has(songKey(t.id)) || !broughtBefore.has(songKey(t.id)));
  if (!order.some((t) => !likedSongs.has(songKey(t.id)))) return;
  const added = lib.importLikes(order, imp.likedIds);
  imp.noteLiked(order.map((t) => t.id));
  if (added > 0) useUI.getState().toast(T("Added {added} {value} to Liked Songs, in Spotify's order", { added, value: added === 1 ? T("song") : T("songs") }), "success");
}

/** Mount once (App). Only a change in the library's songs or an answer counts, not a cover arriving. */
export function watchRecoveredPlaylists(): () => void {
  let timer: number | null = null;
  const soon = (): void => {
    if (timer !== null) return;
    timer = window.setTimeout(() => {
      timer = null;
      completeAll();
    }, 1200);
  };
  const stopCatalog = useCatalog.subscribe((s, prev) => {
    if (s.loaded && (!prev.loaded || s.tracks.length !== prev.tracks.length || s.tracks.some((t, i) => {
      const before = prev.tracks[i];
      return !before || t.id !== before.id || t.title !== before.title || t.artist !== before.artist || t.album !== before.album || t.duration !== before.duration;
    }))) soon();
  });
  const stopImport = useSpotifyImport.subscribe((s, prev) => {
    if (s.verdicts !== prev.verdicts || s.picks !== prev.picks || s.recovered !== prev.recovered) soon();
  });
  const stopHydration = [useLibrary.persist.onFinishHydration(soon), useSpotifyImport.persist.onFinishHydration(soon)];
  soon();
  return () => {
    stopCatalog();
    stopImport();
    stopHydration.forEach(stop => stop());
    if (timer !== null) window.clearTimeout(timer);
  };
}

/** One of several Spotify playlists brought over at once: into the playlist `into`, or a new one called `name`. */
export interface BringOver {
  list: FilePlaylist;
  into?: string;
  name: string;
}

/**
 * Several Spotify playlists at once, the way one is recovered, without a page
 * for each: every one gets its songs found so far, in Spotify's order (songs
 * added in Songsta stay, after them), and remembers its export, so the rest
 * join by themselves once they're in the library. Songs still to check wait
 * on its own page. Gives the playlists, in order, and the songs added.
 */
export function bringOverPlaylists(picks: BringOver[]): { ids: string[]; added: number } {
  const imp = useSpotifyImport.getState();
  const tracks = useCatalog.getState().tracks;
  const decisions = { verdicts: imp.verdicts, picks: imp.picks };
  const ids: string[] = [];
  let added = 0;
  for (const pick of picks) {
    const lib = useLibrary.getState();
    const playlist = (pick.into ? lib.getPlaylist(pick.into) : null) ?? lib.createPlaylist(pick.name);
    const rows = rowsOf(pick.list.entries, tracks, decisions);
    const current = useLibrary.getState().getPlaylist(playlist.id)?.tracks ?? [];
    const held = new Set(current.map((t) => songKey(t.id)));
    const order = importOrder(rows, held, songKey);
    useLibrary.getState().setPlaylistTracks(playlist.id, mergeImportedPlaylist(current, order, songKey));
    added += order.filter((t) => !held.has(songKey(t.id))).length;
    const before = useSpotifyImport.getState().recovered[playlist.id];
    useSpotifyImport.getState().rememberRecovered(playlist.id, {
      name: pick.list.name,
      fileName: pick.list.fileName,
      entries: pick.list.entries,
      added: [...new Set([...(before?.added ?? []), ...rows.filter((r) => r.kind === "match").map((r) => entryKey(r.entry))])],
    });
    ids.push(playlist.id);
  }
  return { ids, added };
}

/** A playlist brought over with others: how far it got. */
export interface BroughtOver {
  id: string;
  name: string;
  thumb?: string;
  /** songs in the playlist now */
  songs: number;
  /** songs of its export still to check, and missing from the library */
  check: number;
  missing: number;
}

/** The playlists brought over together that still exist, and the songs all of them still miss, each once. */
export function useBroughtOver(ids: string[]): { lists: BroughtOver[]; missing: { entry: SpotifyEntry; lists: string[] }[] } {
  const recovered = useSpotifyImport((s) => s.recovered);
  const verdicts = useSpotifyImport((s) => s.verdicts);
  const picks = useSpotifyImport((s) => s.picks);
  const tracks = useCatalog((s) => s.tracks);
  const playlists = useLibrary((s) => s.playlists);
  return useMemo(() => {
    const lists: BroughtOver[] = [];
    const withRows: { name: string; rows: ImportRow[] }[] = [];
    for (const id of ids) {
      const playlist = playlists.find((p) => p.id === id);
      const memory = recovered[id];
      if (!playlist || !memory) continue;
      const rows = rowsOf(memory.entries, tracks, { verdicts, picks });
      withRows.push({ name: playlist.name, rows });
      lists.push({
        id,
        name: playlist.name,
        thumb: playlist.cover ?? playlist.tracks.find((t) => t.thumb)?.thumb,
        songs: playlist.tracks.length,
        check: rows.filter((r) => r.kind === "check").length,
        missing: rows.filter((r) => r.kind === "missing").length,
      });
    }
    return { lists, missing: missingAcross(withRows) };
  }, [ids, recovered, verdicts, picks, tracks, playlists]);
}

/** How many songs of a recovered playlist's export aren't in it yet because the library lacks them; 0 for any other playlist. */
export function useStillMissing(playlistId: string): number {
  const recovered = useSpotifyImport((s) => s.recovered[playlistId]);
  const verdicts = useSpotifyImport((s) => s.verdicts);
  const picks = useSpotifyImport((s) => s.picks);
  const tracks = useCatalog((s) => s.tracks);
  return useMemo(() => {
    if (!recovered) return 0;
    return rowsOf(recovered.entries, tracks, { verdicts, picks }).filter((r) => r.kind !== "match").length;
  }, [recovered, tracks, verdicts, picks]);
}
