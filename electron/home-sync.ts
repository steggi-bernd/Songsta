/**
 * The desktop's line to the sync service (sync-server/). What to say is decided
 * in the page (lib/homeSync.ts, lib/syncEngine.ts); this side holds the Jellyfin
 * login and makes the requests, so the token never reaches the page. With phones
 * at home linked to this computer (home-link.ts), the service is this computer's
 * own, asked with its own token, and no Jellyfin login is needed.
 */
import * as os from "os";
import { defaultSyncAddress } from "../src/lib/syncEngine";
import { homeLinkLogin } from "./home-link-login";
import * as jellyfin from "./jellyfin";
import * as persist from "./persist";

const STORE = "home-sync";
const MAX_TIMEOUT_MS = 60_000;
// Commands taken with keep=1, said done, asked after (…/commands/:id), and lists of their own (2026-11-21);
// the people at home, and what they let others look at (profiles, 2026-11-28).
const ALLOWED_PATH = /^\/v1\/(docs\/[a-z]+|changes\?since=-?\d+&wait=\d+(&device=[A-Za-z0-9._%:-]+)?|devices(\/[A-Za-z0-9._%:-]+(\/commands(\?keep=1|\/[A-Za-z0-9._%:-]+)?)?)?|lists\/[A-Za-z0-9._%:-]+|listens(\?since=\d+&limit=\d+)?|home(\/(invite|join|leave)|\/profiles\/[a-f0-9]{32}\/(docs\/[a-z]+|listens(\?recent=\d+&top=\d+)?|unlock))?|protect(\/grants\/[a-f0-9]{16})?)$/;
/** Profile protection: an access taken back, by the person or on this device (the only other deletes). */
const UNGRANT_PATH = /^\/v1\/(protect\/grants\/[a-f0-9]{16}|home\/profiles\/[a-f0-9]{32}\/unlock)$/;
/** A device's plays taken out of the shared history (DELETE only). */
const REMOVE_PATH = /^\/v1\/listens\?device=[A-Za-z0-9._%:-]+$/;
/** What the service says about itself: its version and documents, asked once it's linked. */
const HEALTH_PATH = "/health";
/** Home Assistant (sync-server/ha.mjs): how the link stands, and a speaker given to Songsta or taken back. */
const HA_STATUS_PATH = "/v1/ha";
const HA_PLAYER_PATH = /^\/v1\/ha\/players\/media_player\.[a-z0-9_]{1,200}$/;

export interface HomeSyncInfo {
  /** a Jellyfin login with a user to sync for */
  ready: boolean;
  /** signed in with an API key and no user chosen yet */
  needsUser: boolean;
  deviceId: string;
  deviceName: string;
  address: string | null;
  customAddress: string;
  /** which server this is, whatever address it's reached at: another server is looked for afresh */
  serverKey: string | null;
  /** the service is this computer's own, for phones at home (Settings → Phones at home) */
  home: boolean;
}

function customAddress(): string {
  const raw = persist.readData(STORE) as { address?: unknown } | null;
  return typeof raw?.address === "string" ? raw.address : "";
}

function addressFor(server: string | undefined): string | null {
  return customAddress() || (server ? defaultSyncAddress(server) : null);
}

export function info(): HomeSyncInfo {
  const home = homeLinkLogin();
  if (home) {
    return { ready: true, needsUser: false, deviceId: home.deviceId, deviceName: os.hostname(), address: home.address, customAddress: customAddress(), serverKey: `home|${home.serviceId}`, home: true };
  }
  const login = jellyfin.syncLogin();
  return {
    ready: !!login?.userId,
    needsUser: !!login && !login.userId,
    deviceId: login?.deviceId ?? "",
    deviceName: os.hostname(),
    address: addressFor(login?.server),
    customAddress: customAddress(),
    serverKey: login ? `${login.serverId || login.server}|${customAddress()}` : null,
    home: false,
  };
}

/** The sync service's addresses: yours, always reachable (net-gate.ts). */
export function syncAddresses(): string[] {
  const login = jellyfin.syncLogin();
  return [customAddress(), login?.server ? defaultSyncAddress(login.server) : null, homeLinkLogin()?.address].filter((a): a is string => !!a);
}

export async function setAddress(value: string): Promise<HomeSyncInfo> {
  const address = value.trim() ? jellyfin.normalizeServer(value) : "";
  await persist.writeData(STORE, { address });
  return info();
}

export async function request(method: unknown, path: unknown, body: unknown, timeoutMs: unknown): Promise<{ status: number; body: unknown }> {
  // The one thing ever deleted there: this computer's plays, on asking (Settings → Network & privacy).
  const removal = method === "DELETE" && typeof path === "string" && (REMOVE_PATH.test(path) || UNGRANT_PATH.test(path));
  if (method !== "GET" && method !== "PUT" && method !== "POST" && !removal) throw new Error("Not a request for the sync service");
  const ha = typeof path === "string" && ((method === "GET" && path === HA_STATUS_PATH) || (method === "PUT" && HA_PLAYER_PATH.test(path)));
  if (typeof path !== "string" || !(removal || ha || ALLOWED_PATH.test(path) || (method === "GET" && path === HEALTH_PATH))) {
    throw new Error("Not a request for the sync service");
  }
  return call(method as string, path, body, timeoutMs);
}

/** Home Assistant's Songsta integration links with a code (sync-server/ha.mjs): asked for here, with the Jellyfin key
 * the service streams the rooms' songs with. The key stays between this process, Jellyfin and the service. */
export async function haPair(): Promise<{ status: number; body: unknown }> {
  if (homeLinkLogin()) throw new Error("Home Assistant needs the sync service next to your Jellyfin server");
  const session = haSession();
  const jellyfinKey = await jellyfin.homeAssistantKey();
  if (haSession() !== session) throw new Error("The sync connection changed; try again");
  const res = await call("POST", "/v1/ha/pair", { jellyfinKey }, 20_000);
  if (haSession() !== session) throw new Error("The sync connection changed; try again");
  const b = res.body as { code?: unknown; until?: unknown; error?: unknown } | null;
  return {
    status: res.status,
    body: res.status === 200 ? { code: String(b?.code ?? ""), until: Number(b?.until) || 0 } : { error: typeof b?.error === "string" ? b.error.slice(0, 200) : null },
  };
}

/** Unlinked from Songsta: the integration's key stops working on the service, and the Jellyfin key goes too. */
export async function haUnlink(): Promise<{ status: number; body: unknown }> {
  if (homeLinkLogin()) throw new Error("Home Assistant needs the sync service next to your Jellyfin server");
  const session = haSession();
  const res = await call("DELETE", "/v1/ha/link", undefined, 20_000);
  if (haSession() !== session) throw new Error("The sync connection changed; try again");
  if (res.status === 200) await jellyfin.dropHomeAssistantKey().catch(() => undefined);
  return res;
}

/** Async key operations must remain bound to the login and destination that began them. */
function haSession(): string {
  const login = jellyfin.syncLogin();
  return JSON.stringify([homeLinkLogin(), login?.server, login?.userId, login?.deviceId, login?.authorization, addressFor(login?.server)]);
}

async function call(method: string, path: string, body: unknown, timeoutMs: unknown): Promise<{ status: number; body: unknown }> {
  const home = homeLinkLogin();
  const login = home ? null : jellyfin.syncLogin();
  const base = home ? home.address : addressFor(login?.server);
  if (!base || (!home && !login?.userId)) throw new Error("No login to sync with");
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(home ? { Authorization: home.authorization } : { Authorization: login!.authorization, "X-Songsta-User": login!.userId! }),
      // Which device this is: what another person allowed is this computer's (profile protection).
      ...((home?.deviceId ?? login?.deviceId) ? { "X-Songsta-Device": (home?.deviceId ?? login?.deviceId) as string } : {}),
      Accept: "application/json",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(Math.min(MAX_TIMEOUT_MS, typeof timeoutMs === "number" && timeoutMs > 0 ? timeoutMs : MAX_TIMEOUT_MS)),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
