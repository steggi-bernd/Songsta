/**
 * Keeps songs coming once the queue's list is through (lib/queueAhead.ts): Autoplay's, or the next ones of a
 * run through the whole library, put behind the queue a few ahead. Only while this computer plays: followed,
 * the other device looks after its own queue, and paused nothing is added, since a changed queue tells the
 * other devices that the music was here last.
 */
import { songKey, useCatalog } from "../stores/catalog";
import { trackAvailable } from "../stores/availability";
import { useLibrary } from "../stores/library";
import { isMuted } from "../stores/muted";
import { followsAnother, playsElsewhere, usePlayer } from "../stores/player";
import { useSettings } from "../stores/settings";
import { useUI } from "../stores/ui";
import type { Track } from "../types";
import { T } from "./i18n";
import { AHEAD, drawAtRandom, drawFromRun, goesOn, runsLow, SENT_AHEAD, takeAhead } from "./queueAhead";
import { randomId } from "./queueEntries";

/** What may play by itself: what can be reached right now and isn't muted, each song once. */
export const playsByItself = (tracks: Track[] = useCatalog.getState().tracks): Track[] => tracks.filter((t) => trackAvailable(t) && !isMuted(t.id));

/** Whether the music goes on by itself when the queue is through. */
export function goesOnNow(): boolean {
  const { run, repeat } = usePlayer.getState();
  const { autoplay, skipEndsRepeatOne } = useSettings.getState();
  return goesOn({ run, autoplay, repeat, skipEndsRepeatOne });
}

/** The next songs out of `pool`, behind the queue as it stands. */
export function drawAhead(pool: Track[]): void {
  const s = usePlayer.getState();
  const count = Math.max(1, AHEAD - (s.queue.length - s.index - 1));
  if (s.run) {
    const { songs, run } = drawFromRun(pool, s.run, s, count, songKey);
    if (songs.length) s._putAhead(songs, run);
    return;
  }
  // "Don't repeat suggestions" keeps everything heard lately out as well.
  const lately = useSettings.getState().dontRepeatSuggestions ? new Set(useLibrary.getState().history.map((t) => songKey(t.id))) : null;
  const songs = drawAtRandom(pool, s, count, (t) => !!lately?.has(songKey(t.id)), songKey);
  if (songs.length) s._putAhead(songs);
}

/** Draws more when the list is through and few are left; takes the drawn ones out when nothing goes on by itself any more. */
export function tendAhead(): void {
  const s = usePlayer.getState();
  if (followsAnother() || !s.queue[s.index] || !useSettings.persist.hasHydrated()) return;
  if (!goesOnNow()) {
    const left = takeAhead(s, s.drawn);
    if (left) usePlayer.setState(left);
    return;
  }
  if (s.playing && useCatalog.getState().loaded && runsLow(s, s.drawn)) drawAhead(playsByItself());
}

/** The whole library, shuffled, without an end: every song once before any comes again. */
export function shuffleEverything(): void {
  const pool = playsByItself();
  if (!pool.length) {
    useUI.getState().toast(T("None of these songs can be reached right now — their drive or server is away"), "warning");
    return;
  }
  // A device followed goes on with the run itself; one that knows no runs has this many songs to play.
  const { songs, run } = drawFromRun(pool, { seed: randomId(), after: -1 }, { queue: [], index: -1 }, playsElsewhere() ? SENT_AHEAD : AHEAD + 1, songKey);
  usePlayer.getState().playRun(songs, run);
}

/** Once from the engine's start. */
export function watchAhead(): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  // In a moment, not inside the change that calls for it: the others listening hear the changes in their order.
  const soon = (): void => {
    timer ??= setTimeout(() => {
      timer = null;
      tendAhead();
    }, 60);
  };
  const offs = [
    usePlayer.subscribe((s, prev) => {
      if (s.queue !== prev.queue || s.index !== prev.index || s.playing !== prev.playing || s.repeat !== prev.repeat || s.run !== prev.run) soon();
    }),
    useSettings.subscribe((s, prev) => {
      if (s.autoplay !== prev.autoplay || s.skipEndsRepeatOne !== prev.skipEndsRepeatOne) soon();
    }),
    useCatalog.subscribe((s, prev) => {
      if (s.loaded !== prev.loaded) soon();
    }),
  ];
  soon();
  return () => {
    if (timer) clearTimeout(timer);
    for (const off of offs) off();
  };
}
