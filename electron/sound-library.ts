/**
 * Sound facts share the full-song FFmpeg stream and SQLite commit with Song DNA.
 * The compatible JSON cache (analysis-cache/sound.json) is a recoverable view:
 * deleting it republishes facts from SQLite without decoding the song again.
 * A changed file or analysis version is measured again. The renderer receives
 * sound:facts and sound:updated as before.
 */
import { app } from "electron";
import * as fs from "fs";
import * as path from "path";
import { readLocalLibrary, type LocalTrack } from "./local-library";
import { knownAway } from "./reach";
import * as persist from "./persist";
import { ffmpegStatus } from "./transcode";
import type { SoundFacts } from "./sound-analysis";
import { SOUND_ANALYSIS_VERSION } from "./key-analysis";
import { cancelPassageScan, configurePassageAnalysis, scanPassages } from "./passage-library";
import { songsById } from "./song-index";
import type { AnalysedSound, IndexTrack } from "./passage-worker";

/** JSON format version; the measurement algorithm has its own analysisVersion. */
const VERSION = 1;

interface Entry extends SoundFacts {
  sig: string;
}

export interface SoundStatus {
  enabled: boolean;
  ffmpeg: boolean;
  /** songs measured (of the local songs) */
  done: number;
  total: number;
  running: boolean;
  /** server songs measured from a stretch of them */
  server?: number;
}

let entries: Map<string, Entry> | null = null;
/**
 * Songs that can't be measured, so they aren't tried at every start and the count gets to its end (a
 * song left out of it kept the progress short of done for good): a file FFmpeg can't read, a server
 * song whose stretch is empty or unreadable. "<signature>@<when>|<why>" for a local file, tried again
 * once the file changes; "server@<when>|<why>" for a server song; either tried again after a month, or
 * when "Try again" is pressed.
 */
const skipped = new Map<string, string>();
const SKIPPED_FOR_MS = 30 * 86_400_000;
/** Why a song can't be measured, as Settings says it. */
export type SkipReason = "unreadable" | "refused" | "short";
const REASONS = new Set<string>(["unreadable", "refused", "short"]);
const stampOf = (mark: string): string => mark.split("|")[0];
const markAt = (mark: string): number => {
  const stamp = stampOf(mark);
  return Number(stamp.slice(stamp.lastIndexOf("@") + 1));
};
const reasonOf = (mark: string): SkipReason => {
  const why = mark.split("|")[1] ?? "";
  return (REASONS.has(why) ? why : "unreadable") as SkipReason;
};
let dirty = false;
/** Until the page says: what the saved settings say (started by hand once, and not paused). */
let enabledNow: boolean | null = null;
const isEnabled = (): boolean => {
  if (enabledNow === null) {
    const s = (persist.readData("settings") as { state?: { soundAnalysis?: unknown; soundAnalysisStarted?: unknown } } | null)?.state;
    enabledNow = s?.soundAnalysisStarted === true && s?.soundAnalysis !== false;
  }
  return enabledNow;
};
/** Sound and DNA callers join the same full-song scan. */
let running: Promise<void> | null = null;
let again = false;
let status = { done: 0, total: 0, running: false };
/** Files FFmpeg couldn't read this session (a drive away): not retried until the next start. */
const failed = new Set<string>();
let onUpdate: () => void = () => undefined;

const sigOf = (t: LocalTrack): string => `${Math.floor(t.mtime)}:${t.size}`;

function cacheFile(): string {
  return path.join(app.getPath("userData"), "analysis-cache", "sound.json");
}

function load(): Map<string, Entry> {
  if (entries) return entries;
  entries = new Map();
  try {
    const raw = JSON.parse(fs.readFileSync(cacheFile(), "utf8")) as { v?: number; songs?: Record<string, Entry>; skipped?: Record<string, unknown> };
    if (raw?.v === VERSION && raw.songs && typeof raw.songs === "object") {
      for (const [id, e] of Object.entries(raw.songs)) {
        const facts = readFacts(e);
        if (e && typeof e.sig === "string" && facts) entries.set(id, { sig: e.sig, ...facts });
      }
      const now = Date.now();
      for (const [id, mark] of Object.entries(raw.skipped && typeof raw.skipped === "object" ? raw.skipped : {})) {
        // A month on, it's tried again.
        if (typeof mark === "string" && now - markAt(mark) < SKIPPED_FOR_MS) skipped.set(id, mark);
      }
    }
  } catch {
    /* none yet, or unreadable: measured again */
  }
  return entries;
}

function serialized(): string {
  return JSON.stringify({ v: VERSION, songs: Object.fromEntries(load()), skipped: Object.fromEntries(skipped) });
}

/** This file can't be measured, as it is now. */
const skippedAsIs = (t: LocalTrack): boolean => skipped.get(t.id)?.startsWith(`${sigOf(t)}@`) === true;

/** One write at a time: two songs measured together may both ask. */
let saving: Promise<void> = Promise.resolve();
let writing = false;
let writeGeneration = 0;
function save(): Promise<void> {
  saving = saving.then(writeIndex, writeIndex);
  return saving;
}

async function writeIndex(): Promise<void> {
  if (!dirty) return;
  dirty = false;
  const target = cacheFile();
  const generation = writeGeneration;
  const temp = `${target}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  writing = true;
  try {
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.writeFile(temp, serialized());
    // Nothing asynchronous may commit an older snapshot over the final shutdown write.
    if (generation === writeGeneration) fs.renameSync(temp, target);
  } catch (err) {
    if (generation === writeGeneration) dirty = true;
    console.warn("[bytune] sound analysis write failed:", err instanceof Error ? err.message : err);
  } finally {
    writing = false;
    await fs.promises.unlink(temp).catch(() => undefined);
  }
}

/** At quit: what is still waiting goes to disk now. */
export function saveSoundIndexSync(): void {
  if (!dirty && !writing) return;
  writeGeneration++;
  try {
    const target = cacheFile();
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(`${target}.tmp`, serialized());
    fs.renameSync(`${target}.tmp`, target);
    dirty = false;
  } catch {
    dirty = true;
    /* measured again next time */
  }
}

/** Every measured song's facts, by id (the renderer's mixes, details and transitions). */
export function soundFacts(): Record<string, SoundFacts> {
  const out: Record<string, SoundFacts> = {};
  const local = new Map(readLocalLibrary().tracks.map(t => [t.id, sigOf(t)]));
  for (const [id, { sig, ...facts }] of load()) {
    if (id.startsWith("local:") && local.get(id) !== sig) continue;
    out[id] = facts;
  }
  return out;
}

export function soundStatus(): SoundStatus {
  let server = 0;
  for (const id of load().keys()) if (!id.startsWith("local:")) server++;
  return { enabled: isEnabled(), ffmpeg: !!ffmpegStatus().path, ...status, server };
}

const SERVER_ID = /^(jf|ss):[\w.:-]{1,128}$/;
const finite = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;

/**
 * A server song measured by the renderer from a stretch of it (src/lib/serverSound.ts): kept beside the
 * local songs' facts, marked as an excerpt so its unknown ends aren't taken for measured ones.
 */
export function keepServerSound(id: unknown, facts: unknown): boolean {
  const f = facts as Partial<SoundFacts> | null;
  if (typeof id !== "string" || !SERVER_ID.test(id) || !f || typeof f !== "object") return false;
  if (!finite(f.bpm, 0, 400) || !finite(f.key, -1, 11) || typeof f.minor !== "boolean" || !finite(f.energy, 0, 1) || !finite(f.loudness, -200, 20)) return false;
  const previous = load().get(id);
  if (previous?.analysisVersion === SOUND_ANALYSIS_VERSION && !previous.excerpt) return false;
  load().set(id, { sig: "server", ...readFacts({ ...f, excerpt: true })! });
  skipped.delete(id);
  dirty = true;
  serverSince += 1;
  if (serverSince >= 10) {
    serverSince = 0;
    void save();
    onUpdate();
  }
  return true;
}
let serverSince = 0;

/** A measurement from elsewhere, read with care; the ends only where they came. */
function readFacts(raw: unknown): SoundFacts | null {
  const f = raw as Partial<SoundFacts> | null;
  if (!f || typeof f !== "object") return null;
  if (!finite(f.bpm, 0, 400) || !finite(f.key, -1, 11) || typeof f.minor !== "boolean" || !finite(f.energy, 0, 1) || !finite(f.loudness, -200, 20)) return null;
  const whole = f.excerpt !== true && finite(f.introSilence, 0, 604800) && finite(f.outroSilence, 0, 604800) && finite(f.headDb, -200, 20) && finite(f.tailDb, -200, 20);
  return {
    bpm: f.bpm,
    key: Math.round(f.key),
    minor: f.minor,
    energy: f.energy,
    loudness: f.loudness,
    introSilence: whole ? (f.introSilence as number) : 0,
    outroSilence: whole ? (f.outroSilence as number) : 0,
    headDb: whole ? (f.headDb as number) : f.loudness,
    tailDb: whole ? (f.tailDb as number) : f.loudness,
    ...(whole ? {} : { excerpt: true }),
    ...(finite(f.analysisVersion, 1, 1000) ? { analysisVersion: f.analysisVersion } : {}),
    ...(finite(f.keyConfidence, 0, 1) ? { keyConfidence: f.keyConfidence } : {}),
    ...(finite(f.keyAgreement, 0, 1) ? { keyAgreement: f.keyAgreement } : {}),
    ...(finite(f.keyWindows, 0, 1_000_000) ? { keyWindows: Math.floor(f.keyWindows) } : {}),
    ...(["known", "ambiguous", "changing", "insufficient"].includes(f.keyStatus ?? "") ? { keyStatus: f.keyStatus } : {}),
  };
}

/**
 * Measurements another device made, taken in through the sync service (src/lib/soundShare.ts): a file
 * here gets one with its own signature, so it isn't measured again (a second computer is spared the
 * long first run); a server song is kept as one measured from a stretch here would be. Only songs not
 * measured here yet; what doesn't read, or isn't a song here, is left out. How many were taken.
 */
export function adoptSounds(entries: unknown): number {
  if (!Array.isArray(entries)) return 0;
  const index = load();
  const local = new Map(readLocalLibrary().tracks.map((t) => [t.id, t]));
  let taken = 0;
  for (const raw of entries.slice(0, 100_000)) {
    const { id, facts } = (raw ?? {}) as { id?: unknown; facts?: unknown };
    if (typeof id !== "string") continue;
    const f = readFacts(facts);
    if (!f) continue;
    const before = index.get(id);
    if (before && (!before.excerpt && f.excerpt || !!before.excerpt === !!f.excerpt && (before.analysisVersion ?? 0) >= (f.analysisVersion ?? 0))) continue;
    const track = id.startsWith("local:") ? local.get(id) : undefined;
    if (track) index.set(id, { sig: sigOf(track), ...f });
    else if (SERVER_ID.test(id)) index.set(id, { sig: "server", ...f });
    else continue;
    skipped.delete(id);
    taken += 1;
  }
  if (taken) {
    dirty = true;
    void save().then(() => onUpdate());
  }
  return taken;
}

/** Which server songs are measured already, so the renderer doesn't ask again. */
export function measuredServerSongs(): string[] {
  return [...load().keys()].filter((id) => !id.startsWith("local:"));
}

/** A server song whose stretch was empty, too short or refused (src/lib/serverSound.ts): left for a month, counted as looked at. */
export function skipServerSound(id: unknown, reason?: unknown): boolean {
  if (typeof id !== "string" || !SERVER_ID.test(id) || load().has(id)) return false;
  const why = typeof reason === "string" && REASONS.has(reason) ? reason : "unreadable";
  skipped.set(id, `server@${Date.now()}|${why}`);
  dirty = true;
  void save();
  return true;
}

/** The songs that can't be measured and why (Settings counts them as looked at, says how many, and lists them). */
export function skippedSongs(): { id: string; reason: SkipReason }[] {
  load();
  return [...skipped].map(([id, mark]) => ({ id, reason: reasonOf(mark) }));
}

/** "Try again": every song that couldn't be measured is tried once more, now. */
export function retrySkipped(): number {
  load();
  const n = skipped.size + failed.size;
  skipped.clear();
  failed.clear();
  dirty = true;
  void save().then(() => onUpdate());
  void analyseLibrarySound();
  return n;
}

export function configureSoundAnalysis(opts: { onUpdate: () => void }): void {
  onUpdate = opts.onUpdate;
  installAnalysisHooks();
}

/** The SQLite commit owns both result sets; JSON is a recoverable, compatible view of its sound facts. */
function installAnalysisHooks(): void {
  let sinceSave = 0;
  configurePassageAnalysis({
    skip: (id, sig) => { load(); return failed.has(id) || skipped.get(id)?.startsWith(`${sig}@`) === true; },
    sound: ({ id, sig, facts }: AnalysedSound) => {
      const clean = readFacts(facts);
      if (!clean || clean.excerpt || clean.analysisVersion !== SOUND_ANALYSIS_VERSION) return;
      if (id.startsWith("local:")) {
        const track = songsById(readLocalLibrary().tracks).get(id);
        if (!track || sigOf(track) !== sig) return;
      } else if (!SERVER_ID.test(id)) return;
      const entry = { sig, ...clean };
      if (JSON.stringify(load().get(id)) === JSON.stringify(entry)) return;
      load().set(id, entry); skipped.delete(id); failed.delete(id); dirty = true;
      if (++sinceSave >= 20) { sinceSave = 0; void save(); }
      onUpdate();
    },
    failed: (track: IndexTrack) => {
      if (track.id.startsWith("local:") && track.path && !knownAway(track.path) && fs.existsSync(track.path)) { skipped.set(track.id, `${track.sig}@${Date.now()}|unreadable`); dirty = true; void save(); }
      else failed.add(track.id);
      onUpdate();
    },
    status: (next, source) => { if (source === "local") status = { total: next.total, done: Math.min(next.total, next.indexed + next.failed), running: next.running }; },
    complete: () => { void save().then(() => onUpdate()); },
  });
}

/**
 * The Settings switch: off cancels the shared scan; switching it
 * on starts at once. (The renderer reports the setting at every start —
 * that alone starts nothing: the first pass waits until the start is over.)
 */
export function setSoundAnalysisEnabled(on: boolean): void {
  const was = isEnabled();
  enabledNow = on !== false;
  if (!enabledNow) cancelPassageScan();
  if (enabledNow && !was) void analyseLibrarySound();
}

/**
 * Measures what isn't measured yet (or changed since), one pass at a time;
 * a call during a pass makes it go round once more.
 */
export function analyseLibrarySound(): Promise<void> {
  installAnalysisHooks();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await pass();
    } while (again);
  })()
    .catch((err) => console.warn("[bytune] sound analysis:", err instanceof Error ? err.message : err))
    .finally(() => {
      running = null;
      status.running = false;
    });
  return running;
}

async function pass(): Promise<void> {
  const tracks = readLocalLibrary().tracks;
  const index = load();
  const present = new Set(tracks.map(t => t.id));
  for (const id of [...index.keys(), ...skipped.keys()]) {
    if (present.has(id) || !id.startsWith("local:")) continue;
    index.delete(id); skipped.delete(id); dirty = true;
  }
  const todo = tracks.filter(t => (index.get(t.id)?.sig !== sigOf(t) || index.get(t.id)?.analysisVersion !== SOUND_ANALYSIS_VERSION || index.get(t.id)?.excerpt) && !skippedAsIs(t) && !failed.has(t.id));
  status = { total: tracks.length, done: tracks.length - todo.length, running: isEnabled() && !!ffmpegStatus().path && todo.length > 0 };
  if (status.running) await scanPassages("local");
  status.running = false;
  await save(); onUpdate();
}
