import { app } from "electron";
import { rm } from "node:fs/promises";
import path from "node:path";
import { Worker } from "node:worker_threads";
import type { AcousticGenre } from "./acoustic-genre";
import { readLocalLibrary } from "./local-library";
import * as jellyfin from "./jellyfin";
import * as subsonic from "./subsonic";
import { proxyUrlForJellyfin, proxyUrlForSubsonic } from "./stream-proxy";
import { ffmpegStatus } from "./transcode";
import type { AnalysedSound, IndexTrack, PassageRequest, PassageResults, PassageSource, PassageStatus } from "./passage-worker";

let scan: Worker | undefined;
let current: PassageStatus | undefined;
let searching = false;
let scanSource: PassageSource | undefined;
let scanTask: Promise<PassageStatus> | undefined;
const cancellations = new Map<PassageSource, number>();
let hooks: { sound?(sound: AnalysedSound): void; failed?(track: IndexTrack): void; status?(status: PassageStatus, source: PassageSource): void; complete?(): void; skip?(id: string, sig: string): boolean } = {};
export function configurePassageAnalysis(next: typeof hooks): void { hooks = next; }
/** A scan's progress as it goes, for the page (main.ts): its status while it runs, null once it has ended. */
let progressListener: ((source: PassageSource, status: PassageStatus | null) => void) | undefined;
export function onPassageProgress(listener: typeof progressListener): void { progressListener = listener; }
/** The scan under way and how far it got, without asking the worker (a page that has just loaded). */
export function runningPassageScan(): { source: PassageSource; status: PassageStatus } | null {
  return scanTask && scanSource && current ? { source: scanSource, status: current } : null;
}
const lastFailed = new Map<PassageSource, number>();
let resetting = false;
const activeJobs = new Set<Promise<unknown>>();
const indexFile = () => path.join(app.getPath("userData"), "analysis-cache", "passages-v1.sqlite");

import { mergeDuplicates } from "../src/lib/duplicates";
import { localToTrack, jellyfinToTrack, subsonicToTrack } from "../src/lib/libraryTracks";
import type { DnaResult } from "./song-dna";

/** A song as every job needs it, whatever it's for: what its file is, and which songs are the same one. */
interface Listed { source: PassageSource; scope?: string; sig: string; group: string; track: { id: string; title: string; artist: string; genre?: string; path?: string } }
/** The songs of all sources, worked out once per library: every song started asks, and with thousands it takes a while. */
let listed: { from: unknown[]; songs: Listed[]; end: NodeJS.Timeout } | null = null;
function listSongs(): Listed[] {
  const local = readLocalLibrary().tracks;
  const servers = (["jf", "ss"] as const).flatMap(source => {
    const server = source === "jf" ? jellyfin : subsonic;
    const scope = server.analysisScope();
    return scope ? [{ source, scope, tracks: server.readLibrary().tracks }] : [];
  });
  // (Without any songs every reading brings a list of its own.)
  const from: unknown[] = [local.length ? local : null, ...servers.flatMap(s => [s.scope, s.tracks.length ? s.tracks : null])];
  const was = listed;
  if (was) clearTimeout(was.end);
  let songs = was && was.from.length === from.length && was.from.every((v, i) => v === from[i]) ? was.songs : null;
  if (!songs) {
    const catalogue = local.map(localToTrack);
    songs = local.map(t => ({ source: "local", sig: Math.floor(t.mtime) + ":" + t.size, group: t.id, track: t }));
    for (const { source, scope, tracks } of servers) for (const t of tracks) {
      catalogue.push("itemId" in t ? jellyfinToTrack(t) : subsonicToTrack(t));
      songs.push({ source, scope, sig: JSON.stringify([scope, "itemId" in t ? t.audioRevision : t.fileSize, t.duration, t.codec, t.bitrate, t.sampleRate, t.addedAt]), group: t.id, track: t });
    }
    const { versions } = mergeDuplicates(catalogue);
    for (const s of songs) s.group = versions.get(s.track.id)?.[0].id ?? s.track.id;
  }
  // Let go of after a while without a question.
  const end = setTimeout(() => (listed = null), 60_000);
  end.unref?.();
  listed = { from, songs, end };
  return songs;
}

function snapshot(request: PassageRequest): IndexTrack[] {
  const tracks = listSongs().map(({ source, scope, sig, group, track: t }): IndexTrack => {
    const scanning = request.action === "scan" && request.source === source;
    let file: string | undefined;
    if (scanning && source === "local") file = t.path;
    else if (scanning) {
      const url = source === "jf" ? proxyUrlForJellyfin(t.id) : proxyUrlForSubsonic(t.id);
      if (!url) throw new Error("Stream proxy unavailable");
      file = url + "&analysis=" + scope;
    }
    return { id: t.id, sig, group, path: file,
      ...(request.action === "genre" ? { artist: t.artist, genre: t.genre } : {}),
      ...(scanning || (request.action === "scan" && source === "local") ? { title: t.title } : {}) };
  });
  // The status asks too: a song left alone after a failure isn't counted as still to do.
  if (request.action === "scan" || request.action === "status") for (const t of tracks) t.skip = hooks.skip?.(t.id, t.sig) ?? false;
  return tracks;
}

function job<T>(request: PassageRequest, onWorker?: (w: Worker) => void): Promise<T> {
  if (resetting) return Promise.reject(new Error("Library is being reset"));
  const tracks = snapshot(request);
  const expected = new Map(tracks.map(track => [track.id, track]));
  const scopes = { jf: jellyfin.analysisScope(), ss: subsonic.analysisScope() };
  const currentScope = (id: string) => id.startsWith("jf:") ? scopes.jf === jellyfin.analysisScope() : id.startsWith("ss:") ? scopes.ss === subsonic.analysisScope() : true;
  /** What was measured, or known already, by the hundred: the account is looked at once for all of them. */
  const heard = (sounds: AnalysedSound[]) => {
    const here = new Map<string, boolean>();
    for (const sound of sounds) {
      const from = sound.id.slice(0, sound.id.indexOf(":"));
      if (!here.has(from)) here.set(from, currentScope(sound.id));
      if (here.get(from) && expected.get(sound.id)?.sig === sound.sig) hooks.sound?.(sound);
    }
  };
  const dir = app.isPackaged ? path.join(process.resourcesPath, "app.asar.unpacked", "dist-electron") : __dirname;
  const worker = new Worker(path.join(dir, "passage-worker.js"), {
    workerData: { file: indexFile(), tracks, request },
  });
  onWorker?.(worker);
  const done = new Promise<T>((resolve, reject) => {
    worker.on("message", m => {
      if (m.status) { current = m.status; if (request.action === "scan" && request.source) { hooks.status?.(m.status, request.source); progressListener?.(request.source, m.status); } }
      else if (m.sounds) heard(m.sounds);
      else if (m.failed) { const track = expected.get(m.failed.id); if (track && track.sig === m.failed.sig && currentScope(track.id)) hooks.failed?.(track); }
      else if (m.error) reject(new Error("Passage analysis failed"));
      else { if (request.action === "scan") hooks.complete?.(); resolve(m.value); }
    });
    worker.once("error", reject);
    worker.once("exit", () => reject(new Error("Passage worker stopped")));
  });
  activeJobs.add(done);
  return done.finally(() => activeJobs.delete(done));
}

function sourceOf(value: unknown): PassageSource {
  if (value === "local" || value === "jf" || value === "ss") return value;
  throw new Error("Unknown library source");
}
export async function passageStatus(value: unknown = "local"): Promise<PassageStatus> {
  const source = sourceOf(value);
  if (scan && current && scanSource === source) return current;
  const status = await job<PassageStatus>({ action: "status", source });
  if (scan && scanSource === source) return current ?? { ...status, running: true };
  return { ...status, failed: lastFailed.get(source) ?? 0, busyElsewhere: !!scan && scanSource !== source };
}
export function cancelPassageScan(source?: unknown): void {
  for (const key of ["local", "jf", "ss"] as const) if (source === undefined || sourceOf(source) === key) cancellations.set(key, (cancellations.get(key) ?? 0) + 1);
  if (source === undefined || sourceOf(source) === scanSource) scan?.postMessage("stop");
}
export async function resetPassages(): Promise<void> {
  resetting = true;
  try {
    cancelPassageScan();
    await Promise.allSettled([...activeJobs, ...(scanTask ? [scanTask] : [])]);
    const file = indexFile();
    for (const suffix of ["", "-wal", "-shm"]) await rm(file + suffix, { force: true });
    lastFailed.clear();
  } finally { resetting = false; }
}
export function scanPassages(value: unknown = "local"): Promise<PassageStatus> {
  const source = sourceOf(value);
  if (scanTask) {
    if (scanSource === source) return scanTask;
    const version = cancellations.get(source) ?? 0;
    return scanTask.catch(() => undefined).then(() => version === (cancellations.get(source) ?? 0) ? scanPassages(source) : passageStatus(source));
  }
  const ffmpeg = ffmpegStatus().path;
  if (!ffmpeg) return Promise.reject(new Error("FFmpeg"));
  scanSource = source;
  current = undefined;
  const version = cancellations.get(source) ?? 0;
  scanTask = Promise.resolve().then(() => job<PassageStatus>(version === (cancellations.get(source) ?? 0) ? { action: "scan", ffmpeg, source } : { action: "status", source }, w => { scan = w; })).then(result => {
    lastFailed.set(source, result.failed);
    return result;
  }).finally(() => { scan = undefined; scanSource = undefined; current = undefined; scanTask = undefined; progressListener?.(source, null); });
  return scanTask;
}

async function search(request: PassageRequest): Promise<PassageResults> {
  if (searching) throw new Error("Search already running");
  searching = true;
  try { return await job<PassageResults>(request); } finally { searching = false; }
}
export function similarPassages(id: unknown, seconds: unknown, mode: unknown) {
  if (!isTrackId(id) || typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0 || (mode !== "groove" && mode !== "harmony")) throw new Error("Invalid passage");
  return search({ action: "similar", id, seconds, mode });
}
export function songDna(id: unknown) {
  if (!isTrackId(id)) throw new Error("Invalid song");
  return job<DnaResult>({ action: "dna", id });
}
export function acousticGenre(id: unknown) {
  if (!isTrackId(id)) throw new Error("Invalid song");
  return job<AcousticGenre | null>({ action: "genre", id });
}
function isTrackId(id: unknown): id is string {
  return typeof id === "string" && /^(?:local:[a-f0-9]{16}|jf:[a-f0-9-]{32,36}|ss:[\w.:-]{1,128})$/i.test(id);
}
