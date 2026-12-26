/**
 * Songs from the music server, kept on this computer's disk as they're heard (the user, 2026-12-24): the
 * next time they play from here, at once and also while the server is away. What wasn't heard for longest
 * goes first when the space chosen is used up; downloads have nothing to do with it.
 *
 * One reader of the server a song: it fetches the whole song at the line's own speed and the listener is
 * given the bytes from the file, waiting where they aren't in yet. A seek ahead of what's there moves the
 * reader to that place, and the gap is filled afterwards; so a few seconds into a song the line may drop
 * out without anyone hearing it. When the listener goes on to another song the reading stops, and what
 * came in stays for the next time.
 *
 * A smaller copy the server makes (`cbr`) comes without a length and can't be sought in: its length is
 * worked out from its even rate and said up front, and the last frames' difference filled with zeros,
 * which every MP3 decoder skips.
 *
 * Pure Node, no Electron: main.ts says where the folder is and stream-library.ts what a song is.
 */
import * as crypto from "crypto";
import * as fs from "fs";
import type * as http from "http";
import * as path from "path";

/** Asks the server for the song, from a byte on where it can start elsewhere. */
export type AskServer = (range: string, signal: AbortSignal) => Promise<Response>;

export interface SongCopy {
  /** "jf:…" or "ss:…" */
  id: string;
  /** which server and account */
  scope: string;
  /** "file", or the smaller copy: "mp3-192" */
  variant: string;
  /** what the song is (length, codec, rate): with another one it's another song */
  sig: string;
  /** the server's own mark of its version; changes with its tags too */
  rev: string;
  /** a copy of even rate whose length the server doesn't say */
  cbr?: { kbps: number; seconds: number };
  /** a copy written while it's sent leaves its length open: put in once it's whole */
  finish?(file: string): void;
}

interface Kept {
  id: string;
  scope: string;
  variant: string;
  sig: string;
  rev: string;
  type: string;
  /** its whole length, null while only its end will tell */
  total: number | null;
  /** the stretches that are here, [from, to) in order */
  spans: [number, number][];
  done: boolean;
  /** last heard */
  used: number;
}

export interface CacheOptions {
  dir: string;
  /** bytes; 0: nothing is kept past its playing */
  limit: number;
  /** free bytes on the folder's disk (tests) */
  free?: (dir: string) => number;
  /** what the line gave, bytes a second */
  measured?: (bytesPerSecond: number) => void;
  /** songs came or went */
  changed?: () => void;
  now?: () => number;
}

/** The server's no, with its status. */
export class Refused extends Error {
  constructor(readonly status: number) {
    super(`the server answered ${status}`);
  }
}

const FILE = /^[0-9a-f]{40}\.song$/;
/** The disk said no (full, unplugged, its folder gone): for so long songs come straight from the server. */
const DISK_REST_MS = 60_000;
/** The disk keeps this much free, whatever size was chosen. */
export const DISK_RESERVE = 2 * 1024 ** 3;
/** A place this close ahead is waited for rather than asked for anew. */
const NEAR = 1024 * 1024;
/** So much is read before going to another waiting place, so two readers don't pull it back and forth. */
const LEAST_RUN = 256 * 1024;
/** No answer, or nothing more of one, for this long: asked again. */
const ANSWER_MS = 25_000;
const STALL_MS = 15_000;
const MAX_TRIES = 4;
/** After the last listener let go (a player asking anew, a skip): this long the reading goes on. */
const LINGER_MS = 8_000;

const keyOf = (c: Pick<SongCopy, "scope" | "id" | "variant">): string => crypto.createHash("sha1").update(JSON.stringify([c.scope, c.id, c.variant])).digest("hex");

/** Adds [from, to) to the stretches, joined with what it touches. */
export function addSpan(spans: [number, number][], from: number, to: number): [number, number][] {
  if (to <= from) return spans;
  const out: [number, number][] = [];
  let [a, b] = [from, to];
  for (const [x, y] of spans) {
    if (y < a || x > b) out.push([x, y]);
    else [a, b] = [Math.min(a, x), Math.max(b, y)];
  }
  out.push([a, b]);
  return out.sort((p, q) => p[0] - q[0]);
}

const bytesOf = (k: Kept): number => k.spans.reduce((sum, [a, b]) => sum + b - a, 0);
const endOf = (k: Kept | undefined): number => (k?.spans?.length ? k.spans[k.spans.length - 1][1] : 0);
/** The disk's error, not the line's (fetch wraps those). */
const ofDisk = (error: unknown): boolean => typeof (error as NodeJS.ErrnoException | null)?.syscall === "string";

/** What another program holds right now stays, and goes at the next start. */
function drop(file: string): void {
  try {
    fs.rmSync(file, { force: true });
  } catch {
    /* held */
  }
}

/** An MP3's length from its rate: its tag, the music, the frames an encoder adds, and an old-style tag behind. */
export function cbrLength(tag: number, kbps: number, seconds: number): number {
  const frame = Math.ceil((144_000 * kbps) / 44_100) + 1;
  return tag + Math.ceil(seconds * kbps * 125) + 3 * frame + 128;
}

/** How long the ID3v2 tag in front of an MP3 is. */
export function id3Length(head: Uint8Array): number {
  if (head.length < 10 || head[0] !== 0x49 || head[1] !== 0x44 || head[2] !== 0x33) return 0;
  return 10 + ((head[6] & 0x7f) << 21) + ((head[7] & 0x7f) << 14) + ((head[8] & 0x7f) << 7) + (head[9] & 0x7f) + (head[5] & 0x10 ? 10 : 0);
}

interface Waiter {
  at: number;
  go: () => void;
  fail: (error: unknown) => void;
}

const pause = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(go, ms);
    function go(): void {
      clearTimeout(timer);
      signal.removeEventListener("abort", go);
      resolve();
    }
    signal.addEventListener("abort", go);
  });

/** `job`, or an error once `ms` have gone by without it. */
async function within<X>(job: Promise<X>, ms: number): Promise<X> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([job, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("the server went quiet")), ms); })]);
  } finally {
    clearTimeout(timer);
  }
}

/** A song being read from the server, or given out, right now. */
class Live {
  readers = 0;
  ahead = false;
  /** the reading goes on until then without a listener */
  until = 0;
  private waiters: Waiter[] = [];
  private headWaiters: Waiter[] = [];
  private handle: Promise<fs.promises.FileHandle> | null = null;
  private stop = new AbortController();
  running: Promise<void> | null = null;
  /** the last reading ended in an error */
  failed = false;
  /** counts up when what was read so far turned out to be another file's */
  turn = 0;
  /** the server can start elsewhere; null while it hasn't said */
  private ranged: boolean | null = null;
  private lastAt = 0;

  constructor(readonly key: string, readonly kept: Kept, readonly copy: SongCopy, readonly ask: AskServer, private readonly cache: StreamCache) {}

  get file(): string {
    return this.cache.fileOf(this.key);
  }

  /** How many bytes are here from `at` on without a gap. */
  have(at: number): number {
    for (const [a, b] of this.kept.spans) if (at >= a && at < b) return b - at;
    return 0;
  }

  private open(): Promise<fs.promises.FileHandle> {
    return (this.handle ??= (async () => {
      if (this.cache.over) throw new Error("called off");
      await fs.promises.mkdir(path.dirname(this.file), { recursive: true });
      const handle = await fs.promises.open(this.file, fs.constants.O_RDWR | fs.constants.O_CREAT);
      // Nothing of this song is here yet: what lies under its name is an earlier one's.
      if (!this.kept.spans.length) await handle.truncate(0);
      return handle;
    })());
  }

  /** Its file can be used: said before the answer's head goes out. */
  async opened(): Promise<void> {
    await this.open();
  }

  async read(into: Buffer, length: number, at: number): Promise<number> {
    return (await (await this.open()).read(into, 0, length, at)).bytesRead;
  }

  /** Settled once its length and kind are known, or that they won't be. */
  head(at: number): Promise<void> {
    if (this.kept.type) return Promise.resolve();
    return this.waitIn(this.headWaiters, at);
  }

  /** Settled once the byte at `at` is here; `gone` calls the waiting off. */
  wait(at: number, gone: (cancel: () => void) => void): Promise<void> {
    return this.waitIn(this.waiters, at, gone);
  }

  private waitIn(list: Waiter[], at: number, gone?: (cancel: () => void) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const waiter: Waiter = { at, go: resolve, fail: reject };
      list.push(waiter);
      gone?.(() => {
        const i = list.indexOf(waiter);
        if (i >= 0) list.splice(i, 1);
        resolve();
      });
      this.start();
    });
  }

  private wake(): void {
    if (!this.waiters.length) return;
    const ready = this.waiters.filter((w) => this.kept.done || this.have(w.at) > 0);
    if (!ready.length) return;
    this.waiters = this.waiters.filter((w) => !ready.includes(w));
    for (const w of ready) w.go();
  }

  private wanted(): boolean {
    if (this.readers > 0) return true;
    if (this.cache.now() < this.until) return true;
    return this.ahead && !this.cache.listenerWaits(this);
  }

  start(): void {
    if (this.running || this.kept.done) return;
    this.stop = new AbortController();
    this.failed = false;
    this.running = this.fetchAll().finally(() => {
      this.running = null;
      // Somebody came while it was ending.
      if (!this.kept.done && (this.waiters.length || this.headWaiters.length)) this.start();
      else void this.cache.settled(this);
    });
  }

  /** Ends the reading; settled once it has let go. */
  async halt(): Promise<void> {
    this.stop.abort();
    await this.running?.catch(() => undefined);
  }

  async close(): Promise<void> {
    const handle = this.handle;
    this.handle = null;
    await (await handle?.catch(() => null))?.close().catch(() => undefined);
  }

  /** Where to read on: where somebody waits, else the first gap behind the last place, else the first one. */
  private next(): number | null {
    const { total, spans } = this.kept;
    // Without a length it can only be read on from the top.
    if (total === null) return this.kept.type || !this.headWaiters.length ? (spans.length ? spans[0][1] : 0) : this.headWaiters[0].at;
    const waiting = this.waiters.find((w) => w.at < total && !this.have(w.at));
    if (waiting) return waiting.at;
    const gapFrom = (from: number): number | null => {
      let at = from;
      for (let n = this.have(at); n > 0; n = this.have(at)) at += n;
      return at < total ? at : null;
    };
    return gapFrom(Math.min(this.lastAt, total)) ?? gapFrom(0);
  }

  private async fetchAll(): Promise<void> {
    let tries = 0;
    let rounds = 0;
    try {
      for (;;) {
        if (this.stop.signal.aborted) return;
        const at = this.next();
        if (at === null) {
          await this.finish();
          return;
        }
        if (!this.wanted() && !this.waiters.length && !this.headWaiters.length) return;
        if (++rounds > 200) throw new Error("the song never came in whole");
        try {
          if ((await this.stretch(at)) > 0) tries = 0;
        } catch (error) {
          if (this.stop.signal.aborted) return;
          if (error instanceof Refused || ofDisk(error) || ++tries >= MAX_TRIES) throw error;
          await pause([300, 1500, 4000][tries - 1] ?? 4000, this.stop.signal);
        }
      }
    } catch (error) {
      this.failed = true;
      if (ofDisk(error)) this.cache.diskFailed(error);
      const all = [...this.headWaiters.splice(0), ...this.waiters.splice(0)];
      for (const w of all) w.fail(error);
      if (!all.length) console.warn(`[bytune] song cache: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      // Called off with somebody still there: they aren't left waiting for good.
      if (this.stop.signal.aborted) for (const w of [...this.headWaiters.splice(0), ...this.waiters.splice(0)]) w.fail(new Error("called off"));
    }
  }

  /** One answer of the server from `at` on, written to the file; how many new bytes it brought. */
  private async stretch(at: number): Promise<number> {
    const kept = this.kept;
    const from = this.ranged === false ? 0 : at;
    const nextSpan = kept.spans.find(([a]) => a > from);
    const ctrl = new AbortController();
    const off = (): void => ctrl.abort();
    this.stop.signal.addEventListener("abort", off);
    try {
      const res = await within(this.ask(`bytes=${from}-${nextSpan && this.ranged !== false ? nextSpan[0] - 1 : ""}`, ctrl.signal), ANSWER_MS);
      const type = res.headers.get("content-type") ?? "";
      if (!res.ok || !res.body || /json|xml|html/i.test(type)) {
        void res.body?.cancel().catch(() => undefined);
        const status = res.ok ? 502 : res.status;
        // In the middle of a song the server may only be on its way back up.
        throw kept.type && status >= 500 ? new Error(`the server answered ${status}`) : new Refused(status);
      }
      const span = /^bytes (\d+)-(\d+)\/(\d+|\*)$/i.exec(res.headers.get("content-range")?.trim() ?? "");
      const whole = res.status !== 206 || !span;
      const start = whole ? 0 : Number(span[1]);
      if (!whole && start !== from) throw new Error("the server sent another stretch");
      const length = Number(res.headers.get("content-length") ?? Number.NaN);
      const total = whole ? (Number.isSafeInteger(length) && length > 0 && !res.headers.get("content-encoding") ? length : null) : span[3] === "*" ? null : Number(span[3]);
      // Asked for its middle and sent from the top: it can't, whatever it says about itself.
      this.ranged = !whole || (from === 0 && total !== null && /\bbytes\b/i.test(res.headers.get("accept-ranges") ?? ""));
      if (total !== null && !this.copy.cbr && kept.total !== null && total !== kept.total) {
        // Another file by now: what's here is no use any more, and the player asks anew.
        Object.assign(kept, { spans: [], total: null, type: "", rev: this.copy.rev });
        this.turn += 1;
        throw new Refused(410);
      }
      return await this.take(res.body.getReader(), { start, at, total, type });
    } finally {
      this.stop.signal.removeEventListener("abort", off);
      ctrl.abort();
    }
  }

  private async take(reader: ReadableStreamDefaultReader<Uint8Array>, { start, at, total, type }: { start: number; at: number; total: number | null; type: string }): Promise<number> {
    const kept = this.kept;
    const handle = await this.open();
    let pos = start;
    let fresh = 0;
    let measuredFrom = 0;
    let measuredBytes = 0;
    let ended = false;
    // A copy without a length: its tag's stands in the first ten bytes, which may come in two parts.
    let first: Buffer | null = !kept.type && total === null && this.copy.cbr ? Buffer.alloc(0) : null;
    const headKnown = (tag: Uint8Array): void => {
      if (!kept.type) {
        kept.total = total ?? (this.copy.cbr ? cbrLength(id3Length(tag), this.copy.cbr.kbps, this.copy.cbr.seconds) : null);
        kept.type = type || "audio/mpeg";
        this.cache.makeRoom(this);
      }
    };
    for (;;) {
      const { done, value } = await within(reader.read(), pos === start ? ANSWER_MS : STALL_MS);
      if (done) {
        ended = true;
        break;
      }
      if (!value?.length) continue;
      let chunk = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
      if (first) {
        first = Buffer.concat([first, chunk]);
        if (first.length < 10) continue;
        chunk = first;
        first = null;
      }
      if (!measuredFrom) {
        headKnown(chunk);
        measuredFrom = Date.now();
      } else measuredBytes += chunk.length;
      const had = this.have(pos) >= chunk.length;
      if (!had) {
        await handle.write(chunk, 0, chunk.length, pos);
        kept.spans = addSpan(kept.spans, pos, pos + chunk.length);
        fresh += chunk.length;
      }
      // Told only now: a disk that takes nothing is noticed while the server can still be asked directly.
      for (const w of this.headWaiters.splice(0)) w.go();
      pos += chunk.length;
      this.lastAt = pos;
      this.wake();
      if (this.stop.signal.aborted) return fresh;
      if (this.ranged) {
        // On to a stretch that's here already, or to somebody waiting far from here.
        if (kept.total !== null && pos < kept.total && this.have(pos) > 0) break;
        const other = this.waiters.find((w) => !this.have(w.at) && (w.at < pos || w.at > pos + NEAR));
        if (other && pos - start >= LEAST_RUN && !this.waiters.some((w) => w.at >= pos && w.at <= pos + NEAR)) break;
      }
      if (!this.wanted() && !this.waiters.length) break;
    }
    if (measuredBytes >= 512 * 1024 && !this.copy.cbr && kept.total !== null) this.cache.options.measured?.(measuredBytes / (Math.max(20, Date.now() - measuredFrom) / 1000));
    if (!ended) return fresh;
    // It ended by itself, before a song's first bytes: no song.
    if (!kept.type) throw new Refused(502);
    if (kept.total === null) kept.total = pos;
    else if (this.copy.cbr && start === 0 && total === null) await this.even(pos);
    else if (!fresh && at < kept.total && !this.have(at)) throw new Error("the answer ended short");
    return fresh;
  }

  /** A copy of even rate has come to its end at `end`, near the length that was said. */
  private async even(end: number): Promise<void> {
    const kept = this.kept;
    const said = kept.total ?? end;
    if (end < said) {
      // Seconds missing: it plays to there, and is asked for anew the next time.
      if (this.copy.cbr && said - end > this.copy.cbr.kbps * 125 * 4) kept.sig = "short";
      await (await this.open()).truncate(said); // zeros
      kept.spans = addSpan(kept.spans, end, said);
      this.wake();
    } else kept.total = end;
  }

  private async finish(): Promise<void> {
    const kept = this.kept;
    if (kept.done) return;
    if (kept.total !== null) await (await this.open()).truncate(kept.total);
    if (this.copy.finish) {
      try {
        this.copy.finish(this.file);
      } catch {
        /* it plays without its length too */
      }
    }
    kept.done = true;
    this.waiters.splice(0).forEach((w) => w.go());
    this.cache.kept(this);
  }
}

export class StreamCache {
  private index = new Map<string, Kept>();
  private live = new Map<string, Live>();
  private queue: { copy: SongCopy; ask: AskServer }[] = [];
  private saving: ReturnType<typeof setTimeout> | null = null;
  private restUntil = 0;
  /** shut: its files aren't opened again, its list isn't written any more */
  over = false;
  readonly now: () => number;

  constructor(readonly options: CacheOptions) {
    this.now = options.now ?? Date.now;
    this.load();
  }

  fileOf(key: string): string {
    return path.join(this.options.dir, `${key}.song`);
  }

  /* ------------------------------------------------------------- the list */

  private load(): void {
    let songs: Record<string, Kept> = {};
    try {
      const saved = JSON.parse(fs.readFileSync(path.join(this.options.dir, "index.json"), "utf8")) as { v?: number; songs?: Record<string, Kept> };
      if (saved?.v === 1 && saved.songs && typeof saved.songs === "object") songs = saved.songs;
    } catch {
      /* nothing kept yet */
    }
    let files: string[] = [];
    try {
      files = fs.readdirSync(this.options.dir).filter((f) => FILE.test(f));
    } catch {
      return;
    }
    for (const f of files) {
      const key = f.slice(0, 40);
      const kept = songs[key];
      if (kept && typeof kept.id === "string" && endOf(kept) > 0 && this.intact(key, kept)) this.index.set(key, kept);
      else drop(this.fileOf(key));
    }
  }

  /** Its file still holds what the list says (somebody may have emptied the folder by hand). */
  private intact(key: string, kept: Kept): boolean {
    try {
      return fs.statSync(this.fileOf(key)).size >= endOf(kept);
    } catch {
      return false;
    }
  }

  /** The disk can't be written to right now. */
  get broken(): boolean {
    return this.now() < this.restUntil;
  }

  diskFailed(error: unknown): void {
    if (!this.broken) console.warn("[bytune] song cache: the disk can't, songs come straight from the server:", (error as NodeJS.ErrnoException).code ?? error);
    this.restUntil = this.now() + DISK_REST_MS;
  }

  save(soon = true): void {
    if (this.saving) clearTimeout(this.saving);
    this.saving = null;
    if (soon) {
      if (this.over) return;
      this.saving = setTimeout(() => this.save(false), 1500);
      this.saving.unref?.();
      return;
    }
    try {
      fs.mkdirSync(this.options.dir, { recursive: true });
      const file = path.join(this.options.dir, "index.json");
      fs.writeFileSync(`${file}.tmp`, JSON.stringify({ v: 1, songs: Object.fromEntries(this.index) }));
      try {
        fs.renameSync(`${file}.tmp`, file);
      } catch {
        // Windows holds a file a moment while something looks at it.
        fs.copyFileSync(`${file}.tmp`, file);
        fs.rmSync(`${file}.tmp`, { force: true });
      }
    } catch (error) {
      console.warn("[bytune] song cache: its list couldn't be saved:", error instanceof Error ? error.message : error);
    }
  }

  /** Whole songs that are here, by id. */
  songs(scopes?: ReadonlySet<string>): string[] {
    return [...new Set([...this.index.values()].filter((k) => k.done && (!scopes || scopes.has(k.scope))).map((k) => k.id))];
  }

  usage(): { bytes: number; songs: number } {
    let bytes = 0;
    for (const k of this.index.values()) bytes += bytesOf(k);
    return { bytes, songs: this.songs().length };
  }

  /** The file of a song that's here whole, else null. */
  whole(copy: Pick<SongCopy, "scope" | "id" | "variant" | "sig">): { file: string; type: string } | null {
    const key = keyOf(copy);
    const kept = this.index.get(key);
    if (!kept?.done || kept.sig !== copy.sig || !fs.existsSync(this.fileOf(key))) return null;
    return { file: this.fileOf(key), type: kept.type };
  }

  /* ------------------------------------------------------------- room */

  private allowed(bytes: number): number {
    let free = Number.POSITIVE_INFINITY;
    try {
      if (this.options.free) free = this.options.free(this.options.dir);
      else {
        const disk = fs.statfsSync(this.options.dir);
        free = disk.bavail * disk.bsize;
      }
    } catch {
      /* unknown: the size chosen counts */
    }
    return Math.max(0, Math.min(this.options.limit, bytes + free - DISK_RESERVE));
  }

  /** Lets go of what wasn't heard for longest until the rest fits (with room for what `live` still brings). */
  makeRoom(live?: Live): void {
    let bytes = this.usage().bytes;
    const limit = this.allowed(bytes);
    const coming = live?.kept.total ? live.kept.total - bytesOf(live.kept) : 0;
    const old = [...this.index.entries()].filter(([key]) => !this.live.has(key)).sort((a, b) => a[1].used - b[1].used);
    for (const [key, kept] of old) {
      if (bytes + coming <= limit) break;
      bytes -= bytesOf(kept);
      this.remove(key);
    }
  }

  private remove(key: string): void {
    this.index.delete(key);
    drop(this.fileOf(key));
    this.save();
    this.options.changed?.();
  }

  /** What's here of this song isn't the song any more: gone once nobody reads it. */
  forget(key: string): void {
    this.index.delete(key);
    if (!this.live.has(key)) this.remove(key);
  }

  setLimit(limit: number): void {
    this.options.limit = Math.max(0, limit);
    this.makeRoom();
  }

  /** Empties it, or drops one server's songs; a song playing right now stays until it's over. */
  async clear(scope?: string): Promise<void> {
    this.queue = [];
    for (const live of this.live.values()) live.ahead = false;
    const goes = (kept: Kept): boolean => !scope || kept.scope === scope;
    const idle = [...this.live.values()].filter((l) => !l.readers && goes(l.kept));
    await Promise.all(
      idle.map(async (l) => {
        await l.halt();
        await l.close();
        // Heard again a moment later it starts anew: this one still counts on the file that goes now.
        if (!l.readers && this.live.get(l.key) === l) this.live.delete(l.key);
      })
    );
    for (const [key, kept] of [...this.index]) if (goes(kept) && !this.live.get(key)?.readers) this.remove(key);
    this.save(false);
  }

  /** Everything let go, files closed (another folder, the app's end). */
  async shut(): Promise<void> {
    this.over = true;
    this.queue = [];
    const all = [...this.live.values()];
    await Promise.all(all.map((l) => l.halt()));
    await Promise.all(all.map((l) => l.close()));
    this.live.clear();
    this.save(false);
  }

  /** Shut for good: its folder is left as it was found. */
  async leave(): Promise<void> {
    await this.shut();
    const { dir } = this.options;
    for (const f of await fs.promises.readdir(dir).catch(() => [] as string[])) if (FILE.test(f) || /^index\.json(\.tmp)?$/.test(f)) drop(path.join(dir, f));
    await fs.promises.rmdir(dir).catch(() => undefined); // only when it's empty
  }

  /* ------------------------------------------------------------- songs at work */

  private open(copy: SongCopy, ask: AskServer): Live {
    const key = keyOf(copy);
    const running = this.live.get(key);
    if (running) return running;
    let kept = this.index.get(key);
    // Another song by now, or its file is gone. Or started, but the server makes this copy anew each time: only whole ones are of use later.
    if (kept && (kept.sig !== copy.sig || !this.intact(key, kept) || (!kept.done && copy.variant !== "file"))) {
      this.remove(key);
      kept = undefined;
    }
    const entry: Kept = kept ?? { id: copy.id, scope: copy.scope, variant: copy.variant, sig: copy.sig, rev: copy.rev, type: "", total: null, spans: [], done: false, used: this.now() };
    if (!kept) drop(this.fileOf(key));
    this.index.set(key, entry);
    const live = new Live(key, entry, copy, ask, this);
    this.live.set(key, live);
    if (kept && kept.rev !== copy.rev) void this.check(live);
    return live;
  }

  /** The server says the song changed: tags alone don't matter, another length means another file (for the next time). */
  private async check(live: Live): Promise<void> {
    const { kept, copy } = live;
    if (copy.variant !== "file" || kept.total === null) {
      kept.rev = copy.rev;
      return;
    }
    try {
      const res = await live.ask("bytes=0-0", AbortSignal.timeout(ANSWER_MS));
      void res.body?.cancel().catch(() => undefined);
      const total = Number(/\/(\d+)$/.exec(res.headers.get("content-range") ?? "")?.[1] ?? Number.NaN);
      if (!Number.isFinite(total)) return;
      if (total === kept.total) kept.rev = copy.rev;
      else this.forget(live.key);
    } catch {
      /* away: what's here will do */
    }
  }

  /** Somebody listens to another song that isn't whole yet: the ones ahead wait. */
  listenerWaits(but: Live): boolean {
    for (const l of this.live.values()) if (l !== but && l.readers > 0 && !l.kept.done) return true;
    return false;
  }

  /** The next songs of the queue, loaded once the one playing is here. Those not named any more aren't loaded on. */
  prepare(songs: { copy: SongCopy; ask: AskServer }[]): void {
    this.queue = this.options.limit > 0 ? songs.slice(0, 3) : [];
    const keys = new Set(this.queue.map((s) => keyOf(s.copy)));
    for (const [key, live] of this.live) live.ahead = keys.has(key);
    this.loadAhead();
  }

  private loadAhead(): void {
    if (this.broken) return;
    if ([...this.live.values()].some((l) => l.running || (l.readers > 0 && !l.kept.done))) return;
    for (const { copy, ask } of this.queue) {
      const kept = this.index.get(keyOf(copy));
      if (kept?.done && kept.sig === copy.sig) {
        // About to be heard: not the one to go when room is needed.
        kept.used = this.now();
        continue;
      }
      if (this.allowed(this.usage().bytes) <= 0) return;
      const live = this.open(copy, ask);
      live.ahead = true;
      live.start();
      return;
    }
  }

  /** A song is whole. */
  kept(live: Live): void {
    if (this.index.get(live.key) !== live.kept) return;
    this.save(false);
    this.options.changed?.();
  }

  /** A song's reading ended, or its last listener went: put away when nobody needs it. */
  async settled(live: Live): Promise<void> {
    if (live.readers > 0 || live.running) return this.loadAhead();
    if (this.live.get(live.key) === live) {
      this.live.delete(live.key);
      await live.close();
      const useless = !live.kept.spans.length || (!live.kept.done && (live.copy.variant !== "file" || this.options.limit <= 0));
      if (!this.live.has(live.key)) {
        if (this.index.get(live.key) !== live.kept) {
          if (!this.index.has(live.key)) drop(this.fileOf(live.key));
        } else if (useless) this.remove(live.key);
      }
      // It couldn't be loaded: not tried again and again.
      if (live.failed) this.queue = this.queue.filter((s) => keyOf(s.copy) !== live.key);
      this.makeRoom();
      this.save();
    }
    this.loadAhead();
  }

  /**
   * Answers a player's request out of the file, waiting for the server where it isn't in yet. False: the disk
   * can't, and nothing was answered (the server is to be asked directly).
   */
  async serve(copy: SongCopy, ask: AskServer, range: string | undefined, res: http.ServerResponse): Promise<boolean> {
    if (this.over || (this.broken && !this.whole(copy))) return false;
    const live = this.open(copy, ask);
    live.readers += 1;
    live.kept.used = this.now();
    let cancel: (() => void) | null = null;
    const release = (): void => {
      live.readers -= 1;
      live.until = this.now() + LINGER_MS;
      cancel?.();
      const timer = setTimeout(() => void this.settled(live), live.kept.done ? 0 : LINGER_MS + 50);
      timer.unref?.();
    };
    res.once("close", release);
    const m = /^bytes=(\d*)-(\d*)$/.exec(range?.trim() ?? "");
    const wanted = m && (m[1] || m[2]) ? m : null;
    try {
      await live.head(wanted?.[1] ? Number(wanted[1]) : 0);
      const from = wanted?.[1] ? Number(wanted[1]) : 0;
      const headers: Record<string, string> = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store", "Content-Type": live.kept.type };
      if (live.kept.total === null && from > 0) await live.wait(Number.POSITIVE_INFINITY, (c) => { cancel = c; });
      if (res.destroyed) return true;
      const total = live.kept.total;
      if (total === null) {
        // Only its end tells how long it is: sent as it comes in.
        res.writeHead(200, headers);
        await this.give(live, res, 0, Number.POSITIVE_INFINITY, (c) => { cancel = c; });
        return true;
      }
      let start = 0;
      let end = total - 1;
      if (wanted) {
        start = wanted[1] ? Number(wanted[1]) : Math.max(0, total - Number(wanted[2]));
        end = wanted[1] && wanted[2] ? Math.min(Number(wanted[2]), total - 1) : total - 1;
        if (start > end || start >= total) {
          res.writeHead(416, { "Content-Range": `bytes */${total}` }).end();
          return true;
        }
        headers["Content-Range"] = `bytes ${start}-${end}/${total}`;
      }
      headers["Accept-Ranges"] = "bytes";
      headers["Content-Length"] = String(end - start + 1);
      await live.opened();
      res.writeHead(wanted ? 206 : 200, headers);
      await this.give(live, res, start, end + 1, (c) => { cancel = c; });
    } catch (error) {
      if (ofDisk(error)) this.diskFailed(error);
      // Broken off in the middle: the player asks again from where it was.
      if (res.headersSent || res.destroyed) res.destroy();
      else if (ofDisk(error)) {
        res.off("close", release);
        release();
        return false;
      } else {
        const status = error instanceof Refused ? error.status : 502;
        res.writeHead(status === 403 ? 404 : status).end();
      }
    }
    return true;
  }

  private async give(live: Live, res: http.ServerResponse, start: number, end: number, gone: (cancel: () => void) => void): Promise<void> {
    const buffer = Buffer.allocUnsafe(128 * 1024);
    const of = live.turn;
    let pos = start;
    while (pos < end && !res.destroyed) {
      if (live.turn !== of) throw new Error("the song was replaced meanwhile");
      const have = live.have(pos);
      if (!have) {
        if (live.kept.done) break;
        await live.wait(pos, gone);
        continue;
      }
      const n = await live.read(buffer, Math.min(have, end - pos, buffer.length), pos);
      if (!n) {
        this.forget(live.key);
        throw new Error("the cached file is shorter than it was");
      }
      if (res.destroyed) return;
      await new Promise<void>((resolve) => {
        const closed = (): void => resolve();
        res.once("close", closed);
        res.write(buffer.subarray(0, n), () => {
          res.off("close", closed);
          resolve();
        });
      });
      pos += n;
    }
    if (!res.destroyed) res.end();
  }
}
