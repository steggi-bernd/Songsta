/**
 * What was played, song by song, for Replay (screens/ReplayScreen.tsx): each listen that counted as
 * a play, with its moment and the song's length.
 *
 *  - This phone's own plays, from the day this exists.
 *  - With a sync service, the other devices' too (the computer's, mostly): the listening history all
 *    devices share (lib/listenSync.ts). This phone sends its plays and takes the others' in, so Replay
 *    counts every play everywhere; how far it sent and read is kept per sync service.
 */
import { create } from "zustand";
import { listenKey, type ListenDevice, type SharedListen, type Track, type WireListen } from "../shared";
import { readJson, writeJson } from "../storage";
import { useSettings } from "./settings";
import { useReplay } from "./replay";

const FILE = "listens.json";
const SHARED_FILE = "listens-shared.json";
/** Roughly five years of heavy listening on this phone; the oldest go first. */
const KEPT = 40_000;
/** The other devices' plays: a computer plays more. */
const KEPT_SHARED = 150_000;
/** The others' plays are written after this long, together. */
const WRITE_AFTER_MS = 4000;

export interface PhoneListen {
  /** Original source retained on restore, without re-uploading its old rows. */
  originDevice?: string;
  id: string;
  at: number;
  /** the song's length, ms */
  ms: number;
  /** Present on measured aggregates; journal rows always represent one play. */
  plays?: number;
  title: string;
  artist: string;
  album?: string;
  thumb?: string;
  /** another device's play: which device, and what it's called */
  device?: string;
  deviceName?: string;
}

interface SharedSaved {
  /** the sync service these were read from (its server key); another one starts over */
  server?: string;
  /** how many of this phone's plays (the ones kept, oldest first) the service has */
  sentCount?: number;
  /** this phone's plays before this place were taken off the service on asking: never sent again */
  sentFloor?: number;
  /** how far the shared history was read (the service's count) */
  readUpTo: number;
  /** the version (generation) of the service's history read to its end: another one is read afresh */
  generation?: string;
  listens: PhoneListen[];
}

interface ListensState {
  /** this phone's plays, in the order they counted */
  listens: PhoneListen[];
  /** the other devices' plays, from the shared history */
  shared: PhoneListen[];
  server?: string;
  /**
   * How many of this phone's plays, from the oldest kept, the service has. By place, not by moment:
   * one play stamped by a clock that ran ahead doesn't hold back the ones after it.
   */
  sentCount: number;
  /** this phone's plays before this place were taken off the service on asking (sync.ts removeSharedListens): never sent again */
  sentFloor: number;
  readUpTo: number;
  /** the version (generation) of the service's history read to its end */
  generation: string | null;
  /** the sync service keeps no shared history (one from before 1.8) */
  missing: boolean;
  loaded: boolean;
  load(): Promise<void>;
  /** This phone's plays were taken off the sync service: none of those so far goes there again. */
  keepOwnHere(): void;
  /** "Delete" (Settings → Network & privacy): every play kept on this phone, its own and the others', goes. */
  clearAll(): void;
  note(track: Track, at: number): void;
  /** Linked to this sync service: another one starts the shared history over. */
  useServer(server: string): void;
  /** This phone's plays the service doesn't have yet, in the order they counted. */
  pending(max: number): WireListen[];
  /** The service has them, up to and with this one. */
  markSent(last: { at: number; id: string }): void;
  /** The other devices' plays from the service, and how far that reads; with startOver, read it all again and send this phone's plays again. */
  take(listens: SharedListen[], devices: Record<string, ListenDevice>, upTo: number, startOver?: boolean): void;
  setMissing(missing: boolean): void;
  /** The version of the history read to its end, and the one being read afresh right now. */
  versionRead(): { read: string | null; afresh: string | null };
  /** Another version of the service's history: read it from its start; this phone's plays go again. What came in stays. */
  readAfresh(generation: string): void;
  /** That version read to its end. */
  readThrough(generation: string): void;
}

let sharedKeys: Set<string> | null = null;
/** the version of the shared history being read afresh, from its start */
let afresh: string | null = null;
let writeTimer: ReturnType<typeof setTimeout> | null = null;
let loading: Promise<void> | null = null;
let resetGeneration = 0;
/** Number of not-yet-loaded plays present when "keep here" was requested. */
let privateBeforeLoad: number | null = null;

function saveShared(): void {
  if (writeTimer) return;
  writeTimer = setTimeout(() => {
    writeTimer = null;
    const { server, sentCount, sentFloor, readUpTo, generation, shared } = useListens.getState();
    writeJson(SHARED_FILE, { server, sentCount, sentFloor, readUpTo, ...(generation ? { generation } : {}), listens: shared } satisfies SharedSaved);
  }, WRITE_AFTER_MS);
}

/** Listeners for a play noted here: the sync sends it out (sync.ts). */
const noted = new Set<() => void>();
export function onListenNoted(listener: () => void): () => void {
  noted.add(listener);
  return () => noted.delete(listener);
}

export const useListens = create<ListensState>((set, get) => ({
  listens: [],
  shared: [],
  sentCount: 0,
  sentFloor: 0,
  readUpTo: 0,
  generation: null,
  missing: false,
  loaded: false,
  async load() {
    if (get().loaded) return;
    if (loading) return loading;
    const generation = resetGeneration;
    const task = (async () => {
      const [saved, shared] = await Promise.all([readJson<PhoneListen[]>(FILE), readJson<SharedSaved>(SHARED_FILE)]);
      if (generation !== resetGeneration) return;
      const savedListens = Array.isArray(saved) ? saved : [];
      const pendingCount = get().listens.length;
      const privateThrough = privateBeforeLoad;
      privateBeforeLoad = null;
      // Listens noted before the files were read stay, after what was saved.
      set((s) => {
        const listens = [...savedListens, ...s.listens];
        const sentCount = typeof shared?.sentCount === "number" && shared.sentCount >= 0 ? Math.floor(shared.sentCount) : 0;
        const sentFloor = typeof shared?.sentFloor === "number" && shared.sentFloor >= 0 ? Math.floor(shared.sentFloor) : 0;
        // More sent than there are: the plays here were lost; what's here goes again (kept once there).
        const lost = sentCount > listens.length || sentFloor > listens.length;
        const floor = Math.max(lost ? 0 : sentFloor, privateThrough === null ? 0 : savedListens.length + privateThrough);
        const server = s.server ?? shared?.server;
        const sameServer = server === shared?.server;
        return {
          listens,
          shared: sameServer && Array.isArray(shared?.listens) ? shared.listens : [],
          server,
          sentCount: Math.max(floor, sameServer && !lost ? sentCount : 0),
          sentFloor: floor,
          readUpTo: sameServer && typeof shared?.readUpTo === "number" ? shared.readUpTo : 0,
          generation: sameServer && typeof shared?.generation === "string" && shared.generation ? shared.generation : null,
          loaded: true,
        };
      });
      sharedKeys = null;
      if (pendingCount) writeJson(FILE, get().listens);
      if (privateThrough !== null || get().server !== shared?.server) saveShared();
    })();
    loading = task;
    try { await task; } finally { if (loading === task) loading = null; }
  },
  keepOwnHere() {
    useReplay.getState().keepHere();
    if (!get().loaded) { privateBeforeLoad = get().listens.length; void get().load(); return; }
    const n = get().listens.length;
    set((s) => ({ sentFloor: n, sentCount: Math.max(s.sentCount, n) }));
    saveShared();
  },
  clearAll() {
    resetGeneration++;
    privateBeforeLoad = null;
    useReplay.getState().clear();
    sharedKeys = null;
    // How far the shared history was read stays: what's gone doesn't come in again.
    set({ listens: [], shared: [], sentCount: 0, sentFloor: 0, loaded: true });
    writeJson(FILE, []);
    saveShared();
  },
  note(track, at) {
    // Plays aren't kept while that's switched off (Settings → Network & privacy).
    if (!useSettings.getState().recordListening) return;
    const listen: PhoneListen = { id: track.id, at, ms: Math.round((track.duration || 0) * 1000), title: track.title, artist: track.artist, album: track.album, thumb: track.thumb };
    const all = [...get().listens, listen];
    // The oldest go first; the place of what was sent moves with them.
    const dropped = Math.max(0, all.length - KEPT);
    const listens = dropped ? all.slice(dropped) : all;
    set((s) => ({ listens, sentCount: Math.max(0, s.sentCount - dropped), sentFloor: Math.max(0, s.sentFloor - dropped) }));
    if (get().loaded) writeJson(FILE, listens);
    if (dropped) saveShared();
    for (const listener of noted) listener();
  },
  useServer(server) {
    if (get().server === server) return;
    // Another service, or another profile at the same computer: it hasn't got this phone's plays, and it's
    // read from the start. What came from the old one goes: it may be somebody else's history, and the
    // new one brings back what's theirs to bring (Codex's review, 2026-11-30: another profile's play stayed
    // in Replay). This phone's own plays stay. Those taken off a service on asking stay off every one: off,
    // then to another profile and back, and they were waiting to go up again (Codex's second review).
    sharedKeys = null;
    set((s) => ({ server, shared: [], sentCount: s.sentFloor, readUpTo: 0, generation: null }));
    afresh = null;
    if (get().loaded) saveShared();
  },
  pending(max) {
    const from = Math.max(get().sentCount, get().sentFloor);
    return get()
      .listens.slice(from, from + max)
      .map((l) => ({ at: l.at, id: l.id, title: l.title, artist: l.artist, ...(l.album ? { album: l.album } : {}), ms: l.ms, ...(l.thumb && /^https?:\/\//i.test(l.thumb) ? { thumb: l.thumb } : {}) }));
  },
  markSent(last) {
    // Found by itself, as the oldest may have gone while it was on its way.
    const { listens, sentCount, sentFloor } = get();
    for (let i = listens.length - 1; i >= Math.max(sentCount, sentFloor); i--) {
      if (listens[i].at === last.at && listens[i].id === last.id) {
        set({ sentCount: i + 1 });
        saveShared();
        return;
      }
    }
  },
  take(listens, devices, upTo, startOver) {
    if (startOver) {
      // The service started over: it reads from the start and gets this phone's plays again, apart from
      // the ones taken off it on asking.
      set((s) => ({ readUpTo: 0, sentCount: s.sentFloor, missing: false }));
      saveShared();
      return;
    }
    sharedKeys ??= new Set([...get().shared.map((l) => listenKey(l.device ?? "", l)), ...get().listens.filter(l => l.originDevice).map(l => listenKey(l.originDevice!, l))]);
    const keys = sharedKeys;
    const fresh: PhoneListen[] = [];
    for (const l of listens) {
      const key = listenKey(l.device, l);
      if (keys.has(key)) continue;
      keys.add(key);
      fresh.push({ id: l.id, at: l.at, ms: l.ms, title: l.title, artist: l.artist, ...(l.album ? { album: l.album } : {}), ...(l.thumb ? { thumb: l.thumb } : {}), device: l.device, deviceName: devices[l.device]?.name ?? "" });
    }
    set((s) => ({ shared: fresh.length ? [...s.shared, ...fresh].slice(-KEPT_SHARED) : s.shared, readUpTo: upTo, missing: false }));
    saveShared();
  },
  setMissing(missing) {
    if (get().missing !== missing) set({ missing });
  },
  versionRead: () => ({ read: get().generation, afresh }),
  readAfresh(generation) {
    afresh = generation;
    set((s) => ({ readUpTo: 0, sentCount: s.sentFloor, missing: false }));
    saveShared();
  },
  readThrough(generation) {
    if (afresh === generation) afresh = null;
    set({ generation });
    saveShared();
  },
}));

export interface ReplayTop {
  name: string;
  sub: string;
  thumb: string;
  coverFallbacks?: string[];
  ms: number;
  plays: number;
  /** a song's id, for playing it */
  id?: string;
}

export interface ReplaySummary {
  totalMs: number;
  estimatedMs?: number;
  plays: number;
  tracks: ReplayTop[];
  albums: ReplayTop[];
  artists: ReplayTop[];
  /** up to twelve stretches of the period, for the pulse */
  pulse: { label: string; ms: number }[];
  /** listened per hour of the day, and per weekday (Monday first) */
  hours: number[];
  weekdays: number[];
  /** how many different songs and artists */
  counts: { tracks: number; artists: number };
}

// Read once at the start, so the first listen noted is written after what was saved.
void useListens.getState().load();
