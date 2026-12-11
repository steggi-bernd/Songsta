import type { PassageSource } from "../../electron/passage-worker";
import { useCatalog } from "../stores/catalog";
import { usePassageProgress } from "../stores/passageProgress";
import { useSettings } from "../stores/settings";

export const passageChanged = "songsta:passage-index";
export const passageFinished = "songsta:passage-finished";
const scheduleEvent = "songsta:schedule-passages";
const sources: PassageSource[] = ["local", "jf", "ss"];
const key = (source: PassageSource) => "songsta:auto-passages-paused:" + source;
export const autoEnabled = (source: PassageSource) => localStorage.getItem(key(source)) !== "1";
export function setAutomatic(source: PassageSource, enabled: boolean) {
  if (enabled) localStorage.removeItem(key(source));
  else localStorage.setItem(key(source), "1");
  window.dispatchEvent(new Event(passageChanged));
  if (enabled) window.dispatchEvent(new Event(scheduleEvent));
}
export async function runPassageScan(source: PassageSource) {
  const pending = window.bytune!.scanPassages(source);
  window.dispatchEvent(new Event(passageChanged));
  try { return await pending; }
  finally {
    window.dispatchEvent(new Event(passageChanged));
    window.dispatchEvent(new Event(passageFinished));
  }
}

export function watchAutoPassages() {
  const api = window.bytune;
  if (!api) return;
  let active = true, running = false, pending = false;
  let timer: ReturnType<typeof setTimeout>;
  const enabled = () => { const s = useSettings.getState(); return !s.soundAnalysisStarted || s.soundAnalysis; };
  // A scan under way (any library's, started from anywhere): the next look waits for its end (below). Asked
  // every second and a half while it ran, each library's status read the whole library in the main process.
  const scanning = () => Object.keys(usePassageProgress.getState().running).length > 0;
  function schedule() {
    pending = true;
    clearTimeout(timer);
    if (active && !running && !scanning()) timer = setTimeout(drain, 1500);
  }
  async function drain() {
    if (!active || running || !enabled()) return;
    running = true;
    pending = false;
    try {
      const present = new Set(Array.from(useCatalog.getState().byId.keys(), id => id.split(":")[0]));
      for (const source of sources) {
        if (!active || !enabled() || !present.has(source) || !autoEnabled(source)) continue;
        try {
          const status = await api!.passageStatus(source);
          // Nothing a pass would do: every song measured, or left alone after it failed (pendingSound counts
          // neither). A failed song stays unindexed, so `indexed < total` held for good and every change to
          // the catalogue ran a whole pass again (the ring flashing after the analysis was through, 2026-12-05).
          const left = status.pendingSound ?? Math.max(0, status.total - status.indexed);
          if (!active || !enabled() || !autoEnabled(source) || !left) continue;
          if (status.running || status.busyElsewhere) { pending = true; break; }
          await runPassageScan(source);
        } catch { /* A later catalogue refresh or a manual retry can recover. */ }
      }
    } finally {
      running = false;
      if (active && pending) schedule();
    }
  }
  const unsubscribe = useCatalog.subscribe((s, previous) => { if (s.byId !== previous.byId) schedule(); });
  const offSettings = useSettings.subscribe((s, before) => { if (s.soundAnalysis !== before.soundAnalysis || s.soundAnalysisStarted !== before.soundAnalysisStarted) schedule(); });
  // The scan that was under way is over: the look it held back.
  const offProgress = usePassageProgress.subscribe((s, before) => { if (pending && Object.keys(before.running).length > 0 && Object.keys(s.running).length === 0) schedule(); });
  window.addEventListener(scheduleEvent, schedule);
  schedule();
  return () => { active = false; clearTimeout(timer); unsubscribe(); offSettings(); offProgress(); window.removeEventListener(scheduleEvent, schedule); };
}
