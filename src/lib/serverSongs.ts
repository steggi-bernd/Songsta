/**
 * Songs from the music server that lie on this computer (electron/stream-library.ts keeps them): they play
 * while the server is away, so the lists don't grey them out, and the queue's next song is fetched while
 * the one before plays.
 */
import { setCachedSongs, sourceOf } from "../stores/availability";
import { useCatalog } from "../stores/catalog";
import { usePlayer } from "../stores/player";
import { playableVersions } from "./librarySource";

/** A song is skipped to within this long more often than not: only then is the next one worth loading. */
const SETTLE_MS = 1500;

/** Mount once (App). */
export function watchServerSongs(): () => void {
  const bridge = window.bytune;
  if (!bridge?.cachedSongs || !bridge.prepareSongs) return () => undefined;
  let look: number | undefined;
  const readKept = (): void => {
    window.clearTimeout(look);
    look = window.setTimeout(() => void bridge.cachedSongs().then(setCachedSongs, () => undefined), 400);
  };
  let timer: number | undefined;
  let asked = "";
  const prepare = (): void => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      const { queue, index, playing, repeat } = usePlayer.getState();
      const next = playing && repeat !== "one" ? (queue[index + 1] ?? (repeat === "all" ? queue[0] : undefined)) : undefined;
      const version = next && playableVersions(next)[0];
      const ids = version && ["jellyfin", "subsonic"].includes(sourceOf(version) ?? "") ? [version.id] : [];
      // Paused, or nothing new: what's being loaded goes on.
      if (!playing || ids.join() === asked) return;
      asked = ids.join();
      bridge.prepareSongs(ids);
    }, SETTLE_MS);
  };
  readKept();
  prepare();
  const offs = [
    bridge.onStreamCacheChanged(readKept),
    usePlayer.subscribe((s, before) => {
      if (s.queue !== before.queue || s.index !== before.index || s.playing !== before.playing || s.repeat !== before.repeat) prepare();
    }),
    useCatalog.subscribe((s, before) => {
      if (s.version !== before.version) readKept();
    }),
  ];
  return () => {
    offs.forEach((off) => off());
    window.clearTimeout(look);
    window.clearTimeout(timer);
  };
}
