import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { createSyncServer, createSyncHandler } from "../sync-server/server.mjs";
import { recordHaReplay } from "../sync-server/ha-replay.mjs";

const OWNER = "a".repeat(32), OTHER = "b".repeat(32), JFKEY = "k".repeat(32);
const song = n => ({ id: "jf:" + String(n).repeat(32), title: `Song ${n}`, artist: "Test", duration: 180, source: "jellyfin" });
const listen = server => new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${server.address().port}`)));
async function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "songsta-integrations-"));
  let gate = null;
  const jellyfin = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://fixture"), token = /Token="([^"]+)"/.exec(req.headers.authorization ?? "")?.[1];
    const reply = (code, body) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
    if (url.pathname === "/Users/Me") return reply(token ? 200 : 401, { Id: token === "other" ? OTHER : OWNER, Policy: { IsAdministrator: token !== "guest" } });
    if (url.pathname === "/System/Info") return reply(token === JFKEY ? 200 : 401, {});
    if (url.pathname === "/Items") {
      if (gate) { gate.enter(); await gate.promise; }
      return reply(200, { Items: [1, 2, 3].map(n => ({ Id: song(n).id.slice(3), Type: "Audio", Name: song(n).title, Artists: ["Test"], RunTimeTicks: 1800000000 })) });
    }
    if (url.pathname.includes("/Audio/")) { res.writeHead(token === JFKEY ? 200 : 401, { "Content-Type": "audio/flac" }); return res.end("audio"); }
    reply(404, {});
  });
  const jellyfinUrl = await listen(jellyfin);
  const options = { dataDir: dir, jellyfinUrl, ha: true, adapters: ["generic", "mqtt"] };
  let server = createSyncServer(options), base = await listen(server);
  const keys = new Map();
  t.after(async () => {
    gate?.release();
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    jellyfin.closeAllConnections(); await new Promise(resolve => jellyfin.close(resolve));
    assert.equal(path.dirname(path.resolve(dir)), path.resolve(os.tmpdir())); fs.rmSync(dir, { recursive: true, force: true });
  });
  async function call(method, route, body, { key, token = "owner", headers = {} } = {}) {
    const res = await fetch(base + route, { method, headers: { Connection: "close", Authorization: key ? `Bearer ${key}` : `MediaBrowser Token="${token}"`, ...headers, ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(6000) });
    const text = await res.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, body: data };
  }
  const root = id => id === "ha" ? "/v1/ha" : `/v1/integrations/${id}`;
  const api = (id, method, route, body, options = {}) => call(method, root(id) + route, body, { key: keys.get(id), ...options });
  async function pair(id = "generic", entity = "kitchen", token = "owner") {
    const p = await call("POST", root(id) + "/pair", { jellyfinKey: JFKEY }, { token }); assert.equal(p.status, 200);
    const linked = await call("POST", root(id) + "/link", { code: p.body.code }); assert.equal(linked.status, 200); keys.set(id, linked.body.key);
    const hello = await api(id, "POST", "/link/hello", { base: "http://192.168.1.50:8196", players: [{ entity, name: "Kitchen", area: "Kitchen", features: ["play_media", "volume_set"], state: "idle", volume: .2 }] }); assert.equal(hello.status, 200, JSON.stringify(hello.body));
    assert.equal((await call("PUT", root(id) + "/players/" + entity, { on: true, maxVolume: .5, startVolume: .2 }, { token })).status, 200);
    return linked.body.key;
  }
  const command = (command, extra = {}) => api("generic", "POST", "/commands", { room: "kitchen", command, ...extra });
  return { dir, call, api, pair, keys, command, root,
    holdCatalog() {
      let release, enter;
      const promise = new Promise(resolve => { release = resolve; });
      const entered = new Promise(resolve => { enter = resolve; });
      gate = { promise, enter, release };
      return { entered, release() { release(); gate = null; } };
    },
    async restart() { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); server = createSyncServer(options); base = await listen(server); } };
}

test("adapter slots are explicit, discoverable and disabled in desktop-owned services", async t => {
  const h = await fixture(t);
  const health = await h.call("GET", "/health"); assert.ok(health.body.features.includes("integrations"));
  assert.deepEqual((await h.call("GET", "/v1/integrations")).body.adapters.map(a => a.id), ["generic", "mqtt"]);
  assert.equal((await h.call("GET", "/v1/integrations/unknown")).status, 404);
  assert.throws(() => createSyncHandler({ dataDir: h.dir, adapters: ["../escape"] }), /Invalid adapter/);
  assert.throws(() => createSyncHandler({ dataDir: h.dir, adapters: ["ha"] }), /reserved/);
  const handler = createSyncHandler({ dataDir: h.dir, authenticate: async () => OWNER, ha: true, adapters: ["generic"] });
  const embedded = http.createServer(handler), base = await listen(embedded);
  t.after(async () => { embedded.closeAllConnections(); await new Promise(resolve => embedded.close(resolve)); handler.close(); });
  assert.ok(!(await (await fetch(base + "/health")).json()).features.includes("integrations"));
  assert.equal((await fetch(base + "/v1/integrations")).status, 404);
});

test("independent adapters and legacy HA keep keys, rooms and stream tickets isolated", async t => {
  const h = await fixture(t); await h.pair(); await h.pair("mqtt"); await h.pair("ha", "media_player.kitchen");
  assert.equal((await h.api("mqtt", "GET", "/now", undefined, { key: h.keys.get("generic") })).status, 401);
  const played = await h.command({ action: "playList", tracks: [song(1), song(2)] }); assert.equal(played.status, 200);
  const output = (await h.api("generic", "GET", "/link/commands?since=0&wait=0")).body.commands.find(c => c.type === "play");
  const streamPath = new URL(output.url).pathname; assert.match(streamPath, /^\/v1\/integrations\/generic\/stream\//);
  assert.equal((await h.call("GET", streamPath)).body, "audio");
  assert.equal((await h.call("GET", streamPath.replace("/generic/", "/mqtt/"))).status, 404);
  const devices = (await h.call("GET", "/v1/devices")).body.devices;
  for (const id of ["smart.generic.kitchen", "smart.mqtt.kitchen", "ha.media_player.kitchen"]) assert.ok(devices.some(d => d.id === id));
  assert.equal((await h.call("PUT", "/v1/devices/smart.generic.kitchen", { doc: { playing: true } })).status, 403);
});

test("read/control clients are scoped, hashed, persistent and individually revocable", async t => {
  const h = await fixture(t); await h.pair();
  const reader = await h.call("POST", h.root("generic") + "/clients", { name: "dashboard", scopes: ["read"] }); assert.equal(reader.status, 201);
  const key = reader.body.key;
  assert.equal((await h.api("generic", "GET", "/now", undefined, { key })).status, 200);
  assert.equal((await h.api("generic", "POST", "/pause", { room: "kitchen" }, { key })).status, 403);
  assert.equal((await h.api("generic", "GET", "/link/commands?wait=0", undefined, { key })).status, 403);
  assert.equal((await h.call("POST", h.root("generic") + "/clients", { scopes: ["transport"] })).status, 400);
  assert.equal((await h.call("POST", h.root("generic") + "/clients", { scopes: ["read"] }, { token: "other" })).status, 403);
  assert.ok(!fs.readFileSync(path.join(h.dir, "integration-generic.json"), "utf8").includes(key));
  assert.ok(!JSON.stringify((await h.call("GET", h.root("generic") + "/clients")).body).includes("keyHash"));
  await h.restart(); assert.equal((await h.api("generic", "GET", "/now", undefined, { key })).status, 200);
  await h.call("DELETE", h.root("generic") + "/clients/" + reader.body.id);
  assert.equal((await h.api("generic", "GET", "/now", undefined, { key })).status, 401);
});

test("queue controls and volume are exposed through integration credentials", async t => {
  const h = await fixture(t); await h.pair();
  await h.command({ action: "playList", tracks: [song(1), song(2)] });
  assert.equal((await h.command({ action: "enqueue", tracks: [song(3)], next: true })).status, 200);
  let queue = (await h.api("generic", "GET", "/queue?room=smart.generic.kitchen")).body.queue;
  assert.deepEqual(queue.tracks.map(s => s.id), [song(1).id, song(3).id, song(2).id]);
  await h.command({ action: "repeat", mode: "all" }); await h.command({ action: "shuffle", on: true });
  await h.command({ action: "seek", positionMs: 12000 });
  const seek = (await h.api("generic", "GET", "/link/commands?wait=0&since=0")).body.commands.find(c => c.type === "play"); assert.equal(seek.positionMs, 12000);
  await h.command({ action: "volume", level: .6 });
  const now = (await h.api("generic", "GET", "/now")).body.rooms[0];
  assert.equal(now.volume, .3); assert.equal(now.volumeLevel, .6); assert.equal(now.repeat, "all"); assert.equal(now.shuffle, true); assert.equal(now.track.id, song(1).id);
  for (const command of [{ action: "unknown" }, { action: "seek", positionMs: -1 }, { action: "repeat", mode: "bad" }, { action: "shuffle", on: 1 }, { action: "volume", level: 2 }, { action: "enqueue" }, { action: "enqueue", listId: "../private", listStore: true }, { action: "takeOver", snapshot: "../private" }]) assert.equal((await h.command(command)).status, 400);
});

test("stable list ids survive renaming and unknown ids do not fall back to a search", async t => {
  const h = await fixture(t); await h.pair();
  await h.call("PUT", "/v1/docs/mixes", { doc: { mixes: [{ id: "morning", title: "Renamed mix", tracks: [song(2)] }] } });
  const played = await h.api("generic", "POST", "/play", { room: "kitchen", what: { type: "mix", id: "morning" } });
  assert.equal(played.status, 200); assert.equal(played.body.what, "Renamed mix");
  assert.equal((await h.api("generic", "POST", "/play", { room: "kitchen", what: { type: "mix", id: "missing" } })).status, 404);
  const track = await h.api("generic", "POST", "/play", { room: "kitchen", what: { type: "song", id: song(3).id } }); assert.equal(track.status, 200);
  assert.equal((await h.api("generic", "GET", "/queue?room=kitchen")).body.queue.tracks.length, 1);
});

test("command retries are deduplicated and transport results distinguish acceptance from execution", async t => {
  const h = await fixture(t); await h.pair(); await h.command({ action: "playList", tracks: [song(1), song(2), song(3)] });
  const calls = await Promise.all([h.command({ action: "next" }, { id: "button-42" }), h.command({ action: "next" }, { id: "button-42" })]);
  assert.equal(calls[0].status, 200); assert.deepEqual(calls[0].body, calls[1].body); assert.equal(calls[0].body.now.track.id, song(2).id);
  assert.equal((await h.command({ action: "previous" }, { id: "button-42" })).status, 409);
  const n = calls[0].body.transportCommands.at(-1);
  assert.equal((await h.api("generic", "GET", "/results")).body.results.find(r => r.n === n).state, "pending");
  await h.api("generic", "POST", "/link/results", { results: [{ n, state: "failed", error: "Speaker offline" }] });
  let receipt = (await h.api("generic", "GET", "/results")).body.results.find(r => r.n === n); assert.equal(receipt.state, "failed"); assert.equal(receipt.error, "Speaker offline");
  await h.api("generic", "POST", "/link/results", { results: [{ n, state: "succeeded" }] });
  assert.equal((await h.api("generic", "GET", "/results")).body.results.find(r => r.n === n).state, "failed");
});

test("status events wake on changes and revoke an already waiting reader", async t => {
  const h = await fixture(t); await h.pair();
  const reader = (await h.call("POST", h.root("generic") + "/clients", { scopes: ["read"] })).body;
  const first = await h.api("generic", "GET", "/events", undefined, { key: reader.key });
  const waiting = h.api("generic", "GET", "/events?wait=3&since=" + first.body.revision, undefined, { key: reader.key });
  await h.command({ action: "playList", tracks: [song(1)] });
  const event = await waiting; assert.equal(event.status, 200); assert.notEqual(event.body.revision, first.body.revision);
  const current = await h.api("generic", "GET", "/events", undefined, { key: reader.key });
  const revoked = h.api("generic", "GET", "/events?wait=3&since=" + current.body.revision, undefined, { key: reader.key });
  await h.call("DELETE", h.root("generic") + "/clients/" + reader.id);
  assert.equal((await revoked).status, 401);
});

test("generic player ids cannot access inherited properties and survive restart", async t => {
  const h = await fixture(t); await h.pair("generic", "constructor");
  assert.equal((await h.command({ action: "playList", tracks: [song(1)] }, { room: "constructor" })).status, 200);
  await h.restart();
  const queue = await h.api("generic", "GET", "/queue?room=constructor"); assert.equal(queue.status, 200); assert.equal(queue.body.queue.tracks[0].id, song(1).id);
});

test("unlink revokes clients and tickets without affecting another adapter", async t => {
  const h = await fixture(t); await h.pair(); await h.pair("mqtt");
  const reader = (await h.call("POST", h.root("generic") + "/clients", { scopes: ["read"] })).body;
  await h.command({ action: "playList", tracks: [song(1)] });
  const output = (await h.api("generic", "GET", "/link/commands?wait=0")).body.commands.find(c => c.type === "play");
  await h.call("DELETE", h.root("generic") + "/link");
  assert.equal((await h.api("generic", "GET", "/now", undefined, { key: reader.key })).status, 401);
  assert.equal((await h.call("GET", new URL(output.url).pathname)).status, 404);
  assert.equal((await h.api("mqtt", "GET", "/now")).status, 200);
});

test("Replay contributions stay separate per adapter and retain HA totals", async () => {
  const user = { docs: {}, listens: { items: [] } };
  const core = { userState: async () => user, async write(u, name, rev, doc) { if ((u.docs[name]?.rev ?? 0) !== rev) return { conflict: true }; u.docs[name] = { rev: rev + 1, doc }; return {}; } };
  const at = Date.now();
  await Promise.all([recordHaReplay(core, OWNER, song(1), 1000, at), recordHaReplay(core, OWNER, song(2), 2000, at, { device: { id: "smart.generic", name: "generic" } })]);
  const devices = user.docs.replay.doc.devices;
  assert.equal(devices.ha.buckets[0].tracks[song(1).id].ms, 1000);
  assert.equal(devices["smart.generic"].buckets[0].tracks[song(2).id].ms, 2000);
  assert.equal(devices.ha.buckets[0].tracks[song(2).id], undefined);
});

test("controller reads cannot keep an absent output adapter connected", async t => {
  const h = await fixture(t); await h.pair();
  const reader = (await h.call("POST", h.root("generic") + "/clients", { scopes: ["read", "control"] })).body;
  const realNow = Date.now, later = realNow() + 100000;
  Date.now = () => later;
  try {
    assert.equal((await h.api("generic", "GET", "/now", undefined, { key: reader.key })).body.rooms[0].connected, false);
    assert.equal((await h.api("generic", "POST", "/commands", { room: "kitchen", command: { action: "playList", tracks: [song(1)] } }, { key: reader.key })).status, 409);
    await h.api("generic", "GET", "/link/commands?wait=0");
    assert.equal((await h.api("generic", "GET", "/now", undefined, { key: reader.key })).body.rooms[0].connected, true);
  } finally { Date.now = realNow; }
});

test("revoking a controller during library resolution cannot start a stale command", async t => {
  const h = await fixture(t); await h.pair();
  const controller = (await h.call("POST", h.root("generic") + "/clients", { scopes: ["control"] })).body;
  // Restart empties the in-memory library so this command really waits for resolution.
  await h.api("generic", "POST", "/play", { room: "kitchen", what: { type: "song", id: song(1).id } });
  await h.restart();
  const blocked = h.holdCatalog();
  try {
    await h.api("generic", "GET", "/link/commands?wait=0");
    const pending = h.api("generic", "POST", "/commands", { room: "kitchen", command: { action: "playList", tracks: [{ ...song(2), id: "local:two", source: "local" }] } }, { key: controller.key });
    await blocked.entered;
    await h.call("DELETE", h.root("generic") + "/clients/" + controller.id);
    blocked.release();
    assert.equal((await pending).status, 401);
    assert.equal((await h.api("generic", "GET", "/now")).body.rooms[0].track.id, song(1).id);
  } finally { blocked.release(); }
});
