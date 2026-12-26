/**
 * Where a server song's bytes may lie on this computer (stream-library.ts fills it in at start): what the
 * stream proxy, a cast and a linked phone ask before they ask the server. Its own module, so none of them
 * depends on the servers' or the cache's side of it.
 */
import type * as http from "http";

export interface SongStore {
  /** Answers a player's request, `kbps` > 0 with the smaller copy; false: ask the server directly. */
  serve(id: string, kbps: number, range: string | undefined, res: http.ServerResponse): Promise<boolean>;
  /** The song's own file, when it's here whole (with `scope`: only for that server and account). */
  whole(id: string, scope?: string): { file: string; type: string } | null;
  /** The passage scan's copy while data is to be saved: its rate, 0 for the file itself. */
  scanKbps(id: string): number;
}

let store: SongStore | null = null;
export const songStore = (): SongStore | null => store;
export const setSongStore = (next: SongStore | null): void => void (store = next);
