// The ListenBrainz plugin (plugins/listenbrainz/main.js) with a pretend `songsta`: every play gets there once,
// also after a while without internet, and one that ListenBrainz refuses holds up none of the others.
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";

const CODE = fs.readFileSync(new URL("../plugins/listenbrainz/main.js", import.meta.url), "utf8");
let runs = 0;

/** Runs the plugin's own file; `answer(path, options)` is ListenBrainz. */
async function start(t, { settings = { token: "demo", others: true, now: true }, answer = () => undefined, waiting } = {}) {
  t.mock.timers.reset();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const handlers = {};
  const store = waiting ? { waiting: JSON.stringify(waiting) } : {};
  const h = { asked: [], sent: [], status: [], log: [], toasts: [], answer };
  const reply = (status = 200, json = { status: "ok" }, headers = {}) => ({ ok: status < 300, status, headers, text: JSON.stringify(json), json });
  globalThis.songsta = {
    api: 1, version: "9.9.9", language: "en",
    t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (all, k) => values[k] ?? all),
    on: (name, fn) => { handlers[name] = fn; },
    settings: async () => ({ ...settings }),
    storage: { get: async (k) => (k in store ? JSON.parse(store[k]) : null), set: async (k, v) => { store[k] = JSON.stringify(v); } },
    status: async (ok, text = "") => { h.status.push([ok, text]); },
    log: async (text, detail = "") => { h.log.push([text, detail]); },
    toast: async (text) => { h.toasts.push(text); },
    fetch: async (address, options = {}) => {
      const url = new URL(address);
      assert.equal(url.origin, "https://api.listenbrainz.org");
      h.asked.push({ path: url.pathname, query: url.searchParams, ...options });
      const said = await h.answer(url.pathname, options);
      if (said instanceof Error) throw said;
      if (said) return reply(...said);
      if (url.pathname === "/1/validate-token") return reply(200, options.headers.Authorization === "Token demo" ? { valid: true, user_name: "ada" } : { valid: false });
      if (options.json?.payload && options.json.listen_type !== "playing_now") h.sent.push(...options.json.payload);
      return reply();
    },
  };
  // Each start is a module of its own.
  await import(`data:text/javascript;base64,${Buffer.from(`${CODE}\n// ${++runs}`).toString("base64")}`);
  h.waiting = () => JSON.parse(store.waiting ?? "[]");
  h.tell = async (name, payload) => { await handlers[name]?.(payload); await settle(); };
  h.later = async (seconds) => { t.mock.timers.tick(seconds * 1000); await settle(); };
  await settle();
  return h;
}
const settle = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
const play = (n, more = {}) => ({ at: 1_700_000_000_000 + n * 1000, song: { id: `s${n}`, title: `Song ${n}`, artist: "Band", album: "LP", albumArtist: "", duration: 200.4 }, ...more });
const titles = (h) => h.sent.map((l) => l.track_metadata.track_name);
const posts = (h, kind) => h.asked.filter((a) => a.json?.listen_type === kind);

test("signs in with the token, and says when it's no good or missing", async (t) => {
  assert.deepEqual((await start(t)).status, [[true, "Signed in as ada"]]);
  const bad = await start(t, { settings: { token: "nope" } });
  assert.deepEqual(bad.status, [[false, "ListenBrainz doesn't accept this token"]]);
  const none = await start(t, { settings: { token: "" } });
  assert.equal(none.asked.length, 0);
  await none.tell("settings", { token: "demo", others: true, now: true });
  assert.deepEqual(none.status.at(-1), [true, "Signed in as ada"]);
});

test("a play goes out as ListenBrainz wants it, and nothing more about it", async (t) => {
  const h = await start(t);
  await h.tell("played", play(1));
  assert.deepEqual(h.sent, [
    {
      listened_at: 1_700_000_001,
      track_metadata: { artist_name: "Band", track_name: "Song 1", release_name: "LP", additional_info: { media_player: "Songsta", submission_client: "Songsta", submission_client_version: "9.9.9", duration_ms: 200400 } },
    },
  ]);
  assert.equal(posts(h, "single").length, 1);
  assert.equal(posts(h, "single")[0].headers.Authorization, "Token demo");
  assert.deepEqual(h.waiting(), []);
  // Another device's only when that's wanted; one without an artist or a title never.
  await h.tell("played", play(2, { device: "Phone" }));
  assert.deepEqual(titles(h), ["Song 1", "Song 2"]);
  await h.tell("settings", { token: "demo", others: false, now: true });
  await h.tell("played", play(3, { device: "Phone" }));
  await h.tell("played", { ...play(4), song: { ...play(4).song, artist: "" } });
  assert.deepEqual(titles(h), ["Song 1", "Song 2"]);
});

test("without internet they wait, and go out in one piece later", async (t) => {
  const h = await start(t);
  h.answer = () => new Error("Couldn't reach api.listenbrainz.org (ENOTFOUND)");
  await h.tell("played", play(1));
  await h.tell("played", play(2));
  assert.deepEqual(h.waiting().map((p) => p.song.title), ["Song 1", "Song 2"]);
  assert.deepEqual(h.status.at(-1), [false, "ListenBrainz can't be reached right now"]);
  await h.later(300);
  h.answer = () => undefined;
  assert.deepEqual(titles(h), []);
  await h.later(3600);
  assert.deepEqual(titles(h), ["Song 1", "Song 2"]);
  assert.equal(posts(h, "import").at(-1).json.payload.length, 2);
  assert.deepEqual(h.waiting(), []);
  assert.deepEqual(h.status.at(-1), [true, "Signed in as ada"]);
});

test("what waited when Songsta closed goes out at the next start", async (t) => {
  const h = await start(t, { waiting: [play(7)] });
  assert.deepEqual(titles(h), ["Song 7"]);
});

test("asked to slow down, it waits as long as it's told", async (t) => {
  const h = await start(t);
  h.answer = (path) => (path === "/1/submit-listens" ? [429, { error: "Too many" }, { "x-ratelimit-reset-in": "9" }] : undefined);
  await h.tell("played", play(1));
  h.answer = () => undefined;
  await h.later(8);
  assert.deepEqual(titles(h), []);
  await h.later(1);
  assert.deepEqual(titles(h), ["Song 1"]);
});

test("one refused play is left out, the others still get there, in few requests", async (t) => {
  const h = await start(t);
  h.answer = (path, { json } = {}) => (path === "/1/submit-listens" && json.payload.some((l) => l.track_metadata.track_name === "Song 77") ? [400, { error: "bad listen" }] : undefined);
  await h.tell("button", { key: "older", plays: Array.from({ length: 150 }, (_, i) => play(i)) });
  assert.equal(h.sent.length, 149);
  assert.equal(new Set(titles(h)).size, 149);
  assert.ok(!titles(h).includes("Song 77"));
  assert.deepEqual(h.waiting(), []);
  assert.deepEqual(h.log.find(([text]) => text.includes("refused")), ["ListenBrainz refused “Song 77”", "bad listen"]);
  assert.ok(posts(h, "import").length + posts(h, "single").length < 25);
  assert.deepEqual(h.toasts, ["150 plays go to ListenBrainz"]);
});

test("older ones added while others are on their way: none is lost, none goes twice", async (t) => {
  const h = await start(t);
  let go;
  h.answer = (path) => (path === "/1/submit-listens" && !go ? new Promise((r) => { go = () => r(undefined); }) : undefined);
  const first = h.tell("played", play(500));
  await settle();
  const older = h.tell("button", { key: "older", plays: [play(1), play(2), play(3)] });
  await settle();
  go();
  await Promise.all([first, older]);
  await settle();
  assert.deepEqual(titles(h).sort(), ["Song 1", "Song 2", "Song 3", "Song 500"]);
  assert.deepEqual(h.waiting(), []);
});

test("what's playing is told a few seconds in, not for a song skipped past, and never in private", async (t) => {
  const h = await start(t);
  const now = (n, more = {}) => ({ song: play(n).song, playing: true, position: 0, at: 0, ...more });
  await h.tell("playing", now(1));
  await h.later(2);
  await h.tell("playing", now(2));
  await h.later(4);
  assert.deepEqual(posts(h, "playing_now").map((p) => p.json.payload[0].track_metadata.track_name), ["Song 2"]);
  assert.equal(posts(h, "playing_now")[0].json.payload[0].listened_at, undefined);
  for (const quiet of [now(3, { playing: false }), now(4, { private: true }), null]) {
    await h.tell("playing", quiet);
    await h.later(5);
  }
  await h.tell("settings", { token: "demo", others: true, now: false });
  await h.tell("playing", now(5));
  await h.later(5);
  assert.equal(posts(h, "playing_now").length, 1);
});

test("a song loved from its menu", async (t) => {
  const h = await start(t);
  h.answer = (path) => (path.startsWith("/1/metadata/lookup") ? [200, { recording_mbid: "8f3471b5-7e6a-48da-86a9-c1c07a0f47ae" }] : undefined);
  await h.tell("menu", { key: "love", song: play(1).song });
  const feedback = h.asked.at(-1);
  assert.equal(feedback.path, "/1/feedback/recording-feedback");
  assert.deepEqual(feedback.json, { recording_mbid: "8f3471b5-7e6a-48da-86a9-c1c07a0f47ae", score: 1 });
  assert.deepEqual(h.toasts, ["“Song 1” is loved on ListenBrainz"]);
  h.answer = (path) => (path.startsWith("/1/metadata/lookup") ? [200, {}] : undefined);
  await h.tell("menu", { key: "love", song: play(2).song });
  assert.equal(h.toasts.at(-1), "ListenBrainz doesn't know “Song 2”");
  await h.tell("settings", { token: "", others: true, now: true });
  await h.tell("menu", { key: "love", song: play(3).song });
  assert.match(h.toasts.at(-1), /Paste your token first/);
});
