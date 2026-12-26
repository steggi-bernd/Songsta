/**
 * Runs the plugins that are switched on (Settings → Extensions). Each has a process of its own: a sandboxed
 * page without Node that nobody sees and that holds nothing but plugin-preload.ts, and in it a worker with the
 * plugin's code. A worker has no window, no links, no frames and no WebRTC; its session refuses every request,
 * gives no permission and downloads nothing; and code comes only from the plugin's own file. All it has is
 * `songsta` (plugin-worker.ts), and each of those calls lands here, where its rights are looked at. It never
 * sees a login, a file, another plugin, or the page Songsta itself runs in.
 */
import { app, ipcMain, session, WebContentsView, type BrowserWindow, type CustomScheme, type Session, type WebContents, type WebFrameMain } from "electron";
import { lookup } from "dns/promises";
import * as fs from "fs";
import * as path from "path";
import { hostAllowed, PLUGIN_API, type PluginRight, type PluginRights } from "../src/lib/plugins";
import { isHomeHost } from "../src/lib/netServices";
import { listensForReplay, onListen, type CountedListen } from "./listens";
import { asService } from "./net-gate";
import * as persist from "./persist";
import { installedPlugins, pluginHere, readOwn, setPluginOn, valuesFor, writeOwn, type Installed } from "./plugin-store";

/* ------------------------------------------------------------------ what the page and a plugin get to see */

/** A song as a plugin gets it: what it's called and how long it is, no file and no address. */
export interface PluginSong {
  id: string;
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  duration: number;
  year?: number;
  genre?: string;
}

/** What's on, from the page (src/lib/pluginBridge.ts). */
export interface PluginNow {
  song: PluginSong;
  playing: boolean;
  /** where in the song it was at `at` */
  position: number;
  at: number;
  /** no plays are kept at the moment (Settings → Network & privacy): not to be told on */
  private?: true;
}

/** A line of the log. Songsta's own say what happened by a word the page translates; a plugin's own come as they are. */
export interface PluginNote {
  at: number;
  id: string;
  what: "installed" | "updated" | "removed" | "on" | "off" | "crashed" | "stopped" | "refused" | "asked" | "did" | "said" | "problem";
  text?: string;
  detail?: string;
  count?: number;
}

export interface PluginState {
  state: "off" | "starting" | "running" | "stopped" | "missing";
  /** why it was stopped, or the last error of its own */
  problem: string;
  /** what it says of itself: signed in, or what's wrong */
  status: { ok: boolean; text: string } | null;
}

/** Asks the page for something only it knows or can do; rejects when there's no page. */
type AskPage = (what: string, args: unknown[]) => Promise<unknown>;

interface Wiring {
  window: () => BrowserWindow | null;
  /** started without plugins (--no-plugins) */
  without: boolean;
}

const SCHEME = "songsta-plugin";
/** Registered before the app is ready (main.ts): the plugins' own page needs a scheme with an origin. */
export const PLUGIN_SCHEME: CustomScheme = { scheme: SCHEME, privileges: { standard: true, secure: true } };
/** The page may start the worker, and that's all. The worker takes scripts from beside it: its own file, nothing made up on the way. */
const PAGE_RULES = "default-src 'none'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const WORKER_RULES = "default-src 'none'; script-src 'self'; worker-src 'none'";

const CRASHES_ALLOWED = 3;
const CRASHES_WITHIN_MS = 10 * 60_000;
const RESTART_AFTER_MS = 5000;
const FETCH_MS = 30_000;
const FETCH_BODY_MAX = 5 * 1024 * 1024;
const FETCH_ANSWER_MAX = 10 * 1024 * 1024;
const FETCH_AT_ONCE = 6;
const FETCHES_PER_TEN_MINUTES = 300;
const HOPS = 5;
/** More calls than this wait their turn; a plugin in a hurry gets slower, not an error. */
const CALLS_PER_SECOND = 100;
const CALLS_WAITING = 2000;

const NOTES_KEPT = 300;
const NOTES_STORE = "plugin-log";
/** Requests to one address name within this long are one line of the log. */
const NOTES_TOGETHER_MS = 15 * 60_000;

interface Run {
  id: string;
  view: WebContentsView;
  state: "starting" | "running";
  fetching: number;
  waiting: (() => void)[];
  fetched: number[];
  /** when the next call's turn is, and how many wait for theirs */
  calls: { turn: number; waiting: number };
  /** what happened before its code was there to hear it */
  early: [name: string, payload: unknown][];
}

let wiring: Wiring = { window: () => null, without: false };
const runs = new Map<string, Run>();
const crashes = new Map<string, number[]>();
const said = new Map<string, { status: PluginState["status"]; problem: string }>();
const restarts = new Map<string, NodeJS.Timeout>();
/** Plays that counted while a plugin wasn't up yet: at the start of the app a phone's come in before it. */
const missed = new Map<string, unknown[]>();
const MISSED_MAX = 5000;
let language = "en";
let now: PluginNow | null = null;
let ending = false;

/* ------------------------------------------------------------------ the log */

let notes: PluginNote[] | null = null;
let notesTimer: NodeJS.Timeout | null = null;

function allNotes(): PluginNote[] {
  if (!notes) {
    const raw = persist.readData(NOTES_STORE) as { notes?: unknown } | null;
    notes = Array.isArray(raw?.notes) ? (raw.notes as PluginNote[]).filter((n) => !!n && typeof n.id === "string" && typeof n.what === "string" && Number.isFinite(n.at)).slice(-NOTES_KEPT) : [];
  }
  return notes;
}

function saveNotes(): void {
  notesTimer ??= setTimeout(() => {
    notesTimer = null;
    void persist.writeData(NOTES_STORE, { v: 1, notes: allNotes() }).catch(() => undefined);
  }, 4000);
  notesTimer.unref?.();
}

export function notePlugin(id: string, what: PluginNote["what"], text?: string, detail?: string): void {
  const list = allNotes();
  const at = Date.now();
  // Requests to the same address, and the same thing over and over, count up on one line.
  const same = [...list].reverse().find((n) => n.id === id);
  if (same && same.what === what && same.text === text && same.detail === detail && at - same.at < NOTES_TOGETHER_MS) {
    same.count = (same.count ?? 1) + 1;
    same.at = at;
  } else list.push({ at, id, what, ...(text ? { text } : {}), ...(detail ? { detail } : {}) });
  if (list.length > NOTES_KEPT) list.splice(0, list.length - NOTES_KEPT);
  saveNotes();
  changed();
}

/** Newest first. */
export const pluginNotes = (): PluginNote[] => [...allNotes()].reverse();
export function clearPluginNotes(): void {
  notes = [];
  saveNotes();
  changed();
}
/** The log's file was erased or replaced: nothing of the old one is written again. */
export function dropPluginNotes(): void {
  if (notesTimer) clearTimeout(notesTimer);
  notesTimer = null;
  notes = null;
}

/* ------------------------------------------------------------------ the page of Songsta */

let changedTimer: NodeJS.Timeout | null = null;
/** The page reads the list again, at most a few times a second. */
export function changed(): void {
  changedTimer ??= setTimeout(() => {
    changedTimer = null;
    try {
      wiring.window()?.webContents.send("plugins:changed");
    } catch {
      /* the window is going */
    }
  }, 150);
}

let asks = 0;
const asked = new Map<number, { resolve: (value: unknown) => void; reject: (err: Error) => void; timer: NodeJS.Timeout }>();

const askPage: AskPage = (what, args) =>
  new Promise((resolve, reject) => {
    const window = wiring.window();
    if (!window || window.isDestroyed()) return reject(new Error("Songsta's window is closed"));
    const n = ++asks;
    const timer = setTimeout(() => {
      asked.delete(n);
      reject(new Error("Songsta didn't answer"));
    }, 10_000);
    asked.set(n, { resolve, reject, timer });
    window.webContents.send("plugins:ask", n, what, args);
  });

/** The page's answer to one of these. */
export function pageAnswered(n: unknown, answer: unknown): void {
  const waiting = typeof n === "number" ? asked.get(n) : undefined;
  if (!waiting) return;
  asked.delete(n as number);
  clearTimeout(waiting.timer);
  const a = answer as { value?: unknown; error?: unknown } | null;
  if (typeof a?.error === "string") waiting.reject(new Error(a.error));
  else waiting.resolve(a?.value ?? null);
}

/* ------------------------------------------------------------------ requests of a plugin */

const LOOPBACK = /^(?:localhost|.*\.localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|::1?|::ffff:127\..*)$/;

/** Throws when a plugin may not talk to this address. */
export async function mayReach(at: URL, rights: PluginRights, find: (host: string) => Promise<string[]> = addressesOf): Promise<void> {
  const host = at.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (at.protocol !== "https:" && at.protocol !== "http:") throw new Error("Only http and https addresses");
  if (at.username || at.password) throw new Error("No login in an address");
  if (LOOPBACK.test(host)) throw new Error("A plugin can't talk to this computer itself");
  if (isHomeHost(host)) {
    if (!rights.home) throw new Error("It has no right to talk to the home network");
    return;
  }
  if (!hostAllowed(host, rights.internet ?? [])) throw new Error(`It has no right to talk to ${host}`);
  if (at.protocol !== "https:") throw new Error("Addresses on the internet need https");
  // A name on the internet that leads into the home network, or back to this computer.
  const found = await find(host).catch(() => [] as string[]);
  if (found.some((a) => LOOPBACK.test(a)) || (!rights.home && found.some((a) => isHomeHost(a)))) throw new Error(`${host} leads into the home network`);
}

async function addressesOf(host: string): Promise<string[]> {
  return (await lookup(host, { all: true })).map((a) => a.address);
}

export interface PluginAnswer {
  ok: boolean;
  status: number;
  headers: Record<string, string>;
  text: string;
  /** the text read as JSON; null when it isn't any */
  json: unknown;
}

/** One request with a plugin's rights, looked at again at every hop of a redirect. */
export async function fetchWith(rights: PluginRights, address: unknown, options: unknown, agent: string, find?: (host: string) => Promise<string[]>): Promise<PluginAnswer> {
  const o = (options && typeof options === "object" ? options : {}) as { method?: unknown; headers?: unknown; body?: unknown; json?: unknown };
  let at = new URL(String(address));
  let method = String(o.method ?? (o.json !== undefined || o.body !== undefined ? "POST" : "GET")).toUpperCase();
  if (!/^(?:GET|HEAD|POST|PUT|PATCH|DELETE)$/.test(method)) throw new Error("No such method");
  const headers = new Headers({ "User-Agent": agent });
  for (const [name, value] of Object.entries((o.headers && typeof o.headers === "object" ? o.headers : {}) as Record<string, unknown>)) {
    if (/^(?:host|cookie|origin|referer|user-agent|connection|content-length|transfer-encoding|upgrade|proxy-.*|sec-.*)$/i.test(name)) continue;
    headers.set(name, String(value));
  }
  let body: string | undefined;
  if (o.json !== undefined) {
    body = JSON.stringify(o.json);
    if (!headers.has("content-type")) headers.set("Content-Type", "application/json");
  } else if (typeof o.body === "string") body = o.body;
  if (body !== undefined && Buffer.byteLength(body) > FETCH_BODY_MAX) throw new Error("That's too much to send at once");
  const signal = AbortSignal.timeout(FETCH_MS);
  for (let hop = 0; ; hop++) {
    await mayReach(at, rights, find);
    const res = await fetch(at, { method, headers, body: method === "GET" || method === "HEAD" ? undefined : body, redirect: "manual", signal });
    const to = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (to) {
      await res.body?.cancel().catch(() => undefined);
      if (hop >= HOPS) throw new Error("Too many redirects");
      const next = new URL(to, at);
      if (next.origin !== at.origin) headers.delete("Authorization");
      if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === "POST")) {
        method = "GET";
        body = undefined;
        headers.delete("Content-Type");
      }
      at = next;
      continue;
    }
    const parts: Uint8Array[] = [];
    let size = 0;
    if (res.body) {
      for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
        size += part.length;
        if (size > FETCH_ANSWER_MAX) throw new Error("That answer is too large");
        parts.push(part);
      }
    }
    const text = Buffer.concat(parts).toString("utf8");
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* not JSON */
    }
    return { ok: res.ok, status: res.status, headers: Object.fromEntries([...res.headers].filter(([name]) => name !== "set-cookie")), text, json };
  }
}

/** A plugin's request: a few at a time, not too many in all, and noted. */
async function fetchFor(one: Installed, run: Run, address: unknown, options: unknown): Promise<PluginAnswer> {
  const at = Date.now();
  run.fetched = run.fetched.filter((t) => at - t < 10 * 60_000);
  if (run.fetched.length >= FETCHES_PER_TEN_MINUTES) throw new Error("Too many requests; try again later");
  run.fetched.push(at);
  if (run.fetching >= FETCH_AT_ONCE) await new Promise<void>((go) => run.waiting.push(go));
  if (runs.get(run.id) !== run) throw new Error("The plugin was stopped");
  run.fetching++;
  let host = "";
  try {
    host = new URL(String(address)).hostname;
    const answer = await asService.run(`plugin:${one.kept.id}`, () => fetchWith(one.kept.rights, address, options, `Songsta/${app.getVersion()} (plugin ${one.kept.id} ${one.kept.version})`));
    notePlugin(one.kept.id, "asked", host);
    return answer;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/no right|can't talk to this computer|leads into/.test(message)) notePlugin(one.kept.id, "refused", host || String(address).slice(0, 80), message);
    // Node says "fetch failed" and hides why.
    const cause = (err as { cause?: { code?: string; message?: string } })?.cause;
    throw new Error(message === "fetch failed" && cause ? `Couldn't reach ${host} (${cause.code ?? cause.message ?? "no answer"})` : message);
  } finally {
    run.fetching--;
    run.waiting.shift()?.();
  }
}

/* ------------------------------------------------------------------ what a plugin can call */

const short = (v: unknown, max: number): string => (typeof v === "string" ? v : v === undefined || v === null ? "" : String(v)).slice(0, max);

const playOf = (l: { at: number; title: string; artist: string; album: string; duration: number; id: string; deviceName?: string }): { at: number; song: PluginSong; device?: string } => ({
  at: l.at,
  song: { id: l.id, title: l.title, artist: l.artist, album: l.album, albumArtist: "", duration: l.duration },
  ...(l.deviceName ? { device: l.deviceName } : {}),
});

/** The plays of a stretch of time, oldest first, at most 5000 at once. */
export function playsBetween(since: number, until: number): ReturnType<typeof playOf>[] {
  return listensForReplay()
    .filter((l) => l.at >= since && l.at <= until)
    .sort((a, b) => a.at - b.at)
    .slice(0, 5000)
    .map((l) => playOf(l));
}

const DOES = new Set(["play", "pause", "next", "previous", "seek", "volume", "playSongs", "queueSongs"]);

type Call = { right?: PluginRight; run: (one: Installed, run: Run, args: unknown[]) => unknown };
const CALLS: Record<string, Call> = {
  "settings.get": { run: (one) => valuesFor(one) },
  "storage.read": { run: (one, _run, [key]) => readOwn(one.kept.id)[short(key, 100)] ?? null },
  "storage.write": {
    run: async (one, _run, [key, value]) => {
      const own = { ...readOwn(one.kept.id) };
      const name = short(key, 100);
      if (!name || name === "__proto__") throw new Error("It needs a name to keep it under");
      if (value === null || value === undefined) delete own[name];
      else own[name] = value;
      await writeOwn(one.kept.id, own);
    },
  },
  status: {
    run: (one, _run, [ok, text]) => {
      const before = said.get(one.kept.id);
      const status = text ? { ok: ok === true, text: short(text, 160) } : null;
      if (JSON.stringify(before?.status ?? null) === JSON.stringify(status)) return;
      said.set(one.kept.id, { problem: before?.problem ?? "", status });
      changed();
    },
  },
  log: { run: (one, _run, [text, detail]) => (short(text, 200).trim() ? notePlugin(one.kept.id, "said", short(text, 200), short(detail, 300)) : undefined) },
  toast: { run: (one, _run, [text]) => (short(text, 200).trim() ? askPage("toast", [one.manifest?.name ?? one.kept.id, short(text, 200)]).then(() => undefined) : undefined) },
  fetch: { run: (one, run, [address, options]) => fetchFor(one, run, address, options) },
  "player.now": { right: "playing", run: () => now },
  "player.do": {
    right: "control",
    run: async (one, _run, [what, value]) => {
      if (typeof what !== "string" || !DOES.has(what)) throw new Error("No such command");
      const done = await askPage("do", [what, value]);
      notePlugin(one.kept.id, "did", what);
      return done;
    },
  },
  "library.songs": { right: "library", run: () => askPage("songs", []) },
  "library.playlists": { right: "library", run: () => askPage("playlists", []) },
  "library.liked": { right: "library", run: () => askPage("liked", []) },
  "playlists.create": {
    right: "playlists",
    run: async (one, _run, [name, ids]) => {
      const id = await askPage("createPlaylist", [short(name, 100), ids]);
      notePlugin(one.kept.id, "did", "createPlaylist", short(name, 100));
      return id;
    },
  },
  "playlists.add": {
    right: "playlists",
    run: async (one, _run, [playlist, ids]) => {
      const added = await askPage("addToPlaylist", [short(playlist, 100), ids]);
      notePlugin(one.kept.id, "did", "addToPlaylist");
      return added;
    },
  },
  "likes.set": {
    right: "playlists",
    run: async (one, _run, [song, liked]) => {
      const done = await askPage("like", [short(song, 200), liked === true]);
      notePlugin(one.kept.id, "did", liked === true ? "like" : "unlike");
      return done;
    },
  },
  "history.plays": {
    right: "history",
    run: (_one, _run, [since, until]) => playsBetween(Number(since) || 0, Number(until) || Date.now()),
  },
};

/** Whose message it is: its page says that, not its words. */
function whose(event: { sender: WebContents; senderFrame: WebFrameMain | null }): Run | null {
  const run = [...runs.values()].find((r) => r.view.webContents === event.sender);
  const frame = event.senderFrame;
  return run && frame && frame === run.view.webContents.mainFrame && frame.url.startsWith(`${SCHEME}://${run.id}/`) ? run : null;
}

/** One call out of a plugin: `{ value }` or `{ error }`. */
async function called(event: Electron.IpcMainInvokeEvent, what: unknown, args: unknown): Promise<{ value: unknown } | { error: string }> {
  const run = whose(event);
  const one = run && pluginHere(run.id);
  if (!run || !one?.manifest) return { error: "Not a plugin" };
  const call = typeof what === "string" && Object.hasOwn(CALLS, what) ? CALLS[what] : null;
  if (!call) return { error: "No such call" };
  // A second's worth of calls goes through at once, the rest one after the other.
  const turn = Math.max(run.calls.turn, Date.now()) + 1000 / CALLS_PER_SECOND;
  const wait = turn - Date.now() - 1000;
  // A call that isn't taken doesn't push back those that come after it.
  if (wait > 0 && run.calls.waiting >= CALLS_WAITING) return { error: "Too many calls at once" };
  run.calls.turn = turn;
  if (wait > 0) {
    run.calls.waiting++;
    await new Promise((done) => setTimeout(done, wait));
    run.calls.waiting--;
    if (runs.get(run.id) !== run) return { error: "The plugin was stopped" };
  }
  if (call.right && !one.kept.rights[call.right]) {
    notePlugin(run.id, "refused", String(what));
    return { error: `This needs the right “${call.right}” in plugin.json` };
  }
  try {
    return { value: (await call.run(one, run, Array.isArray(args) ? args : [])) ?? null };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

/** What a plugin's page says of itself: its code is there, something went wrong in it, or it hangs. */
function heardFrom(event: Electron.IpcMainEvent, what: unknown, text: unknown): void {
  const run = whose(event);
  if (!run) return;
  if (what === "ready") {
    run.state = "running";
    for (const [name, payload] of run.early.splice(0)) send(run, name, payload);
    changed();
  } else if (what === "problem") {
    const problem = short(text, 300) || "Something went wrong";
    problemOf(run.id, problem);
    notePlugin(run.id, "problem", problem);
  } else if (what === "stuck") run.view.webContents.forcefullyCrashRenderer();
}

/* ------------------------------------------------------------------ starting and stopping */

const prepared = new WeakSet<Session>();

let workerCode = "";
/** What runs before a plugin's own code (plugin-worker.ts), with what it should know of itself in front. */
function workerOf(one: Installed): string {
  workerCode ||= fs.readFileSync(path.join(__dirname, "plugin-worker.js"), "utf8");
  const plugin = { api: PLUGIN_API, id: one.kept.id, version: one.kept.version, songsta: app.getVersion(), language, texts: one.manifest?.texts ?? {} };
  return `const PLUGIN = ${JSON.stringify(plugin)};\n${workerCode}`;
}

/** Everything there is at a plugin's address: an empty page, the worker's first script, and its main.js. */
function serve(id: string, address: string): Response {
  const one = pluginHere(id);
  let at = "";
  try {
    const url = new URL(address);
    if (url.hostname === id) at = url.pathname;
  } catch {
    /* none */
  }
  const answer = (body: string, type: string, rules = WORKER_RULES, status = 200): Response =>
    new Response(body, { status, headers: { "Content-Type": `${type}; charset=utf-8`, "Content-Security-Policy": rules, "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" } });
  if (one?.manifest && at === "/") return answer('<!doctype html><meta charset="utf-8">', "text/html", PAGE_RULES);
  if (one?.manifest && at === "/songsta.js") return answer(workerOf(one), "text/javascript");
  if (one?.manifest && at === "/main.js") return answer(one.code, "text/javascript");
  return answer("", "text/plain", PAGE_RULES, 404);
}

/** A session in memory for this plugin alone: its own page and nothing else, whatever its code tries. */
function sessionFor(id: string): Session {
  const own = session.fromPartition(`plugin-${id}`, { cache: false });
  if (prepared.has(own)) return own;
  prepared.add(own);
  own.protocol.handle(SCHEME, (request) => serve(id, request.url));
  own.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !details.url.startsWith(`${SCHEME}://${id}/`) }));
  own.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  own.setPermissionCheckHandler(() => false);
  own.setDevicePermissionHandler(() => false);
  own.on("will-download", (event) => event.preventDefault());
  // The last wall: what got past all that would go to a proxy that isn't there.
  void own.setProxy({ mode: "fixed_servers", proxyRules: "127.0.0.1:9", proxyBypassRules: "<-loopback>" }).catch(() => undefined);
  return own;
}

function problemOf(id: string, problem: string): void {
  said.set(id, { status: said.get(id)?.status ?? null, problem: problem.slice(0, 300) });
  changed();
}

function start(id: string): void {
  const one = pluginHere(id);
  if (ending || wiring.without || runs.has(id) || !one?.manifest || !one.kept.on) return;
  const restart = restarts.get(id);
  if (restart) clearTimeout(restart);
  restarts.delete(id);
  const view = new WebContentsView({
    webPreferences: {
      session: sessionFor(id),
      preload: path.join(__dirname, "plugin-preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      navigateOnDragDrop: false,
      safeDialogs: true,
      spellcheck: false,
      images: false,
      webgl: false,
      autoplayPolicy: "document-user-activation-required",
      // Its timers run on time with nobody looking.
      backgroundThrottling: false,
    },
  });
  const contents = view.webContents;
  const run: Run = { id, view, state: "starting", fetching: 0, waiting: [], fetched: [], calls: { turn: 0, waiting: 0 }, early: [] };
  run.early.push(...(missed.get(id) ?? []).map((play): [string, unknown] => ["played", play]));
  missed.delete(id);
  runs.set(id, run);
  said.set(id, { status: null, problem: "" });
  contents.setAudioMuted(true);
  contents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event) => event.preventDefault());
  contents.on("will-frame-navigate", (event) => event.preventDefault());
  contents.on("will-redirect", (event) => event.preventDefault());
  contents.on("will-attach-webview", (event) => event.preventDefault());
  contents.on("render-process-gone", () => {
    if (runs.get(id) !== run) return;
    end(run);
    const at = Date.now();
    const lately = [...(crashes.get(id) ?? []), at].filter((t) => at - t < CRASHES_WITHIN_MS);
    crashes.set(id, lately);
    if (lately.length >= CRASHES_ALLOWED) {
      crashes.delete(id);
      notePlugin(id, "stopped");
      problemOf(id, "It crashed three times in a row and was switched off");
      void setPluginOn(id, false).catch(() => undefined).then(changed);
      return;
    }
    notePlugin(id, "crashed");
    restarts.set(id, setTimeout(() => start(id), RESTART_AFTER_MS));
  });
  void contents.loadURL(`${SCHEME}://${id}/`).catch((err) => {
    if (runs.get(id) !== run) return;
    problemOf(id, err instanceof Error ? err.message : String(err));
  });
  changed();
}

function end(run: Run): void {
  if (runs.get(run.id) === run) runs.delete(run.id);
  for (const go of run.waiting.splice(0)) go();
  try {
    if (!run.view.webContents.isDestroyed()) run.view.webContents.close({ waitForBeforeUnload: false });
  } catch {
    /* gone already */
  }
  changed();
}

export function stopPlugin(id: string): void {
  const restart = restarts.get(id);
  if (restart) clearTimeout(restart);
  restarts.delete(id);
  if (!pluginHere(id)?.kept.on) missed.delete(id);
  const run = runs.get(id);
  if (run) end(run);
}

/** As its switch says, with the files it has now. */
export function restartPlugin(id: string): void {
  stopPlugin(id);
  crashes.delete(id);
  start(id);
}

export function startPlugins(): void {
  for (const one of installedPlugins()) start(one.kept.id);
}

/** The app is going, or its data are: every plugin ends, and none starts again. */
export function stopPlugins(forGood = true): void {
  if (forGood) ending = true;
  for (const id of new Set([...runs.keys(), ...restarts.keys()])) stopPlugin(id);
}

export function stateOf(id: string): PluginState {
  const one = pluginHere(id);
  const words = said.get(id);
  const run = runs.get(id);
  const state = !one?.manifest ? "missing" : run ? run.state : one.kept.on ? (wiring.without ? "stopped" : restarts.has(id) ? "starting" : "stopped") : "off";
  return { state, problem: words?.problem ?? "", status: run ? (words?.status ?? null) : null };
}

export const startedWithoutPlugins = (): boolean => wiring.without;

/* ------------------------------------------------------------------ telling them */

function send(run: Run, name: string, payload: unknown): void {
  if (run.state === "starting") {
    // Its code isn't there yet: held for it, every play, and of the rest the newest.
    if (name !== "played") run.early = run.early.filter(([had]) => had !== name || name === "menu" || name === "button");
    if (run.early.length < MISSED_MAX) run.early.push([name, payload]);
    return;
  }
  try {
    run.view.webContents.send("plugin:event", name, payload);
  } catch {
    /* it's going */
  }
}

/** Something happened: to the plugins that may know, or to one. */
function tell(name: string, payload: unknown, right?: PluginRight, only?: string): void {
  for (const run of runs.values()) {
    if (only && run.id !== only) continue;
    if (right && !pluginHere(run.id)?.kept.rights[right]) continue;
    send(run, name, payload);
  }
}

export function nowPlaying(state: PluginNow | null): void {
  now = state;
  tell("playing", state, "playing");
}

/** Whether anybody would hear what plays: the page says it only then. */
export const wantsPlaying = (): boolean => installedPlugins().some((p) => p.kept.on && !!p.manifest && !!p.kept.rights.playing);

export function setPluginLanguage(to: unknown): void {
  if (typeof to !== "string" || !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(to) || to === language) return;
  language = to;
  tell("language", to);
}

/** Its page was filled in: the new values, for the plugin alone. */
export function valuesChanged(id: string): void {
  const one = pluginHere(id);
  if (one) tell("settings", valuesFor(one), undefined, id);
}

/** An entry of a song's menu was chosen. */
export function menuChosen(id: string, key: unknown, song: PluginSong): void {
  const entry = pluginHere(id)?.manifest?.menu.find((m) => m.key === key);
  if (entry) tell("menu", { key: entry.key, song }, undefined, id);
}

/** A button on its page was pressed; with the days of plays it says it hands over. */
export function buttonPressed(id: string, key: unknown): void {
  const button = pluginHere(id)?.manifest?.setup.find((s) => s.button?.key === key)?.button;
  if (!button) throw new Error("No such button");
  if (!runs.has(id)) throw new Error("It isn't running");
  tell("button", { key: button.key, ...(button.plays ? { plays: playsBetween(Date.now() - button.plays * 86_400_000, Date.now()) } : {}) }, undefined, id);
}

/** A play counted, here or on another device: to whoever may see what's played, from its installation on. */
function counted(listen: CountedListen): void {
  if (wiring.without) return;
  for (const one of installedPlugins()) {
    const { id, on, rights, at } = one.kept;
    if (!on || !one.manifest || !rights.playing || listen.at < at) continue;
    const run = runs.get(id);
    if (run) send(run, "played", playOf(listen));
    else missed.set(id, [...(missed.get(id) ?? []), playOf(listen)].slice(-MISSED_MAX));
  }
}

/** Once, when the app is ready. The plugins themselves start a little later (startPlugins). */
export function wirePlugins(to: Wiring): void {
  wiring = to;
  ipcMain.handle("plugin:call", called);
  ipcMain.on("plugin:say", heardFrom);
  onListen(counted);
}
