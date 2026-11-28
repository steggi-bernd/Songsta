import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { storage } from "../lib/persist";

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
}), { name: "genre-edits", storage: createJSONStorage(() => storage), version: 1 }));
