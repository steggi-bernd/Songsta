import { spawn } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { genreDescriptor } from "./passage-analysis";
import { suggestGenre, type GenreExample } from "./acoustic-genre";
import { parentPort, workerData } from "node:worker_threads";
import { bestPassage, fingerprintQuery, identifyPassage, PassageAnalysis, PASSAGE_RATE, passageStart, BLOCK_SECONDS, type PassageHit, type PassageMode } from "./passage-analysis";

import { prepareDna, compareDna, type DnaResult } from "./song-dna";

export interface IndexTrack { group?: string; id: string; sig: string; path?: string; title?: string; artist?: string; genre?: string }
export type PassageSource = "local" | "jf" | "ss";
export interface PassageStatus { total: number; indexed: number; failed: number; running: boolean; bytes: number; currentTitle?: string; totalIndexed?: number; busyElsewhere?: boolean }
export type PassageRequest =
  | { action: "scan"; ffmpeg: string; source?: PassageSource }
  | { action: "status"; source?: PassageSource }
  | { action: "dna"; id: string }
  | { action: "genre"; id: string }
  | { action: "similar"; id: string; seconds: number; mode: PassageMode }
  | { action: "recognize"; audio: Float32Array };
export interface PassageResults { hits: PassageHit[]; start: number; indexed: boolean }

/** Backpressure on stdout bounds memory even on long recordings. */
export async function analyseFile(exe: string, file: string, signal?: AbortSignal) {
  const remoteOptions = file.startsWith("http://127.0.0.1:")
    ? ["-protocol_whitelist", "http,tcp", "-rw_timeout", "20000000", "-format_whitelist", "aac,ac3,aiff,ape,asf,au,caf,dsdiff,dsf,dts,eac3,flac,matroska,webm,mov,mp3,ogg,oma,tta,w64,wav,wv"]
    : [];
  const child = spawn(exe, ["-nostdin", "-hide_banner", "-loglevel", "error", "-threads", "1", ...remoteOptions, "-i", file, "-map", "0:a:0", "-vn", "-ac", "1", "-ar", String(PASSAGE_RATE), "-f", "f32le", "pipe:1"],
    { windowsHide: true, stdio: ["ignore", "pipe", "ignore"], signal });
  const analyser = new PassageAnalysis();
  const ended = new Promise<void>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", code => code === 0 ? resolve() : reject(new Error("Audio decode failed")));
  });
  let tail = Buffer.alloc(0);
  async function read() {
    for await (const chunk of child.stdout) {
      const data: Buffer = tail.length ? Buffer.concat([tail, chunk]) : chunk;
      const size = data.length - data.length % 4;
      const bytes = data.byteOffset % 4 ? Uint8Array.from(data.subarray(0, size)) : data;
      analyser.push(new Float32Array(bytes.buffer, bytes.byteOffset, size / 4));
      tail = Buffer.from(data.subarray(size));
    }
  }
  try {
    await Promise.all([ended, read()]);
    return analyser.finish();
  } finally { child.kill(); }
}

interface IndexRow { id: string; sig: string; sections: Uint8Array; prints: Uint8Array }
function printWords(bytes: Uint8Array): Uint32Array {
  const aligned = bytes.byteOffset % 4 ? bytes.slice() : bytes;
  return new Uint32Array(aligned.buffer, aligned.byteOffset, aligned.byteLength / 4);
}

export async function runIndex(file: string, tracks: IndexTrack[], req: PassageRequest, progress: (s: PassageStatus) => void, signal?: AbortSignal) {
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS songs(id TEXT PRIMARY KEY, sig TEXT NOT NULL, sections BLOB NOT NULL, prints BLOB NOT NULL)");
    const allowed = new Map(tracks.map(t => [t.id, t.sig]));
    const known = new Map((db.prepare("SELECT id,sig FROM songs").all() as unknown as IndexTrack[]).map(t => [t.id, t.sig]));
    const source = "source" in req ? req.source : undefined;
    const inScope = (id: string) => !source || id.startsWith(source + ":");
    const groupOf = (t: IndexTrack) => t.group ?? t.id;
    const metadata = new Map(tracks.map(t => [t.id, t]));
    const representatives = new Map<string, IndexTrack>();
    for (const t of tracks) if (known.get(t.id) === t.sig) representatives.set(groupOf(t), t);
    const selected = [...new Map(tracks.filter(t => inScope(t.id)).map(t => [groupOf(t), t])).values()];
    const indexed = (t: IndexTrack) => representatives.has(groupOf(t));
    const state: PassageStatus = { total: selected.length, indexed: selected.filter(indexed).length, totalIndexed: representatives.size,
      failed: 0, running: false, bytes: statSync(file).size };
    if (req.action === "status") return state;
    if (req.action === "scan") {
      const remove = db.prepare("DELETE FROM songs WHERE id=?");
      for (const id of known.keys()) if (inScope(id) && !allowed.has(id)) remove.run(id);
      const write = db.prepare("INSERT OR REPLACE INTO songs VALUES(?,?,?,?)");
      progress({ ...state, running: true });
      for (const track of selected) {
        if (signal?.aborted) break;
        if (indexed(track)) continue;
        progress({ ...state, running: true, currentTitle: track.title });
        try {
          const data = await analyseFile(req.ffmpeg, track.path!, signal);
          if (signal?.aborted) break;
          write.run(track.id, track.sig, data.sections, new Uint8Array(data.prints.buffer));
          state.indexed++;
          state.totalIndexed!++;
        } catch { if (!signal?.aborted) state.failed++; }
        // SQLite can keep committed pages in the WAL until the worker closes.
        const pageCount = db.prepare("PRAGMA page_count").get()!.page_count as number;
        state.bytes = pageCount * (db.prepare("PRAGMA page_size").get()!.page_size as number);
      }
      return state;
    }

    if (req.action === "dna" || req.action === "genre" || req.action === "similar") {
      const requested = metadata.get(req.id);
      const stored = requested && representatives.get(groupOf(requested));
      if (stored) req = { ...req, id: stored.id };
    }
    if (req.action === "dna") {
      const seed = metadata.get(req.id);
      const result: DnaResult = { indexed: !!seed && indexed(seed), matches: [], compared: 0 };
      if (!seed || !result.indexed) return result;
      const section = db.prepare("SELECT sections FROM songs WHERE id=?");
      const bytes = (id: string) => section.get(id)!.sections as Uint8Array;
      const original = prepareDna(bytes(seed.id));
      for (const t of representatives.values()) {
        if (groupOf(t) === groupOf(seed)) continue;
        result.compared++;
        result.matches.push(...compareDna(original, bytes(t.id), t.id));
      }
      return result;
    }
    if (req.action === "genre") {
      const metadata = new Map(tracks.map(t => [t.id, t]));
      const examples: GenreExample[] = [];
      for (const row of db.prepare("SELECT id,sig,sections FROM songs").iterate() as unknown as Iterable<IndexRow>) {
        const t = metadata.get(row.id);
        if (!t || representatives.get(groupOf(t))?.id !== t.id || t.sig !== row.sig || (!t.genre && t.id !== req.id)) continue;
        const vector = genreDescriptor(row.sections);
        if (vector) examples.push({ id: t.id, artist: t.artist ?? "", genre: t.genre, vector });
      }
      const targetId = req.id;
      const target = examples.find(e => e.id === targetId);
      return target ? suggestGenre(target, examples) : null;
    }
    const hits: PassageHit[] = [];
    const result: PassageResults = { hits, start: 0, indexed: false };
    let seed: Uint8Array | undefined;
    let query: Map<number, number[]> | undefined;
    if (req.action === "similar") {
      if (!allowed.has(req.id) || known.get(req.id) !== allowed.get(req.id)) return result;
      seed = db.prepare("SELECT sections FROM songs WHERE id=?").get(req.id)!.sections as Uint8Array;
      result.indexed = true;
      result.start = passageStart(seed, req.seconds) * BLOCK_SECONDS;
    } else {
      const analyser = new PassageAnalysis();
      analyser.push(req.audio);
      query = fingerprintQuery(analyser.finish().prints);
      if (query.size < 10) return result;
    }
    const column = req.action === "similar" ? "sections" : "prints";
    // Stream one descriptor at a time; keep the best few, not the entire library in RAM.
    for (const row of db.prepare("SELECT id,sig," + column + " FROM songs").iterate() as unknown as Iterable<IndexRow>) {
      if (allowed.get(row.id) !== row.sig || (req.action === "similar" && row.id === req.id)) continue;
      const hit = req.action === "similar" ? bestPassage(seed!, req.seconds, row.sections, req.mode) : identifyPassage(query!, printWords(row.prints));
      if (hit) {
        hits.push({ id: row.id, ...hit });
        hits.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
        if (hits.length > 10) hits.pop();
      }
    }
    if (req.action === "recognize") {
      if (hits.length > 1 && hits[1].score > hits[0].score * 0.85) hits.length = 0;
      else hits.splice(1);
    }
    return result;
  } finally { db.close(); }
}

if (parentPort) {
  const port = parentPort;
  const ctrl = new AbortController();
  port.once("message", () => ctrl.abort());
  const { file, tracks, request } = workerData;
  runIndex(file, tracks, request, status => port.postMessage({ status }), ctrl.signal)
    .then(value => port.postMessage({ value }), () => port.postMessage({ error: true }))
    .finally(() => port.close());
}
