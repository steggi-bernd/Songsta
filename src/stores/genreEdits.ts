import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { storage } from "../lib/persist";
import { takeBack } from "../lib/savedState";
import { useAlbumEdits } from "./albumEdits";

interface GenreEdits {
  genres: Record<string, string[]>;
  setGenres(copies: string[], labels: string[] | null): void;
}
export const useGenreEdits = create<GenreEdits>()(persist((set) => ({
  genres: {},
  setGenres(copies, labels) {
    set(state => {
      const genres = { ...state.genres };
      for (const id of copies) {
        if (labels) genres[id] = labels;
        else delete genres[id];
      }
      return { genres };
    });
  },
}), { name: "genre-edits", storage: createJSONStorage(() => storage), version: 1, merge: takeBack }));

/**
 * Genres chosen here before they went along to the other devices (until 2026-12-05) move once into the album
 * edits (stores/albumEdits.ts `genres`), which sync; a choice made since stays as it is. This store then stays
 * empty; old backups still bring their genres back through it.
 */
export function moveGenreEdits(): void {
  const move = (): void => {
    if (!useGenreEdits.persist.hasHydrated() || !useAlbumEdits.persist.hasHydrated()) return;
    const old = useGenreEdits.getState().genres;
    if (!Object.keys(old).length) return;
    useAlbumEdits.setState((s) => ({ genres: { ...old, ...(s.genres ?? {}) } }));
    useGenreEdits.setState({ genres: {} });
  };
  move();
  useGenreEdits.persist.onFinishHydration(move);
  useAlbumEdits.persist.onFinishHydration(move);
}
