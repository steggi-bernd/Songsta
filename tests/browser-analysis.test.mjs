import assert from "node:assert/strict";
import test from "node:test";
import { vmBundle, clock, deferred, settle } from "./qa-analysis-harness.mjs";
async function harness(options = {}) {
  const timers = clock(), requests = [], decodes = [];
  class OfflineAudioContext {
    async decodeAudioData(bytes) { decodes.push(bytes.byteLength); if (options.decode) return options.decode(bytes); return { length: 0, sampleRate: 44100, numberOfChannels: 1, getChannelData: () => new Float32Array() }; }
  }
  const api = await vmBundle('export * from "./src/lib/analysis";', { "src/lib/librarySource.ts": 'export const resolveLibrarySource=async t=>({url:"https://fixture.invalid/"+t.id});' }, { ...timers, AbortController, OfflineAudioContext,
    fetch: async (url, init) => { requests.push({ url, init }); return options.fetch ? options.fetch(url, init) : new Response(new Uint8Array(32)); } });
  return { ...api, requests, decodes, timers };
}
test("browser analysis: concurrent requests for one failed measurement decode it only once", async () => {
  const gate = deferred(), h = await harness({ decode: () => gate.promise });
  const a = h.analyseTrackHead.ensure("ss:a"), b = h.analyseTrackHead.ensure("ss:a"); await settle(); gate.reject(Error("injected decoder failure")); await Promise.all([a, b]); await settle(); assert.equal(h.requests.length, 1);
});
test("browser analysis: a declared oversized file is stopped before decoding or downloading its body", async () => {
  let cancelled = false, produced = false; const h = await harness({ fetch: () => new Response(new ReadableStream({ pull(controller) { if (produced) controller.close(); else { produced = true; controller.enqueue(new Uint8Array(1)); } }, cancel() { cancelled = true; } }), { headers: { "content-length": String(64 * 1024 * 1024) } }) });
  await h.analyseTrackHead.ensure("ss:a"); assert.equal(h.decodes.length, 0); assert.equal(cancelled, true); assert.equal(h.timers.size(), 0);
});
test("browser analysis: chunked transfers without Content-Length are bounded and cancelled", async () => {
  let cancelled = false, produced = 0; const chunk = new Uint8Array(1024 * 1024);
  const h = await harness({ fetch: () => new Response(new ReadableStream({ pull(controller) { if (++produced <= 40) controller.enqueue(chunk); else controller.close(); }, cancel() { cancelled = true; } })) });
  await h.analyseTrackHead.ensure("ss:a"); assert.equal(h.decodes.length, 0); assert.equal(cancelled, true); assert.ok(produced <= 34); assert.equal(h.timers.size(), 0);
});
test("browser analysis: stalled downloads time out, release the queue and can be retried", async () => {
  let streamController; const h = await harness({ fetch: (_url, init) => {
    const stream = new ReadableStream({ start(controller) { streamController = controller; } });
    init?.signal.addEventListener("abort", () => streamController.error(Error("aborted")), { once: true }); return new Response(stream);
  } });
  const pending = h.analyseTrackHead.ensure("ss:a"); await settle();
  try { assert.ok(h.requests[0].init?.signal, "the download needs an abort signal"); await h.timers.advance(20_000); await pending; assert.equal(h.requests[0].init.signal.aborted, true); assert.equal(h.timers.size(), 0); }
  finally { try { streamController.error(Error("test cleanup")); } catch {} await pending; }
});
test("browser analysis: an HTTP error does not prevent the next queued measurement", async () => {
  let n = 0; const h = await harness({ fetch: () => ++n === 1 ? new Response("unavailable", { status: 503 }) : new Response(new Uint8Array(17)) });
  await Promise.all([h.analyseTrackHead.ensure("ss:a"), h.analyseTrackHead.ensure("ss:b")]); assert.equal(h.requests.length, 2); assert.deepEqual(h.decodes, [17]); assert.equal(h.timers.size(), 0);
});
test("browser analysis: uneven network chunks are joined without dropping or adding bytes", async () => {
  const h = await harness({ fetch: () => new Response(new ReadableStream({ start(controller) { for (const n of [1, 3, 5, 11]) controller.enqueue(new Uint8Array(n)); controller.close(); } })) });
  await h.analyseTrackHead.ensure("ss:a"); assert.deepEqual(h.decodes, [20]); assert.equal(h.timers.size(), 0);
});
test("browser analysis: songs outside the local and media-server library never fetch audio", async () => {
  const h = await harness(); await h.analyseTrackHead.ensure("other:abc"); assert.equal(h.requests.length, 0);
});
