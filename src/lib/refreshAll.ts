/**
 * The top bar's Refresh: everything read again, as at a start of the app, while the music plays on.
 * The music folder is looked through for new and changed files (and their covers), every server
 * lists its songs again, the catalogue is built anew from all of it, the sync service is asked
 * what's new, and the page on screen (Home's feed included) loads afresh.
 *
 * What came of each step is told as it happens (`useRefreshReport`), a line at a time, as on the
 * phone: Home shows the lines where its greeting stands (the user's wish, 2026-11-23), ending with
 * "All up to date" or what couldn't be read. Away from Home, a note says what came of it.
 */
import { create } from "zustand";
import { announceRemoteLibraryChange, useCatalog } from "../stores/catalog";
import { useSettings } from "../stores/settings";
import { useUI } from "../stores/ui";
import { syncLookNow, useHomeSync } from "./homeSync";
import { T } from "./i18n";
import { plural } from "./format";
import { albumKeyOf } from "./libraryCore";

export interface ReportLine {
  id: number;
  text: string;
  /** asking still, fine, something's wrong, or the last word */
  tone: "busy" | "ok" | "warn" | "done";
}

/**
 * The lines of the refresh running now or run last. `watching`: how many places on screen tell them
 * (Home's greeting); while one does, the note at the end stays away.
 */
export const useRefreshReport = create<{ lines: ReportLine[]; running: boolean; watching: number }>(() => ({ lines: [], running: false, watching: 0 }));

let lineId = 0;
const say = (text: string, tone: ReportLine["tone"] = "ok"): void => useRefreshReport.setState((s) => ({ lines: [...s.lines, { id: ++lineId, text, tone }] }));

function albumKeys(tracks: Parameters<typeof albumKeyOf>[0][]): Set<string> {
  const keys = new Set<string>();
  for (const t of tracks) {
    const key = albumKeyOf(t);
    if (key) keys.add(key);
  }
  return keys;
}

let running: Promise<void> | null = null;

/** Whether a refresh is under way: the button turns while it is. */
export const refreshing = (): boolean => running !== null;

export function refreshEverything(): Promise<void> {
  if (running) return running;
  useRefreshReport.setState({ lines: [], running: true });
  running = (async () => {
    const bridge = window.bytune;
    const tracksBefore = useCatalog.getState().tracks;
    const before = new Set(tracksBefore.map((t) => t.id));
    const albumsBefore = albumKeys(tracksBefore);
    const failed: string[] = [];
    const reached = (name: string, ok: boolean): void => say(ok ? T("{name}: reached", { name }) : T("{name}: can't be reached", { name }), ok ? "ok" : "warn");
    if (bridge) {
      const [jf, ss] = await Promise.all([bridge.jellyfinStatus().catch(() => null), bridge.subsonicStatus().catch(() => null)]);
      const folder = useSettings.getState().localMusicFolder;
      const jellyfin = (jf as { connected?: boolean } | null)?.connected === true;
      const subsonic = (ss as { connected?: boolean } | null)?.connected === true;
      say(jellyfin || subsonic ? T("Asking your server…") : T("Looking through your music…"), "busy");
      await Promise.all([
        // New, changed and deleted files in the music folder; unchanged ones are only looked at.
        folder
          ? bridge
              .scanLibrary(useSettings.getState().filterNonMusicAudio)
              .then((lib) => {
                window.dispatchEvent(new CustomEvent("bytune:local-library-updated", { detail: lib }));
                say(T("Your folders: looked through"));
              })
              .catch(() => {
                failed.push(T("your music folder"));
                reached(T("Your music folder"), false);
              })
          : Promise.resolve(),
        jellyfin
          ? bridge
              .jellyfinRelist()
              .then((changed) => {
                if (changed === null) failed.push("Jellyfin");
                else if (changed) announceRemoteLibraryChange();
                reached("Jellyfin", changed !== null);
              })
              .catch(() => {
                failed.push("Jellyfin");
                reached("Jellyfin", false);
              })
          : Promise.resolve(),
        subsonic
          ? bridge
              .subsonicRelist()
              .then((changed) => {
                if (changed === null) failed.push(T("your Navidrome or Subsonic server"));
                else if (changed) announceRemoteLibraryChange();
                reached("Navidrome", changed !== null);
              })
              .catch(() => {
                failed.push(T("your Navidrome or Subsonic server"));
                reached("Navidrome", false);
              })
          : Promise.resolve(),
      ]);
    }
    // Built anew whatever the sources said: covers found meanwhile, edits, play counts.
    await useCatalog.getState().load();
    await useCatalog.getState().refreshPlayCounts();
    const tracks = useCatalog.getState().tracks;
    const added = tracks.filter((t) => !before.has(t.id)).length;
    const newAlbums = [...albumKeys(tracks)].filter((key) => !albumsBefore.has(key)).length;
    say(newAlbums ? T("Albums: {count} new", { count: newAlbums }) : T("Albums: up to date"));
    say(added ? T("Songs: {count} new", { count: added }) : T("Songs: up to date"));
    syncLookNow();
    const sync = useHomeSync.getState().status;
    if (sync === "connected") say(T("Playlists and likes: in step"));
    else if (sync === "unreachable") say(T("Sync service: can't be reached"), "warn");
    // The page on screen loads afresh: Home drops its feed and puts it together again.
    useUI.getState().bumpViewReload();
    if (failed.length) say(T("Refreshed, but {what} couldn't be read just now", { what: failed.join(", ") }), "warn");
    else say(T("All up to date"), "done");
    // Home tells it where its greeting stands; anywhere else a note does.
    if (useRefreshReport.getState().watching > 0) return;
    const toast = useUI.getState().toast;
    if (failed.length) toast(T("Refreshed, but {what} couldn't be read just now", { what: failed.join(", ") }), "warning");
    else if (added > 0) toast(T("Refreshed: {count} new", { count: plural(added, T("song"), T("songs")) }), "success");
    else toast(T("Everything is up to date"), "success");
  })().finally(() => {
    running = null;
    useRefreshReport.setState({ running: false });
  });
  return running;
}
