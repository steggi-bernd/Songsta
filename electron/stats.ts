/**
 * Listening statistics.
 *
 * The renderer reports listened seconds per track on a play-event bus
 * (see src/lib/playEvents.ts); this module folds them into monthly buckets
 * persisted as the `listening-history` store:
 *
 *   listening-history.json = { state: { buckets: [MonthBucket] }, version: 1 }
 *   MonthBucket = {
 *     month, tracks: {id → {title, artist, thumb, ms, plays, lastAt}},
 *     artists: {lowercased name → {name, ms, plays}},
 *     albums: {album key → {name, artist, ms, plays}},
 *     hours: number[24] (listening ms per hour of day),
 *     days: {"YYYY-MM-DD": ms}
 *   }
 *
 * A "play" is credited once per listen, when listened time crosses
 * min(max(duration/2, 30s), 4min) — the mobile ListeningRecorder rule, so a
 * looped track earns hours but a single play. Nothing here is inferred
 * beyond what was actually reported — no fake numbers.
 *
 * Retention mirrors mobile: 36 monthly buckets, 600 tracks / 400 artists+albums
 * per bucket, lowest-listened entries pruned first.
 *
 * Replay is one store next to the library's: a backup carries it along.
 */
import { app } from "electron";
import * as fs from "fs";
import * as path from "path";
import * as persist from "./persist";
import { dropPendingListens, flushListens, flushListensSync, noteListen, remoteListensForReplay } from "./listens";
import type { Track } from "../src/types";
import { comebacksOf, newFacesOf, type Comeback, type NewFace } from "../src/lib/replayStories";
import { summarizeBuckets } from "../src/lib/replaySummary";
import { addReplaySpan, bucketsWithSnapshots, combineBuckets, emptyReplay, listeningSpans, mergeReplayDocs, readReplayBuckets, readReplayDoc, retainReplay, retainedReplay, type ReplayDoc, type ReplaySnapshot } from "../src/lib/replayStats";
import { rememberRestoredReplay, replayAfterRestore } from "./replay-restore";

export interface TrackEntry {
  title: string;
  artist: string;
  thumb: string;
  ms: number;
  plays: number;
  lastAt: number;
}
export interface NameEntry {
  name: string;
  artist?: string;
  /** Cover art — for albums the track's own artwork, for artists the artist photo. */
  thumb?: string;
  ms: number;
  plays: number;
}
export interface MonthBucket {
  month: string;
  tracks: Record<string, TrackEntry>;
  artists: Record<string, NameEntry>;
  albums: Record<string, NameEntry>;
  hours: number[];
  days: Record<string, number>;
  /** Historical phone plays whose actual duration was never recorded. */
  estimatedMs?: number;
  /** Independent of the bounded track list, so pruning never lowers total plays. */
  plays?: number;
}

export type ReplayPeriod = "month" | "lastMonth" | "year" | "all";

export interface ReplaySummary {
  totalMs: number;
  estimatedMs?: number;
  plays: number;
  /** the most listened, by time */
  tracks: (TrackEntry & { id: string })[];
  /** the most played, by plays (then time) */
  topPlayed: (TrackEntry & { id: string })[];
  /** every song of the period, by id: how long and how often (genres, formats and sources are worked out from the library) */
  every: { id: string; ms: number; plays: number }[];
  /** how many different songs, artists and albums */
  counts: { tracks: number; artists: number; albums: number };
  /** songs first heard in this period (nothing kept from before it had them) — the most listened first */
  fresh: (TrackEntry & { id: string })[];
  freshCount: number;
  artists: NameEntry[];
  albums: NameEntry[];
  hours: number[];
  days: { date: string; ms: number }[];
  period: ReplayPeriod;
  months: string[];
  /** songs back after a long pause (src/lib/replayStories.ts), the longest listened first */
  comebacks: Comeback[];
  /** artists heard for the first time in the period */
  newFaces: NewFace[];
  /** how many of each in all (the lists hold the first few) */
  comebackCount: number;
  newFaceCount: number;
  /** the period before (the month or the year before; none for all of it), when what's kept covers it whole */
  before?: PeriodBefore;
}

/** The period before, for Replay's comparisons (src/lib/replayLines.ts works out genres from the library). */
export interface PeriodBefore {
  /** "2026-10", or "2025" for a year */
  id: string;
  /** this period and the one before are both over (last month against the one before it) */
  complete: boolean;
  totalMs: number;
  activeDays: number;
  /** the most listened artists, most first */
  artists: NameEntry[];
  /** every song of it, by id: how long */
  every: { id: string; ms: number }[];
}

/** Where a month key ("2026-11") starts, local time. */
function monthStart(key: string): number {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, (m || 1) - 1, 1).getTime();
}

const PLAY_FLOOR_MS = 30_000;
const PLAY_CEILING_MS = 4 * 60 * 1000;
/** Retention mirrors mobile (ListeningStats prune): 36 months on disk. */
export const KEEP_MONTHS = 36;
const MAX_TRACKS = 600;
const MAX_NAMES = 400;
const FLUSH_EVERY_MS = 5000;

export const HISTORY_STORE = "listening-history";

let ready = false;
const open = new Map<string, MonthBucket>();
/** True when memory holds changes not yet written to the store. */
let dirty = false;
let loaded = false;
interface ReplayState {
  server: string;
  remote: ReplayDoc;
  own?: ReplaySnapshot;
  private: Record<string, MonthBucket[]>;
  clock?: number;
  archives?: Record<string, MonthBucket[]>;
  epochs?: Record<string, number>;
  owner?: string;
  imported?: MonthBucket[];
  origins?: Record<string, ReplayDoc>;
  seen?: Record<string, ReplayDoc>;
}
let replayState: ReplayState | null = null;
function replayStateOf(): ReplayState {
  if (!replayState) {
    const raw = persist.readData("replay-state") as Partial<ReplayState> | null;
    replayState = { server: typeof raw?.server === "string" ? raw.server : "", remote: readReplayDoc(raw?.remote), private: raw?.private ?? {}, own: raw?.own, clock: raw?.clock, archives: raw?.archives ?? {}, epochs: raw?.epochs ?? {}, owner: raw?.owner, imported: raw?.imported === undefined ? undefined : readReplayBuckets(raw.imported, true), origins: raw?.origins ?? {}, seen: raw?.seen ?? {} };
  }
  return replayState;
}

function rememberPublishedOrigin(state: ReplayState): void {
  if (!state.server || !state.owner || !state.own) return;
  state.origins = { ...state.origins, [state.server]: mergeReplayDocs(readReplayDoc(state.origins?.[state.server]), readReplayDoc({ devices: { [state.owner]: { ...state.own, epoch: state.epochs?.[state.server] ?? 0 } } })) };
}

function ownReplayBuckets(): MonthBucket[] {
  loadAll();
  const remote: MonthBucket[] = [];
  for (const l of remoteListensForReplay()) addReplaySpan(remote, { ...l, thumb: "" }, l.ms, 1, l.at);
  return combineBuckets([...open.values()], remote, -1);
}

function replayBuckets(): MonthBucket[] {
  const state = replayStateOf();
  const remote = replayAfterRestore(state.remote, state.archives, readReplayDoc(state.origins?.[state.server]), readReplayDoc(state.seen?.[state.server]));
  if (!Object.keys(remote.devices).length) return [...open.values()];
  return bucketsWithSnapshots(ownReplayBuckets(), remoteListensForReplay(), remote);
}

/** Replay publications are committed one at a time. A failed write never advances the cached epoch,
 * and a response from an old service cannot publish into a later service's state. */
let replayWriting: Promise<void> = Promise.resolve();
let replayGeneration = 0;
function changeReplay<T>(change: (state: ReplayState) => T | Promise<T>): Promise<T> {
  const generation = replayGeneration;
  const run = replayWriting.then(async () => {
    if (generation !== replayGeneration) throw new Error("Replay was reset");
    const state: ReplayState = JSON.parse(JSON.stringify(replayStateOf()));
    const before = JSON.stringify(state);
    const value = await change(state);
    if (generation !== replayGeneration) throw new Error("Replay was reset");
    if (JSON.stringify(state) !== before) await persist.writeData("replay-state", state);
    if (generation !== replayGeneration) throw new Error("Replay was reset");
    replayState = state;
    return value;
  });
  replayWriting = run.then(() => undefined, () => undefined);
  return run;
}

async function committedOwnHistory(): Promise<MonthBucket[]> {
  const own = ownReplayBuckets();
  const history = JSON.parse(JSON.stringify(envelopePayload()));
  // A shared snapshot must never outlive its local source: after a crash,
  // an older history would otherwise replace already-published listening time.
  // Capture before awaiting so ticks arriving during the write go to the next snapshot.
  await flushListens();
  await persist.writeData(HISTORY_STORE, history);
  return own;
}

/** Only this device's measured totals travel. Imported plays are excluded before sharing. */
export function readReplay(server: string, name: string, owner?: string): Promise<ReplaySnapshot> {
  if (!ready) initStats();
  return changeReplay(async (state) => {
    const own = await committedOwnHistory();
    if (state.server !== server) { rememberPublishedOrigin(state); state.server = server; state.remote = emptyReplay(); state.archives = {}; state.own = undefined; state.owner = undefined; }
    if (owner) state.owner = owner;
    if (!state.epochs?.[server]) { state.epochs = { ...state.epochs, [server]: Math.max(Date.now(), (state.clock ?? 0) + 1) }; state.own = undefined; }
    const cursor = persist.readData("listen-sync") as { state?: { byServer?: Record<string, { floor?: number }> } } | null;
    if (!state.private[server] && state.imported === undefined && (cursor?.state?.byServer?.[server]?.floor ?? 0) > 0) {
      state.private[server] = own;
      state.epochs = { ...state.epochs, [server]: Math.max(Date.now(), (state.clock ?? 0) + 1) };
    }
    const buckets = combineBuckets(own, state.private[server] ?? state.imported ?? [], -1);
    const clean = readReplayDoc({ devices: { own: { at: 1, name, buckets } } }).devices.own;
    const old = state.own;
    if (!old || old.name !== name || JSON.stringify(old.buckets) !== JSON.stringify(clean.buckets)) state.own = { ...clean, at: Math.max(Date.now(), (old?.at ?? 0) + 1, (state.clock ?? 0) + 1) };
    return { ...state.own!, epoch: state.epochs?.[server] ?? 0 };
  });
}

export function takeReplay(server: string, doc: unknown, ownId: string): Promise<boolean> {
  return changeReplay((state) => {
    if (state.server !== server) return false;
    state.owner = ownId;
    const incoming = readReplayDoc(doc);
    state.clock = Math.max(state.clock ?? 0, ...Object.values(incoming.devices).map((s) => s.at));
    delete incoming.devices[ownId];
    const beforeSeen = readReplayDoc(state.seen?.[server]); delete beforeSeen.devices[ownId];
    const seen = rememberRestoredReplay(beforeSeen, incoming, readReplayDoc(state.origins?.[server]));
    const { remote, archives } = retainReplay(incoming, state.remote, state.archives);
    const changed = JSON.stringify(remote) !== JSON.stringify(state.remote) || JSON.stringify(archives) !== JSON.stringify(state.archives) || JSON.stringify(seen) !== JSON.stringify(beforeSeen);
    state.remote = remote; state.archives = archives;
    state.seen = { ...state.seen, [server]: seen };
    return changed;
  });
}

/** Plays explicitly removed from sharing remain private, including their measured totals. */
export function keepReplayHere(server: string): Promise<void> {
  return changeReplay(async (state) => {
    rememberPublishedOrigin(state);
    state.private[server] = await committedOwnHistory();
    state.epochs = { ...state.epochs, [server]: Math.max(Date.now(), (state.clock ?? 0) + 1) };
    state.own = undefined;
  });
}
let flushTimer: NodeJS.Timeout | null = null;
/**
 * Play-count rule state, per mobile's ListeningRecorder: one play per track
 * once `playedMs >= min(max(duration/2, 30s), 4min)`. `ruleMs` accumulates
 * this listen; `ruleCounted` marks it credited. Both reset on track start
 * (see noteTrackStart) so replays count again but loops don't inflate.
 */
const ruleMs = new Map<string, number>();
const ruleCounted = new Set<string>();

/** A new listen of this track began — re-arm the one-play rule. */
export function noteTrackStart(trackId: string): void {
  if (!trackId) return;
  ruleMs.delete(trackId);
  ruleCounted.delete(trackId);
}

function monthKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function lastMonthKey(): string {
  // From the first of the month: on the 31st, going back a month by setMonth lands in this month again.
  const d = new Date();
  return monthKey(new Date(d.getFullYear(), d.getMonth() - 1, 1));
}

function newBucket(month: string): MonthBucket {
  return { month, tracks: {}, artists: {}, albums: {}, hours: new Array(24).fill(0), days: {}, plays: 0 };
}

function coerceBucket(raw: any): MonthBucket | null {
  if (!raw || typeof raw !== "object" || !/^\d{4}-\d{2}$/.test(String(raw.month ?? ""))) return null;
  const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
  const rec = <T>(v: unknown): Record<string, T> => {
    const out: Record<string, T> = {};
    if (v && typeof v === "object" && !Array.isArray(v)) {
      for (const [k, e] of Object.entries(v as Record<string, any>)) {
        const t = (e?.title ?? e?.name) as unknown;
        if (typeof t === "string" && typeof e?.ms === "number") {
          out[k] = {
            title: String(t), name: String(e?.name ?? t), artist: e?.artist,
            thumb: typeof e?.thumb === "string" ? e.thumb : undefined,
            ms: num(e.ms), plays: num(e.plays), lastAt: num(e.lastAt),
          } as unknown as T;
        }
      }
    }
    return out;
  };
  const tracks = rec<TrackEntry>(raw.tracks);
  return {
    month: raw.month,
    tracks,
    plays: typeof raw.plays === "number" ? num(raw.plays) : Object.values(tracks).reduce((sum, t) => sum + t.plays, 0),
    estimatedMs: num(raw.estimatedMs),
    artists: rec<NameEntry>(raw.artists),
    albums: rec<NameEntry>(raw.albums),
    hours: Array.isArray(raw.hours) && raw.hours.length === 24 ? raw.hours.map(num) : new Array(24).fill(0),
    days: Object.fromEntries(
      Object.entries(raw.days && typeof raw.days === "object" && !Array.isArray(raw.days) ? raw.days : {})
        .filter(([d, ms]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && typeof ms === "number")
        .map(([d, ms]) => [d, num(ms)])
    ),
  };
}

/** Read the persisted bucket set once. */
function loadAll(): void {
  if (loaded) return;
  loaded = true;
  const raw = persist.readData(HISTORY_STORE) as { state?: { buckets?: unknown } } | null;
  const buckets = raw?.state?.buckets;
  for (const b of Array.isArray(buckets) ? buckets : []) {
    const clean = coerceBucket(b);
    if (clean) open.set(clean.month, clean);
  }
}

function envelopePayload(): { state: { buckets: MonthBucket[] }; version: number } {
  const buckets = [...open.values()].sort((a, b) => (a.month < b.month ? -1 : 1));
  return { state: { buckets }, version: 1 };
}

/** Drop months past the retention horizon; the next flush writes the result. */
function pruneOldBuckets(): void {
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - KEEP_MONTHS);
  const cutoffKey = monthKey(cutoff);
  for (const month of [...open.keys()]) {
    if (month < cutoffKey) {
      open.delete(month);
      markDirty();
    }
  }
}

function markDirty(): void { dirty = true; }

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flush();
  }, FLUSH_EVERY_MS);
}

async function flush(): Promise<void> {
  if (!ready || !dirty) return;
  pruneOldBuckets();
  dirty = false;
  await writeStore();
}

/**
 * Write the whole bucket set. One file per flush (not per month) keeps the
 * store self-consistent: a partial write can never leave months half-applied.
 */
async function writeStore(): Promise<void> {
  const generation = replayGeneration;
  try {
    await persist.writeData(HISTORY_STORE, envelopePayload());
  } catch (err) {
    if (generation === replayGeneration) dirty = true;
    console.warn("[bytune] stats flush failed:", err instanceof Error ? err.message : err);
  }
}

/** Discard cached history before the store is deleted; never flush it back. */
export function resetStats(): void {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = null;
  dropPendingListens();
  dirty = false;
  open.clear();
  loaded = false;
  replayState = null;
  replayGeneration++;
  ruleMs.clear();
  ruleCounted.clear();
}

export function initStats(): void {
  if (ready) return;
  ready = true;
  loadAll();
  migrateLegacyStats();
}

/**
 * One-time import of the pre-store monthly files. Replay used to live in
 * loose `data/stats/<YYYY-MM>.json` files. Any such files still on disk are
 * folded into the store here.
 *
 * The directory is consumed after a successful import: a "Reset app data"
 * empties the store, and an unconsumed legacy copy would then resurrect the
 * exact history the user just asked to erase. Live months always win, so a
 * partially-synced history is never regressed by an older snapshot.
 */
function migrateLegacyStats(): void {
  // `userData/data/stats` is where the monthly files lived; the nested
  // `userData/data/data/stats` is the same folder preserved from an older
  // userData layout that ended up inside the current one.
  const roots = [
    path.join(app.getPath("userData"), "data", "stats"),
    path.join(app.getPath("userData"), "data", "data", "stats"),
  ];
  for (const dir of roots) {
    let files: string[];
    try {
      files = fs.readdirSync(dir).filter((f) => /^\d{4}-\d{2}\.json$/.test(f));
    } catch {
      continue; // no legacy copy here
    }
    let imported = 0;
    for (const f of files) {
      try {
        const clean = coerceBucket(JSON.parse(fs.readFileSync(path.join(dir, f), "utf-8")));
        if (!clean || open.has(clean.month)) continue;
        pruneBucket(clean);
        open.set(clean.month, clean);
        imported += 1;
      } catch {
        /* unreadable file — skip it */
      }
    }
    if (imported === 0) continue;
    dirty = true;
    // Synchronous, and before the legacy dir is removed.
    try {
      persist.writeDataSync(HISTORY_STORE, envelopePayload());
      dirty = false;
    } catch (err) {
      console.warn("[bytune] stats recovery flush failed:", err instanceof Error ? err.message : err);
      continue; // Keep the only durable copy until the migrated store has been committed.
    }
    fs.rmSync(dir, { recursive: true, force: true });
    console.log(`[bytune] recovered ${imported} Replay month(s) from legacy stats files`);
  }
}

/** Fold one span of listening into the buckets. */
export function recordListening(track: Track, listenedMs: number, at = new Date()): void {
  for (const span of listeningSpans(listenedMs, at.getTime())) recordListeningSpan(track, span.ms, new Date(span.at));
}

/** Metadata such as the artist "constructor" is an ordinary dictionary key. */
function rowOf<T>(rows: Record<string, T>, key: string, make: () => T): T {
  if (!Object.hasOwn(rows, key)) Object.defineProperty(rows, key, { value: make(), enumerable: true, writable: true, configurable: true });
  return rows[key];
}

function recordListeningSpan(track: Track, listenedMs: number, at: Date): void {
  if (!ready || !track?.id || listenedMs <= 0) return;
  loadAll();
  const month = monthKey(at);
  const b = open.get(month) ?? newBucket(month);
  open.set(month, b);
  const day = `${month}-${String(at.getDate()).padStart(2, "0")}`;

  const t = rowOf(b.tracks, track.id, () => ({
    title: track.title,
    artist: track.artist,
    thumb: track.thumb,
    ms: 0,
    plays: 0,
    lastAt: 0,
  }));
  t.title = track.title;
  t.artist = track.artist;
  if (track.thumb) t.thumb = track.thumb;
  t.ms += listenedMs;
  t.lastAt = at.getTime();

  const key = (track.artist || "Unknown artist").toLowerCase();
  const a = rowOf(b.artists, key, () => ({ name: track.artist || "Unknown artist", ms: 0, plays: 0 }));
  a.name = track.artist || "Unknown artist";
  a.ms += listenedMs;

  if (track.album) {
    const ak = `${track.album.toLowerCase()}|${key}`;
    const al = rowOf(b.albums, ak, () => ({ name: track.album!, artist: track.artist, ms: 0, plays: 0 }));
    al.ms += listenedMs;
    // A track's artwork is its album's cover — the cheapest honest source.
    if (!al.thumb && track.thumb) al.thumb = track.thumb;
  }

  b.hours[at.getHours()] += listenedMs;
  b.days[day] = (b.days[day] ?? 0) + listenedMs;

  // Play credit (mobile rule): a single play once this listen crosses
  // min(max(duration/2, floor), ceiling). ms always accrues; plays don't
  // inflate on loops — a 1-hour loop is 1 play, not 120.
  if (!ruleCounted.has(track.id)) {
    const listened = (ruleMs.get(track.id) ?? 0) + listenedMs;
    ruleMs.set(track.id, listened);
    const durMs = track.duration > 0 ? track.duration * 1000 : PLAY_FLOOR_MS;
    const threshold = Math.min(Math.max(durMs / 2, PLAY_FLOOR_MS), PLAY_CEILING_MS);
    if (listened >= threshold) {
      ruleCounted.add(track.id);
      // The listening history's line for it, stamped with when the listen began.
      noteListen(track, at.getTime() - listened);
      t.plays += 1;
      b.plays = (b.plays ?? 0) + 1;
      a.plays += 1;
      if (track.album) b.albums[`${track.album.toLowerCase()}|${key}`].plays += 1;
    }
  }

  dirty = true;
  pruneBucket(b);
  scheduleFlush();
}

/**
 * Plays counted on another device (the shared listening history, src/lib/listenSync.ts), folded in
 * the way that device counted them: a play each, the song's length as the time listened.
 */
export function recordRemotePlays(listens: { at: number; id: string; title: string; artist: string; album?: string; ms: number; thumb?: string }[]): void {
  if (!ready || !listens.length) return;
  loadAll();
  const touched = new Set<MonthBucket>();
  for (const l of listens) {
    const at = new Date(l.at);
    const month = monthKey(at);
    const b = open.get(month) ?? newBucket(month);
    open.set(month, b);
    touched.add(b);
    const ms = Math.max(0, l.ms);
    const day = `${month}-${String(at.getDate()).padStart(2, "0")}`;
    const t = rowOf(b.tracks, l.id, () => ({ title: l.title, artist: l.artist, thumb: l.thumb ?? "", ms: 0, plays: 0, lastAt: 0 }));
    if (!t.thumb && l.thumb) t.thumb = l.thumb;
    t.ms += ms;
    t.plays += 1;
    b.plays = (b.plays ?? 0) + 1;
    t.lastAt = Math.max(t.lastAt, l.at);
    const key = (l.artist || "Unknown artist").toLowerCase();
    const a = rowOf(b.artists, key, () => ({ name: l.artist || "Unknown artist", ms: 0, plays: 0 }));
    a.ms += ms;
    a.plays += 1;
    if (l.album) {
      const al = rowOf(b.albums, `${l.album.toLowerCase()}|${key}`, () => ({ name: l.album!, artist: l.artist, ms: 0, plays: 0 }));
      al.ms += ms;
      al.plays += 1;
      if (!al.thumb && l.thumb) al.thumb = l.thumb;
    }
    b.hours[at.getHours()] += ms;
    b.days[day] = (b.days[day] ?? 0) + ms;
  }
  for (const b of touched) pruneBucket(b);
  dirty = true;
  scheduleFlush();
}

/**
 * Plays and last-played time per track id over the whole kept history — the
 * "most played" input for artist pages, home mixes and smart playlists.
 */
export function playCounts(): Record<string, { plays: number; lastAt: number }> {
  if (!ready) initStats();
  const out: Record<string, { plays: number; lastAt: number }> = {};
  for (const bucket of open.values()) {
    for (const [id, t] of Object.entries(bucket.tracks)) {
      const cur = rowOf(out, id, () => ({ plays: 0, lastAt: 0 }));
      cur.plays += t.plays;
      cur.lastAt = Math.max(cur.lastAt, t.lastAt);
    }
  }
  return out;
}

export function summary(period: ReplayPeriod): ReplaySummary {
  if (!ready) initStats();
  return summarizeBuckets(replayBuckets(), period);
}

/** Synchronous persist for shutdown paths: `before-quit` cannot await. */
export function flushSync(): void {
  flushListensSync();
  if (!ready || !dirty) return;
  dirty = false;
  try {
    persist.writeDataSync(HISTORY_STORE, envelopePayload());
  } catch (err) {
    dirty = true;
    console.warn("[bytune] stats flush failed:", err instanceof Error ? err.message : err);
  }
}

/** Trim one bucket to the retention caps (lowest-listened entries go first). */
function pruneBucket(b: MonthBucket): void {
  const trim = <T>(rec: Record<string, T>, max: number, msOf: (v: T) => number): void => {
    const keys = Object.keys(rec);
    if (keys.length <= max) return;
    keys
      .sort((x, y) => msOf(rec[x]) - msOf(rec[y]))
      .slice(0, keys.length - max)
      .forEach((k) => delete rec[k]);
  };
  trim(b.tracks, MAX_TRACKS, (t) => t.ms);
  trim(b.artists, MAX_NAMES, (a) => a.ms);
  trim(b.albums, MAX_NAMES, (a) => a.ms);
}

/** Read every monthly bucket (for backup export). */
export function exportAll(): MonthBucket[] {
  if (!ready) initStats();
  return [...open.values()].sort((a, b) => (a.month < b.month ? -1 : 1));
}

/** Portable provenance, with no login or pairing credentials. Restored time remains local. */
export function replayForBackup(): { owner?: string; [key: string]: unknown } {
  if (!ready) initStats();
  const state = replayStateOf(), origins = { ...state.origins };
  if (state.server && state.owner && state.own) origins[state.server] = mergeReplayDocs(readReplayDoc(origins[state.server]), readReplayDoc({ devices: { [state.owner]: { ...state.own, epoch: state.epochs?.[state.server] ?? 0 } } }));
  return JSON.parse(JSON.stringify({ owner: state.owner, server: state.server, remote: state.remote, archives: state.archives, clock: state.clock, own: ownReplayBuckets(), origins, seen: state.seen }));
}

/** Prepare both files without changing memory or disk. Old exports did not carry provenance. */
export function replayFilesFromBackup(buckets: MonthBucket[], raw: unknown): { history: unknown; replay: ReplayState; months: number } {
  const clean = new Map<string, MonthBucket>();
  for (const candidate of buckets.slice(-KEEP_MONTHS)) { const b = coerceBucket(candidate); if (b) { pruneBucket(b); clean.set(b.month, b); } }
  const saved = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const server = typeof saved.server === "string" ? saved.server : "";
  const own = readReplayBuckets(Array.isArray(saved.own) ? saved.own : [...clean.values()], true);
  const origins: Record<string, ReplayDoc> = {};
  if (saved.origins && typeof saved.origins === "object" && !Array.isArray(saved.origins)) for (const [key, value] of Object.entries(saved.origins)) if (!["__proto__", "constructor", "prototype"].includes(key)) origins[key] = readReplayDoc(value);
  const seen: Record<string, ReplayDoc> = {};
  if (saved.seen && typeof saved.seen === "object" && !Array.isArray(saved.seen)) for (const [key, value] of Object.entries(saved.seen)) if (!["__proto__", "constructor", "prototype"].includes(key)) seen[key] = readReplayDoc(value);
  const archives: Record<string, MonthBucket[]> = {};
  if (saved.archives && typeof saved.archives === "object" && !Array.isArray(saved.archives)) for (const [key, value] of Object.entries(saved.archives)) if (!["__proto__", "constructor", "prototype"].includes(key)) archives[key] = readReplayBuckets(value, true);
  const remote = readReplayDoc(saved.remote), clock = Math.max(Number.isFinite(saved.clock) ? Number(saved.clock) : 0, ...Object.values(remote.devices).map(s => s.at));
  const epoch = Math.max(Date.now(), clock + 1);
  const replay: ReplayState = { server, remote, archives, origins, seen, imported: own, clock, private: {}, epochs: server ? { [server]: epoch } : {} };
  return { history: { state: { buckets: [...clean.values()] }, version: 1 }, replay, months: clean.size };
}

export function reloadStatsAfterRestore(): void { resetStats(); loadAll(); }

/** Replace all monthly buckets (backup import — caller validates). */
export function importAll(buckets: MonthBucket[]): void {
  if (!ready) initStats();
  open.clear();
  dirty = false;
  ruleMs.clear();
  ruleCounted.clear();
  for (const b of buckets) {
    const clean = coerceBucket(b);
    if (!clean) continue;
    pruneBucket(clean);
    open.set(clean.month, clean);
  }
  pruneOldBuckets();
  dirty = true;
  void writeStore();
}
