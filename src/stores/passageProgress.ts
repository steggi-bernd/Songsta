/**
 * The passage scan as it goes, per library (electron/passage-library.ts pushes it): the top bar's library
 * buttons show a running analysis wherever the user is, since the analysis card sits on the library pages
 * only (the user, 2026-12-05: "ich sehe nirgends ob die analyse gerade läuft und wie weit sie ist").
 */
import { create } from "zustand";
import type { PassageSource, PassageStatus } from "../../electron/passage-worker";

interface PassageProgressState {
  running: Partial<Record<PassageSource, PassageStatus>>;
}

export const usePassageProgress = create<PassageProgressState>(() => ({ running: {} }));

/** How far a running scan got: whole songs (passages and sound) against all of the library's. */
export function scanShare(status: PassageStatus): { done: number; total: number } {
  const total = status.total;
  const done = Math.min(total, status.complete ?? status.indexed);
  return { done, total };
}

export function watchPassageProgress(): () => void {
  const api = window.bytune;
  if (!api?.onPassageProgress) return () => undefined;
  let active = true;
  let live = false;
  const set = (source: PassageSource, status: PassageStatus | null): void => {
    if (!active) return;
    live = true;
    usePassageProgress.setState((s) => {
      const running = { ...s.running };
      if (status?.running) running[source] = status;
      else delete running[source];
      return { running };
    });
  };
  const off = api.onPassageProgress(set);
  // A scan already under way when the page (re)loads.
  void api.runningPassageScan?.().then(
    (now) => {
      // The initial lookup may finish after a live completion or a different
      // scan starts. Only a snapshot from before any live event can initialise it.
      if (!active || live) return;
      usePassageProgress.setState({ running: now?.status.running ? { [now.source]: now.status } : {} });
    },
    () => undefined
  );
  return () => { if (!active) return; active = false; off(); };
}
