/**
 * Songs from the server that lie on the phone whole because they were heard, or
 * come next (SongCache.kt keeps them and makes room). They play without the
 * server, and over mobile data they cost nothing.
 */
import { create } from "zustand";
import Player, { type KeptSong } from "../../modules/media3-player";
import { itemIdOf } from "../jellyfin";
import type { StreamChoice } from "../quality";
import type { Track } from "../shared";
import { useSession } from "./session";

interface HeardState {
  /** by the server's id of the song */
  songs: Record<string, KeptSong[]>;
  count: number;
  /** what lies here, begun songs included */
  bytes: number;
  look(): Promise<void>;
  clear(): Promise<void>;
}

export const useHeard = create<HeardState>((set, get) => ({
  songs: {},
  count: 0,
  bytes: 0,
  async look() {
    const now = await Player.songCacheSongs().catch(() => null);
    if (!now) return;
    const songs: Record<string, KeptSong[]> = {};
    for (const song of now.songs) (songs[song.item] ??= []).push(song);
    set({ songs, count: Object.keys(songs).length, bytes: now.bytes });
  },
  async clear() {
    await Player.songCacheClear().catch(() => undefined);
    await get().look();
  },
}));

/** Changes when the file behind a song does: what was kept of the old one no longer counts. */
export const heardMark = (t: Track): string => `${Math.round(t.duration)}-${t.bitrate ?? 0}`;

/** The best copy of it that lies here. */
export function heardCopy(t: Track, songs = useHeard.getState().songs): StreamChoice | null {
  const mark = heardMark(t);
  const copies = (songs[itemIdOf(t)] ?? []).filter((c) => c.mark === mark);
  if (!copies.length) return null;
  if (copies.some((c) => c.kbps === 0)) return { kind: "original" };
  return { kind: "transcode", kbps: Math.max(...copies.map((c) => c.kbps)) };
}

/** Listens for the app's lifetime. */
export function watchHeard(): void {
  void useHeard.getState().look();
  Player.addListener("onSongCache", () => void useHeard.getState().look());
  // Signed out: that server's songs go, as the downloads do.
  useSession.subscribe((s, prev) => {
    if (prev.session && !s.session) void useHeard.getState().clear();
  });
}
