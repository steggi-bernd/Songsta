/**
 * Local stream proxy: how the renderer's <audio> element gets at the library.
 * This tiny HTTP server on 127.0.0.1 answers with a local file or pipes a
 * server's response back (with Range requests for seeking), so the server's
 * token stays in the main process and the renderer needs no way to file://.
 */
import fs from "fs";
import http from "http";
import path from "path";
import type { AddressInfo } from "net";
import { fetchStream as fetchJellyfinStream } from "./jellyfin";
import { fetchStream as fetchSubsonicStream } from "./subsonic";
import { localStreamPath, lookForSong } from "./local-library";
import { servedPathFor } from "./transcode";
import { repairedFile } from "./repaired-files";
import { scanPacer } from "./server-line";
import { songStore } from "./song-store";

const PASSTHROUGH_HEADERS = ["content-type", "content-length", "content-range", "accept-ranges"];

let server: http.Server | null = null;
let proxyPort = 0;

/**
 * Origin gate. The proxy is app infrastructure on a loopback port, but any
 * local process — or a hostile website via its browser's localhost exemption —
 * can reach it. With `Access-Control-Allow-Origin: *` such a caller could
 * read streamed bytes. The renderer itself never needs CORS for playback
 * (the media element sends no Origin and <audio> without crossOrigin ignores
 * CORS), and its fetch()es come from the packaged file:// origin ("null") or
 * the dev server. Any real Origin outside the dev servers is refused before
 * a single byte is resolved.
 */
export function originAllowed(origin: string | undefined, host: string | undefined): boolean {
  // Host must be the loopback authority this server serves — kills DNS
  // rebinding by hostname.
  if (host && !/^(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(host)) return false;
  if (!origin) return true; // media element / non-CORS clients
  if (origin === "null") return true; // packaged renderer fetch (file:// origin)
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin); // dev renderer
}

export function startStreamProxy(): Promise<number> {
  if (proxyPort) return Promise.resolve(proxyPort);
  server = http.createServer((req, res) => {
    if (!originAllowed(req.headers.origin as string | undefined, req.headers.host as string | undefined)) {
      res.writeHead(403);
      res.end();
      return;
    }
    void handle(req, res);
  });
  // Keep idle sockets alive; media elements reuse connections while seeking.
  server.keepAliveTimeout = 65_000;
  return new Promise<number>((resolve, reject) => {
    server!.on("error", reject);
    server!.listen(0, "127.0.0.1", () => {
      proxyPort = (server!.address() as AddressInfo).port;
      console.log(`[bytune] stream proxy on 127.0.0.1:${proxyPort}`);
      resolve(proxyPort);
    });
  });
}

/** Closes the proxy (the tests; the app keeps it until it quits). */
export function stopStreamProxy(): void {
  server?.closeAllConnections();
  server?.close();
  server = null;
  proxyPort = 0;
}

/* Local library files travel through the proxy too: the renderer runs on an
 * http origin (dev server / packaged build), and Chromium refuses to load
 * file:// media from a non-file origin. The route only ever serves files the
 * scanner indexed (looked up by id in the local library), so it's exactly as
 * trusted as the IPC channel itself and can't become a path relay. */
export function proxyUrlForLocalTrack(localId: string): string | null {
  if (!proxyPort) return null;
  return `http://127.0.0.1:${proxyPort}/?lid=${encodeURIComponent(localId)}`;
}

/* Jellyfin items stream through the proxy as well: the main process holds
 * the server token (it never reaches the renderer), and plain-http LAN
 * servers play without opening the renderer's CSP to arbitrary hosts. */
export function proxyUrlForJellyfin(trackId: string, kbps = 0): string | null {
  if (!proxyPort) return null;
  const itemId = trackId.replace(/^jf:/, "");
  return `http://127.0.0.1:${proxyPort}/?jf=${encodeURIComponent(itemId)}${kbps ? `&kbps=${kbps}` : ""}`;
}

/* Navidrome/Subsonic songs take the same route as Jellyfin items. */
export function proxyUrlForSubsonic(trackId: string, kbps = 0): string | null {
  if (!proxyPort) return null;
  return `http://127.0.0.1:${proxyPort}/?ss=${encodeURIComponent(trackId.replace(/^ss:/, ""))}${kbps ? `&kbps=${kbps}` : ""}`;
}

/**
 * A phone's file server at home (mobile FileServer.kt) hands out a song only that phone has: plain http to
 * a private address, /song/<token>.<ext>, nothing else. Only such an address goes through here, so the
 * route can't become a way out to anywhere.
 */
export function isPeerAddress(address: string): boolean {
  let u: URL;
  try {
    u = new URL(address);
  } catch {
    return false;
  }
  if (u.protocol !== "http:" || u.username || u.password || u.search || u.hash) return false;
  if (!/^\/song\/[0-9a-f]{32}\.[a-z0-9]{1,5}$/.test(u.pathname)) return false;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(u.hostname);
  if (!v4 || v4.slice(1).some((n) => Number(n) > 255)) return false;
  const [a, b] = [Number(v4[1]), Number(v4[2])];
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

/* A song only a phone linked to this computer has: through the proxy, as the page may load media only
 * from this computer itself (its CSP), and a phone's address is checked here, not in the page. */
export function proxyUrlForPeer(address: string): string | null {
  if (!proxyPort || !isPeerAddress(address)) return null;
  return `http://127.0.0.1:${proxyPort}/?peer=${encodeURIComponent(address)}`;
}

/* A song whose own file the player couldn't read: its copy written anew (repaired.ts), found by its id. */
export function proxyUrlForRepaired(trackId: string): string | null {
  if (!proxyPort || !repairedFile(trackId)) return null;
  return `http://127.0.0.1:${proxyPort}/?fixed=${encodeURIComponent(trackId)}`;
}

const LOCAL_MIME: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".mp4": "audio/mp4",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".opus": "audio/ogg",
  ".wav": "audio/wav",
  ".webm": "audio/webm",
  ".wma": "audio/x-ms-wma",
};

async function serveLocalFile(id: string, range: string | undefined, res: http.ServerResponse): Promise<void> {
  await lookForSong(id);
  // Formats Chromium can't decode are served from their converted FLAC.
  const original = localStreamPath(id);
  serveFile(original ? servedPathFor(original) : null, range, res);
}

function serveFile(filePath: string | null, range: string | undefined, res: http.ServerResponse, type?: string): void {
  if (!filePath) {
    res.writeHead(404);
    res.end("local file missing");
    return;
  }
  let size: number;
  try {
    size = fs.statSync(filePath).size;
  } catch {
    res.writeHead(404);
    res.end("local file missing");
    return;
  }

  const headers: Record<string, string> = {
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "no-store",
    "Accept-Ranges": "bytes",
    "Content-Type": type || (LOCAL_MIME[path.extname(filePath).toLowerCase()] ?? "audio/mpeg"),
  };

  // Range support is what makes seeking work: the media element re-requests
  // the byte span it jumped to, we answer 206 with exactly that slice.
  let start = 0;
  let end = size - 1;
  let status = 200;
  const match = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
  if (match && (match[1] !== "" || match[2] !== "")) {
    if (match[1] === "") {
      const suffix = Math.min(parseInt(match[2], 10), size);
      start = size - suffix;
      end = size - 1;
    } else {
      start = parseInt(match[1], 10);
      end = match[2] === "" ? size - 1 : Math.min(parseInt(match[2], 10), size - 1);
    }
    if (Number.isNaN(start) || start > end || start >= size) {
      res.writeHead(416, { "Content-Range": `bytes */${size}` });
      res.end();
      return;
    }
    status = 206;
    headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
  }
  headers["Content-Length"] = String(end - start + 1);
  res.writeHead(status, headers);

  const stream = fs.createReadStream(filePath, { start, end });
  stream.on("error", (err) => {
    // Basename only — the log must not carry the user's folder structure.
    console.warn(`[bytune] local file read error (${path.basename(filePath)}):`, err instanceof Error ? err.message : err);
    res.destroy();
  });
  // An IncomingMessage closes when its request has been consumed, even while
  // the response is still streaming. Only the response owns this file's lifetime.
  res.once("close", () => stream.destroy());
  stream.pipe(res);
}

async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  try {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const localId = url.searchParams.get("lid");
    const jellyfinId = url.searchParams.get("jf");
    const subsonicId = url.searchParams.get("ss");
    const peer = url.searchParams.get("peer");
    if (peer !== null) {
      if (!isPeerAddress(peer)) {
        res.writeHead(400);
        res.end("not a phone's song");
        return;
      }
      const ctrl = new AbortController();
      res.once("close", () => ctrl.abort());
      const ask = (wanted: string | undefined) => fetch(peer, { headers: wanted ? { Range: wanted } : {}, signal: ctrl.signal });
      await pipeUpstream(await ask(req.headers.range), "a phone's song", res, undefined, ask);
      return;
    }
    const fixed = url.searchParams.get("fixed");
    if (fixed !== null) {
      serveFile(repairedFile(fixed), req.headers.range, res);
      return;
    }
    if (!localId && !jellyfinId && !subsonicId) {
      res.writeHead(400);
      res.end("missing id");
      return;
    }
    const range = req.headers.range;
    if (localId) {
      void serveLocalFile(localId, range, res);
      return;
    }
    const scope = url.searchParams.get("analysis") || undefined;
    // A song that was heard before lies on this computer, and one being heard is put there (stream-library.ts).
    const store = songStore();
    const trackId = jellyfinId ? `jf:${jellyfinId}` : `ss:${subsonicId}`;
    const asked = Math.max(0, Math.min(320, Math.round(Number(url.searchParams.get("kbps")) || 0)));
    const kept = scope ? store?.whole(trackId, scope) : null;
    if (kept) {
      serveFile(kept.file, range, res, kept.type);
      return;
    }
    if (!scope && store && (await store.serve(trackId, asked, range, res))) return;
    const kbps = scope ? (store?.scanKbps(trackId) ?? 0) : asked;
    const ctrl = new AbortController();
    res.once("close", () => ctrl.abort());
    const ask = (wanted: string | undefined) =>
      jellyfinId ? fetchJellyfinStream(jellyfinId, wanted, scope, ctrl.signal, kbps) : fetchSubsonicStream(subsonicId as string, wanted, scope, ctrl.signal, kbps);
    // The passage scan's reads give way to listening for a moment (server-line.ts).
    await pipeUpstream(await ask(range), trackId, res, scope ? scanPacer() : undefined, ask);
  } catch (err) {
    console.warn("[bytune] proxy error:", err instanceof Error ? err.message : err);
    // Once the head has gone out no 502 can follow: the answer is broken off, so the player sees it end and
    // asks again from where it was (Chromium does, with a Range). Left open, it waited for bytes that never
    // came, and a server song hung for good.
    if (res.headersSent) {
      res.destroy();
      return;
    }
    try {
      res.writeHead(502);
      res.end("proxy error");
    } catch {
      res.destroy();
    }
  }
}

/**
 * Relay an upstream audio response (status, range headers, body) to the media element; `pace` says how long
 * to wait after a chunk, `again` asks the server once more from a byte on when its connection breaks off.
 */
async function pipeUpstream(
  upstream: Response,
  label: string,
  res: http.ServerResponse,
  pace?: (bytes: number) => number,
  again?: AskAgain
): Promise<void> {
  if (!upstream.ok || !upstream.body) {
    console.warn(`[bytune] proxy upstream HTTP ${upstream.status} for ${label}`);
    res.writeHead(upstream.status === 403 ? 404 : upstream.status);
    res.end();
    return;
  }

  const outHeaders: Record<string, string> = {
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "no-store",
  };
  for (const h of PASSTHROUGH_HEADERS) {
    const v = upstream.headers.get(h);
    if (v) outHeaders[h] = v;
  }
  res.writeHead(upstream.status, outHeaders);

  const reader = resumable(upstream, upstream.body.getReader(), label, res, again);
  res.once("close", () => {
    void reader.cancel().catch(() => undefined);
  });
  for (;;) {
    if (res.destroyed) return;
    const { done, value } = await reader.read();
    if (done) break;
    if (!value?.length) continue;
    // Pace before delivery. After the last advertised byte the client can reuse
    // this HTTP connection immediately; no pacing wait may keep its response open.
    // Bounded slices also keep a coalesced upstream read from causing a long silence.
    const chunkSize = pace ? 64 * 1024 : value.length;
    for (let at = 0; at < value.length; at += chunkSize) {
      const chunk = value.subarray(at, at + chunkSize);
      const wait = pace ? pace(chunk.length) : 0;
      if (wait > 0) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(go, wait);
          function go(): void { clearTimeout(timer); res.off("close", go); resolve(); }
          res.once("close", go);
        });
      }
      if (res.destroyed) return;
      // The write callback acknowledges this particular chunk even when an
      // already-drained transport would have no later `drain` event to observe.
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const complete = (error?: Error | null) => {
          if (settled) return; settled = true; res.off("close", closed);
          if (error && !res.destroyed) reject(error); else resolve();
        };
        const closed = () => complete();
        res.once("close", closed);
        try { res.write(chunk, complete); }
        catch (error) { complete(error as Error); }
      });
    }
  }
  if (!res.destroyed) res.end();
}

/** Asks the server for the same song once more, for a stretch of it (a Range header's value). */
type AskAgain = (range: string) => Promise<Response>;

interface ByteSpan {
  from: number;
  to: number;
  /** the file's whole length, where the server said it */
  total: number | null;
}

/**
 * Where an answer's bytes lie in the file, when the server said it can start elsewhere: a 206's
 * Content-Range, or a whole answer of known length with Accept-Ranges. Without it nothing can be taken up.
 */
function byteSpan(upstream: Response): ByteSpan | null {
  const range = /^bytes (\d+)-(\d+)\/(\d+|\*)$/i.exec(upstream.headers.get("content-range")?.trim() ?? "");
  if (upstream.status === 206) return range ? { from: Number(range[1]), to: Number(range[2]), total: range[3] === "*" ? null : Number(range[3]) } : null;
  const length = Number(upstream.headers.get("content-length") ?? Number.NaN);
  const ranges = /\bbytes\b/i.test(upstream.headers.get("accept-ranges") ?? "");
  return upstream.status === 200 && ranges && Number.isSafeInteger(length) && length > 0 ? { from: 0, to: length - 1, total: length } : null;
}

/**
 * Reads a server's answer and, when its connection breaks off in the middle (the Pi's Wi-Fi, a server
 * closing on a reader it found too slow), asks again from the next byte, so neither the player nor the
 * analysis notices. Only where the server said it can start elsewhere, and twice in a row at most;
 * otherwise the error stands and handle() breaks the answer off.
 */
function resumable(upstream: Response, first: ReadableStreamDefaultReader<Uint8Array>, label: string, res: http.ServerResponse, again?: AskAgain) {
  const span = again ? byteSpan(upstream) : null;
  let current = first;
  let given = 0;
  let tries = 0;
  return {
    async read(): ReturnType<ReadableStreamDefaultReader<Uint8Array>["read"]> {
      for (;;) {
        try {
          const step = await current.read();
          if (step.value?.length) {
            given += step.value.length;
            tries = 0;
          }
          return step;
        } catch (error) {
          if (!span || !again || res.destroyed || tries >= 2) throw error;
          tries += 1;
          const next = await takeUp(again, span, given, tries, res);
          if (!next) throw error;
          console.warn(`[bytune] proxy: ${label} broke off at byte ${span.from + given}, taken up again`);
          current = next;
        }
      }
    },
    cancel(): Promise<void> {
      return current.cancel();
    },
  };
}

/** The rest of a broken-off answer, from the next byte on; null when the server can't or won't give it. */
async function takeUp(again: AskAgain, span: ByteSpan, given: number, attempt: number, res: http.ServerResponse): Promise<ReadableStreamDefaultReader<Uint8Array> | null> {
  const from = span.from + given;
  if (from > span.to) return null;
  // A moment for the line to come back; none of it once the listener has gone.
  await new Promise<void>((resolve) => {
    const timer = setTimeout(go, attempt === 1 ? 300 : 1500);
    function go(): void { clearTimeout(timer); res.off("close", go); resolve(); }
    res.once("close", go);
  });
  if (res.destroyed) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const next = await Promise.race([
    again(`bytes=${from}-${span.to}`).catch(() => null),
    new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), 10_000); }),
  ]);
  clearTimeout(timer);
  if (!next) return null;
  const range = /^bytes (\d+)-(\d+)\/(\d+|\*)$/i.exec(next.headers.get("content-range")?.trim() ?? "");
  const sameFile = span.total === null || range?.[3] === "*" || Number(range?.[3]) === span.total;
  if (res.destroyed || next.status !== 206 || !next.body || !range || Number(range[1]) !== from || Number(range[2]) !== span.to || !sameFile) {
    void next.body?.cancel().catch(() => undefined);
    return null;
  }
  return next.body.getReader();
}
