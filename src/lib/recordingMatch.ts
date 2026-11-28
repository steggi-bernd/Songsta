import type { Track } from "../types";
import { foldTag, sameSong, songIdentity } from "./duplicates";
import { titleKey } from "./duplicates";
import { splitCredits } from "./libraryCore";

/** A soundtrack attribution describes the release, rather than a different edit. */
export function recordingTitle(title: string): string {
  return titleKey(title.replace(/\s*(?:\(\s*from\s+.+\)|-\s*from\s+.+)$/i, ""));
}

function replacementKey(track: Track): string {
  // Compare complete credit sets when separators change, rather than matching
  // any one guest artist or changing how band names are displayed elsewhere.
  const artists = [...new Set(splitCredits(track.artist.replace(/\s+&\s+/g, ", ")).map(foldTag))].filter(Boolean).sort();
  return `replacement:${recordingTitle(track.title)}|${artists.join("|")}`;
}

/** Index actual recordings, not filenames or source IDs, for replaced library files. */
export function recordingIndex(songs: readonly Track[]): Map<string, Track[]> {
  const index = new Map<string, Track[]>();
  for (const song of songs) {
    for (const key of [songIdentity(song), replacementKey(song)]) {
      const found = index.get(key);
      if (found) found.push(song);
      else index.set(key, [song]);
    }
  }
  return index;
}

/** A unique compatible recording; edits/live takes and ambiguous matches stay separate. */
export function replacementRecording(entry: Track, index: ReadonlyMap<string, readonly Track[]>): Track | undefined {
  const recordings = index.get(songIdentity(entry)) ?? [];
  const matches = recordings.filter(song => sameSong(entry, song));
  const album = foldTag(entry.albumTag ?? entry.album);
  const sameAlbum = album ? matches.filter(song => foldTag(song.album) === album) : [];
  const candidates = sameAlbum.length ? sameAlbum : matches;
  if (candidates.length) return candidates.length === 1 ? candidates[0] : undefined;

  // A replacement often corrects tags: an album becomes a single, a soundtrack
  // gains its full name, or an old compilation's track 86 becomes track 1.
  // Duplicate merging stays stricter. Re-linking a vanished ID can use a unique
  // title/artist/length match without requiring the old album/track-number tags.
  const editions = (song: Track): string => {
    const release = foldTag(song.albumTag ?? song.album);
    return ["live", "concert", "remix", "instrumental", "karaoke"].filter(word => new RegExp(`\\b${word}\\b`).test(release)).join("|");
  };
  const possible = [...new Set([...recordings, ...(index.get(replacementKey(entry)) ?? [])])];
  const byLength = possible.filter(song => replacementKey(song) === replacementKey(entry) && entry.duration > 0 && song.duration > 0 &&
    Math.abs(entry.duration - song.duration) <= 3 && editions(entry) === editions(song));
  return byLength.length === 1 ? byLength[0] : undefined;
}
