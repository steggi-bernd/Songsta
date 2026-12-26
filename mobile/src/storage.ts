/**
 * Small JSON files in the app's own folder: the library's copy, the playlists,
 * where the player stopped. A new version is written beside the old one and only
 * then takes its place, so an app killed halfway keeps the last good one.
 */
import { File, Paths } from "expo-file-system";

const nextOf = (name: string): File => new File(Paths.document, `${name}.next`);
const pendingOf = (name: string): File => new File(Paths.document, `${name}.pending`);
const recoveryFile = (): File => new File(Paths.document, ".restore-rollback.json");
const validName = (name: string): boolean => /^[a-zA-Z0-9_-]+\.json(?:\.(?:next|pending))?$/.test(name);
function readJournal(journal: File): { name: string; before: string | null }[] | null {
  try {
    const entries = JSON.parse(journal.textSync());
    const whole = Array.isArray(entries) && entries.every((e) => e && validName(String(e.name)) && (e.before === null || typeof e.before === "string"));
    return whole ? entries : null;
  } catch {
    return null;
  }
}
function recoverRestore(): void {
  const journal = recoveryFile();
  if (!journal.exists) return;
  const entries = readJournal(journal);
  if (!entries) {
    // Damaged (the battery went flat in just that moment): what the import had written by then stays. The app has to start.
    journal.delete();
    return;
  }
  for (const { name, before } of entries) {
    const file = new File(Paths.document, name);
    if (before === null) { if (file.exists) file.delete(); }
    else file.writeSync(before);
  }
  journal.delete();
}
function validJson(file: File): boolean {
  try { if (file.exists) { JSON.parse(file.textSync()); return true; } } catch { /* another copy */ }
  return false;
}

/** A backup was put back (phoneBackup.ts): nothing still running here writes over it before the app starts anew. */
let held = false;

export async function readJson<T>(name: string): Promise<T | null> {
  recoverRestore();
  for (const file of [new File(Paths.document, name), nextOf(name), pendingOf(name)]) {
    try {
      if (file.exists) return JSON.parse(await file.text()) as T;
    } catch {
      /* not readable: the other one, if there is one */
    }
  }
  return null;
}

export function writeJson(name: string, value: unknown): boolean {
  if (held) return false;
  try {
    recoverRestore();
    const text = JSON.stringify(value);
    if (text === undefined) return false;
    const file = new File(Paths.document, name), previous = nextOf(name), pending = pendingOf(name);
    // Never overwrite the sole complete recovery copy. The second slot also
    // survives a failed rename followed by another partial write.
    const next = !validJson(file) && validJson(previous) && !validJson(pending) ? pending : previous;
    if (next.exists) next.delete();
    // Not the plain write: that one runs later on its own, and two of them can tear a file apart.
    next.writeSync(text);
    if (file.exists) file.delete();
    next.rename(name);
    for (const old of [nextOf(name), pendingOf(name)]) { try { if (old.exists) old.delete(); } catch { /* main is committed */ } }
    return true;
  } catch {
    /* a copy for next time: the app runs on without it */
    return false;
  }
}

export function removeJson(name: string): void {
  if (held) return;
  try {
    recoverRestore();
    for (const file of [new File(Paths.document, name), nextOf(name), pendingOf(name)]) {
      if (file.exists) file.delete();
    }
  } catch {
    /* gone either way next time it is written */
  }
}

/** Prepare all restored stores first. A killed commit is rolled back before the next read. */
export function restoreJsonFiles(values: Record<string, unknown>): void {
  if (held) throw new Error("A backup has already been restored");
  recoverRestore();
  const files = Object.entries(values).map(([name, value]) => {
    if (!/^[a-zA-Z0-9_-]+\.json$/.test(name)) throw new Error("Invalid backup file name");
    const text = JSON.stringify(value); if (text === undefined) throw new Error("Invalid backup file value");
    return { name, text, staged: new File(Paths.document, `${name}.restore-next`) };
  });
  const before = files.flatMap(({ name }) => [name, `${name}.next`, `${name}.pending`].map(key => {
    const file = new File(Paths.document, key); return { name: key, before: file.exists ? file.textSync() : null };
  }));
  const journal = recoveryFile();
  const journalNext = new File(Paths.document, ".restore-rollback.next");
  try {
    for (const { text, staged } of files) staged.writeSync(text);
    journalNext.writeSync(JSON.stringify(before)); journalNext.rename(".restore-rollback.json");
    for (const { name, staged } of files) {
      const file = new File(Paths.document, name); if (file.exists) file.delete(); staged.rename(name);
      for (const old of [nextOf(name), pendingOf(name)]) if (old.exists) old.delete();
    }
    journal.delete(); held = true;
  } catch (error) { recoverRestore(); throw error; }
  finally {
    for (const { name } of files) { const staged = new File(Paths.document, `${name}.restore-next`); try { if (staged.exists) staged.delete(); } catch { /* recovered on next launch */ } }
    const stagedJournal = new File(Paths.document, ".restore-rollback.next"); try { if (stagedJournal.exists) stagedJournal.delete(); } catch { /* no committed data there */ }
  }
}
