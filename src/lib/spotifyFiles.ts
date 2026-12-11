/**
 * Spotify exports picked or dropped, as many as come at once: CSV and JSON
 * files are read as they are; a ZIP is looked into by the main process
 * (Exportify's "Export All", Spotify's data download) — one with music in it
 * is a store's album and goes to the purchase import as before. Then they open
 * where they belong: playlists on the page that brings them over (into one
 * playlist when dropped on it), a Liked Songs export in the Liked import.
 */
import { readExportFiles, type ExportFile } from "./spotifyImport";
import { useLibrary } from "../stores/library";
import { useSpotifyImport } from "../stores/spotifyImport";
import { useUI } from "../stores/ui";
import { T } from "./i18n";

/** Far more than any export — guards the renderer against a wrong pick. */
const MAX_FILE_BYTES = 50 * 1024 * 1024;

export const isExportFile = (name: string): boolean => /\.(csv|json)$/i.test(name);
export const isZip = (name: string): boolean => /\.zip$/i.test(name);

/**
 * The export files among `files`, a ZIP's read out of it. A ZIP without an
 * export — a store's album — goes to `album` (a drop imports it), else it
 * is passed over.
 */
export async function exportTexts(files: File[], album?: (zipPath: string) => void): Promise<ExportFile[]> {
  const texts: ExportFile[] = [];
  for (const file of files) {
    if (isExportFile(file.name)) {
      if (file.size <= MAX_FILE_BYTES) texts.push({ name: file.name, text: await file.text() });
      continue;
    }
    if (!isZip(file.name)) continue;
    const path = window.bytune?.pathForFile(file);
    if (!path) continue;
    const inside = await window.bytune?.readExportArchive(path).catch(() => null);
    if (inside?.files.length) texts.push(...inside.files);
    else album?.(path);
  }
  return texts;
}

/** The playlist a drop landed on: a playlist's row or page, or the page recovering into one. */
export function dropPlaylist(target: EventTarget | null): string | undefined {
  const marked = target instanceof Element ? target.closest("[data-drop-playlist]")?.getAttribute("data-drop-playlist") : null;
  const view = useUI.getState().view;
  const fromPage = view.name === "spotify" && view.param?.startsWith("playlist:") ? view.param.slice("playlist:".length) : null;
  const id = marked || fromPage;
  return id && useLibrary.getState().getPlaylist(id) ? id : undefined;
}

/**
 * Exports that came together, opened where they belong: playlists (into
 * `into`, else to pick from, all ticked), else a Liked Songs export. Says so
 * when none of them is an export.
 */
export function openExports(files: ExportFile[], into?: string): void {
  if (!files.length) return;
  const imp = useSpotifyImport.getState();
  const ui = useUI.getState();
  const { playlists, liked, errors } = readExportFiles(files, true);
  if (playlists.length) {
    imp.loadPlaylistFiles(files, into);
    ui.navigate({ name: "spotify", param: into ? `playlist:${into}` : "playlist" });
    return;
  }
  if (liked) {
    imp.loadText(liked.text, liked.name);
    ui.navigate({ name: "spotify" });
    return;
  }
  ui.toast(errors.length === 1 ? errors[0].message : T("None of these files is a Spotify export."), "error");
}
