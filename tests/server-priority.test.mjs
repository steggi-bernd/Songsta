import assert from "node:assert/strict";
import test from "node:test";
import http from "node:http";
import os from "node:os";
import fs from "node:fs";
import { vmBundle } from "./qa-analysis-harness.mjs";

async function fixture(t, options = {}) {
  let bytes = options.bytes ?? 512 * 1024, serial = 0, requestFinishedDuringResponse = false;
  const responses = [];
  const active = new Set(), calls = [];
  const upstream = http.createServer((req, res) => {
    const id = ++serial; active.add(id); const call={url:req.url,range:req.headers.range,sent:0,closed:false};calls.push(call);
    const ranged = req.headers.range === "bytes=0-1023", total = ranged ? 1024 : bytes;
    res.writeHead(ranged ? 206 : 200, { "Content-Type": "audio/flac", "Content-Length": total, "Accept-Ranges": "bytes", ...(ranged ? { "Content-Range": `bytes 0-1023/${bytes}` } : {}) });
    let sent = 0;
    // Keep cancellation/slow-stream fixtures producing independently of the
    // relay's adaptive rate and the client's request-completion timing.
    const timer = setInterval(() => { const length = Math.min(64 * 1024, total - sent); res.write(Buffer.alloc(length)); sent += length;call.sent=sent; if (sent >= total) { clearInterval(timer); res.end(); } }, options.slow || bytes > 512 * 1024 ? 40 : 5);
    res.once("close", () => { clearInterval(timer); active.delete(id);call.closed=true; });
  });
  // A paced read outlasts Node's 5 s keep-alive, after which the server cut the connection under the slow
  // reader and the read failed now and then (the flaky "stay responsive" case). Real servers wait far longer.
  upstream.keepAliveTimeout = 60_000;
  await new Promise(resolve => upstream.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${upstream.address().port}`, store = new Map([
    ["jellyfin", { server: base, token: "sealed:fixture", userId: "a".repeat(32), deviceId: "qa" }],
    ["subsonic", { server: base, auth: "sealed:salt:token", userName: "qa" }],
  ]);
  const proxyHttp = { ...http, createServer(listener) { return http.createServer((req, res) => {
    const observed={url:req.url,written:0,backpressure:0,closed:false,finished:false};responses.push(observed);
    const write=res.write.bind(res);res.write=(part,...args)=>{observed.written+=part.length;const ready=write(part,...args);if(!ready)observed.backpressure++;return ready;};
    res.once('finish',()=>observed.finished=true);res.once('close',()=>observed.closed=true);
    Object.defineProperty(observed,'live',{enumerable:true,get:()=>({length:res.writableLength,needDrain:res.writableNeedDrain,destroyed:res.destroyed,finished:res.writableFinished,ended:res.writableEnded,socketBytes:res.socket?.bytesWritten,relayStage:res.__qaRelayStage})});
    if (options.finishIncoming) {
      req.once("close", () => { if (!res.writableEnded) requestFinishedDuringResponse = true; });
      const timer = setTimeout(() => req.resume(), 80); res.once("close", () => clearTimeout(timer));
    }
    return listener(req, res);
  }); } };
  // Boundary-only tracing distinguishes an upstream read from backpressure or
  // pacing if a real HTTP case stalls. It does not change the production relay.
  const tracedProxy=fs.readFileSync(new URL('../electron/stream-proxy.ts',import.meta.url),'utf8')
    .replace('const { done, value } = await reader.read();','(res as any).__qaRelayStage="reading upstream"; const { done, value } = await reader.read(); (res as any).__qaRelayStage="upstream read complete";')
    .replace('if (wait > 0) {','if (wait > 0) { (res as any).__qaRelayStage="pacing";')
    .replace('await new Promise<void>((resolve, reject) => {','(res as any).__qaRelayStage="writing downstream"; await new Promise<void>((resolve, reject) => {');
  const api = await vmBundle('export * from "./electron/stream-proxy";export * from "./electron/server-line";export {analysisScope as jfScope} from "./electron/jellyfin";export {analysisScope as ssScope} from "./electron/subsonic";', {
    "electron/stream-proxy.ts": tracedProxy,
    "electron/persist.ts": "export const readData=n=>globalThis.__store.get(n)??null; export const readKept = (n) => readData(n);export const writeData=async(n,v)=>globalThis.__store.set(n,v);",
    "electron/secrets.ts": "export const openSecret=s=>typeof s==='string'?s.replace(/^sealed:/,''):'';export const sealSecret=s=>'sealed:'+s;",
    "electron/local-library.ts": "export const lookForSong=async()=>{};export const localStreamPath=()=>null;",
    "electron/transcode.ts": "export const servedPathFor=()=>null;",
  }, { __store: store, fetch, Response, AbortController, URL, URLSearchParams }, { http: proxyHttp, electron: { app: { getPath: () => os.tmpdir() } } });
  const port = await api.startStreamProxy();
  t.after(async () => { api.stopStreamProxy(); upstream.closeAllConnections(); await new Promise(resolve => upstream.close(resolve)); });
  return { api, calls, active, responses, requestFinishedDuringResponse: () => requestFinishedDuringResponse, larger() { bytes = 8 * 1024 * 1024; }, url(source, analysis = false) { const id = source === "jf" ? "a".repeat(32) : "fixture"; return `http://127.0.0.1:${port}/?${source}=${id}${analysis ? `&analysis=${encodeURIComponent(source === "jf" ? api.jfScope() : api.ssScope())}` : ""}`; } };
}
for (const source of ["jf", "ss"]) {
  test(`${source} stream priority: finishing the incoming HTTP request does not truncate its paced response`, async t => {
    const h = await fixture(t, { finishIncoming: true, bytes: 128 * 1024 }); h.api.noteListening();
    const response = await fetch(h.url(source, true), { signal: AbortSignal.timeout(6000) });
    const bytes = await response.arrayBuffer(); assert.equal(bytes.byteLength, 128 * 1024);
    assert.equal(h.requestFinishedDuringResponse(), true, "request completion occurred while the response was still streaming");
  });
  test(`${source} playback: a completed incoming request keeps the slow audio response alive`, async t => {
    const h = await fixture(t, { finishIncoming: true, slow: true });
    const response = await fetch(h.url(source), { signal: AbortSignal.timeout(6000) });
    assert.equal((await response.arrayBuffer()).byteLength, 512 * 1024);
    assert.equal(h.requestFinishedDuringResponse(), true);
  });
  test(`${source} stream priority: a full analysis read does not mark itself as listening`, async t => {
    const h = await fixture(t); h.api.noteListening(Date.now() - h.api.QUIET_MS - 1);
    const start = Date.now(), response = await fetch(h.url(source, true));
    assert.equal(response.status, 200); assert.equal((await response.arrayBuffer()).byteLength, 512 * 1024);
    assert.equal(h.api.listeningNow(), false); assert.ok(Date.now() - start < 1500, "uncontended scan runs without pacing");
  });
  test(`${source} stream priority: playback and seeking stay responsive while analysis is paced`, async t => {
    const h = await fixture(t);
    const stop=new AbortController();const deadline=setTimeout(()=>{fs.writeFileSync(`.test-build/qa-stream-stall-${source}-${process.pid}.json`,JSON.stringify({calls:h.calls,responses:h.responses,resources:process.getActiveResourcesInfo()},null,2));stop.abort();},25000);t.after(()=>clearTimeout(deadline));
    const initial = await fetch(h.url(source), { headers: { Range: "bytes=0-1023" },signal:stop.signal }); await initial.arrayBuffer(); assert.equal(h.api.listeningNow(), true);
    const start = Date.now(), scan = await fetch(h.url(source, true),{signal:stop.signal}), complete = scan.arrayBuffer();
    const seekAt = Date.now(), seek = await fetch(h.url(source), { headers: { Range: "bytes=0-1023" },signal:stop.signal });
    assert.equal(seek.status, 206); assert.equal(seek.headers.get("content-range"), "bytes 0-1023/524288"); assert.equal((await seek.arrayBuffer()).byteLength, 1024);
    assert.ok(Date.now() - seekAt < 1000, "playback Range is not paced with the scan");
    assert.equal((await complete).byteLength, 512 * 1024); assert.ok(Date.now() - start >= 1500, "actual HTTP analysis relay is paced");
  });
  test(`${source} stream priority: cancelling a paced read promptly releases the upstream connection`, async t => {
    const h = await fixture(t); h.larger(); h.api.noteListening();
    const ctrl = new AbortController(); t.after(() => ctrl.abort());
    const response = await fetch(h.url(source, true), { signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(10_000)]) });
    await response.body.getReader().read(); assert.ok(h.active.size > 0); ctrl.abort();
    const deadline = Date.now() + 1000; while (h.active.size && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(h.active.size, 0, "cancelled analysis must not keep downloading");
  });
  test(`${source} stream priority: an obsolete analysis scope neither fetches audio nor opens a listening window`, async t => {
    const h = await fixture(t); h.api.noteListening(Date.now() - h.api.QUIET_MS - 1);
    const url = new URL(h.url(source, true)); url.searchParams.set("analysis", "obsolete-login");
    const response = await fetch(url); assert.equal(response.status, 409); await response.arrayBuffer();
    assert.equal(h.calls.length, 0); assert.equal(h.api.listeningNow(), false);
  });
}
