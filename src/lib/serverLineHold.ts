/**
 * While a song from a music server plays, the passage scan keeps to its slow pace on the server's line
 * for the whole song, not only for the 15 s after its start (electron/server-line.ts): on a thin Wi-Fi a
 * scan at full speed beside the song made it stutter (the user's server, 2026-12-05). A local song leaves
 * the line to the scan. Song DNA's open card holds the line the same way for its previews.
 */
import { usePlayer } from "../stores/player";

const SERVER_SONG = /^(jf|ss):/;
/** Well inside the main process' window (QUIET_MS, 15 s). */
const EVERY_MS = 10_000;

export function watchServerLineHold(): () => void {
  let timer: number | undefined;
  const serverSongPlays = (): boolean => {
    const s = usePlayer.getState();
    return s.playing && SERVER_SONG.test(s.queue[s.index]?.id ?? "");
  };
  const hold = (): void => {
    window.clearTimeout(timer);
    timer = undefined;
    if (!serverSongPlays()) return;
    window.bytune?.holdServerLine?.();
    timer = window.setTimeout(hold, EVERY_MS);
  };
  const off = usePlayer.subscribe((state, before) => {
    if (state.playing !== before.playing || state.queue[state.index]?.id !== before.queue[before.index]?.id) hold();
  });
  hold();
  return () => {
    off();
    window.clearTimeout(timer);
  };
}
