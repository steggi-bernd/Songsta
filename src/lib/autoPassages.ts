import type { PassageSource } from "../../electron/passage-worker";
import { useCatalog } from "../stores/catalog";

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
  function schedule() {
    pending = true;
    clearTimeout(timer);
    if (active && !running) timer = setTimeout(drain, 1500);
  }
  async function drain() {
    if (!active || running) return;
    running = true;
    pending = false;
    try {
      const present = new Set(Array.from(useCatalog.getState().byId.keys(), id => id.split(":")[0]));
      for (const source of sources) {
        if (!active || !present.has(source) || !autoEnabled(source)) continue;
        try {
          const status = await api!.passageStatus(source);
          if (!active || !autoEnabled(source) || status.indexed >= status.total) continue;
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
  window.addEventListener(scheduleEvent, schedule);
  schedule();
  return () => { active = false; clearTimeout(timer); unsubscribe(); window.removeEventListener(scheduleEvent, schedule); };
}
