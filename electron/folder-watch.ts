/**
 * Folder watching: new, changed and deleted audio files show up without a
 * manual rescan. Every imported folder gets one recursive fs.watch; events
 * are debounced (copying an album fires hundreds) and end in a single
 * incremental rescan — unchanged files are carried forward, so a rescan
 * costs a directory walk plus parsing of what actually changed.
 *
 * One look after the start finds what changed while Songsta was closed. A
 * folder that is away (a drive not plugged in, a share that sleeps) is asked
 * for again and read anew once it's back.
 */
import * as fs from "fs";
import * as path from "path";
import * as locallib from "./local-library";
import type { LocalLibrary } from "./local-library";
import { foldPathCase } from "./local-paths";
import { reachable, whenBack } from "./reach";

const DEBOUNCE_MS = 4000;
/** The look after the start waits until the window is up and has its lists. */
const CATCH_UP_MS = 20_000;
/** How often a folder that is away is asked for. */
const LOOK_AGAIN_MS = 60_000;

const watchers = new Map<string, fs.FSWatcher>();
/** Folders whose watcher broke off: what changed until it's back is found by a scan. */
const lostTouch = new Set<string>();
let enabled = true;
let timer: NodeJS.Timeout | null = null;
let lookAgain: NodeJS.Timeout | null = null;
let scanning = false;
let pending = false;
let syncing = false;
let syncAgain = false;
let filterNonMusic = true;
let onRescanned: (lib: LocalLibrary) => void = () => undefined;

/** `onRescanned` hears of a scan that found something new. */
export function configureFolderWatch(opts: { onRescanned: (lib: LocalLibrary) => void }): void {
  onRescanned = opts.onRescanned;
  whenBack((dir) => {
    if (!enabled || !locallib.readLocalLibrary().folders.some((f) => f.path === dir)) return;
    // Its old watcher may be dead without having said so.
    unwatch(dir);
    syncFolderWatchers();
    schedule();
  });
  setTimeout(() => {
    if (enabled && locallib.readLocalLibrary().folders.length) void rescan();
  }, CATCH_UP_MS).unref?.();
}

/** The scan option the user last scanned with — watch rescans use the same. */
export function noteFilterNonMusic(value: boolean): void {
  filterNonMusic = value;
}

export function setFolderWatchEnabled(value: boolean): void {
  enabled = value;
  syncFolderWatchers();
}

function schedule(): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void rescan();
  }, DEBOUNCE_MS);
}

async function rescan(): Promise<void> {
  if (scanning) {
    pending = true;
    return;
  }
  scanning = true;
  try {
    const lib = await locallib.scanLibrary(filterNonMusic);
    if (lib.changed) {
      console.log(`[bytune] folder watch: rescanned, ${lib.tracks.length} tracks`);
      onRescanned(lib);
    }
  } catch (err) {
    console.warn("[bytune] folder watch rescan failed:", err instanceof Error ? err.message : err);
  } finally {
    scanning = false;
    if (pending) {
      pending = false;
      schedule();
    }
  }
}

function unwatch(folder: string): void {
  watchers.get(folder)?.close();
  watchers.delete(folder);
}

/** Watch exactly the imported folders (call after folders change). */
export function syncFolderWatchers(): void {
  syncAgain = true;
  if (syncing) return;
  syncing = true;
  void (async () => {
    while (syncAgain) {
      syncAgain = false;
      await watchFolders();
    }
  })().finally(() => {
    syncing = false;
  });
}

async function watchFolders(): Promise<void> {
  const wanted = new Set(enabled ? locallib.readLocalLibrary().folders.map((f) => f.path) : []);
  for (const folder of [...watchers.keys()]) if (!wanted.has(folder)) unwatch(folder);
  let away = false;
  for (const folder of wanted) {
    if (watchers.has(folder)) continue;
    // A nested folder is already covered by its imported parent's watcher.
    if ([...wanted].some((other) => other !== folder && foldPathCase(folder).startsWith(foldPathCase(other) + path.sep))) continue;
    // Asked first: watching a share that is away would hold the app up until the network gives in.
    if (!(await reachable(folder))) {
      away = true;
      continue;
    }
    if (syncAgain) return;
    try {
      const w = fs.watch(folder, { recursive: true, persistent: false }, (_event, filename) => {
        const name = filename ? String(filename) : "";
        // Audio files, or extension-less paths (a folder moved/renamed/deleted).
        if (!name || locallib.isAudioFileName(name) || !path.extname(name)) schedule();
      });
      w.on("error", () => {
        unwatch(folder);
        lostTouch.add(folder);
        lookAgainSoon();
      });
      watchers.set(folder, w);
      if (lostTouch.delete(folder)) schedule();
    } catch (err) {
      console.warn(`[bytune] can't watch ${path.basename(folder)}:`, err instanceof Error ? err.message : err);
    }
  }
  if (away) lookAgainSoon();
}

function lookAgainSoon(): void {
  lookAgain ??= setTimeout(() => {
    lookAgain = null;
    syncFolderWatchers();
  }, LOOK_AGAIN_MS);
  lookAgain.unref?.();
}
