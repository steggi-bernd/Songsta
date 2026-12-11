/** Measured time on this phone, plus device-owned totals from the shared Replay document. */
import { create } from "zustand";
import type { MonthBucket } from "../../../electron/stats";
import { addReplaySpan, bucketsWithSnapshots, cloneBuckets, combineBuckets, emptyReplay, listeningSpans, readReplayBuckets, readReplayDoc, retainReplay, retainedReplay, type ReplayDoc, type ReplaySnapshot } from "../../../src/lib/replayStats";
import type { Track } from "../shared";
import { replayDocs, replayOrigins, validReplayPrivate, type ReplayFile } from "../replayBackup";
import { rememberRestoredReplay, replayAfterRestore } from "../../../electron/replay-restore";
import { readJson, writeJson } from "../storage";
import { useSettings } from "./settings";

const FILE = "replay.json";
interface Saved extends ReplayFile {}
interface ReplayState extends Saved {
  loaded: boolean;
  load(): Promise<void>;
  record(track: Track, ms: number, plays: number, at?: number): void;
  useServer(server: string): void;
  snapshot(name: string, owner?: string): ReplaySnapshot | null;
  take(doc: ReplayDoc, ownId: string): void;
  keepHere(): void;
  clear(): void;
}
const changed = new Set<() => void>();
export const onReplayChanged = (fn: () => void): (() => void) => { changed.add(fn); return () => { changed.delete(fn); }; };
let timer: ReturnType<typeof setTimeout> | null = null;
let loadPromise: Promise<void> | null = null;
let lastSaidAt = 0;
let resetGeneration = 0;
let privateBeforeLoad: number | null = null;
const pending: { track: Track; ms: number; plays: number; at: number }[] = [];
function save(state: Saved = useReplay.getState()): boolean {
  const { own, at, server, remote, private: kept, epoch, archives, clock, owner, origins, seen } = state;
  return writeJson(FILE, { own, at, server, remote, private: kept, epoch, archives, clock, owner, origins, seen });
}
function soon(): void {
  if (timer) return;
  timer = setTimeout(() => { timer = null; flushReplay(Date.now() - lastSaidAt >= 60_000); }, 5000);
}

/** Batch native ticks into one UI update and durable write; flush before pausing or sharing. */
export function flushReplay(notify = false): void {
  const state = useReplay.getState();
  if (!state.loaded || !pending.length) return;
  const own = [...state.own];
  const spans = pending.splice(0);
  for (const span of spans) {
    for (const part of listeningSpans(span.ms, span.at)) addReplaySpan(own, span.track, part.ms, 0, part.at);
    if (span.plays) addReplaySpan(own, span.track, 0, span.plays, span.at);
  }
  const at = Math.max(...spans.map((s) => s.at));
  const cutoff = new Date(at); cutoff.setMonth(cutoff.getMonth() - 36);
  const key = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, "0")}`;
  useReplay.setState({ own: own.filter((b) => b.month >= key), at: Math.max(Date.now(), state.at + 1, (state.clock ?? 0) + 1) });
  save();
  if (notify) { lastSaidAt = Date.now(); for (const fn of changed) fn(); }
}

export const useReplay = create<ReplayState>((set, get) => ({
  own: [], at: 0, remote: emptyReplay(), private: [], loaded: false,
  async load() {
    if (get().loaded) return;
    if (loadPromise) return loadPromise;
    const began = Date.now();
    const generation = resetGeneration;
    loadPromise = (async () => {
      const [raw, legacy, sharing] = await Promise.all([readJson<Saved>(FILE), readJson<{ at: number; id: string; title: string; artist: string; album?: string; thumb?: string; ms: number }[]>("listens.json"), readJson<{ sentFloor?: number }>("listens-shared.json")]);
      if (generation !== resetGeneration) return;
      const saved = raw && Array.isArray(raw.own) ? raw : undefined;
      const own = readReplayBuckets(saved?.own, true);
      const privateBroken = saved?.private !== undefined && !validReplayPrivate(saved.private);
      const kept = privateBroken ? cloneBuckets(own) : readReplayBuckets(saved?.private, true);
      const moment = (value: unknown, fallback: number): number => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
      // Old phone records contain only song lengths. Retain them explicitly as estimates.
      if (!saved) for (const [i, l] of (Array.isArray(legacy) ? legacy : []).entries()) {
        if (!l || typeof l.id !== "string" || typeof l.title !== "string" || typeof l.artist !== "string" || !Number.isFinite(l.at) || !Number.isFinite(l.ms) || l.ms < 0 || l.at >= began) continue;
        const track = { ...l, album: typeof l.album === "string" ? l.album : undefined, thumb: typeof l.thumb === "string" ? l.thumb : "" };
        addReplaySpan(own, track, l.ms, 1, l.at);
        const month = new Date(l.at);
        const b = own.find((v) => v.month === `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}`);
        if (b) b.estimatedMs = (b.estimatedMs ?? 0) + l.ms;
        if (i < (sharing?.sentFloor ?? 0)) {
          addReplaySpan(kept, track, l.ms, 1, l.at);
          const privateBucket = kept.find((v) => v.month === b?.month);
          if (privateBucket) privateBucket.estimatedMs = (privateBucket.estimatedMs ?? 0) + l.ms;
        }
      }
      const server = get().server ?? (typeof saved?.server === "string" ? saved.server : undefined);
      const clock = moment(saved?.clock, 0);
      // Recovered old time is private from this boundary on. A fresh epoch keeps
      // previously shared copies intact and cannot be suppressed by an older removal.
      const epoch = privateBroken ? Math.max(began, moment(saved?.epoch, 0) + 1, clock + 1) : moment(saved?.epoch, began);
      const at = privateBroken ? Math.max(epoch, moment(saved?.at, 0) + 1) : moment(saved?.at, began);
      set({ own, at, epoch, clock, private: kept, server, owner: typeof saved?.owner === "string" ? saved.owner : undefined, origins: replayDocs(saved?.origins), seen: replayDocs(saved?.seen), archives: server === saved?.server ? saved?.archives ?? {} : {}, remote: server === saved?.server ? readReplayDoc(saved?.remote) : emptyReplay(), loaded: true });
      if (privateBeforeLoad !== null) {
        const later = pending.splice(privateBeforeLoad);
        privateBeforeLoad = null;
        flushReplay();
        get().keepHere();
        pending.push(...later);
      }
      flushReplay();
      save();
    })();
    try { await loadPromise; } finally { loadPromise = null; }
  },
  record(track, ms, plays, at = Date.now()) {
    if (!useSettings.getState().recordListening) return;
    if (!Number.isFinite(ms) || ms < 0 || !Number.isFinite(at)) return;
    pending.push({ track, ms, plays, at });
    if (!get().loaded) { void get().load(); return; }
    soon();
  },
  useServer(server) {
    if (get().server === server) return;
    set({ server, remote: emptyReplay(), archives: {}, owner: undefined, origins: replayOrigins(get()) });
    if (get().loaded) save();
  },
  snapshot(name, owner) {
    if (!get().loaded) return null;
    flushReplay();
    const next = { ...get(), owner: owner ?? get().owner };
    if (save(next) === false) throw new Error("Replay could not be saved");
    if (next.owner !== get().owner) set({ owner: next.owner });
    return { at: get().at, epoch: get().epoch, name, buckets: combineBuckets(get().own, get().private, -1) };
  },
  take(doc, ownId) {
    const incoming = readReplayDoc(doc);
    const clock = Math.max(get().clock ?? 0, ...Object.values(incoming.devices).map((s) => s.at));
    delete incoming.devices[ownId];
    const key = get().server ?? "", beforeSeen = readReplayDoc(get().seen?.[key]); delete beforeSeen.devices[ownId];
    const seen = { ...get().seen, [key]: rememberRestoredReplay(beforeSeen, incoming, readReplayDoc(get().origins?.[key])) };
    const { remote, archives } = retainReplay(incoming, get().remote, get().archives);
    if (JSON.stringify(remote) === JSON.stringify(get().remote)) { if (clock > (get().clock ?? 0) || ownId !== get().owner || JSON.stringify(seen) !== JSON.stringify(get().seen)) { set({ clock, owner: ownId, seen }); save(); } return; }
    set({ remote, archives, clock, owner: ownId, seen }); save();
  },
  keepHere() {
    if (!get().loaded) { privateBeforeLoad = pending.length; void get().load(); return; }
    flushReplay(); const at = Math.max(Date.now(), get().at + 1, (get().clock ?? 0) + 1);
    const patch = { private: cloneBuckets(get().own), at, epoch: at, origins: replayOrigins(get()) };
    if (save({ ...get(), ...patch }) === false) throw new Error("Private Replay could not be saved");
    set(patch);
  },
  clear() {
    resetGeneration++;
    privateBeforeLoad = null;
    pending.length = 0;
    if (timer) clearTimeout(timer); timer = null;
    const at = Math.max(Date.now(), get().at + 1, (get().clock ?? 0) + 1);
    set({ own: [], remote: emptyReplay(), archives: {}, private: [], origins: {}, seen: {}, loaded: true, at, epoch: at }); save();
  },
}));

export function phoneReplayBuckets(shared: Parameters<typeof bucketsWithSnapshots>[1]): MonthBucket[] {
  const s = useReplay.getState();
  return bucketsWithSnapshots(s.own, shared, replayAfterRestore(s.remote, s.archives, readReplayDoc(s.origins?.[s.server ?? ""]), readReplayDoc(s.seen?.[s.server ?? ""])));
}
void useReplay.getState().load();
