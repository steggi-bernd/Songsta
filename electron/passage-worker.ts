import { spawn } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { genreDescriptor } from "./passage-analysis";
import { suggestGenre, type GenreExample } from "./acoustic-genre";
import { parentPort, workerData } from "node:worker_threads";
import { bestPassage, fingerprintQuery, identifyPassage, PassageAnalysis, PASSAGE_RATE, passageStart, BLOCK_SECONDS, STRIDE, type PassageHit, type PassageMode } from "./passage-analysis";

import { prepareDna, compareDna, type DnaResult } from "./song-dna";
import { FullSoundAnalysis } from "./full-sound-analysis";
import { SOUND_ANALYSIS_VERSION } from "./key-analysis";
import { validCompleteSound, type SoundFacts } from "./sound-analysis";

export interface IndexTrack { group?: string; id: string; sig: string; path?: string; title?: string; artist?: string; genre?: string; skip?: boolean }
export type PassageSource = "local" | "jf" | "ss";
export interface PassageStatus { total: number; indexed: number; failed: number; running: boolean; bytes: number; currentTitle?: string; currentId?: string; totalIndexed?: number; busyElsewhere?: boolean; pendingSound?: number; /** songs with passages and sound both */ complete?: number }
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
  const remote = file.startsWith("http://127.0.0.1:");
  const remoteOptions = remote
    ? ["-protocol_whitelist", "http,tcp", "-rw_timeout", "20000000", "-format_whitelist", "aac,ac3,aiff,ape,asf,au,caf,dsdiff,dsf,dts,eac3,flac,matroska,webm,mov,mp3,ogg,oma,tta,w64,wav,wv"]
    : [];
  const child = spawn(exe, ["-nostdin", "-hide_banner", "-loglevel", "error", "-threads", "1", ...remoteOptions, "-i", file, "-map", "0:a:0", "-vn", "-ac", "1", "-ar", String(PASSAGE_RATE), "-f", "f32le", "pipe:1"],
    { windowsHide: true, stdio: ["ignore", "pipe", "pipe"], signal });
  // ffmpeg ends with 0 when a server's answer breaks off ("Stream ends prematurely … I/O error"): what came
  // before would be stored as the whole song. Such a read counts as failed and is tried again later. Its
  // complaints are always read, so a damaged file's many can't fill the pipe and stall the decode.
  let complaints = "";
  child.stderr?.on("data", (text: Buffer) => { complaints = (complaints + String(text)).slice(-4096); });
  const analyser = new PassageAnalysis();
  const sound = new FullSoundAnalysis(PASSAGE_RATE);
  // A server song read slowly (the scan gives way to listening for as long as a server song plays:
  // server-line.ts) can take many minutes on a thin Wi-Fi: the decode is given up when nothing comes for a
  // minute, and no song may take more than two hours.
  let idle: ReturnType<typeof setTimeout> | undefined;
  let cap: ReturnType<typeof setTimeout> | undefined;
  let fail: (error: Error) => void = () => undefined;
  const timedOut = () => { fail(new Error("Audio decode timed out")); child.kill(); };
  const watch = () => { clearTimeout(idle); idle = setTimeout(timedOut, 60_000); };
  const ended = new Promise<void>((resolve, reject) => {
    fail = reject;
    watch();
    cap = setTimeout(timedOut, 2 * 60 * 60_000);
    child.once("error", reject);
    child.once("close", code => code === 0 && !(remote && /Stream ends prematurely|I\/O error/i.test(complaints)) ? resolve() : reject(new Error("Audio decode failed")));
  });
  let tail = Buffer.alloc(0);
  async function read() {
    for await (const chunk of child.stdout) {
      watch();
      const data: Buffer = tail.length ? Buffer.concat([tail, chunk]) : chunk;
      const size = data.length - data.length % 4;
      const bytes = data.byteOffset % 4 ? Uint8Array.from(data.subarray(0, size)) : data;
      const samples = new Float32Array(bytes.buffer, bytes.byteOffset, size / 4);
      analyser.push(samples);
      await sound.push(samples);
      tail = Buffer.from(data.subarray(size));
    }
  }
  try {
    await Promise.all([ended, read()]);
    return { ...analyser.finish(), sound: await sound.finish() };
  } finally { clearTimeout(idle); clearTimeout(cap); child.kill(); }
}

interface IndexRow { id: string; sig: string; sections: Uint8Array; prints: Uint8Array }
function printWords(bytes: Uint8Array): Uint32Array {
  const aligned = bytes.byteOffset % 4 ? bytes.slice() : bytes;
  return new Uint32Array(aligned.buffer, aligned.byteOffset, aligned.byteLength / 4);
}

export interface AnalysedSound { id: string; sig: string; facts: SoundFacts }
export async function runIndex(file: string, tracks: IndexTrack[], req: PassageRequest, progress: (s: PassageStatus) => void, signal?: AbortSignal, measured: (sound: AnalysedSound) => void = () => {}, failed: (track: IndexTrack) => void = () => {}) {
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS songs(id TEXT PRIMARY KEY, sig TEXT NOT NULL, sections BLOB NOT NULL, prints BLOB NOT NULL)");
    let columns = new Set(db.prepare("PRAGMA table_info(songs)").all().map(row => row.name));
    if (!columns.has("sound") || !columns.has("sound_version")) {
      db.exec("BEGIN IMMEDIATE");
      try {
        columns = new Set(db.prepare("PRAGMA table_info(songs)").all().map(row => row.name));
        if (!columns.has("sound")) db.exec("ALTER TABLE songs ADD COLUMN sound TEXT");
        if (!columns.has("sound_version")) db.exec("ALTER TABLE songs ADD COLUMN sound_version INTEGER");
        db.exec("COMMIT");
      } catch (error) { db.exec("ROLLBACK"); throw error; }
    }
    const allowed = new Map(tracks.map(t => [t.id, t.sig]));
    const stored = db.prepare("SELECT id,sig,length(sections) AS sectionBytes,length(prints) AS printBytes,typeof(sections) AS sectionType,typeof(prints) AS printType FROM songs").all() as unknown as { id: string; sig: string; sectionBytes: number; printBytes: number; sectionType: string; printType: string }[];
    // A committed but damaged descriptor must be rebuilt, rather than counted as indexed forever.
    const known = new Map(stored.filter(t => t.sectionType === "blob" && t.printType === "blob" && t.sectionBytes % STRIDE === 0 && t.printBytes % 8 === 0).map(t => [t.id, t.sig]));
    const source = "source" in req ? req.source : undefined;
    const inScope = (id: string) => !source || id.startsWith(source + ":");
    const groupOf = (t: IndexTrack) => t.group ?? t.id;
    const metadata = new Map(tracks.map(t => [t.id, t]));
    const representatives = new Map<string, IndexTrack>();
    for (const t of tracks) if (known.get(t.id) === t.sig) representatives.set(groupOf(t), t);
    const selected = [...new Map(tracks.filter(t => inScope(t.id)).map(t => [groupOf(t), t])).values()];
    const indexed = (t: IndexTrack) => representatives.has(groupOf(t));
    const sounds = new Map<string, SoundFacts>();
    for (const row of db.prepare("SELECT id,sig,sound FROM songs WHERE sound_version=?").iterate(SOUND_ANALYSIS_VERSION)) {
      if (known.get(String(row.id)) !== row.sig) continue;
      try { const f: unknown = JSON.parse(String(row.sound)); if (validCompleteSound(f)) sounds.set(String(row.id), f); } catch { /* rebuilt on the next pass */ }
    }
    const hasSound = (t: IndexTrack) => { const representative = representatives.get(groupOf(t)); return !!representative && sounds.has(representative.id); };
    // Whole: passages and sound, both from one decode. A song left alone after a failure (skip) isn't pending,
    // so a library whose only gaps failed asks for no further pass (autoPassages.ts).
    const state: PassageStatus = { total: selected.length, indexed: selected.filter(indexed).length, totalIndexed: representatives.size,
      failed: 0, running: false, bytes: statSync(file).size, pendingSound: selected.filter(t => !hasSound(t) && !t.skip).length,
      complete: selected.filter(t => indexed(t) && hasSound(t)).length };
    if (req.action === "status") return state;
    if (req.action === "scan") {
      const remove = db.prepare("DELETE FROM songs WHERE id=?");
      for (const { id } of stored) if (inScope(id) && !allowed.has(id)) remove.run(id);
      const write = db.prepare("INSERT OR REPLACE INTO songs(id,sig,sections,prints,sound,sound_version) VALUES(?,?,?,?,?,?)");
      const groups = new Map<string, IndexTrack[]>();
      for (const t of tracks) { const list = groups.get(groupOf(t)) ?? []; list.push(t); groups.set(groupOf(t), list); }
      const publish = (track: IndexTrack, facts: SoundFacts) => { for (const copy of groups.get(groupOf(track)) ?? [track]) measured({ id: copy.id, sig: copy.sig, facts }); };
      progress({ ...state, running: true });
      for (const track of selected) {
        if (signal?.aborted) break;
        if (indexed(track) && hasSound(track)) { publish(track, sounds.get(representatives.get(groupOf(track))!.id)!); continue; }
        if (track.skip) { state.failed++; continue; }
        progress({ ...state, running: true, currentTitle: track.title, currentId: track.id });
        try {
          const data = await analyseFile(req.ffmpeg, track.path!, signal);
          if (signal?.aborted) break;
          // A sound analysis that came out incomplete isn't stored as one: the passages are kept, and the song
          // counts as failed, left alone until a retry. Stored, it read as missing, and the song was decoded
          // again on every pass, for good (the user's server, 2026-12-05).
          const sound = validCompleteSound(data.sound) ? data.sound : null;
          write.run(track.id, track.sig, data.sections, new Uint8Array(data.prints.buffer), sound ? JSON.stringify(sound) : null, sound ? SOUND_ANALYSIS_VERSION : null);
          if (!indexed(track)) { state.indexed++; state.totalIndexed!++; }
          state.pendingSound!--;
          if (sound) { state.complete!++; publish(track, sound); }
          else { state.failed++; failed(track); }
        } catch { if (!signal?.aborted) { state.pendingSound!--; state.failed++; failed(track); } }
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
      const track = metadata.get(row.id);
      if (!track || allowed.get(row.id) !== row.sig || known.get(row.id) !== row.sig || representatives.get(groupOf(track))?.id !== row.id) continue;
      if (req.action === "similar" && groupOf(track) === groupOf(metadata.get(req.id)!)) continue;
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
  // What's known already comes all at once at the start of a pass (a whole library): by the hundred, and
  // before anything else is said, so the order stays.
  let sounds: AnalysedSound[] = [];
  const say = (message?: object) => {
    if (sounds.length) port.postMessage({ sounds });
    sounds = [];
    if (message) port.postMessage(message);
  };
  runIndex(file, tracks, request, status => say({ status }), ctrl.signal, sound => { if (sounds.push(sound) >= 100) say(); }, track => say({ failed: track }))
    .then(value => say({ value }), () => say({ error: true }))
    .finally(() => port.close());
}
