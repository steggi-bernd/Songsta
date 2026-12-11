import assert from "node:assert/strict";
import test from "node:test";
import { vmBundle, deferred, settle, clock } from "./qa-analysis-harness.mjs";
// Optional replay of the pre-fix fixture bundle, retained before this regression round.
const baseline = process.env.SONGSTA_QA_SYNC_BASELINE === "1" ? await import("../.test-build/qa-devices-sync-baseline.mjs") : null;

const song = { id: "jf:fixture", title: "Fixture", artist: "QA", duration: 200 };
const playlist = { playlists: [{ id: "pi", name: "Pi", tracks: [song], createdAt: 1 }], folders: [], deleted: {} };
const note = { device: { id: "pi", name: "Pi" }, at: Date.now(), track: song, queueId: "pi-queue", positionMs: 1000, playing: false };
async function harness(options = {}) {
  const timers = clock(), requests = [], effects = [], entered = deferred(), gate = deferred(), forever = deferred();
  const { createSyncEngine } = baseline ?? await vmBundle('export {createSyncEngine} from "./src/lib/syncEngine";', {}, { setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout });
  let polls = 0;
  const host = { deviceId: "pc", readPlaylists: () => ({ playlists: [], folders: [], deleted: {} }), applyPlaylists: () => effects.push("playlists"), readPlayback: () => null, wantsPlayback: () => true, adoptPlayback: () => effects.push("playback"), linked: () => true,
    ...options.host,
    async request(method, path, body) {
      requests.push({ method, path, body });
      if (options.request) return options.request(method, path, body);
      if (path.startsWith("/v1/changes")) return ++polls === 1 ? { status: 200, body: { seq: 1, revs: options.revs ?? {} } } : forever.promise;
      if (path === options.blocked || (options.blocked === "/v1/listens" && path.startsWith("/v1/listens?"))) { entered.resolve(); return gate.promise; }
      if (path === "/v1/docs/position" && options.position) return { status: 200, body: { rev: 1, doc: note } };
      if (path === "/health") return { status: 200, body: { service: "songsta-sync", features: ["commands-kept"] } };
      return { status: 200, body: { rev: 0, doc: null } };
    },
  };
  const engine = createSyncEngine(host);
  return { engine, host, timers, requests, effects, entered, gate };
}
const listens = (effects) => ({ device: () => ({ name: "PC", kind: "computer" }), pending: async () => [], sent: () => effects.push("sent"), readUpTo: () => 0, take: () => effects.push("listens") });

for (const kind of ["playlists", "likes", "muted", "order", "devices", "listens", "playback"]) {
  test(`sync stopped: delayed ${kind} response cannot apply data or send follow-up requests`, async (t) => {
    const effects = [], host = {};
    let blocked = `/v1/docs/${kind}`, revs = { [kind]: 1 }, doc;
    if (kind === "playlists") doc = playlist;
    if (kind === "likes") { host.applyLikes = () => effects.push(kind); doc = { tracks: [song] }; }
    if (kind === "muted") { host.readMuted = () => ({ at: 0, tracks: [] }); host.applyMuted = () => effects.push(kind); doc = { at: 2, tracks: [song] }; }
    if (kind === "order") { host.library = { order: { read: () => ({}), apply: () => effects.push(kind) } }; doc = { sort: { at: 2, v: "artist" } }; }
    if (kind === "devices") { blocked = "/v1/devices"; host.applyDevices = () => effects.push(kind); }
    if (kind === "listens") { blocked = "/v1/listens"; host.listens = listens(effects); }
    if (kind === "playback") { blocked = "/v1/docs/queue"; revs = { position: 1 }; doc = { id: "pi-queue", tracks: [song] }; }
    const h = await harness({ host, blocked, revs, position: kind === "playback" }); t.after(() => h.engine.stop());
    h.engine.start(); await h.entered.promise; h.effects.length = 0; effects.length = 0; h.engine.stop();
    const count = h.requests.length;
    h.gate.resolve({ status: 200, body: { rev: 1, doc, now: Date.now(), devices: [{ id: "pi", updatedAt: Date.now(), doc: { name: "Pi", kind: "computer" } }], count: 1, listens: [{ n: 1, device: "pi", at: Date.now() - 1000, ms: 1000, ...song }], more: false } });
    await settle();
    assert.deepEqual([...h.effects, ...effects], [], "stopped session cannot mutate the current device");
    assert.equal(h.requests.length, count, "stopped session cannot continue its round");
  });
}

test("sync stopped during local history hydration: its pending batch is not uploaded afterwards", async (t) => {
  const ready = deferred(), batch = deferred(), effects = [];
  const h = await harness({ revs: { listens: 1 }, host: { listens: { ...listens(effects), pending: () => { ready.resolve(); return batch.promise; } } } }); t.after(() => h.engine.stop());
  h.engine.start(); await ready.promise; h.engine.stop(); const count = h.requests.length;
  batch.resolve([{ ...song, at: Date.now() - 1000, ms: 1000 }]); await settle();
  assert.equal(h.requests.length, count); assert.deepEqual(effects, []);
});

test("sync stopped during library application: a merged document is not uploaded afterwards", async (t) => {
  const ready = deferred(), applied = deferred();
  const h = await harness({ revs: { order: 1 }, blocked: "/v1/docs/order", host: { library: { order: { read: () => ({ sort: { at: 2, v: "artist" } }), apply: () => { ready.resolve(); return applied.promise; } } } } }); t.after(() => h.engine.stop());
  h.engine.start(); await h.entered.promise;
  h.gate.resolve({ status: 200, body: { rev: 1, doc: { pins: { at: 3, v: ["liked"] } } } }); await ready.promise;
  h.engine.stop(); const count = h.requests.length; applied.resolve(); await settle(); assert.equal(h.requests.length, count);
});

test("sync stopped during feature discovery: queued device commands are cancelled", async (t) => {
  const ready = deferred(), health = deferred(), requests = [];
  const h = await harness({ request: (method, path, body) => { requests.push({ method, path, body }); if (path === "/health") { ready.resolve(); return health.promise; } return { status: 200, body: {} }; } }); t.after(() => h.engine.stop());
  const first = h.engine.sendCommand("pi", { action: "pause" }), next = h.engine.sendCommand("pi", { action: "next" });
  await ready.promise; h.engine.stop(); health.resolve({ status: 200, body: { service: "songsta-sync", features: ["commands-kept"] } });
  assert.deepEqual(await Promise.all([first, next]), [false, false]); assert.ok(!requests.some(r => r.method === "POST"));
});

test("a service upgraded after a missing Replay document is checked again after restarting sync", async (t) => {
  let upgraded = false, replayReads = 0, adopted = 0;
  const never = deferred(); let polls = 0;
  const h = await harness({ host: { listens: { ...listens([]), replay: async () => ({ at: Date.now(), name: "PC", buckets: [] }), takeReplay: () => adopted++ } }, request: (method, path) => {
    if (path.startsWith("/v1/changes")) return ++polls <= 2 ? { status: 200, body: { seq: 1, revs: { listens: 0, replay: 0 } } } : never.promise;
    if (path.startsWith("/v1/listens")) return { status: 200, body: { count: 0, listens: [], devices: {}, more: false } };
    if (path === "/v1/docs/replay" && method === "GET") { replayReads++; return { status: upgraded ? 200 : 404, body: { rev: 0, doc: null } }; }
    return { status: 200, body: { rev: 0, doc: null, service: "songsta-sync" } };
  } }); t.after(() => h.engine.stop());
  h.engine.start(); await settle(); assert.equal(replayReads, 1);
  h.engine.stop(); upgraded = true; polls = 0; h.engine.start(); await settle();
  assert.equal(replayReads, 2); assert.equal(adopted, 1);
});

test("switching the service invalidates old replies and reads documents even when revisions match", async (t) => {
  const gate = deferred(), entered = deferred(), never = deferred(), applied = [];
  let endpoint = "old", newPolls = 0;
  const h = await harness({ host: { applyPlaylists: doc => applied.push(doc) }, request: (method, path) => {
    if (path.startsWith("/v1/changes")) {
      if (endpoint === "old" || ++newPolls === 1) return { status: 200, body: { seq: 1, revs: { playlists: 1 } } };
      return never.promise;
    }
    if (path === "/v1/docs/playlists") {
      if (endpoint === "old") { entered.resolve(); return gate.promise; }
      return { status: 200, body: { rev: 1, doc: { ...playlist, playlists: [{ ...playlist.playlists[0], id: "new-service", name: "New service" }] } } };
    }
    return { status: 200, body: { rev: 0, doc: null } };
  } }); t.after(() => h.engine.stop());
  h.engine.start(); await entered.promise; endpoint = "new"; h.engine.retryNow();
  gate.resolve({ status: 200, body: { rev: 1, doc: playlist } }); await settle(); await h.timers.advance(2000); await settle();
  assert.ok(newPolls > 0, "the new service is asked immediately");
  assert.ok(applied.some(doc => doc.playlists.some(p => p.id === "new-service")));
  assert.ok(!applied.some(doc => doc.playlists.some(p => p.id === "pi")), "the old service's late data stays out");
});

test("an explicitly stopped engine cannot send commands or flush playback until enabled again", async () => {
  const h = await harness({ host: { readPlayback: () => ({ note, queue: () => ({ id: "pi-queue", tracks: [song] }) }) } });
  h.engine.stop();
  assert.equal(await h.engine.sendCommand("pi", { action: "pause" }), false);
  await h.engine.flushPlayback();
  assert.equal(h.requests.length, 0);
});

test("resting only the poll still permits a local playback flush", async (t) => {
  const h = await harness({ host: { readPlayback: () => ({ note, queue: () => ({ id: "pi-queue", tracks: [song] }) }) } }); t.after(() => h.engine.stop());
  h.engine.start(); await settle(); h.engine.rest();
  const count = h.requests.filter(r => r.method === "PUT").length;
  await h.engine.flushPlayback();
  assert.ok(h.requests.filter(r => r.method === "PUT").length > count);
});

test("stopping during a received command prevents the remainder of its round reaching a new service", async (t) => {
  const ready = deferred(), gate = deferred(), never = deferred(); let polls = 0, endpoint = "old", h;
  const requests = [];
  h = await harness({ host: { onCommand() {}, applyDevices() {}, readPresence: () => ({ name: "PC", kind: "computer", playing: false, positionMs: 0, durationMs: 0, track: null }) }, request: (method, path) => {
    requests.push({ endpoint, method, path });
    if (path.startsWith("/v1/changes")) return ++polls === 1 ? { status: 200, body: { seq: 1, inbox: 1, revs: { devices: 1 } } } : never.promise;
    if (path === "/health") return { status: 200, body: { service: "songsta-sync", features: ["commands-kept"] } };
    if (path.includes("/commands?")) return { status: 200, body: { commands: [{ action: "takeOver" }], ids: ["pending"] } };
    if (path === "/v1/docs/position") { ready.resolve(); return gate.promise; }
    return { status: 200, body: { rev: 1, doc: null } };
  } }); t.after(() => h.engine.stop());
  h.engine.start(); await ready.promise; h.engine.stop(); endpoint = "new"; h.engine.start(); await settle();
  const count = requests.length; gate.resolve({ status: 200, body: { rev: 1, doc: note } }); await settle(); await h.timers.advance(2000); await settle();
  assert.equal(requests.length, count, "the previous round cannot query devices or acknowledge on the new service");
});

test("a new connection's device commands do not wait for an unresponsive previous connection", async (t) => {
  const gate = deferred(), never = deferred(), requests = []; let health = 0;
  const h = await harness({ request: (method, path, body) => {
    requests.push({ method, path, body });
    if (path.startsWith("/v1/changes")) return never.promise;
    if (path === "/health" && ++health === 1) return gate.promise;
    return { status: 200, body: { service: "songsta-sync", features: [] } };
  } }); t.after(() => { gate.resolve({ status: 200, body: { service: "songsta-sync", features: [] } }); h.engine.stop(); });
  const old = h.engine.sendCommand("old-pi", { action: "pause" });
  h.engine.stop(); h.engine.start();
  const fresh = h.engine.sendCommand("new-pi", { action: "play" }); await settle();
  assert.ok(requests.some(r => r.method === "POST" && r.path.includes("new-pi")), "new connection must not inherit the old send queue");
  assert.equal(await fresh, true);
  gate.resolve({ status: 200, body: { service: "songsta-sync", features: [] } }); assert.equal(await old, false);
});
