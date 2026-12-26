/**
 * How the music server's songs come to this computer (Settings → Playback → From your server): in which
 * quality, and how much of what was heard stays on the disk (stream-cache.ts keeps it; the user's wish of
 * 2026-12-24). This side knows the servers, the song list and the choices; the cache knows only bytes.
 */
import { app } from "electron";
import * as fs from "fs";
import * as path from "path";
import { writeLength } from "./flac-length";
import * as jellyfin from "./jellyfin";
import { jellyfinStreamPlan } from "./jellyfin-stream";
import * as persist from "./persist";
import { noteLineRate } from "./server-line";
import { setSongStore } from "./song-store";
import { StreamCache, type AskServer, type SongCopy } from "./stream-cache";
import { qualityKbps, SMALLER_KBPS, type StreamQuality } from "./stream-quality";
import * as subsonic from "./subsonic";

const STORE = "song-cache";
const FOLDER = "stream-cache";
/** In a folder the user chose the songs get one of their own, so nothing of the user's is ever touched. */
const CHOSEN_FOLDER = "Songsta Cache";
export const CACHE_SIZES_GB = [0, 2, 5, 10, 20, 50];
const DEFAULT_GB = 5;
const GB = 1024 ** 3;
const QUALITIES: StreamQuality[] = ["auto", "original", "high", "normal", "low"];

interface Saved {
  quality: StreamQuality;
  gb: number;
  /** the folder the user chose; none: Songsta's data folder */
  folder?: string;
}

export interface StreamSettings {
  quality: StreamQuality;
  gb: number;
  sizes: number[];
  folder: string;
  chosen: boolean;
  /** the chosen folder's drive isn't there right now: the usual one is used meanwhile */
  away: boolean;
  bytes: number;
  songs: number;
}

let cache: StreamCache | null = null;
let changed: () => void = () => undefined;
/** The line as the last whole-speed reading found it, bytes a second. */
let line = { rate: 0, at: 0 };
/** Servers that didn't answer at the last look (main.ts notes it). */
let away = { jf: false, ss: false };

function saved(): Saved {
  const raw = persist.readData(STORE) as Partial<Saved> | null;
  return {
    quality: QUALITIES.includes(raw?.quality as StreamQuality) ? (raw!.quality as StreamQuality) : "original",
    gb: typeof raw?.gb === "number" && CACHE_SIZES_GB.includes(raw.gb) ? raw.gb : DEFAULT_GB,
    folder: typeof raw?.folder === "string" && raw.folder ? raw.folder : undefined,
  };
}

const usual = (): string => path.join(app.getPath("userData"), FOLDER);

function place(s = saved()): { dir: string; away: boolean } {
  if (!s.folder) return { dir: usual(), away: false };
  return fs.existsSync(s.folder) ? { dir: path.join(s.folder, CHOSEN_FOLDER), away: false } : { dir: usual(), away: true };
}

function store(): StreamCache {
  const s = saved();
  // The chosen folder's drive went meanwhile: the usual one takes over.
  if (cache?.broken && cache.options.dir !== place(s).dir) {
    void cache.shut().catch(() => undefined);
    cache = null;
  }
  if (cache) return cache;
  cache = new StreamCache({
    dir: place(s).dir,
    limit: s.gb * GB,
    measured: (rate) => {
      noteLineRate(rate);
      const now = Date.now();
      line = { rate: line.rate && now - line.at < 600_000 ? line.rate * 0.5 + rate * 0.5 : rate, at: now };
    },
    changed: () => changed(),
  });
  return cache;
}

/** A song of the list as the server hands it out: `kbps` > 0 the smaller copy, else its own file (or what stands in for it). */
function songCopy(id: string, kbps: number): { copy: SongCopy; ask: AskServer } | null {
  const raw = id.slice(3);
  if (id.startsWith("jf:")) {
    const scope = jellyfin.analysisScope();
    const t = jellyfin.readLibrary().tracks.find((x) => x.itemId === raw);
    if (!scope || !t) return null;
    const plan = jellyfinStreamPlan(t);
    const rate = kbps || (plan === "mp3" ? 320 : 0);
    const seconds = t.exact ?? t.duration + 0.6;
    return {
      copy: {
        id, scope,
        variant: rate ? `mp3-${rate}` : plan === "flac" ? "flac" : "file",
        sig: JSON.stringify([t.duration, t.codec, t.sampleRate, t.container]),
        rev: t.audioRevision ?? "",
        ...(rate && t.duration > 0 ? { cbr: { kbps: rate, seconds } } : {}),
        ...(!rate && plan === "flac" ? { finish: (file: string) => writeLength(file, seconds) } : {}),
      },
      ask: (range, signal) => jellyfin.fetchStream(raw, range, undefined, signal, kbps),
    };
  }
  if (id.startsWith("ss:")) {
    const scope = subsonic.analysisScope();
    const t = subsonic.readLibrary().tracks.find((x) => x.songId === raw);
    if (!scope || !t) return null;
    const rate = kbps || (subsonic.SERVER_TRANSCODE.has(t.suffix ?? "") ? 320 : 0);
    return {
      copy: {
        id, scope,
        variant: rate ? `mp3-${rate}` : "file",
        sig: JSON.stringify([t.duration, t.codec, t.sampleRate, t.suffix]),
        rev: String(t.fileSize ?? ""),
        ...(rate && t.duration > 0 ? { cbr: { kbps: rate, seconds: t.duration + 0.6 } } : {}),
      },
      ask: (range, signal) => subsonic.fetchStream(raw, range, undefined, signal, kbps),
    };
  }
  return null;
}

const bitrateOf = (id: string): number | undefined =>
  id.startsWith("jf:") ? jellyfin.readLibrary().tracks.find((t) => t.id === id)?.bitrate : subsonic.readLibrary().tracks.find((t) => t.id === id)?.bitrate;

const wholeAt = (id: string, kbps: number): boolean => {
  const song = songCopy(id, kbps);
  return !!song && !!store().whole(song.copy);
};

/**
 * Which copy of a server song plays now: its rate, 0 for the file itself. The file when it's here anyway,
 * else what the setting says, a better copy that's here before a new one; with the server away whatever is here.
 */
export function rateFor(id: string): number {
  if (wholeAt(id, 0)) return 0;
  const { quality } = saved();
  const fresh = Date.now() - line.at < 600_000 ? line.rate : 0;
  const kbps = qualityKbps(quality, bitrateOf(id), fresh);
  const here = SMALLER_KBPS.filter((rate) => wholeAt(id, rate));
  const best = here.find((rate) => kbps > 0 && rate >= kbps) ?? (away[id.startsWith("jf:") ? "jf" : "ss"] ? here[0] : undefined);
  return best ?? kbps;
}

export function noteServers(found: { jf: boolean | null; ss: boolean | null }): void {
  away = { jf: found.jf === false, ss: found.ss === false };
}

/** Server songs that play without the server. */
export function cachedSongs(): string[] {
  const scopes = new Set([jellyfin.analysisScope(), subsonic.analysisScope()].filter((s): s is string => !!s));
  return store().songs(scopes);
}

/** The queue's next songs: loaded while the one before plays. */
export function prepareSongs(ids: string[]): void {
  store().prepare(ids.filter((id) => /^(jf|ss):/.test(id)).flatMap((id) => songCopy(id, rateFor(id)) ?? []));
}

export function streamSettings(): StreamSettings {
  const s = saved();
  const used = store();
  const away = !!s.folder && used.options.dir === usual();
  return { quality: s.quality, gb: s.gb, sizes: CACHE_SIZES_GB, folder: used.options.dir, chosen: !!s.folder && !away, away, ...used.usage() };
}

export async function setStreamSettings(next: { quality?: unknown; gb?: unknown }): Promise<StreamSettings> {
  const s = saved();
  if (QUALITIES.includes(next.quality as StreamQuality)) s.quality = next.quality as StreamQuality;
  if (typeof next.gb === "number" && CACHE_SIZES_GB.includes(next.gb)) s.gb = next.gb;
  await persist.writeData(STORE, s);
  store().setLimit(s.gb * GB);
  return streamSettings();
}

/** Another folder for the songs (null: the usual one). What the old one held goes, it's fetched anew when heard. */
export async function setCacheFolder(folder: string | null): Promise<StreamSettings> {
  // The folder made for the songs itself, or the one that's chosen already: nothing to move, nothing to let go.
  if (folder && path.basename(folder) === CHOSEN_FOLDER) folder = path.dirname(folder);
  if (folder && path.join(folder, CHOSEN_FOLDER) === store().options.dir) return streamSettings();
  if (folder) {
    const dir = path.join(folder, CHOSEN_FOLDER);
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.access(dir, fs.constants.W_OK);
  }
  await store().leave();
  await persist.writeData(STORE, { ...saved(), folder: folder ?? undefined });
  cache = null;
  changed();
  return streamSettings();
}

/** Everything on this computer is erased: the songs too, and a chosen folder is left as it was found. */
export async function forgetStreamCache(): Promise<void> {
  await store().leave();
  cache = null;
  changed();
}

export async function clearStreamCache(scope?: string | null): Promise<StreamSettings> {
  if (scope !== null) await store().clear(scope);
  changed();
  return streamSettings();
}

/** At the app's end: the list of what's here is written down. */
export const saveStreamCache = (): void => cache?.save(false);

export function startStreamLibrary(onChange: () => void): void {
  changed = onChange;
  setSongStore({
    async serve(id, kbps, range, res) {
      if (!kbps && store().options.limit <= 0) return false;
      const song = songCopy(id, kbps);
      if (!song) return false;
      return store().serve(song.copy, song.ask, range, res);
    },
    whole(id, scope) {
      const song = songCopy(id, 0);
      return song && (!scope || scope === song.copy.scope) ? store().whole(song.copy) : null;
    },
    scanKbps: (id) => (["original", "auto"].includes(saved().quality) ? 0 : qualityKbps("low", bitrateOf(id), 0)),
  });
}
