/**
 * Songs whose file the player couldn't decode: while the app runs they play from a copy written anew
 * (electron/repaired.ts). Kept by the copy's own id, a song's other copies stay as they are.
 */
import { requireBridge } from "./bridge";

const urls = new Map<string, string>();

export const repairedUrl = (versionId: string): string | null => urls.get(versionId) ?? null;

/** The file itself is at fault, not the way to it: Chromium's words for a song it can't read (on). */
export const isBrokenFile = (error: { code?: number; message?: string } | null | undefined): boolean =>
  !!error && (error.code === 3 || /DEMUXER_ERROR|DECODE|DECODER/i.test(error.message ?? ""));

/** Has the copy made; false when there is none. */
export async function repairSong(versionId: string, seconds: number): Promise<boolean> {
  const url = (await requireBridge().repairTrack?.(versionId, seconds).catch(() => null)) ?? null;
  if (url) urls.set(versionId, url);
  return !!url;
}

/** The copy failed too: the file itself is asked for again next time. */
export const dropRepaired = (versionId: string): void => void urls.delete(versionId);
