/**
 * Song DNA as your computer found it, as it came through the sync service (src/lib/dnaShare.ts, the "dna"
 * document; libraryDocs.ts takes it in): for each song the computer compared, the songs it shares passages
 * with and where. The phone compares nothing itself; Klingt wie shows these (screens/SoundsLikeScreen.tsx).
 * Kept in a file of the app's own, for the account signed in: signing out lets it go.
 */
import { create } from "zustand";
import { readDnaDoc, sharedRelativesOf, soundKeyOf, soundKeysOf, type DnaDoc, type SharedRelative, type Track } from "../shared";
import { readJson, removeJson, writeJson } from "../storage";

const FILE = "dna-share.json";

interface DnaShareState {
  dna: DnaDoc;
  restored: boolean;
  restore(): Promise<void>;
  keep(doc: DnaDoc): void;
  /** signed out: none of it stays */
  clear(): void;
}

export const useDnaShare = create<DnaShareState>((set, get) => ({
  dna: {},
  restored: false,
  async restore() {
    if (get().restored) return;
    const saved = await readJson<unknown>(FILE);
    // Something taken in before the file was read stays.
    set((s) => ({ dna: s.dna.songs ? s.dna : saved ? readDnaDoc(saved) : {}, restored: true }));
  },
  keep(doc) {
    set({ dna: doc });
    writeJson(FILE, doc);
  },
  clear() {
    set({ dna: {} });
    removeJson(FILE);
  },
}));

/** The library's songs by the keys the document names them by, worked out once per library. */
let made: { tracks: readonly Track[]; byKey: Map<string, Track> } | null = null;
function songsByKey(tracks: readonly Track[]): Map<string, Track> {
  if (made && made.tracks === tracks) return made.byKey;
  const byKey = new Map<string, Track>();
  // A server song by its id first; by artist, title and length only where no song has that as its own.
  for (const t of tracks) {
    const own = soundKeyOf(t);
    if (own && !byKey.has(own)) byKey.set(own, t);
  }
  for (const t of tracks) for (const key of soundKeysOf(t)) if (!byKey.has(key)) byKey.set(key, t);
  made = { tracks, byKey };
  return byKey;
}

/**
 * The songs of yours this one shares passages with, as the computer found them; each once, the song itself
 * left out. None when the computer hasn't compared it (then there's nothing to say about it either way).
 */
export function sharedRelativesFor(song: Track, tracks: readonly Track[], dna: DnaDoc): SharedRelative<Track>[] | null {
  const byKey = songsByKey(tracks);
  const found = sharedRelativesOf(song, dna, (key) => byKey.get(key));
  if (!found) return null;
  const seen = new Set<string>([song.id]);
  return found.filter((r) => !seen.has(r.track.id) && !!seen.add(r.track.id));
}

void useDnaShare.getState().restore();
