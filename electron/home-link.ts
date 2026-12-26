/**
 * Settings → Phones at home: this computer as the sync service for phones paired with it, in homes
 * without one (home-link-server.ts runs it). Off until switched on; then it runs while Songsta is open,
 * and this computer's own sync (home-sync.ts) talks to it like a phone would.
 */
import { app } from "electron";
import * as fs from "fs";
import type { IncomingMessage, ServerResponse } from "http";
import * as os from "os";
import * as path from "path";
import { Readable } from "stream";
import { byteRange } from "./cast";
import { mimeOf } from "./device-player";
import * as jellyfin from "./jellyfin";
import * as locallib from "./local-library";
import * as subsonic from "./subsonic";
import { setHomeLinkLogin } from "./home-link-login";
import { createHomeLink, homeLinkAuthorization, HOME_LINK_PORT, newHomeLinkState, type HomeLink, type HomeLinkState, type PairingOffer } from "./home-link-server";
import * as persist from "./persist";
import { songStore } from "./song-store";

const STORE = "home-link";

interface Saved {
  enabled: boolean;
  /** this computer's name among the devices, the same each time */
  deviceId: string;
  state: HomeLinkState;
}

export interface HomeLinkStatus {
  enabled: boolean;
  running: boolean;
  /** why it doesn't run although it's on */
  problem: "in-use" | "failed" | null;
  name: string;
  /** where phones reach it: this computer's addresses at home */
  addresses: string[];
  /** the code shown, and whether it pairs a device of this computer's person or of somebody else */
  pairing: ({ code: string; until: number } & PairingOffer) | null;
  /** `own`: this computer's person's device; `pending`: paired, its profile not chosen on it yet */
  devices: { id: string; name: string; kind: "phone" | "computer"; pairedAt: number; own: boolean; pending: boolean }[];
}

let saved: Saved | null = null;
let link: HomeLink | null = null;
let running = false;
let problem: HomeLinkStatus["problem"] = null;
let listener: (() => void) | null = null;

function read(): Saved {
  if (saved) return saved;
  const raw = persist.readData(STORE) as Partial<Saved> | null;
  const state = raw?.state;
  const whole =
    !!state &&
    typeof state.serviceId === "string" &&
    /^[a-f0-9]{32}$/.test(String(state.userId)) &&
    /^[a-f0-9]{64}$/.test(String(state.ownToken)) &&
    Array.isArray(state.devices);
  saved = {
    enabled: raw?.enabled === true,
    deviceId: typeof raw?.deviceId === "string" && raw.deviceId ? raw.deviceId : `pc-${newHomeLinkState().serviceId}`,
    state: whole ? (state as HomeLinkState) : newHomeLinkState(),
  };
  if (!whole || raw?.deviceId !== saved.deviceId) persist.writeDataSync(STORE, saved);
  return saved;
}

function save(next: Saved): void {
  saved = next;
  persist.writeDataSync(STORE, next);
}

const computerName = (): string => os.hostname();

function addresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254.")) out.push(a.address);
    }
  }
  return out;
}

function tell(): void {
  listener?.();
}

/**
 * One of this computer's songs for a paired phone's player: a local file from the library, with the
 * player's range; a server's song through this computer, so a phone without that server plays it too.
 * Only songs of the library: an id names a song, never a path.
 */
async function serveFile(id: string, req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  // A server song heard before lies here too (stream-library.ts).
  const kept = id.startsWith("local:") ? null : songStore()?.whole(id);
  if (id.startsWith("local:") || kept) {
    if (!kept) await locallib.lookForSong(id);
    const file = kept?.file ?? locallib.localStreamPath(id);
    if (!file) return false;
    const size = (await fs.promises.stat(file)).size;
    const range = byteRange(req.headers.range, size);
    if (!range) {
      res.writeHead(416, { "Content-Range": `bytes */${size}` }).end();
      return true;
    }
    res.writeHead(range.partial ? 206 : 200, {
      "Content-Type": kept?.type || mimeOf(path.extname(file), "application/octet-stream"),
      "Content-Length": String(range.end - range.start + 1),
      "Accept-Ranges": "bytes",
      ...(range.partial ? { "Content-Range": `bytes ${range.start}-${range.end}/${size}` } : {}),
    });
    if (req.method === "HEAD") res.end();
    else fs.createReadStream(file, { start: range.start, end: range.end }).pipe(res);
    return true;
  }
  if (id.startsWith("jf:") || id.startsWith("ss:")) {
    const raw = id.slice(3);
    const upstream = id.startsWith("jf:") ? await jellyfin.fetchStream(raw, req.headers.range) : await subsonic.fetchStream(raw, req.headers.range);
    const headers: Record<string, string> = {};
    for (const h of ["content-type", "content-length", "content-range", "accept-ranges"]) {
      const v = upstream.headers.get(h);
      if (v) headers[h] = v;
    }
    res.writeHead(upstream.status, headers);
    if (req.method === "HEAD" || !upstream.body) res.end();
    else Readable.fromWeb(upstream.body as import("stream/web").ReadableStream).pipe(res);
    return true;
  }
  return false;
}

/** The settings page hears when a phone paired or the code ran out. */
export function onHomeLinkChange(fn: () => void): void {
  listener = fn;
}

export function status(): HomeLinkStatus {
  const s = read();
  return {
    enabled: s.enabled,
    running,
    problem,
    name: computerName(),
    addresses: addresses(),
    pairing: link?.pairing() ?? null,
    devices: s.state.devices.map(({ id, name, kind, pairedAt, profile, pending }) => ({ id, name, kind, pairedAt, own: !pending && (profile ?? s.state.userId) === s.state.userId, pending: pending === true })),
  };
}

export function start(): void {
  const s = read();
  if (!s.enabled || link) return;
  problem = null;
  const made = createHomeLink({
    dataDir: path.join(app.getPath("userData"), "home-link"),
    name: computerName,
    read: () => read().state,
    write: (state) => save({ ...read(), state }),
    changed: tell,
    serveFile,
    songCount: () => {
      try {
        return locallib.readLocalLibrary().tracks.length;
      } catch {
        return 0;
      }
    },
  });
  link = made;
  made.server.on("error", (err: NodeJS.ErrnoException) => {
    console.warn("[home-link] can't run:", err.message);
    problem = err.code === "EADDRINUSE" ? "in-use" : "failed";
    running = false;
    link = null;
    setHomeLinkLogin(null);
    tell();
  });
  made.server.listen(HOME_LINK_PORT, "0.0.0.0", () => {
    running = true;
    const s = read();
    setHomeLinkLogin({ address: `http://127.0.0.1:${HOME_LINK_PORT}`, authorization: homeLinkAuthorization(s.state.ownToken), serviceId: s.state.serviceId, deviceId: s.deviceId });
    tell();
  });
}

/** Settled once what the devices said last is on the disk. */
export function stop(): Promise<void> {
  const was = link;
  link = null;
  running = false;
  setHomeLinkLogin(null);
  if (!was) return Promise.resolve();
  was.closePairing();
  was.server.close();
  // Long polls would hold it open; everything on disk is already whole.
  was.server.closeAllConnections();
  return was.rest().catch((err) => console.warn("[home-link] not all kept:", err instanceof Error ? err.message : err));
}

export function setEnabled(on: boolean): HomeLinkStatus {
  save({ ...read(), enabled: on });
  if (on) start();
  else void stop();
  return status();
}

/** A code for a device: of this computer's person (one profile) or of somebody else (a profile of their own). */
export function openPairing(offer?: unknown): HomeLinkStatus {
  if (!link) start();
  const o = offer && typeof offer === "object" ? (offer as { suggest?: unknown; name?: unknown }) : {};
  link?.openPairing({ suggest: o.suggest === "new" ? "new" : "same", ...(typeof o.name === "string" ? { name: o.name.slice(0, 40) } : {}) });
  return status();
}

export function closePairing(): HomeLinkStatus {
  link?.closePairing();
  return status();
}

/**
 * A phone taken off: its token doesn't get in any more. When it was the last device of somebody else's
 * profile, they're out of this home too (their documents stay on disk, unreachable).
 */
export function removeDevice(id: string): HomeLinkStatus {
  const s = read();
  const devices = s.state.devices.filter((d) => d.id !== id);
  const profiles = (s.state.profiles ?? []).filter((p) => devices.some((d) => d.profile === p));
  save({ ...s, state: { ...s.state, devices, profiles } });
  return status();
}
