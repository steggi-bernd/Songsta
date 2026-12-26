// Songs from the server kept on disk as they're heard (electron/stream-cache.ts), against a real HTTP server.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";

const out = fs.mkdtempSync(path.join(os.tmpdir(), "songsta-cache-"));
await build({ entryPoints: ["electron/stream-cache.ts"], bundle: true, platform: "node", format: "esm", outfile: path.join(out, "cache.mjs"), logLevel: "silent" });
const { StreamCache, addSpan, cbrLength, id3Length } = await import(`file://${path.join(out, "cache.mjs").replace(/\\/g, "/")}`);
test.after(() => fs.rmSync(out, { recursive: true, force: true }));

const SIZE = 3 * 1024 * 1024;
const bytes = (seed, size = SIZE) => Buffer.from(Uint8Array.from({ length: size }, (_, i) => (i * 7 + (i >> 9) + seed) & 255));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(ok, what, ms = 5000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(10)) if (ok()) return;
  assert.fail(`never: ${what}`);
}

/** The server: `song(id)` gives the bytes; `how` may slow it, cut it, take its ranges or its length away. */
async function world(t, how = {}) {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    const id = req.url.slice(1);
    calls.push([id, req.headers.range ?? null]);
    if (how.away) return req.socket.destroy();
    if (how.refuse) return res.writeHead(how.refuse).end();
    const song = how.song ? how.song(id) : bytes(id.length);
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "");
    const ranged = m && !how.noRanges && !how.noLength;
    const a = ranged ? Number(m[1]) : 0;
    const b = ranged && m[2] ? Number(m[2]) : song.length - 1;
    const head = { "Content-Type": how.type ?? "audio/flac" };
    if (!how.noLength) Object.assign(head, { "Content-Length": b - a + 1 }, how.noRanges && !how.boasts ? {} : { "Accept-Ranges": "bytes" }, ranged ? { "Content-Range": `bytes ${a}-${b}/${song.length}` } : {});
    res.writeHead(ranged ? 206 : 200, head);
    const step = how.step ?? 256 * 1024;
    const cut = how.cutOnce ? a + how.cutOnce : Infinity;
    if (how.cutOnce) how.cutOnce = 0;
    for (let at = a; at <= b; at += step) {
      if (res.destroyed) return;
      if (at >= cut) return void setTimeout(() => res.socket?.destroy(), 40);
      res.write(song.subarray(at, Math.min(b + 1, at + step)));
      if (how.pause) await wait(how.pause);
    }
    res.end();
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "songsta-cache-dir-"));
  const ask = (id) => (range, signal) => fetch(`${base}/${id}`, { headers: { Range: range }, signal });
  const copy = (id, more = {}) => ({ id: `jf:${id}`, scope: "s", variant: "file", sig: "1", rev: "a", ...more });
  const caches = [];
  const cache = (options = {}) => {
    const c = new StreamCache({ dir, limit: 1e9, free: () => 1e12, ...options });
    caches.push(c);
    return c;
  };
  // The player's side: a server of its own that hands its requests to the cache.
  let serving = null;
  const front = http.createServer((req, res) => void serving(req, res));
  await new Promise((r) => front.listen(0, "127.0.0.1", r));
  const play = (c, song, range, signal) => {
    serving = (req, res) => c.serve(song, ask(song.id.slice(3)), req.headers.range, res);
    return fetch(`http://127.0.0.1:${front.address().port}/`, { headers: range ? { Range: range } : {}, signal: signal ?? AbortSignal.timeout(15_000) });
  };
  t.after(async () => {
    for (const s of [front, server]) { s.closeAllConnections(); await new Promise((r) => s.close(r)); }
    for (const c of caches) await c.shut();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { calls, how, dir, ask, copy, cache, play };
}
const body = async (response) => Buffer.from(await response.arrayBuffer());

test("stretches join where they touch", () => {
  assert.deepEqual(addSpan([[0, 5], [10, 20]], 5, 10), [[0, 20]]);
  assert.deepEqual(addSpan([[10, 20]], 0, 4), [[0, 4], [10, 20]]);
  assert.deepEqual(addSpan([[0, 5]], 3, 3), [[0, 5]]);
  assert.equal(id3Length(Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 2, 1])), 267);
  assert.equal(id3Length(Buffer.from([0xff, 0xfb, 0, 0, 0, 0, 0, 0, 0, 0])), 0);
});

test("a song heard once plays again without the server, and after a restart", async (t) => {
  const w = await world(t);
  const c = w.cache();
  const song = w.copy("one");
  const first = await w.play(c, song, "bytes=0-");
  assert.equal(first.status, 206);
  assert.equal(first.headers.get("content-range"), `bytes 0-${SIZE - 1}/${SIZE}`);
  assert.ok((await body(first)).equals(bytes(3)));
  await until(() => c.songs().includes("jf:one"), "whole");
  w.how.away = true;
  const asked = w.calls.length;
  const again = await w.play(c, song, "bytes=1000-1999");
  assert.ok((await body(again)).equals(bytes(3).subarray(1000, 2000)));
  assert.equal(w.calls.length, asked, "nothing asked of the server");
  await c.shut();
  const later = w.cache();
  assert.deepEqual(later.songs(), ["jf:one"]);
  const whole = await w.play(later, song);
  assert.equal(whole.status, 200);
  assert.ok((await body(whole)).equals(bytes(3)));
  assert.equal(later.whole(song).type, "audio/flac");
});

test("a seek far ahead goes there at once, and the gap is filled afterwards", async (t) => {
  const w = await world(t, { step: 64 * 1024, pause: 15 });
  const c = w.cache();
  const song = w.copy("seek");
  const gone = new AbortController();
  const first = await w.play(c, song, "bytes=0-", gone.signal);
  await first.body.getReader().read();
  const jump = await w.play(c, song, `bytes=${SIZE - 200_000}-`);
  assert.ok((await body(jump)).equals(bytes(4).subarray(SIZE - 200_000)));
  assert.match(w.calls[1][1], new RegExp(`^bytes=${SIZE - 200_000}-`), "asked for right where the seek went");
  assert.equal(c.songs().length, 0, "not after everything before it");
  await until(() => c.songs().length === 1, "the rest came in too");
  gone.abort();
  assert.ok((await body(await w.play(c, song))).equals(bytes(4)));
});

test("a connection cut in the middle is taken up again; the listener notices nothing", async (t) => {
  const w = await world(t, { cutOnce: 1024 * 1024 });
  const c = w.cache();
  assert.ok((await body(await w.play(c, w.copy("cut")))).equals(bytes(3)));
  assert.equal(w.calls.length, 2);
  assert.match(w.calls[1][1], /^bytes=\d{5,}-$/);
});

test("a server that can't start elsewhere sends it from the top, and it still ends up whole", async (t) => {
  const w = await world(t, { noRanges: true, cutOnce: 1024 * 1024 });
  const c = w.cache();
  assert.ok((await body(await w.play(c, w.copy("plain")))).equals(bytes(5)));
});

test("a server that says it can start elsewhere and doesn't isn't asked again and again", async (t) => {
  const w = await world(t, { noRanges: true, boasts: true, pause: 5 });
  const c = w.cache();
  const song = w.copy("boast");
  // Its start is here, then somebody seeks near its end.
  const first = new AbortController();
  const head = await w.play(c, song, "bytes=0-", first.signal);
  await head.body.getReader().read();
  const end = await w.play(c, song, `bytes=${SIZE - 1000}-`);
  assert.equal(end.status, 206);
  assert.deepEqual(await body(end), bytes(5).subarray(SIZE - 1000));
  first.abort();
  await until(() => c.songs().length === 1, "the whole song");
  assert.ok(w.calls.length <= 3, `${w.calls.length} requests`);
});

test("emptied while a song just heard is still being put away: heard again it plays at once", async (t) => {
  const w = await world(t, { pause: 20 });
  const c = w.cache();
  const song = w.copy("again");
  const stop = new AbortController();
  const heard = await w.play(c, song, undefined, stop.signal);
  await heard.body.getReader().read();
  stop.abort();
  await wait(60);
  await c.clear();
  assert.equal(c.usage().bytes, 0);
  const again = await w.play(c, song);
  assert.equal(again.status, 200);
  assert.deepEqual(await body(again), bytes(5));
});

test("a server's no is passed on, and nothing is kept of it", async (t) => {
  const w = await world(t, { refuse: 404 });
  const c = w.cache();
  assert.equal((await w.play(c, w.copy("none"))).status, 404);
  w.how.refuse = 0;
  w.how.type = "application/json";
  assert.equal((await w.play(c, w.copy("none"))).status, 502);
  await wait(100);
  assert.equal(c.usage().bytes, 0);
});

test("a smaller copy of even rate has a length from the start and can be sought in", async (t) => {
  const seconds = 60, kbps = 192;
  const music = Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 50]), Buffer.alloc(50, 1), bytes(1, seconds * kbps * 125 + 900)]);
  const w = await world(t, { song: () => music, noLength: true, type: "audio/mpeg", step: 64 * 1024, pause: 5 });
  const c = w.cache();
  const song = w.copy("small", { variant: "mp3-192", cbr: { kbps, seconds } });
  const said = cbrLength(60, kbps, seconds);
  const res = await w.play(c, song, "bytes=0-");
  assert.equal(res.headers.get("content-range"), `bytes 0-${said - 1}/${said}`);
  const got = await body(res);
  assert.equal(got.length, said);
  assert.ok(got.subarray(0, music.length).equals(music));
  assert.ok(got.subarray(music.length).every((b) => b === 0), "only zeros behind its end");
  const later = await body(await w.play(c, song, "bytes=700000-700999"));
  assert.ok(later.equals(music.subarray(700000, 701000)));
  assert.equal(w.calls.length, 1);
});

test("a copy that ends seconds early plays to there and is asked for anew the next time", async (t) => {
  const music = bytes(1, 400_000);
  const w = await world(t, { song: () => music, noLength: true, type: "audio/mpeg" });
  const c = w.cache();
  const song = w.copy("short", { variant: "mp3-128", cbr: { kbps: 128, seconds: 60 } });
  await body(await w.play(c, song));
  await wait(60);
  await body(await w.play(c, song));
  assert.equal(w.calls.length, 2);
});

test("a song whose length only its end tells is sent as it comes in, and can be sought in once it's here", async (t) => {
  const w = await world(t, { noLength: true });
  const c = w.cache();
  let finished = 0;
  const song = w.copy("open", { finish: () => (finished += 1) });
  const res = await w.play(c, song, "bytes=0-");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("accept-ranges"), null);
  assert.ok((await body(res)).equals(bytes(4)));
  await until(() => c.songs().length === 1, "whole");
  assert.equal(finished, 1);
  const part = await w.play(c, song, "bytes=100-199");
  assert.equal(part.status, 206);
  assert.ok((await body(part)).equals(bytes(4).subarray(100, 200)));
});

test("the next song is loaded once the one playing is here, and only that one", async (t) => {
  const w = await world(t, { step: 128 * 1024, pause: 8 });
  const c = w.cache();
  const res = await w.play(c, w.copy("now"));
  c.prepare([{ copy: w.copy("next"), ask: w.ask("next") }]);
  await wait(60);
  assert.deepEqual([...new Set(w.calls.map(([id]) => id))], ["now"]);
  await body(res);
  await until(() => c.songs().includes("jf:next"), "the next one");
  assert.equal(w.calls.length, 2);
});

test("a listener comes before a song being loaded ahead, which goes on afterwards", async (t) => {
  const w = await world(t, { step: 64 * 1024, pause: 10 });
  const c = w.cache();
  c.prepare([{ copy: w.copy("later"), ask: w.ask("later") }]);
  await until(() => w.calls.length === 1, "begun");
  await wait(60);
  const res = await w.play(c, w.copy("wish"));
  await body(res);
  assert.ok(!c.songs().includes("jf:later"));
  await until(() => c.songs().includes("jf:later"), "taken up again", 8000);
  assert.match(w.calls.at(-1)[1], /^bytes=[1-9]\d+-$/, "from where it stood");
});

test("what wasn't heard for longest goes when room is needed; what plays stays", async (t) => {
  const w = await world(t);
  let clock = 1000;
  const c = w.cache({ limit: SIZE * 2.5, now: () => (clock += 1000) });
  for (const id of ["a", "bb", "a", "ccc"]) await body(await w.play(c, w.copy(id)));
  await until(() => c.songs().length === 2, "one had to go");
  assert.deepEqual(c.songs().sort(), ["jf:a", "jf:ccc"]);
  assert.ok(c.usage().bytes <= SIZE * 2.5);
  c.setLimit(0);
  await until(() => c.usage().bytes === 0, "empty");
  assert.deepEqual(fs.readdirSync(w.dir).filter((f) => f.endsWith(".song")), []);
});

test("a nearly full disk makes the cache smaller than chosen", async (t) => {
  const w = await world(t);
  const c = w.cache({ free: () => 2 * 1024 ** 3 - 10 });
  await body(await w.play(c, w.copy("full")));
  await until(() => c.usage().bytes === 0, "not kept");
});

test("another file under the same song is fetched anew; new tags alone aren't", async (t) => {
  const w = await world(t);
  const c = w.cache();
  await body(await w.play(c, w.copy("tag")));
  await until(() => c.songs().length === 1, "whole");
  await body(await w.play(c, w.copy("tag", { rev: "b" })));
  await wait(150);
  assert.equal(c.songs().length, 1);
  assert.equal(w.calls.at(-1)[1], "bytes=0-0", "only its length was asked for");
  w.how.song = () => bytes(9, SIZE + 500);
  await body(await w.play(c, w.copy("tag", { rev: "c" })));
  await wait(200);
  assert.ok((await body(await w.play(c, w.copy("tag", { rev: "c" })))).equals(bytes(9, SIZE + 500)));
});

test("emptied: everything goes but the song playing", async (t) => {
  const w = await world(t, { step: 64 * 1024, pause: 10 });
  const c = w.cache();
  await body(await w.play(c, w.copy("old")));
  const res = await w.play(c, w.copy("playing"));
  await wait(50);
  await c.clear();
  assert.deepEqual(c.songs(), []);
  assert.ok((await body(res)).equals(bytes(7)));
});

test("a listener who leaves ends the reading; what came in is used the next time", async (t) => {
  let clock = 1e6;
  const w = await world(t, { step: 64 * 1024, pause: 10 });
  const c = w.cache({ now: () => clock });
  const gone = new AbortController();
  const res = await w.play(c, w.copy("skip"), undefined, gone.signal);
  await res.body.getReader().read();
  gone.abort();
  await wait(50);
  clock += 60_000;
  await wait(150);
  assert.ok(c.usage().bytes > 0 && c.usage().bytes < SIZE);
  assert.ok((await body(await w.play(c, w.copy("skip")))).equals(bytes(4)));
  assert.match(w.calls.at(-1)[1], /^bytes=[1-9]\d+-$/);
});

test("a disk that can't: the server is asked directly, before anything is answered", async (t) => {
  const w = await world(t);
  fs.writeFileSync(path.join(w.dir, "a-file"), "x");
  const c = w.cache({ dir: path.join(w.dir, "a-file", "cache") });
  const answered = { headersSent: false, destroyed: false, handlers: [], once(_, f) { this.handlers.push(f); }, off(_, f) { this.handlers = this.handlers.filter((x) => x !== f); }, writeHead() { this.headersSent = true; return this; }, end() {}, destroy() {} };
  assert.equal(await c.serve(w.copy("one"), w.ask("one"), "bytes=0-", answered), false);
  assert.equal(answered.headersSent, false, "the direct answer still has the response to itself");
  assert.equal(answered.handlers.length, 0);
  const asked = w.calls.length;
  assert.equal(await c.serve(w.copy("two"), w.ask("two"), "bytes=0-", answered), false);
  assert.equal(w.calls.length, asked, "not tried again at once");
});

test("a disk full in the middle of a song breaks the answer off; asked again, the song comes from the server", async (t) => {
  const w = await world(t, { pause: 10 });
  const c = w.cache();
  const real = fs.promises.open;
  let written = 0;
  t.mock.method(fs.promises, "open", async (...args) => {
    const handle = await real(...args);
    const write = handle.write.bind(handle);
    handle.write = async (chunk, ...rest) => {
      if ((written += chunk.length) > 1024 * 1024) throw Object.assign(new Error("no space left"), { code: "ENOSPC", syscall: "write" });
      return write(chunk, ...rest);
    };
    return handle;
  });
  const first = await w.play(c, w.copy("one"), "bytes=0-");
  assert.equal(first.status, 206);
  await assert.rejects(body(first), "broken off, not left waiting");
  assert.equal(await c.serve(w.copy("one"), w.ask("one"), "bytes=900000-", {}), false);
  assert.ok(c.broken);
});

test("a song whose file somebody deleted is fetched anew", async (t) => {
  const w = await world(t);
  const c = w.cache();
  await body(await w.play(c, w.copy("one")));
  await until(() => c.songs().includes("jf:one"), "whole");
  await wait(50);
  for (const f of fs.readdirSync(w.dir).filter((x) => x.endsWith(".song"))) fs.rmSync(path.join(w.dir, f));
  const again = await w.play(c, w.copy("one"), "bytes=0-");
  assert.ok((await body(again)).equals(bytes(3)));
  await until(() => c.whole(w.copy("one")), "here again");
});

test("a file that can't be removed right now holds nothing up", async (t) => {
  const w = await world(t);
  const c = w.cache({ limit: SIZE + 1000 });
  await body(await w.play(c, w.copy("one")));
  await until(() => c.songs().includes("jf:one"), "whole");
  await wait(50);
  const rm = fs.rmSync;
  t.mock.method(fs, "rmSync", (file, how) => {
    if (String(file).endsWith(".song")) throw Object.assign(new Error("held"), { code: "EBUSY", syscall: "unlink" });
    return rm(file, how);
  });
  const two = await w.play(c, w.copy("twos"), "bytes=0-");
  assert.ok((await body(two)).equals(bytes(4)));
  await until(() => c.songs().join() === "jf:twos", "the older one is off the list");
  t.mock.restoreAll();
  await c.shut();
  w.cache();
  assert.equal(fs.readdirSync(w.dir).filter((x) => x.endsWith(".song")).length, 1, "and gone at the next start");
});

test("another folder: the one left holds nothing of it any more, even while a song plays", async (t) => {
  const w = await world(t, { pause: 20 });
  const c = w.cache();
  fs.writeFileSync(path.join(w.dir, "holiday.jpg"), "the user's own");
  const playing = await w.play(c, w.copy("one"), "bytes=0-");
  const reading = body(playing).catch(() => null);
  await wait(60);
  await c.leave();
  await reading;
  assert.deepEqual(fs.readdirSync(w.dir), ["holiday.jpg"]);
});
