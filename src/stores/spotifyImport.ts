/**
 * The Spotify import: the parsed export, what the user decided about
 * uncertain matches, and which songs "Add to Liked Songs" brought over —
 * and beside it a playlist being recovered (its own file, the ByTune
 * playlist it goes into). Persisted, so the import survives a restart — buy
 * songs over a few days, come back, add again. The matches themselves are worked out live
 * from the catalogue (lib/spotifyImport.ts), so songs added to the library
 * meanwhile move from "Missing" to "In your library" by themselves.
 *
 * Decisions are kept by the song's Spotify identity (entryKey), not by its
 * row: they still apply to a fresh export of the same Liked Songs, and
 * "Start over" keeps them.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { storage } from "../lib/persist";
import { takeBack } from "../lib/savedState";
import { parseSpotifyExport, readExportFiles, type ExportFile, type FilePlaylist, type SpotifyEntry } from "../lib/spotifyImport";
import { errorWords } from "../lib/errorWords";
import { T } from "../lib/i18n";

/** Far more than any Liked Songs export — guards the renderer against a wrong pick. */
const MAX_FILE_BYTES = 50 * 1024 * 1024;

/** A Spotify playlist being recovered. */
export interface PlaylistImport {
  fileName: string;
  /** its name in Spotify — the ByTune playlist's, when the import makes one */
  name: string;
  entries: SpotifyEntry[];
  /** the ByTune playlist its songs go into; none yet: the first add makes one */
  playlistId?: string;
}

/** A playlist made from a Spotify export: what it still waits for is worked out from the export (lib/playlistRecovery.ts). */
export interface RecoveredPlaylist {
  name: string;
  fileName: string;
  entries: SpotifyEntry[];
  /** the export's songs that got in once (entryKey): taken out by hand, they stay out */
  added: string[];
}

interface SpotifyImportState {
  fileName: string | null;
  entries: SpotifyEntry[];
  /** the export carries like dates, so the order is Spotify's own */
  dated: boolean;
  error: string | null;
  /** entryKey → the user's verdict on an uncertain match */
  verdicts: Record<string, "same" | "different">;
  /** entryKey → the library song id the user picked by hand */
  picks: Record<string, string>;
  /** library song ids every "Add to Liked Songs" so far laid out */
  likedIds: string[];
  /** the playlist being recovered */
  playlist: PlaylistImport | null;
  /** the playlists recovered so far, by their ByTune id */
  recovered: Record<string, RecoveredPlaylist>;
  /**
   * Playlists to pick from (not kept): a data download's, or those of several
   * files picked or dropped together — with a Liked Songs export that came
   * along, and the files that held no playlist songs.
   */
  playlistChoices: { lists: FilePlaylist[]; into?: string; liked?: ExportFile; skipped?: string[] } | null;
  playlistError: string | null;
  /** the playlists the last bringing-over of several made, shown together until "Done" */
  batch: string[];
  load(file: File): Promise<void>;
  /** a Liked Songs export's text */
  loadText(text: string, fileName: string): void;
  /** a playlist export, to go into `into` (a ByTune playlist) or a new one */
  loadPlaylist(file: File, into?: string): Promise<void>;
  /** playlist exports picked or dropped together: one playlist opens, several are offered to pick from */
  loadPlaylistFiles(files: ExportFile[], into?: string): void;
  /** of a data download's playlists, recover this one */
  choosePlaylist(index: number): void;
  /** the Liked Songs export that came along with the playlists goes to the Liked import */
  takeLiked(): void;
  setBatch(ids: string[]): void;
  /** the ByTune playlist the import made */
  notePlaylist(playlistId: string): void;
  /** forget the playlist file */
  resetPlaylist(): void;
  rememberRecovered(playlistId: string, recovered: RecoveredPlaylist): void;
  noteRecoveredAdded(playlistId: string, keys: string[]): void;
  /** the playlist goes on as it is: it no longer waits for anything */
  forgetRecovered(playlistId: string): void;
  /** open what a recovered playlist remembers, to see what it waits for */
  openRecovered(playlistId: string): void;
  setVerdict(key: string, verdict: "same" | "different" | null): void;
  setVerdicts(keys: string[], verdict: "same" | "different"): void;
  pick(key: string, trackId: string | null): void;
  noteLiked(ids: string[]): void;
  /** Keep manual picks and imported-like membership attached to a replaced recording. */
  replaceTrackIds(swaps: ReadonlyMap<string, string>): void;
  /** forget the file; the decisions stay for the next export */
  reset(): void;
}

export const useSpotifyImport = create<SpotifyImportState>()(
  persist(
    (set, get) => ({
      fileName: null,
      entries: [],
      dated: false,
      error: null,
      verdicts: {},
      picks: {},
      likedIds: [],
      playlist: null,
      recovered: {},
      playlistChoices: null,
      playlistError: null,
      batch: [],

      async load(file) {
        if (file.size > MAX_FILE_BYTES) {
          set({ error: T("That file is far too large for a Liked Songs export.") });
          return;
        }
        get().loadText(await file.text(), file.name);
      },

      loadText(text, fileName) {
        try {
          const { entries, dated } = parseSpotifyExport(text, fileName);
          set({ fileName, entries, dated, error: null });
        } catch (err) {
          set({ error: errorWords(err, T("Couldn't read that file.")) });
        }
      },

      async loadPlaylist(file, into) {
        if (file.size > MAX_FILE_BYTES) {
          set({ playlistError: T("That file is far too large for a playlist export.") });
          return;
        }
        get().loadPlaylistFiles([{ name: file.name, text: await file.text() }], into);
      },

      loadPlaylistFiles(files, into) {
        const { playlists, liked, errors } = readExportFiles(files);
        if (!playlists.length) {
          set({
            playlistError: liked
              ? T("That's a Liked Songs export: bring it over under Import from Spotify.")
              : errors.length === 1
                ? errors[0].message
                : T("No playlist with songs in these files."),
          });
          return;
        }
        if (playlists.length === 1 && !liked && !errors.length) {
          set({ playlist: { ...playlists[0], playlistId: into }, playlistChoices: null, playlistError: null });
          return;
        }
        // The list to pick from takes the page; a playlist recovered before stays remembered (recovered).
        set({ playlist: null, playlistChoices: { lists: playlists, into, liked: liked ?? undefined, skipped: errors.map((e) => e.name) }, playlistError: null });
      },

      choosePlaylist(index) {
        const choices = get().playlistChoices;
        const list = choices?.lists[index];
        if (!choices || !list) return;
        set({ playlist: { fileName: list.fileName, name: list.name, entries: list.entries, playlistId: choices.into }, playlistChoices: null });
      },

      takeLiked() {
        const liked = get().playlistChoices?.liked;
        if (!liked) return;
        get().loadText(liked.text, liked.name);
        set((s) => ({ playlistChoices: s.playlistChoices ? { ...s.playlistChoices, liked: undefined } : null }));
      },

      setBatch(ids) {
        set({ batch: ids });
      },

      notePlaylist(playlistId) {
        const current = get().playlist;
        if (current) set({ playlist: { ...current, playlistId } });
      },

      resetPlaylist() {
        set({ playlist: null, playlistChoices: null, playlistError: null });
      },

      rememberRecovered(playlistId, recovered) {
        set((s) => ({ recovered: { ...s.recovered, [playlistId]: recovered } }));
      },

      noteRecoveredAdded(playlistId, keys) {
        set((s) => {
          const current = s.recovered[playlistId];
          if (!current) return s;
          return { recovered: { ...s.recovered, [playlistId]: { ...current, added: [...new Set([...current.added, ...keys])] } } };
        });
      },

      forgetRecovered(playlistId) {
        set((s) => {
          const recovered = { ...s.recovered };
          delete recovered[playlistId];
          return { recovered };
        });
      },

      openRecovered(playlistId) {
        const remembered = get().recovered[playlistId];
        if (remembered) set({ playlist: { fileName: remembered.fileName, name: remembered.name, entries: remembered.entries, playlistId }, playlistChoices: null, playlistError: null });
      },

      setVerdict(key, verdict) {
        set((s) => {
          const verdicts = { ...s.verdicts };
          if (verdict) verdicts[key] = verdict;
          else delete verdicts[key];
          return { verdicts };
        });
      },

      setVerdicts(keys, verdict) {
        set((s) => {
          const verdicts = { ...s.verdicts };
          for (const k of keys) verdicts[k] = verdict;
          return { verdicts };
        });
      },

      pick(key, trackId) {
        set((s) => {
          const picks = { ...s.picks };
          if (trackId) picks[key] = trackId;
          else delete picks[key];
          return { picks };
        });
      },

      noteLiked(ids) {
        // All of them, not just the last add's: a song an import brought that
        // later drops out of the export goes below the import, never on top as
        // a like made here — however many adds later that happens.
        set((s) => ({ likedIds: [...new Set([...s.likedIds, ...ids])] }));
      },

      replaceTrackIds(swaps) {
        const s = get();
        const likedIds = [...new Set(s.likedIds.map(id => swaps.get(id) ?? id))];
        const picks = Object.fromEntries(Object.entries(s.picks).map(([key, id]) => [key, swaps.get(id) ?? id]));
        if (likedIds.length === s.likedIds.length && likedIds.every((id, i) => id === s.likedIds[i]) &&
          Object.keys(picks).every(key => picks[key] === s.picks[key])) return;
        set({ likedIds, picks });
      },

      reset() {
        set({ fileName: null, entries: [], dated: false, error: null });
      },
    }),
    {
      name: "spotify-import",
      storage: createJSONStorage(() => storage),
      merge: takeBack,
      partialize: (s) =>
        ({
          fileName: s.fileName,
          entries: s.entries,
          dated: s.dated,
          verdicts: s.verdicts,
          picks: s.picks,
          likedIds: s.likedIds,
          playlist: s.playlist,
          recovered: s.recovered,
          batch: s.batch,
        }) as unknown as SpotifyImportState,
    }
  )
);
