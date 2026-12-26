/**
 * What other systems (Node-RED, n8n, ioBroker, scripts) paste to steer Songsta's rooms: one call to the sync
 * service with a key of their own (sync-server/INTEGRATIONS.md, "Automation clients"), written the way each
 * system wants it. Settings → Extensions → Home Assistant → Other systems shows and copies them.
 */

export type OtherSystem = "curl" | "node-red" | "iobroker";
export type OtherAction = "play" | "pause" | "next" | "volume" | "now";

export const OTHER_ACTIONS: OtherAction[] = ["play", "pause", "next", "volume", "now"];

export interface OtherCall {
  /** the service's address on the home network, without a slash at its end */
  base: string;
  key: string;
  action: OtherAction;
  room: string;
  /** what to play: a playlist, a mix, a song… */
  what: string;
}

const ROOT = "/v1/ha";

/** The commands there are, for the page's list: method, path and what goes with it. */
export const OTHER_COMMANDS: { method: "GET" | "POST"; path: string; body?: string; text: string }[] = [
  { method: "POST", path: `${ROOT}/play`, body: "room, what, shuffle", text: "Plays a playlist, a mix, an album, an artist, a genre or a song, by its name" },
  { method: "POST", path: `${ROOT}/pause · /resume · /stop`, body: "room", text: "Holds the music, goes on, or ends it" },
  { method: "POST", path: `${ROOT}/next · /previous`, body: "room", text: "The next song, or the one before" },
  { method: "POST", path: `${ROOT}/volume`, body: "room, level", text: "From 0 to 1 of the speaker's highest volume" },
  { method: "GET", path: `${ROOT}/now`, text: "What every room plays" },
  { method: "GET", path: `${ROOT}/lists`, text: "The names of your playlists and mixes" },
  { method: "GET", path: `${ROOT}/search?q=…`, text: "Songs, albums and artists on your server" },
  { method: "GET", path: `${ROOT}/events?since=…&wait=30`, text: "Answers as soon as something changes, for a display that is always right" },
];

function bodyOf(call: OtherCall): Record<string, unknown> | null {
  if (call.action === "now") return null;
  if (call.action === "play") return { room: call.room, what: call.what };
  if (call.action === "volume") return { room: call.room, level: 0.4 };
  return { room: call.room };
}

const inJs = (value: unknown): string => JSON.stringify(value).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

/** Sixteen hex digits, as Node-RED names its nodes. */
const nodeId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");

/** One call in the words of a system. `id` makes a node's name (tests hand in their own). */
export function otherSnippet(system: OtherSystem, call: OtherCall, id: () => string = nodeId): string {
  const address = `${call.base}${ROOT}/${call.action}`;
  const body = bodyOf(call);
  const bearer = `Bearer ${call.key}`;
  if (system === "curl") {
    const lines = [`curl ${body ? "-X POST " : ""}"${address}"`, `  -H "Authorization: ${bearer}"`];
    // A single quote ends the shell's string: closed, written on its own, opened again.
    if (body) lines.push(`  -H "Content-Type: application/json"`, `  -d '${JSON.stringify(body).replace(/'/g, `'\\''`)}'`);
    return lines.join(" \\\n");
  }
  if (system === "iobroker") {
    const options = `{ timeout: 5000, headers: { Authorization: ${inJs(bearer)} } }`;
    const failed = "if (error || response.statusCode !== 200) return log(`Songsta: ${error || response.data}`, \"warn\");";
    return body
      ? `httpPost(${inJs(address)}, ${inJs(body)}, ${options}, (error, response) => {\n  ${failed}\n});`
      : `httpGet(${inJs(address)}, ${options}, (error, response) => {\n  ${failed}\n  log(response.data);\n});`;
  }
  const flow = id();
  const [start, ask, show] = [id(), id(), id()];
  const name = `Songsta: ${call.action}`;
  return JSON.stringify([
    {
      id: start,
      type: "inject",
      z: flow,
      name: call.action === "play" ? call.what : call.action,
      props: [{ p: "payload" }],
      repeat: "",
      crontab: "",
      once: false,
      onceDelay: 0.1,
      topic: "",
      payload: body ? JSON.stringify(body) : "",
      payloadType: body ? "json" : "date",
      x: 160,
      y: 100,
      wires: [[ask]],
    },
    {
      id: ask,
      type: "http request",
      z: flow,
      name,
      method: body ? "POST" : "GET",
      ret: "obj",
      paytoqs: "ignore",
      url: address,
      tls: "",
      persist: false,
      proxy: "",
      insecureHTTPParser: false,
      authType: "",
      senderr: false,
      headers: [{ keyType: "Authorization", keyValue: "", valueType: "other", valueValue: bearer }],
      x: 370,
      y: 100,
      wires: [[show]],
    },
    { id: show, type: "debug", z: flow, name, active: true, tosidebar: true, console: false, tostatus: false, complete: "payload", targetType: "msg", statusVal: "", statusType: "auto", x: 580, y: 100, wires: [] },
  ]);
}

/** An address other systems at home reach: a private one, or a name that only means something at home. */
export function homeBase(raw: string | null | undefined): string | null {
  try {
    const url = new URL(String(raw));
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (host === "localhost" || host === "::1" || /^127\./.test(host)) return null;
    const four = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
    const [a, b] = four ? four.slice(1).map(Number) : [0, 0];
    const at = four ? a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) : host.includes(":") ? /^f[cde]/.test(host) : !host.includes(".") || /\.(?:local|lan|home|internal|fritz\.box|home\.arpa)$/.test(host);
    return at ? `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, "")}` : null;
  } catch {
    return null;
  }
}
