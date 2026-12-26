/** JSON file persistence for renderer stores (userData/data/<name>.json). */
import { app } from "electron";
import * as fs from "fs";
import * as path from "path";

/** The folder that's there and in order; asked for at every read and write, a thousand times at a start. */
let ready = "";
function dataDir(): string {
  const dir = path.join(app.getPath("userData"), "data");
  if (dir !== ready || !fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
    recoverRestore(dir);
    ready = dir;
  }
  sweepTmpFiles(dir);
  return dir;
}

const RESTORE_JOURNAL = ".restore-rollback.json";
const validRestoreName = (name: string): boolean => name === "listens.jsonl" || /^[a-zA-Z0-9_-]+\.json$/.test(name);
function readJournal(journal: string): { name: string; before: string | null }[] | null {
  try {
    const entries = JSON.parse(fs.readFileSync(journal, "utf8"));
    const whole = Array.isArray(entries) && entries.every((e) => e && validRestoreName(String(e.name)) && (e.before === null || typeof e.before === "string"));
    return whole ? entries : null;
  } catch {
    return null;
  }
}
/** A killed multi-file import is rolled back before any store is read again. */
function recoverRestore(dir: string): void {
  const journal = path.join(dir, RESTORE_JOURNAL);
  if (!fs.existsSync(journal)) return;
  const entries = readJournal(journal);
  if (!entries) {
    // Damaged (a power cut in just that moment): what the import had written by then stays. The app has to start.
    fs.renameSync(journal, `${journal}.damaged`);
    return;
  }
  for (const { name, before } of entries) {
    const file = path.join(dir, name), tmp = `${file}.restore.tmp`;
    if (before === null) fs.rmSync(file, { force: true });
    else { fs.writeFileSync(tmp, before, "utf8"); fs.renameSync(tmp, file); }
  }
  fs.unlinkSync(journal);
}

/** Stage every backup section before replacing any. The journal also covers a process killed mid-commit. */
export async function replaceDataFiles(files: Record<string, string>): Promise<void> {
  for (const name of Object.keys(files)) if (!validRestoreName(name)) throw new Error("Invalid backup data file");
  await drainWrites();
  const dir = dataDir(), journal = path.join(dir, RESTORE_JOURNAL), staged: string[] = [];
  const before = Object.keys(files).map(name => ({ name, before: fs.existsSync(path.join(dir, name)) ? fs.readFileSync(path.join(dir, name), "utf8") : null }));
  try {
    for (const [name, text] of Object.entries(files)) {
      const tmp = `${path.join(dir, name)}.restore.tmp`; staged.push(tmp);
      fs.writeFileSync(tmp, text, "utf8");
    }
    const nextJournal = `${journal}.tmp`; staged.push(nextJournal);
    // Looked for by the next one who asks for the folder, should putting it back fail as well.
    ready = "";
    fs.writeFileSync(nextJournal, JSON.stringify(before), "utf8"); fs.renameSync(nextJournal, journal);
    for (const name of Object.keys(files)) fs.renameSync(`${path.join(dir, name)}.restore.tmp`, path.join(dir, name));
    fs.unlinkSync(journal);
  } catch (error) {
    recoverRestore(dir);
    throw error;
  } finally {
    for (const tmp of staged) { try { fs.unlinkSync(tmp); } catch { /* already committed */ } }
  }
}

/**
 * Stale `*.tmp` files from interrupted atomic writes (kill mid-rename, AV
 * races) never get reaped by the writer — sweep them occasionally so the
 * data folder doesn't fill with garbage.
 */
let lastSweep = 0;
function sweepTmpFiles(dir: string): void {
  const now = Date.now();
  if (now - lastSweep < 5 * 60 * 1000) return;
  lastSweep = now;
  try {
    for (const f of fs.readdirSync(dir)) {
      if (f.endsWith(".tmp") && !activeTemps.has(path.join(dir, f))) {
        try {
          fs.unlinkSync(path.join(dir, f));
        } catch {
          /* ignore */
        }
      }
    }
  } catch {
    /* ignore */
  }
}

function safeName(name: string): string {
  const clean = name.replace(/[^a-zA-Z0-9_-]/g, "");
  return clean || "store";
}

export function readData(name: string): unknown {
  const file = path.join(dataDir(), `${safeName(name)}.json`);
  try {
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, "utf-8"));
  } catch {
    return null;
  }
}

const KEEP_MS = 60_000;
const kept = new Map<string, { stamp: string; data: unknown; end: NodeJS.Timeout }>();

/**
 * A big store that's asked for again and again (a server's song list, several MB, several times at every song's
 * start): read once and kept while its file stays the same one, let go of after a minute without a question. What
 * comes back is shared, so nobody changes it.
 */
export function readKept(name: string): unknown {
  const file = path.join(dataDir(), `${safeName(name)}.json`);
  const had = kept.get(file);
  if (had) clearTimeout(had.end);
  kept.delete(file);
  let stamp: string;
  try {
    // Every write puts a new file in its place (writeAtomic).
    const at = fs.statSync(file);
    stamp = `${at.ino}:${at.mtimeMs}:${at.size}`;
  } catch {
    return null;
  }
  const data = had?.stamp === stamp ? had.data : readData(name);
  // Nothing in it, or it couldn't be read just now (a virus scanner holds it): looked at again next time.
  if (data === null) return null;
  const end = setTimeout(() => kept.delete(file), KEEP_MS);
  end.unref?.();
  kept.set(file, { stamp, data, end });
  return data;
}

/**
 * On the disk itself before it takes the old one's place: after a power cut Windows kept the new name and lost what
 * was in it, playlists and all. Where the player stands is written every two seconds and goes without.
 */
const WRITTEN_ALL_THE_TIME = new Set(["player.json", "window.json", "pip-rect.json"]);

/**
 * Rename can lose a race with file-system filters (antivirus) on Windows —
 * retry briefly, then fall back to an in-place write so data is never lost.
 */
async function writeAtomic(file: string, json: string, current: () => boolean): Promise<void> {
  if (!current()) return;
  const tmp = `${file}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  activeTemps.add(tmp);
  try {
    await fs.promises.writeFile(tmp, json, { encoding: "utf-8", flush: !WRITTEN_ALL_THE_TIME.has(path.basename(file)) });
    for (let attempt = 0; attempt < 4; attempt++) {
      if (!current()) return;
      try {
        // No asynchronous OS commit may outlive this generation check and
        // overwrite a newer synchronous shutdown write (or a reset).
        fs.renameSync(tmp, file);
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 40 * (attempt + 1)));
      }
    }
    if (current()) fs.copyFileSync(tmp, file);
  } finally {
    try { await fs.promises.unlink(tmp); } catch { /* absent after rename */ }
    activeTemps.delete(tmp);
  }
}

const pendingWrites = new Map<string, Promise<void>>();
const activeTemps = new Set<string>();
const syncVersions = new Map<string, number>();
let resetGeneration = 0;
let resetting = false;
let resetTask: Promise<void> | null = null;

/** Drain writes already accepted; callers must stop producers first. */
export async function drainWrites(): Promise<void> {
  while (pendingWrites.size) await Promise.allSettled([...pendingWrites.values()]);
}

export async function writeData(name: string, data: unknown): Promise<void> {
  if (resetting) throw new Error("App data reset in progress");
  const dir = dataDir();
  const file = path.join(dir, `${safeName(name)}.json`);
  // Capture mutable callers (notably sync-meta) before waiting for disk.
  const json = JSON.stringify(data);
  const previous = pendingWrites.get(file) ?? Promise.resolve();
  const generation = resetGeneration;
  const syncVersion = syncVersions.get(file) ?? 0;
  const current = (): boolean => !resetting && generation === resetGeneration && syncVersion === (syncVersions.get(file) ?? 0);
  const write = previous.catch(() => undefined).then(() => writeAtomic(file, json, current));
  pendingWrites.set(file, write);
  try {
    await write;
  } finally {
    if (pendingWrites.get(file) === write) pendingWrites.delete(file);
  }
}

/**
 * Synchronous twin of writeData for shutdown paths: `before-quit` cannot
 * await async work, and whatever it persists must be on disk before the
 * process exits. Same atomic temp+rename as the async path, with a copy and
 * finally an in-place write as fallbacks so the value always lands.
 */
export function writeDataSync(name: string, data: unknown): void {
  if (resetting) throw new Error("App data reset in progress");
  const dir = dataDir();
  const file = path.join(dir, `${safeName(name)}.json`);
  const json = JSON.stringify(data);
  // Invalidate older queued/in-flight snapshots. Async writes only prepare
  // temp files off-thread; their generation check + commit is synchronous.
  syncVersions.set(file, (syncVersions.get(file) ?? 0) + 1);
  const tmp = `${file}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    fs.writeFileSync(tmp, json, { encoding: "utf-8", flush: true });
    try {
      fs.renameSync(tmp, file);
    } catch {
      try {
        fs.copyFileSync(tmp, file);
      } catch {
        fs.writeFileSync(file, json, "utf-8");
      }
    }
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* absent after rename */ }
  }
}

/**
 * Erase every app-data store: renderer JSON stores, listening-history
 * buckets and extracted local covers (derived caches — rescans rebuild
 * them). Downloaded audio files are the user's files and are never touched.
 *
 * Safe against in-flight writes: first stop producers (`resetting` makes
 * writeData refuse and makes queued atomic commits no-op), then wait for
 * writes already accepted to drain, then delete. Main must call the other
 * modules' own reset/cancel primitives BEFORE this so no new writes are
 * produced during the drain. After the first reset completes, the flag
 * clears and new writes are accepted again (post-reset defaults).
 */
export async function resetAppData(): Promise<void> {
  if (resetTask) return resetTask;
  resetting = true;
  resetGeneration += 1;
  resetTask = Promise.resolve().then(async () => {
    try {
      await drainWrites();
      const dir = dataDir();
      const names = new Set([
        "player",
        "library",
        "settings",
        "recent-searches",
        "listening-signals",
        "listening-history",
        "replay-state",
        "artist-meta-cache",
        "account",
        "profile",
        "auth",
        "sync-meta",
        "approved-dirs",
        "local-library",
        "data-owner",
        "smart-playlists",
        "spotify-import",
        "album-edits",
        "library-order",
        "library-sync",
        "muted",
        "device-names",
        "server-sync",
        "song-info",
        "list-dates",
        "skips",
        "albums-seen",
        "listen-sync",
        "album-genres",
        "key-edits",
        "genre-edits",
        "own-profile",
        "song-cache",
        "plugins",
        "plugin-log",
      ]);
      // Enumerate after draining so every ownership archive is accounted for.
      for (const f of fs.readdirSync(dir)) {
        if ((f.startsWith("owner-") || f.startsWith("plugin-")) && f.endsWith(".json")) names.add(f.slice(0, -5));
      }
      for (const name of names) {
        try {
          await fs.promises.unlink(path.join(dir, `${name}.json`));
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
        }
      }
      // Do not report success for an incomplete reset (e.g. a locked file).
      await fs.promises.rm(path.join(dir, "stats"), { recursive: true, force: true });
      // Snapshots an older version kept there; a reset must not leave them
      // recoverable on disk.
      await fs.promises.rm(path.join(dir, "backups"), { recursive: true, force: true });
      await fs.promises.rm(path.join(app.getPath("userData"), "local-art"), { recursive: true, force: true });
      await fs.promises.rm(path.join(app.getPath("userData"), "plugins"), { recursive: true, force: true });
    } finally {
      // Invalidate every async write captured before the reset. They must
      // not resurrect pre-reset content; new writes are accepted again.
      resetGeneration += 1;
      pendingWrites.clear();
      resetting = false;
      resetTask = null;
    }
  });
  return resetTask;
}

/**
 * One-time migration: carry the user's library/settings from a previous
 * install's userData location on first boot.
 */
export function migrateLegacyData(): void {
  try {
    const current = dataDir();
    const legacyRoot = app.getPath("appData");
    for (const legacyName of ["EDITH Music"]) {
      const legacyDir = path.join(legacyRoot, legacyName, "data");
      if (path.resolve(legacyDir) === path.resolve(current)) continue;
      if (!fs.existsSync(legacyDir)) continue;
      const existing = fs.readdirSync(current).filter((f) => f.endsWith(".json"));
      if (existing.length > 0) return; // already has data — never overwrite
      for (const f of fs.readdirSync(legacyDir)) {
        if (!f.endsWith(".json")) continue;
        const src = path.join(legacyDir, f);
        try {
          fs.copyFileSync(src, path.join(current, f));
        } catch {
          /* skip unreadable file */
        }
      }
      return;
    }
  } catch (err) {
    console.warn("[bytune] legacy data migration failed:", err);
  }
}
