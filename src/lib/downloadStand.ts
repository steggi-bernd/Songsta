/** How the downloads stand, for their page and the way to it under Local Music. */
import { useMemo } from "react";
import { useLibrary } from "../stores/library";
import { countText } from "./counts";
import { T } from "./i18n";

export interface DownloadStand {
  /** songs on this computer, and the room they take */
  here: number;
  bytes: number;
  /** "Downloading 3 songs · 1 song didn't download"; empty when nothing is going on */
  now: string;
}

export function useDownloadStand(): DownloadStand {
  const downloads = useLibrary((s) => s.downloads);
  return useMemo(() => {
    let here = 0;
    let bytes = 0;
    let coming = 0;
    let failed = 0;
    for (const d of Object.values(downloads)) {
      if (d.status === "done") {
        here += 1;
        bytes += d.total || 0;
      } else if (d.status === "failed") failed += 1;
      else if (d.status !== "removed") coming += 1;
    }
    const now = [
      coming === 1 ? T("1 song downloading") : coming ? T("Downloading {count}", { count: countText(coming, "song") }) : "",
      failed ? T("{count} didn't download", { count: countText(failed, "song") }) : "",
    ];
    return { here, bytes, now: now.filter(Boolean).join(" · ") };
  }, [downloads]);
}
