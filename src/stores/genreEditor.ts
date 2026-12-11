/** Which songs the genre editor (components/SongGenreEditor.tsx) is open for, if any: from a song's menu, an album's editor, Klingt wie. */
import { create } from "zustand";
import type { Track } from "../types";

export interface GenreEditorRequest {
  songs: Track[];
  /** what the dialog says it edits: a song's title, an album's */
  title: string;
}

export const useGenreEditor = create<{ request: GenreEditorRequest | null }>(() => ({ request: null }));

/** Opens the editor for one song or several (an album's), over whatever is open. */
export function openGenreEditor(songs: Track[], title?: string): void {
  if (songs.length) useGenreEditor.setState({ request: { songs, title: title ?? songs[0].title } });
}
