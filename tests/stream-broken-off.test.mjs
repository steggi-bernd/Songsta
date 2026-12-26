// A server connection that breaks off in the middle of a song (the Pi's Wi-Fi, a server closing on a slow
// reader): the stream proxy takes it up again from the next byte where the server can start elsewhere, and
// otherwise ends its own answer at once. It used to keep the answer open, so the player waited for good.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { vmBundle } from "./qa-analysis-harness.mjs";

const SIZE = 1024 * 1024;
const song = Buffer.from(Array.from({ length: SIZE }, (_, i) => (i * 7 + (i >> 9)) & 255));

/** An upstream server: the first answer breaks off after `cut` bytes; ranges honoured unless `ranges` is false. */
async function upstream(t, { ranges = true, cut = SIZE / 2, rangeAnswer = "honest" } = {}) {
  const calls = [];
  const server = http.createServer((req, res) => {
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "");
    calls.push(req.headers.range ?? null);
    const first = calls.length === 1;
    const ranged = ranges && m && !(rangeAnswer === "whole" && !first);
    const a = ranged ? Number(m[1]) : 0, b = ranged && m[2] ? Number(m[2]) : SIZE - 1;
    res.writeHead(ranged ? 206 : 200, { "Content-Type": "audio/flac", "Content-Length": b - a + 1,
      ...(ranges ? { "Accept-Ranges": "bytes" } : {}), ...(ranged ? { "Content-Range": `bytes ${a}-${b}/${SIZE}` } : {}) });
    if (!first) return res.end(song.subarray(a, b + 1));
    res.write(song.subarray(a, a + cut), () => setTimeout(() => res.socket.destroy(), 50));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return { calls, base: `http://127.0.0.1:${server.address().port}` };
}

async function proxy(t, base) {
  const fetchStream = "export const fetchStream=async(id,range,scope,signal)=>fetch(globalThis.__base+'/song',{headers:range?{Range:range}:{},signal});";
  const api = await vmBundle('export * from "./electron/stream-proxy";', {
    "electron/jellyfin.ts": fetchStream,
    "electron/subsonic.ts": fetchStream,
    "electron/local-library.ts": "export const lookForSong=async()=>{};export const localStreamPath=()=>null;",
    "electron/transcode.ts": "export const servedPathFor=p=>p;",
  }, { fetch, Response, URL, AbortController, __base: base });
  const port = await api.startStreamProxy();
  t.after(() => api.stopStreamProxy());
  return (query, range) => fetch(`http://127.0.0.1:${port}/?${query}`, { headers: range ? { Range: range } : {}, signal: AbortSignal.timeout(8000) });
}

for (const [name, query] of [["playback", `jf=${"a".repeat(32)}`], ["the analysis read", `ss=fixture&analysis=scope`]]) {
  test(`${name}: a server answer that breaks off in the middle is taken up again from the next byte`, async t => {
    const up = await upstream(t), get = await proxy(t, up.base);
    const response = await get(query);
    assert.equal(response.status, 200);
    const body = Buffer.from(await response.arrayBuffer());
    assert.equal(body.length, SIZE);
    assert.ok(body.equals(song), "every byte arrives once, in its place");
    assert.deepEqual(up.calls, [null, `bytes=${SIZE / 2}-${SIZE - 1}`]);
  });
}

test("a seek's answer that breaks off goes on from where its own stretch stood", async t => {
  const up = await upstream(t, { cut: 1000 }), get = await proxy(t, up.base);
  const response = await get(`jf=${"a".repeat(32)}`, "bytes=300000-");
  assert.equal(response.status, 206);
  assert.equal(response.headers.get("content-range"), `bytes 300000-${SIZE - 1}/${SIZE}`);
  const body = Buffer.from(await response.arrayBuffer());
  assert.ok(body.equals(song.subarray(300000)));
  assert.deepEqual(up.calls, ["bytes=300000-", `bytes=301000-${SIZE - 1}`]);
});

test("where the server can't start elsewhere, the broken-off answer ends at once instead of waiting for good", async t => {
  const up = await upstream(t, { ranges: false }), get = await proxy(t, up.base);
  const response = await get(`jf=${"a".repeat(32)}`);
  const started = Date.now();
  await assert.rejects(response.arrayBuffer(), "the listener sees the answer end short");
  assert.ok(Date.now() - started < 3000, "no long wait for bytes that never come");
  assert.equal(up.calls.length, 1, "nothing is asked again where it can't be");
});

test("a server that answers the rest with the whole song again doesn't get its start spliced into the middle", async t => {
  const up = await upstream(t, { rangeAnswer: "whole" }), get = await proxy(t, up.base);
  const response = await get(`jf=${"a".repeat(32)}`);
  await assert.rejects(response.arrayBuffer(), "the answer ends short rather than carry wrong bytes");
  assert.equal(up.calls.length, 2);
});

async function decoder() {
  const children = [];
  const spawn = (_exe, args, options) => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => {};
    child.args = args;
    children.push(child);
    return child;
  };
  const api = await vmBundle('export {analyseFile} from "./electron/passage-worker";', {}, {}, { "node:child_process": { spawn } });
  return { ...api, children };
}

async function decode(file, complaint) {
  const h = await decoder(), pending = h.analyseFile("ffmpeg", file), child = h.children[0];
  const samples = Float32Array.from({ length: 16000 }, (_, i) => Math.sin(i / 9) * 0.3);
  child.stdout.end(Buffer.from(samples.buffer));
  if (complaint) child.stderr?.end(complaint); else child.stderr?.end();
  await new Promise(resolve => setImmediate(resolve));
  child.emit("close", 0);
  return pending;
}

test("a server song whose read broke off counts as failed, not as the whole song", async () => {
  const server = "http://127.0.0.1:9/?jf=" + "a".repeat(32) + "&analysis=scope";
  await assert.rejects(decode(server, "[http @ 0] Stream ends prematurely at 4043309, should be 8086619\n[in#0/mp3 @ 0] Error during demuxing: I/O error\n"));
  assert.ok((await decode(server, "")).sections, "a whole read is analysed as before");
  assert.ok((await decode("C:/music/song.flac")).sections, "a local file is analysed as before");
});
