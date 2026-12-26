/**
 * The first thing that runs in a plugin's worker: it makes `songsta`, all a plugin has, then loads its
 * main.js beside it. What each part does and which right it needs: plugins/README.md. Nothing is decided
 * here: every call goes to plugin-host.ts, which knows by the page it comes from whose it is.
 *
 * A worker, not a page: no window, no links, no frames, no WebRTC, and code only from its own files. Built on
 * its own (package.json build:electron) and served with `PLUGIN` written in front of it.
 */
interface Hello {
  api: number;
  id: string;
  version: string;
  songsta: string;
  language: string;
  texts: Record<string, Record<string, string>>;
}
declare const PLUGIN: Hello;

type Handler = (payload: unknown) => unknown;
const scope = globalThis as unknown as {
  postMessage: (message: unknown) => void;
  onmessage: ((event: { data: unknown }) => void) | null;
  addEventListener: (name: string, fn: (event: { reason?: unknown; message?: string; preventDefault(): void }) => void) => void;
  songsta?: unknown;
};
/** Taken now: a plugin that overwrites them only cuts itself off. */
const post = scope.postMessage.bind(scope);

let language = PLUGIN.language;
let calls = 0;
const waiting = new Map<number, { resolve: (value: unknown) => void; reject: (err: Error) => void }>();
const handlers = new Map<string, Set<Handler>>();

const call = (what: string, ...args: unknown[]): Promise<never> =>
  new Promise((resolve, reject) => {
    const n = ++calls;
    post({ call: n, what, args });
    waiting.set(n, { resolve: resolve as (value: unknown) => void, reject });
  });

function problem(err: unknown): void {
  const e = err as { message?: unknown; stack?: unknown } | null;
  const where = typeof e?.stack === "string" ? /main\.js:(\d+)/.exec(e.stack)?.[1] : undefined;
  post({ problem: `${typeof e?.message === "string" ? e.message : String(err)}${where ? ` (main.js:${where})` : ""}` });
}

async function tell(name: string, payload: unknown): Promise<void> {
  for (const fn of [...(handlers.get(name) ?? [])]) {
    try {
      await fn(payload);
    } catch (err) {
      problem(err);
    }
  }
}

/** Its own words in the language in use; {name} filled in from `values`. */
function t(text: string, values: Record<string, unknown> = {}): string {
  const own = PLUGIN.texts[language] ?? PLUGIN.texts[language.split("-")[0]] ?? {};
  const said = Object.hasOwn(own, text) ? own[text] : text;
  return said.replace(/\{(\w+)\}/g, (all, key: string) => (Object.hasOwn(values, key) ? String(values[key]) : all));
}

const freeze = <T extends object>(o: T): T => Object.freeze(o);

scope.songsta = freeze({
  api: PLUGIN.api,
  version: PLUGIN.songsta,
  plugin: freeze({ id: PLUGIN.id, version: PLUGIN.version }),
  get language() {
    return language;
  },
  t,
  on(name: string, fn: Handler): () => void {
    if (typeof fn !== "function") throw new TypeError("songsta.on needs a function");
    const set = handlers.get(name) ?? new Set<Handler>();
    set.add(fn);
    handlers.set(name, set);
    return () => void set.delete(fn);
  },
  settings: () => call("settings.get"),
  storage: freeze({
    get: (key: string) => call("storage.read", key),
    set: (key: string, value: unknown) => call("storage.write", key, value),
  }),
  status: (ok: boolean, text = "") => call("status", ok, text),
  log: (text: string, detail = "") => call("log", text, detail),
  toast: (text: string) => call("toast", text),
  fetch: (address: string, options: object = {}) => call("fetch", address, options),
  player: freeze({
    now: () => call("player.now"),
    play: () => call("player.do", "play"),
    pause: () => call("player.do", "pause"),
    next: () => call("player.do", "next"),
    previous: () => call("player.do", "previous"),
    seek: (seconds: number) => call("player.do", "seek", seconds),
    volume: (level: number) => call("player.do", "volume", level),
    playSongs: (ids: string[]) => call("player.do", "playSongs", ids),
    queueSongs: (ids: string[]) => call("player.do", "queueSongs", ids),
  }),
  library: freeze({
    songs: () => call("library.songs"),
    playlists: () => call("library.playlists"),
    liked: () => call("library.liked"),
  }),
  playlists: freeze({
    create: (name: string, ids: string[] = []) => call("playlists.create", name, ids),
    add: (playlist: string, ids: string[]) => call("playlists.add", playlist, ids),
  }),
  like: (song: string, liked = true) => call("likes.set", song, liked),
  history: freeze({ plays: (since = 0, until = 0) => call("history.plays", since, until) }),
});

scope.onmessage = ({ data }) => {
  const m = data as { answer?: number; value?: unknown; error?: string; event?: string; payload?: unknown; n?: number };
  if (m.answer !== undefined) {
    const one = waiting.get(m.answer);
    waiting.delete(m.answer);
    if (m.error !== undefined) one?.reject(new Error(m.error));
    else one?.resolve(m.value);
    return;
  }
  if (m.event === "language") language = String(m.payload);
  if (m.event) void tell(m.event, m.payload);
  // Said once it's through with it: a plugin stuck in a loop never gets here (plugin-preload.ts).
  post({ seen: m.n });
};

scope.addEventListener("unhandledrejection", (event) => {
  event.preventDefault();
  problem(event.reason);
});

const own = "./main.js";
import(/* @vite-ignore */ own).then(
  () => post({ ready: true }),
  (err) => {
    problem(err);
    post({ ready: true });
  }
);
