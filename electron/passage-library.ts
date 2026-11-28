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
import type { IndexTrack, PassageRequest, PassageResults, PassageSource, PassageStatus } from "./passage-worker";

let scan: Worker | undefined;
let current: PassageStatus | undefined;
let searching = false;
let scanSource: PassageSource | undefined;
const lastFailed = new Map<PassageSource, number>();
let resetting = false;
const activeJobs = new Set<Promise<unknown>>();
const indexFile = () => path.join(app.getPath("userData"), "analysis-cache", "passages-v1.sqlite");

import { mergeDuplicates } from "../src/lib/duplicates";
import { localToTrack, jellyfinToTrack, subsonicToTrack } from "../src/lib/libraryTracks";
import type { DnaResult } from "./song-dna";

function snapshot(request: PassageRequest): IndexTrack[] {
  const local = readLocalLibrary().tracks;
  const catalogue = local.map(localToTrack);
  const tracks: IndexTrack[] = local.map(t => ({ id: t.id, sig: Math.floor(t.mtime) + ":" + t.size, path: request.action === "scan" && request.source === "local" ? t.path : undefined,
    ...(request.action === "genre" ? { artist: t.artist, genre: t.genre } : {}),
    ...(request.action === "scan" ? { title: t.title } : {}) }));
  for (const source of ["jf", "ss"] as const) {
    const server = source === "jf" ? jellyfin : subsonic;
    const scope = server.analysisScope();
    if (!scope) continue;
    const scanning = request.action === "scan" && request.source === source;
    for (const t of server.readLibrary().tracks) {
      catalogue.push("itemId" in t ? jellyfinToTrack(t) : subsonicToTrack(t));
      const sig = JSON.stringify([scope, "itemId" in t ? t.audioRevision : t.fileSize, t.duration, t.codec, t.bitrate, t.sampleRate, t.addedAt]);
      const url = scanning && (source === "jf" ? proxyUrlForJellyfin(t.id) : proxyUrlForSubsonic(t.id));
      if (scanning && !url) throw new Error("Stream proxy unavailable");
      tracks.push({ id: t.id, sig, path: url ? url + "&analysis=" + scope : undefined,
        title: scanning ? t.title : undefined, artist: request.action === "genre" ? t.artist : undefined,
        genre: request.action === "genre" ? t.genre : undefined });
    }
  }
  const { versions } = mergeDuplicates(catalogue);
  for (const t of tracks) t.group = versions.get(t.id)?.[0].id ?? t.id;
  return tracks;
}

function job<T>(request: PassageRequest, onWorker?: (w: Worker) => void): Promise<T> {
  if (resetting) return Promise.reject(new Error("Library is being reset"));
  const tracks = snapshot(request);
  const dir = app.isPackaged ? path.join(process.resourcesPath, "app.asar.unpacked", "dist-electron") : __dirname;
  const worker = new Worker(path.join(dir, "passage-worker.js"), {
    workerData: { file: indexFile(), tracks, request },
  });
  onWorker?.(worker);
  const done = new Promise<T>((resolve, reject) => {
    worker.on("message", m => {
      if (m.status) current = m.status;
      else if (m.error) reject(new Error("Passage analysis failed"));
      else resolve(m.value);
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
  if (source === undefined || sourceOf(source) === scanSource) scan?.postMessage("stop");
}
export async function resetPassages(): Promise<void> {
  resetting = true;
  try {
    cancelPassageScan();
    await Promise.allSettled([...activeJobs]);
    const file = indexFile();
    for (const suffix of ["", "-wal", "-shm"]) await rm(file + suffix, { force: true });
    lastFailed.clear();
  } finally { resetting = false; }
}
export async function scanPassages(value: unknown = "local"): Promise<PassageStatus> {
  const source = sourceOf(value);
  if (scan) return passageStatus(source);
  const ffmpeg = ffmpegStatus().path;
  if (!ffmpeg) throw new Error("FFmpeg");
  scanSource = source;
  current = undefined;
  try {
    const result = await job<PassageStatus>({ action: "scan", ffmpeg, source }, w => { scan = w; });
    lastFailed.set(source, result.failed);
    return result;
  } finally { scan = undefined; scanSource = undefined; current = undefined; }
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
