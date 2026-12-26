/**
 * What changes when songs follow their files (lib/relinkSongs.ts has the why): for the songs of the
 * lists on this computer and its servers, the song that takes each one's place, and the local files
 * nothing stands in for. Pure, so the tests can ask it.
 */
import type { Track } from "../types";
import { recordingIndex, replacementRecording } from "./recordingMatch";

export interface RelinkPlan {
  /** a list's song → the song taking its place: a better file of it, or the same recording still there */
  swaps: Map<string, Track>;
  /** songs from files no longer there that nothing stands in for */
  gone: Track[];
}

/** From a file of this computer: tracks saved by older versions may lack `source`. */
const fromHere = (t: Track): boolean => (t.source ? t.source === "local" : !!t.localPath || t.id.startsWith("local:"));

/**
 * `songs` are the catalogue's (one per song, a merged song under its best version's id), `versions`
 * its merged songs' versions by any of their ids, `byId` every version read. `inLibrary`: the song's
 * file lies in a folder of the library that can be reached right now; only there is a file that isn't
 * read any more a deleted one.
 */
export function planRelink(
  entries: readonly Track[],
  songs: readonly Track[],
  versions: ReadonlyMap<string, Track[]>,
  byId: ReadonlyMap<string, Track>,
  inLibrary: (t: Track) => boolean,
  recordings: readonly Track[] = songs
): RelinkPlan {
  const songById = new Map(songs.map((s) => [s.id, s]));
  // Only worked out when a song is gone: with thousands of songs it takes a while, and mostly none is.
  let byIdentity: ReturnType<typeof recordingIndex> | null = null;
  const swaps = new Map<string, Track>();
  const gone: Track[] = [];
  const looked = new Set<string>();
  for (const entry of entries) {
    if (looked.has(entry.id)) continue;
    looked.add(entry.id);
    if (!fromHere(entry) && !/^(jf|ss):/.test(entry.id) && entry.source !== "jellyfin" && entry.source !== "subsonic") continue;
    const group = versions.get(entry.id);
    if (group || byId.has(entry.id)) {
      // Still there: use the best copy, including a better copy on a server.
      const best = group?.[0];
      const song = best && best.id !== entry.id ? songById.get(best.id) : undefined;
      if (song) swaps.set(entry.id, song);
      continue;
    }
    // A safe replacement is useful even when the old drive/server is currently away.
    // Reachability is only evidence for deletion, never required to recognize another copy.
    const stand = replacementRecording(entry, (byIdentity ??= recordingIndex(recordings)));
    if (stand) swaps.set(entry.id, songById.get(stand.id) ?? stand);
    else if (fromHere(entry) && inLibrary(entry)) gone.push(entry);
  }
  return { swaps, gone };
}
