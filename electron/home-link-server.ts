/**
 * Phones at home without a sync service: this computer runs the same service (sync-server/server.mjs)
 * for the devices paired with it, so playlists, the library's order, what plays where and the shared
 * listening history work as with one, while Songsta is open here.
 *
 * A phone finds it by asking the addresses of its network (GET /v1/hello), pairs once with the code
 * this computer shows (POST /v1/pair) and from then on signs its requests with the token it got. This
 * computer uses a token of its own. Only paired devices and this computer get in, and only from the
 * local network; of a token only its hash is kept, so the file says nothing that would let anyone in.
 *
 * A song only this computer has plays on a paired phone from here (GET /v1/files/<id>): its player
 * fetches it by address, so that address carries a key of its own, given at pairing, that opens the
 * songs and nothing else.
 *
 * Profiles (2026-11-28): a device pairs as one of this computer's person's own (one profile, the
 * documents they share already) or as somebody else's, who gets a profile of their own here. An app that
 * knows profiles says so when it pairs; its token then waits for that choice (POST /v1/pair/choose), with
 * what this computer's profile holds to show before. Everybody paired here is one home: they see each
 * other and each other's lists, and change only their own. An older app pairs as before, into the one.
 *
 * Pure Node, no Electron: electron/home-link.ts keeps the state and starts it, the tests run it as is.
 */
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createSyncHandler } from "../sync-server/server.mjs";

export const HOME_LINK_PORT = 8197;
/** How long the code shown here lets a phone pair. */
export const PAIRING_MS = 5 * 60_000;
/** Wrong codes before the pairing closes: a code of six digits isn't guessed in five tries. */
export const PAIRING_TRIES = 5;
const MAX_PAIR_BYTES = 4096;
const DEVICE_ID = /^[A-Za-z0-9._:-]{1,80}$/;

export interface PairedDevice {
  id: string;
  name: string;
  kind: "phone" | "computer";
  /** sha256 of the token it got */
  hash: string;
  /** sha256 of the key that fetches songs from here */
  filesHash?: string;
  pairedAt: number;
  /** whose documents its token opens: a profile here (this computer's person's when missing) */
  profile?: string;
  /** paired by an app that knows profiles, which one it joins not chosen yet: its token opens nothing else */
  pending?: boolean;
  /**
   * The profile of its own this device had before it paired again: it gets it back when it chooses a
   * profile of its own once more, and nobody's is left without a device (Codex's review, 2026-11-30).
   */
  formerProfile?: string;
}

export interface HomeLinkState {
  /** which service this is, whatever address it's reached at */
  serviceId: string;
  /** whose documents: this computer's person's, the first profile here */
  userId: string;
  /** this computer's own token, for its own requests */
  ownToken: string;
  devices: PairedDevice[];
  /** the profiles of other people who paired a device here, each with documents of their own */
  profiles?: string[];
}

/** What a pairing offers: one profile with this computer's person, or a new one, and for whom. */
export interface PairingOffer {
  suggest: "same" | "new";
  /** the other person's name, when it's for somebody else */
  name?: string;
}

/** What this computer's profile holds, shown on the device before it chooses. */
export interface OwnerSummary {
  profile: unknown;
  playlists: number;
  likes: number;
  listens: number;
  songs?: number;
  /** its liked songs as "artist|title", so a device counts the ones both have once */
  likeKeys: string[];
}

export interface HomeLinkHost {
  dataDir: string;
  /** this computer's name, as phones show it */
  name(): string;
  read(): HomeLinkState;
  write(state: HomeLinkState): void;
  /** a device paired, or the pairing closed */
  changed?(): void;
  /** One of this computer's songs, to a paired device's player; false: not one it can hand out. */
  serveFile?(id: string, req: IncomingMessage, res: ServerResponse): Promise<boolean>;
  /** how many songs this computer's library has, for what a pairing shows */
  songCount?(): number;
}

export interface HomeLink {
  server: Server;
  openPairing(offer?: PairingOffer): { code: string; until: number } & PairingOffer;
  closePairing(): void;
  pairing(): ({ code: string; until: number } & PairingOffer) | null;
  /** What its devices said last is on the disk: Songsta quits. */
  rest(): Promise<void>;
}

/** "artist|title" as liked songs are counted once across two devices. */
export const likeKey = (t: { artist?: unknown; title?: unknown }): string =>
  `${String(t.artist ?? "").trim().toLowerCase()}|${String(t.title ?? "").trim().toLowerCase()}`;

const hex = (bytes: number): string => randomBytes(bytes).toString("hex");
const hashOf = (token: string): string => createHash("sha256").update(token).digest("hex");

export function newHomeLinkState(): HomeLinkState {
  return { serviceId: hex(8), userId: hex(16), ownToken: hex(32), devices: [] };
}

/** The header a device signs with. */
export const homeLinkAuthorization = (token: string): string => `Songsta Token="${token}"`;

function tokenOf(req: IncomingMessage): string | null {
  const header = req.headers.authorization;
  if (typeof header !== "string" || header.length > 512) return null;
  return /^Songsta Token="([a-f0-9]{64})"$/.exec(header)?.[1] ?? null;
}

function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** A device on this network, or this computer: nothing from farther away is let in. */
export function fromHomeNetwork(remote: string | undefined): boolean {
  if (!remote) return false;
  const v4 = /^(?:::ffff:)?(\d+)\.(\d+)\.(\d+)\.(\d+)$/i.exec(remote);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  const v6 = remote.toLowerCase();
  return v6 === "::1" || /^f[cd][0-9a-f]{2}:/.test(v6) || /^fe[89ab][0-9a-f]:/.test(v6);
}

function reply(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

function readSmallBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const parts: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_PAIR_BYTES) {
        reject(new Error("too big"));
        req.destroy();
      } else parts.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(parts).toString("utf8") || "null"));
      } catch {
        reject(new Error("not JSON"));
      }
    });
    req.on("error", reject);
  });
}

export function createHomeLink(host: HomeLinkHost): HomeLink {
  let open: ({ code: string; until: number; tries: number } & PairingOffer) | null = null;
  const current = (): typeof open => (open && open.until > Date.now() ? open : null);

  /** The device a token belongs to; this computer's own token is none. */
  const deviceOf = (state: HomeLinkState, token: string): PairedDevice | undefined => {
    const hash = hashOf(token);
    return state.devices.find((d) => sameText(hash, d.hash));
  };

  const sync = createSyncHandler({
    dataDir: host.dataDir,
    authenticate(req) {
      const token = tokenOf(req);
      if (!token) return null;
      const state = host.read();
      if (sameText(hashOf(token), hashOf(state.ownToken))) return state.userId;
      const device = deviceOf(state, token);
      // A device whose profile isn't chosen yet opens nothing.
      if (!device || device.pending) return null;
      return device.profile ?? state.userId;
    },
    // Everybody paired here is one home.
    home(userId: string) {
      const state = host.read();
      const members = [state.userId, ...(state.profiles ?? [])];
      return members.includes(userId) ? { id: state.serviceId, members } : null;
    },
  });

  /** What this computer's person's profile holds, for the device to show before it chooses. */
  async function ownerSummary(): Promise<OwnerSummary> {
    const state = host.read();
    const [profile, playlists, likes, listens] = await Promise.all([sync.docOf(state.userId, "profile"), sync.docOf(state.userId, "playlists"), sync.docOf(state.userId, "likes"), sync.listensOf(state.userId)]);
    const lists = (playlists as { playlists?: unknown[] } | null)?.playlists;
    const liked = (likes as { tracks?: { artist?: unknown; title?: unknown }[] } | null)?.tracks;
    const songs = host.songCount?.();
    return {
      profile,
      playlists: Array.isArray(lists) ? lists.length : 0,
      likes: Array.isArray(liked) ? liked.length : 0,
      listens,
      ...(typeof songs === "number" ? { songs } : {}),
      likeKeys: Array.isArray(liked) ? liked.slice(0, 5000).map(likeKey) : [],
    };
  }

  /** The device's choice: this computer's person's profile, or a new one with the name and colour it gives. */
  async function choose(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const token = tokenOf(req);
    const state = host.read();
    const device = token ? deviceOf(state, token) : undefined;
    if (!device) return reply(res, 401, { error: "Not paired with this computer" });
    // Asked again after a lost answer: the same answer.
    if (!device.pending) return reply(res, 200, { profile: device.profile ?? state.userId, mode: (device.profile ?? state.userId) === state.userId ? "same" : "new" });
    let body: { mode?: unknown; name?: unknown; color?: unknown } | null;
    try {
      body = (await readSmallBody(req)) as typeof body;
    } catch {
      return reply(res, 400, { error: "A choice is a small object" });
    }
    if (body?.mode !== "same" && body?.mode !== "new") return reply(res, 400, { error: "One profile or a new one?" });
    // Paired again and its own profile once more: the one it had, with its lists, when nobody else's device holds it.
    const former = device.formerProfile;
    const takeBack = body.mode === "new" && !!former && (state.profiles ?? []).includes(former) && !state.devices.some((d) => d.id !== device.id && d.profile === former);
    let profile = state.userId;
    if (body.mode === "new") {
      profile = takeBack ? (former as string) : hex(16);
      const name = typeof body.name === "string" ? body.name.trim().slice(0, 40) : "";
      const color = typeof body.color === "string" && /^#[0-9a-f]{6}$/i.test(body.color) ? body.color.toLowerCase() : undefined;
      await sync.putProfile(profile, { name: name || device.name, ...(color ? { color } : {}), updatedAt: Date.now() });
    }
    // Read and written in one go, from the state as it is now: a device choosing at the same time keeps its
    // profile in the home too (Codex's review, 2026-11-30: two answers were written from one old list).
    const now = host.read();
    const here = now.devices.find((d) => d.id === device.id);
    if (!here) return reply(res, 401, { error: "Not paired with this computer" });
    // The same device asking twice at once: the first answer stands.
    if (!here.pending) return reply(res, 200, { profile: here.profile ?? now.userId, mode: (here.profile ?? now.userId) === now.userId ? "same" : "new" });
    const devices = now.devices.map((d) => (d.id === device.id ? { ...d, profile, pending: undefined, formerProfile: undefined } : d));
    const had = now.profiles ?? [];
    // Joined, and the profile it had before left without a device: out of the home, as when a device is removed.
    const profiles = (profile === now.userId || had.includes(profile) ? had : [...had, profile]).filter((p) => p !== former || devices.some((d) => d.profile === p));
    host.write({ ...now, profiles, devices });
    host.changed?.();
    reply(res, 200, { profile, mode: body.mode });
  }

  async function pair(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const now = current();
    if (!now) return reply(res, 410, { error: "Pairing isn't open on the computer" });
    let body: { code?: unknown; device?: { id?: unknown; name?: unknown; kind?: unknown }; profiles?: unknown } | null;
    try {
      body = (await readSmallBody(req)) as typeof body;
    } catch {
      return reply(res, 400, { error: "A pairing is a small object" });
    }
    const id = typeof body?.device?.id === "string" ? body.device.id : "";
    const name = typeof body?.device?.name === "string" ? body.device.name.trim().slice(0, 60) : "";
    if (!DEVICE_ID.test(id) || !name || typeof body?.code !== "string") return reply(res, 400, { error: "A pairing names the device and the code" });
    if (!sameText(body.code.trim(), now.code)) {
      now.tries += 1;
      if (now.tries >= PAIRING_TRIES) {
        open = null;
        host.changed?.();
      }
      return reply(res, 403, { error: "Wrong code" });
    }
    const token = hex(32);
    const filesKey = hex(32);
    const state = host.read();
    // An app that knows profiles chooses one next; an older one joins this computer's person's, as always.
    const choosing = body.profiles === 1;
    const offer: PairingOffer = { suggest: now.suggest, ...(now.name ? { name: now.name } : {}) };
    // The same device paired again: the profile of its own it had waits for its choice (an older app has none to make).
    const before = state.devices.find((d) => d.id === id);
    const former = before?.profile && before.profile !== state.userId ? before.profile : undefined;
    const device: PairedDevice = {
      id,
      name,
      kind: body.device?.kind === "computer" ? "computer" : "phone",
      hash: hashOf(token),
      filesHash: hashOf(filesKey),
      pairedAt: Date.now(),
      ...(choosing ? { pending: true, ...(former ? { formerProfile: former } : {}) } : {}),
    };
    const devices = [...state.devices.filter((d) => d.id !== id), device];
    const profiles = choosing || !former ? state.profiles : (state.profiles ?? []).filter((p) => p !== former || devices.some((d) => d.profile === p));
    host.write({ ...state, devices, ...(profiles ? { profiles } : {}) });
    open = null;
    host.changed?.();
    const summary = choosing ? await ownerSummary().catch(() => null) : null;
    reply(res, 200, { token, filesKey, id: state.serviceId, name: host.name(), ...(choosing ? { offer: { ...offer, owner: summary } } : {}) });
  }

  /** A song for a paired device's player: its id in the address, the device's files key beside it. */
  async function file(req: IncomingMessage, res: ServerResponse, encoded: string, key: string | null): Promise<void> {
    if (!key || !/^[a-f0-9]{64}$/.test(key)) return reply(res, 401, { error: "No key for songs" });
    const hash = hashOf(key);
    if (!host.read().devices.some((d) => d.filesHash && sameText(hash, d.filesHash))) return reply(res, 401, { error: "Not paired with this computer" });
    let id = "";
    try {
      id = Buffer.from(encoded, "base64url").toString("utf8");
    } catch {
      /* not an id */
    }
    if (!id || id.length > 2048 || !host.serveFile || !(await host.serveFile(id, req, res))) {
      if (!res.headersSent) reply(res, 404, { error: "Not a song of this computer" });
    }
  }

  const server = createServer((req, res) => {
    if (!fromHomeNetwork(req.socket.remoteAddress)) return reply(res, 403, { error: "Only for devices at home" });
    const pathname = new URL(req.url ?? "/", "http://home").pathname;
    if (pathname === "/v1/hello" && req.method === "GET") {
      return reply(res, 200, { songsta: "home", api: 1, id: host.read().serviceId, name: host.name(), pairing: !!current() });
    }
    if (pathname === "/v1/pair" && req.method === "POST") {
      pair(req, res).catch(() => {
        if (!res.headersSent) reply(res, 500, { error: "Something went wrong" });
      });
      return;
    }
    if (pathname === "/v1/pair/choose" && req.method === "POST") {
      choose(req, res).catch(() => {
        if (!res.headersSent) reply(res, 500, { error: "Something went wrong" });
      });
      return;
    }
    const song = /^\/v1\/files\/([A-Za-z0-9_-]{1,2800})$/.exec(pathname);
    if (song && (req.method === "GET" || req.method === "HEAD")) {
      file(req, res, song[1], new URL(req.url ?? "/", "http://home").searchParams.get("key")).catch(() => {
        if (!res.headersSent) reply(res, 500, { error: "Something went wrong" });
        else res.destroy();
      });
      return;
    }
    // Which device asks is what its token says, never what it says itself: what another person allowed is
    // that device's (profile protection). This computer's own requests say it themselves.
    const token = tokenOf(req);
    const paired = token ? deviceOf(host.read(), token) : undefined;
    if (paired) req.headers["x-songsta-device"] = paired.id;
    else if (!token || !sameText(hashOf(token), hashOf(host.read().ownToken))) delete req.headers["x-songsta-device"];
    sync(req, res);
  });
  // As the service on its own (sync-server/server.mjs): Node hangs up a quiet line after five seconds, and what a phone
  // sends over it just then is lost.
  server.keepAliveTimeout = 75_000;

  return {
    server,
    rest: () => sync.rest(),
    openPairing(offer) {
      const suggest = offer?.suggest === "new" ? "new" : "same";
      const name = suggest === "new" && typeof offer?.name === "string" ? offer.name.trim().slice(0, 40) : "";
      open = { code: String(randomInt(0, 1_000_000)).padStart(6, "0"), until: Date.now() + PAIRING_MS, tries: 0, suggest, ...(name ? { name } : {}) };
      return { code: open.code, until: open.until, suggest, ...(name ? { name } : {}) };
    },
    closePairing() {
      open = null;
    },
    pairing() {
      const now = current();
      return now ? { code: now.code, until: now.until, suggest: now.suggest, ...(now.name ? { name: now.name } : {}) } : null;
    },
  };
}
