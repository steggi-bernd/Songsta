/**
 * "Download for offline" for a whole list, as a bare icon in its page's row: an album, a playlist or
 * Liked Songs (the user, 2026-12-05: only albums had it, playlists and Liked Songs only song by song).
 * Downloaded once, a list stays whole (lib/keptListsWatch.ts); pressed again it stops that, the files stay.
 * It shows while some of the list's songs are only on a server, or while the list is kept.
 */
import { useMemo } from "react";
import { Download } from "lucide-react";
import { SERVER_SONG } from "../lib/downloads";
import { T } from "../lib/i18n";
import { toggleKeptList } from "../lib/keptListsWatch";
import { useCatalog, versionsOf } from "../stores/catalog";
import { useSettings } from "../stores/settings";
import type { Track } from "../types";
import { HERO_ICON } from "./PlaylistHero";

/** The songs of a list only a server has: each one's server copy, what a download fetches. */
export function serverOnlySongs(tracks: readonly Track[]): Track[] {
  return tracks
    .filter((t) => !versionsOf(t).some((v) => v.localPath))
    .map((t) => versionsOf(t).find((v) => SERVER_SONG.test(v.id)))
    .filter((t): t is NonNullable<typeof t> => !!t);
}

export function ListDownloadButton({ listKey, tracks }: { listKey: string; tracks: Track[] }) {
  const kept = useSettings((s) => s.keptLists.includes(listKey));
  const catalogVersion = useCatalog((s) => s.version);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const serverOnly = useMemo(() => serverOnlySongs(tracks), [tracks, catalogVersion]);
  if (!serverOnly.length && !kept) return null;
  return (
    <button
      onClick={() => toggleKeptList(listKey, tracks)}
      title={
        kept
          ? T("Kept offline: new songs download by themselves. Press to stop that.")
          : T("Download for offline — {count} {value} only on the server", { count: serverOnly.length, value: serverOnly.length === 1 ? T("song") : T("songs") })
      }
      aria-label={T("Download for offline")}
      aria-pressed={kept}
      className={HERO_ICON}
    >
      <Download className={`w-5 h-5 ${kept ? "text-accent" : ""}`} />
    </button>
  );
}
