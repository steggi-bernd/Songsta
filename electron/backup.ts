/**
 * Backup export / import — the desktop port of mobile's Backup.kt.
 *
 * A backup is one JSON document the user saves anywhere via the native save
 * picker and restores via the native open picker (no storage permission
 * model on desktop; the dialogs ARE the permission):
 *
 *   { app: "bytune", version: 1, exportedAt,
 *     settings, library, player, recentSearches, listening }
 *
 * Included: settings (minus device-local paths), the full library
 * (liked/playlists/folders/history/downloads index), the player queue,
 * recent searches, and every listening-history bucket.
 * Deliberately excluded: the approved-dirs allowlist and the local-library
 * index (device paths that may not exist on restore; re-picking the folder
 * re-indexes, and local ids are path hashes so playlists re-link).
 *
 * Semantics are replace, not merge (mobile parity): importing wipes the
 * current stores first, so a backup never doubles plays or mixes configs.
 */
import { BrowserWindow, dialog } from "electron";
import * as fs from "fs";
import { randomUUID } from "crypto";
import * as persist from "./persist";
import {
  envelope,
  searchesFromBackup,
  searchesToBackup,
  settingsFromBackup,
  settingsToBackup,
  storeEnvelopeFromBackup,
} from "./backup-transfer";
import { exportAll as statsExportAll, replayForBackup, replayFilesFromBackup, reloadStatsAfterRestore, type MonthBucket } from "./stats";
import { journalForBackup, journalFromBackup, reloadJournalAfterRestore, type Listen } from "./listens";
import { pluginsForBackup, pluginsFromBackup } from "./plugin-store";
import { reloadAllPlugins } from "./plugins";
import * as transition from "./data-transition";

const BACKUP_VERSION = 2;
const MAX_BACKUP_BYTES = 64 * 1024 * 1024;
/** Personal edits and organisation, without account/session or cached other people's data. */
const PORTABLE_STORES = ["album-edits", "library-order", "smart-playlists", "muted", "key-edits", "genre-edits", "own-profile", "skips", "list-dates"];

export interface BackupFile {
  app: string;
  version: number;
  exportedAt: string;
  settings: Record<string, unknown>;
  library: unknown;
  player: unknown;
  recentSearches: unknown;
  listening: MonthBucket[];
  replay?: unknown;
  journal?: Listen[];
  stores?: Record<string, unknown>;
  /** which plugins there are and how they're set; not their code, not their secrets */
  plugins?: unknown;
}

export async function backupExport(parent: BrowserWindow | null): Promise<{ path?: string; cancelled?: boolean }> {
  const now = new Date();
  const stamp = now.toISOString().slice(0, 10);
  const saveOpts = {
    title: "Export Songsta backup",
    defaultPath: `songsta-backup-${stamp}.json`,
    filters: [{ name: "Songsta backup", extensions: ["json"] }],
  };
  const res = parent
    ? await dialog.showSaveDialog(parent, saveOpts)
    : await dialog.showSaveDialog(saveOpts);
  if (res.canceled || !res.filePath) return { cancelled: true };
  const file = await transition.serializeData(async (): Promise<BackupFile> => {
    const journal = await journalForBackup();
    const replay = replayForBackup();
    return JSON.parse(JSON.stringify({ app: "bytune", version: BACKUP_VERSION, exportedAt: now.toISOString(),
      settings: settingsToBackup(persist.readData("settings")), library: persist.readData("library"), player: persist.readData("player"),
      recentSearches: searchesToBackup(persist.readData("recent-searches")), listening: statsExportAll(), replay, journal: journal.map(l => !l.device && !l.originDevice && replay.owner ? { ...l, originDevice: replay.owner } : l),
      stores: Object.fromEntries(PORTABLE_STORES.map(name => [name, persist.readData(name)]).filter(([, value]) => value !== null)), plugins: pluginsForBackup() }));
  });
  const text = JSON.stringify(file, null, 2);
  if (Buffer.byteLength(text, "utf8") > MAX_BACKUP_BYTES) throw new Error("This backup exceeds the supported size");
  const tmp = `${res.filePath}.${randomUUID()}.tmp`;
  try { await fs.promises.writeFile(tmp, text, "utf8"); await fs.promises.rename(tmp, res.filePath); }
  finally { await fs.promises.rm(tmp, { force: true }).catch(() => undefined); }
  return { path: res.filePath };
}

export async function backupImport(
  parent: BrowserWindow | null
): Promise<{ restored?: boolean; cancelled?: boolean; months?: number }> {
  const openOpts = {
    title: "Import Songsta backup",
    properties: ["openFile" as const],
    filters: [{ name: "Songsta backup", extensions: ["json"] }],
  };
  const res = parent
    ? await dialog.showOpenDialog(parent, openOpts)
    : await dialog.showOpenDialog(openOpts);
  if (res.canceled || res.filePaths.length === 0) return { cancelled: true };
  const file = res.filePaths[0];
  const stat = await fs.promises.stat(file).catch(() => null);
  if (!stat || !stat.isFile() || stat.size > MAX_BACKUP_BYTES) {
    throw new Error("That file is too big to be a backup.");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(await fs.promises.readFile(file, "utf-8"));
  } catch {
    throw new Error("That doesn't look like a Songsta backup");
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("That doesn't look like a Songsta backup");
  }
  const doc = raw as Record<string, unknown>;
  if (doc.app !== "bytune") throw new Error("That backup is from another app");
  if (!Number.isInteger(doc.version) || Number(doc.version) < 1 || Number(doc.version) > BACKUP_VERSION) {
    throw new Error("That backup comes from a newer Songsta. Update the app first, then import it.");
  }

  // Store sections must be real zustand envelopes — anything else used to be
  // written verbatim and broke the store the renderer hydrates from.
  const nextLibrary = doc.library != null ? storeEnvelopeFromBackup(doc.library, "library") : null;
  const nextPlayer = doc.player != null ? storeEnvelopeFromBackup(doc.player, "player") : null;
  const restored = Array.isArray(doc.listening) ? replayFilesFromBackup(doc.listening as MonthBucket[], doc.replay) : null;
  if (Number(doc.version) >= 2 && (!restored || !doc.replay || typeof doc.replay !== "object" || !Array.isArray(doc.journal))) throw new Error("Malformed Replay section in backup");
  const restoredJournal = doc.journal !== undefined ? journalFromBackup(doc.journal) : null;
  const stores: Record<string, unknown> = {};
  if (doc.stores != null && (typeof doc.stores !== "object" || Array.isArray(doc.stores))) throw new Error("Malformed personal stores in backup");
  for (const name of PORTABLE_STORES) {
    const value = (doc.stores as Record<string, unknown> | undefined)?.[name];
    if (value !== undefined) stores[name] = storeEnvelopeFromBackup(value, name);
  }

  // The write section is serialized with resets and renderer writes (dialog +
  // parse stay outside — they must not hold the queue while the user browses
  // for a file). Without this a write queued behind a reset could resurrect
  // erased data.
  return transition.serializeData(async () => {
    // Settings: whitelist incoming keys, keep this machine's device-local
    // ones, and write back the zustand envelope the store hydrates from on
    // reload. Re-read inside the queue so a queued write's outcome is the
    // base, not a snapshot taken while the picker was open.
    const nextSettings = settingsFromBackup(doc.settings, persist.readData("settings"));
    const files: Record<string, string> = { "settings.json": JSON.stringify(envelope(nextSettings)) };
    if (nextLibrary) files["library.json"] = JSON.stringify(nextLibrary);
    if (nextPlayer) files["player.json"] = JSON.stringify(nextPlayer);
    for (const [name, value] of Object.entries(stores)) files[`${name}.json`] = JSON.stringify(value);
    // Recent searches: plain array (current format) or a raw zustand envelope
    // (what older exports captured — previously this import was a no-op).
    // An absent field leaves the local store untouched.
    if (doc.recentSearches != null) {
      files["recent-searches.json"] = JSON.stringify(envelope({ searches: searchesFromBackup(doc.recentSearches) }));
    }

    // Drain journal producers before replacing their file. A legacy backup has
    // no journal; retain today's rows locally without folding them into unrelated restored months.
    const currentJournal = await journalForBackup();
    if (restored) {
      files["listening-history.json"] = JSON.stringify(restored.history);
      files["replay-state.json"] = JSON.stringify(restored.replay);
      files["listens.jsonl"] = restoredJournal ?? journalFromBackup(currentJournal, true);
    }
    const plugins = pluginsFromBackup(doc.plugins);
    if (plugins) files["plugins.json"] = plugins;
    await persist.replaceDataFiles(files);
    if (plugins) reloadAllPlugins();
    if (restored) { reloadJournalAfterRestore(); reloadStatsAfterRestore(); }
    transition.invalidateResetDocuments();
    return { restored: true, months: restored?.months ?? 0 };
  });
}
