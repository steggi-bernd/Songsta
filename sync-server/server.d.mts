// Types for the desktop app, which runs this service for phones at home (electron/home-link-server.ts).
import type { IncomingMessage, RequestListener, Server } from "node:http";

export declare const VERSION: string;

export interface SyncServiceOptions {
  dataDir: string;
  jellyfinUrl?: string;
  /** whose documents a request is about (a 32-hex user id) instead of asking Jellyfin; nothing: not let in */
  authenticate?: (req: IncomingMessage) => string | null | undefined | Promise<string | null | undefined>;
  /**
   * The home a user is in, with everybody in it, instead of homes made by invitation codes (a computer's
   * own service: the people it paired); null: in none.
   */
  home?: (userId: string) => { id: string; members: string[] } | null | Promise<{ id: string; members: string[] } | null>;
  /** Home Assistant's bridge (sync-server/ha.mjs); never on a computer's own service, whatever this says. */
  ha?: boolean;
  /** Optional, isolated output-adapter protocol slots; no plugin code is loaded. Disabled with authenticate. */
  adapters?: string[];
}

/** The service's handler, with what a computer's own service needs from it besides requests. */
export interface SyncHandler extends RequestListener {
  /** a profile's document as stored, or null */
  docOf(userId: string, name: string): Promise<unknown>;
  /** how many plays a profile's history holds */
  listensOf(userId: string): Promise<number>;
  /** a profile's "profile" document written (a person who just paired a device here) */
  putProfile(userId: string, doc: unknown): Promise<void>;
  /** what waits to be written is on the disk: the service stops */
  rest(): Promise<void>;
  /** its timers stopped */
  close(): void;
}

export declare function createSyncHandler(options: SyncServiceOptions): SyncHandler;
export declare function createSyncServer(options: SyncServiceOptions): Server;
