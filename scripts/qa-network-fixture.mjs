/** Bundled by qa-network-pi.mjs. Only synthetic users/data, inside an isolated container. */
import fs from "node:fs";
import path from "node:path";
import { createServer } from "node:http";
import { createSyncHandler } from "../sync-server/server.mjs";
import { createHomeLink, newHomeLinkState, homeLinkAuthorization } from "../electron/home-link-server.ts";
import { createSyncEngine } from "../src/lib/syncEngine.ts";
import { toPlaylistDoc } from "../src/lib/playlistSync.ts";
import { addReplaySpan, bucketsWithSnapshots, readReplayDoc } from "../src/lib/replayStats.ts";
import { summarizeBuckets } from "../src/lib/replaySummary.ts";

const root = process.env.QA_DATA_DIR || "/qa-data";
fs.mkdirSync(root, { recursive: true });
const A = "a".repeat(32), B = "b".repeat(32);
const sync = createSyncHandler({ dataDir: path.join(root, "service"), authenticate: req => req.headers.authorization === "Bearer qa-a" ? A : ["Bearer qa-b", "Bearer qa-b-other"].includes(req.headers.authorization) ? B : null, home: id => [A, B].includes(id) ? { id: "qa-home", members: [A, B] } : null });
const stateFile = path.join(root, "home-state.json");
let state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, "utf8")) : newHomeLinkState();
const home = createHomeLink({ dataDir: path.join(root, "home"), name: () => "QA Pi", read: () => state, write: next => { state = next; fs.writeFileSync(stateFile, JSON.stringify(state)); }, changed() {} });
let down = false, offset = 0, actor = null;
const physicalNow = Date.now.bind(Date);
Date.now = () => physicalNow() + offset; // Process-only clock for device/command expiry, never the Pi's system clock.
const ownHeaders = { Authorization: "Bearer qa-a", "X-Songsta-Device": "qa-pi" };
const wire = (id) => ({ id: `jf:qa-${id}`, title: `QA ${id}`, artist: "QA Artist", album: "QA Album", duration: 200 });

function makeActor(prefix = "", authorization = ownHeaders.Authorization) {
  const song = wire(prefix ? "home-pi" : "pi"), stamp = Date.now();
  const data = { doc: toPlaylistDoc({ playlists: [{ id: prefix ? "home-pi-list" : "pi-list", name: "QA Pi playlist", createdAt: stamp, tracks: [song] }], folders: [] }), own: [{ ...song, at: stamp - 2000, ms: 200_000 }], sent: 0, received: [], upTo: 0, generation: null, reading: null, buckets: [], replay: { devices: {} }, commands: [], devices: [], statuses: [], snapshotAt: stamp, events: 0, requests: 0 };
  addReplaySpan(data.buckets, { ...song, thumb: "" }, 80_123, 1, stamp);
  Object.assign(data, { playback: null, acceptPlayback: true, failPlayback: false });
  const engine = createSyncEngine({ deviceId: "qa-pi", linked: () => true,
    async request(method, url, body, timeout = 8000) {
      data.requests++;
      const res = await fetch(`http://127.0.0.1:8196${prefix}${url}`, { method, headers: { Authorization: authorization, "X-Songsta-Device": "qa-pi", ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
      return { status: res.status, body: await res.json() };
    },
    readPlaylists: () => data.doc, applyPlaylists: value => { data.doc = value; data.events++; },
    readPlayback: () => data.playback ? { note: data.playback.note, queue: () => data.playback.queue } : null, wantsPlayback: () => false,
    adoptPlayback(note, queue) {
      if (data.failPlayback) throw Error("Synthetic target cannot start playback");
      if (!data.acceptPlayback) return false;
      data.playback = { note: { ...note, device: { id: "qa-pi", name: "QA Pi" }, at: Math.max(Date.now(), note.at + 1), playing: false }, queue: queue ?? { id: note.queueId, tracks: [note.track] } }; return true;
    },
    readPresence: () => ({ name: "QA Raspberry Pi", kind: "computer", playing: !!data.playback?.note.playing, positionMs: data.playback?.note.positionMs ?? 0, durationMs: (data.playback?.note.track.duration ?? 0) * 1000, track: data.playback?.note.track ?? null, queueId: data.playback?.note.queueId }),
    applyDevices: value => { data.devices = value; }, onCommand: command => { data.commands.push(command); if (data.playback && ["takeOver", "pause"].includes(command.action)) { data.playback.note.playing = command.action === "takeOver"; data.playback.note.at = Math.max(Date.now(), data.playback.note.at + 1); engine.playbackChanged(); engine.presenceChanged(); } }, onStatus: value => data.statuses.push(value),
    listens: { device: () => ({ name: "QA Pi", kind: "computer" }), pending: async max => data.own.slice(data.sent, data.sent + max), sent: last => { data.sent = data.own.findIndex(p => p.id === last.id && p.at === last.at) + 1; }, readUpTo: () => data.upTo,
      take: (rows, _devices, upTo, reset) => { if (reset) data.received = []; const merged = new Map([...data.received, ...rows].map(row => [`${row.device}|${row.id}|${row.at}`, row])); data.received = [...merged.values()]; data.upTo = upTo; },
      generation: () => ({ read: data.generation, afresh: data.reading }), readAfresh: generation => { data.upTo = 0; data.sent = 0; data.received = []; data.reading = generation; }, readThrough: generation => { data.generation = generation; data.reading = null; },
      replay: async () => ({ at: data.snapshotAt, name: "QA Pi", buckets: data.buckets }), takeReplay: doc => { data.replay = doc; },
    },
  });
  return { data, engine };
}
function actorView() {
  if (!actor) return null;
  const d = actor.data, remote = readReplayDoc({ devices: Object.fromEntries(Object.entries(d.replay.devices).filter(([id]) => id !== "qa-pi")) });
  return { ...d, totalMs: summarizeBuckets(bucketsWithSnapshots(d.buckets, d.received, remote), "all").totalMs, status: actor.engine.status() };
}

async function control(body) {
  if (body.op === "info") return { platform: process.platform, arch: process.arch, node: process.version, isolated: true, memory: process.memoryUsage(), resources: process.getActiveResourcesInfo() };
  if (body.op === "down") { down = !!body.value; if (!down) actor?.engine.retryNow(); return { down }; }
  if (body.op === "clock") { offset = Math.max(0, Math.min(7_200_000, Number(body.ms) || 0)); return { offset }; }
  if (body.op === "pairing") return home.openPairing();
  if (body.op === "revoke") { state = { ...state, devices: state.devices.filter(d => d.id !== body.id) }; fs.writeFileSync(stateFile, JSON.stringify(state)); return { revoked: true }; }
  if (body.op === "actor-stop") { actor?.engine.stop(); return actorView(); }
  if (body.op === "actor-resume") { actor?.engine.start(); return { resumed: true }; }
  if (body.op === "actor-command") return { sent: await actor?.engine.sendCommand(body.target ?? "qa-pc", body.command) };
  if (body.op === "actor-accept") { actor.data.acceptPlayback = body.value !== false; actor.data.failPlayback = !!body.fail; if (body.pause && actor.data.playback) actor.data.playback.note.playing = false; return { configured: true }; }
  if (body.op === "actor-play") {
    const song = wire("pi-stream"), queue = { id: "qa-pi-stream", tracks: [song, wire("pi-next")] };
    actor.data.playback = { note: { device: { id: "qa-pi", name: "QA Pi" }, at: Date.now(), track: song, queueId: queue.id, positionMs: 63_000, playing: true }, queue };
    await actor.engine.flushPlayback(); return { prepared: true };
  }
  if (body.op === "actor-handover") { const sent = await actor.engine.handOver("qa-pc"); if (sent && actor.data.playback) { actor.data.playback.note.playing = false; actor.engine.presenceChanged(); } return { sent }; }
  if (body.op === "actor-state") return actorView();
  if (body.op === "actor-tick") {
    const d = actor.data, stamp = Date.now(), ms = Number(body.ms);
    if (!Number.isSafeInteger(ms) || ms < 0 || ms > 60_000) throw Error("Invalid synthetic elapsed time");
    const song = wire("pi-soak");
    addReplaySpan(d.buckets, { ...song, thumb: "" }, ms, body.play ? 1 : 0, stamp);
    if (body.play) d.own.push({ ...song, at: stamp, ms: 200_000 });
    d.snapshotAt = Math.max(stamp, d.snapshotAt + 1);
    actor.engine.listensChanged(); actor.engine.presenceChanged();
    return { ticked: ms };
  }
  if (body.op === "actor-start") {
    actor?.engine.stop(); let auth = ownHeaders.Authorization;
    if (body.home) {
      const pairing = home.openPairing();
      const res = await fetch("http://127.0.0.1:8196/home/v1/pair", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: pairing.code, device: { id: "qa-pi", name: "QA Pi", kind: "phone" } }) });
      const paired = await res.json(); if (!res.ok) throw Error(`Pi pairing failed: ${res.status}`); auth = homeLinkAuthorization(paired.token);
    }
    actor = makeActor(body.home ? "/home" : "", auth); actor.engine.start(); return { started: true };
  }
  if (body.op === "actor-change") {
    if (!actor) throw Error("No actor"); const d = actor.data;
    const song = wire("pi-offline"), stamp = Date.now();
    d.doc = toPlaylistDoc({ ...d.doc, playlists: [...d.doc.playlists, { id: "pi-offline-list", name: "QA offline Pi", createdAt: stamp, tracks: [song] }] });
    d.own.push({ ...song, at: stamp - 1000, ms: 200_000 }); addReplaySpan(d.buckets, { ...song, thumb: "" }, 1234, 0, stamp); d.snapshotAt = Math.max(stamp, d.snapshotAt + 1);
    actor.engine.playlistsChanged(); actor.engine.listensChanged(); return { changed: true };
  }
  throw Error("Unknown QA operation");
}
const server = createServer(async (req, res) => {
  try {
    if (req.url === "/__qa" && req.method === "POST") {
      let raw = ""; for await (const part of req) { raw += part; if (raw.length > 10_000) throw Error("QA body too large"); }
      const result = await control(JSON.parse(raw)); res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(result)); return;
    }
    if (down) { res.writeHead(503, { "Content-Type": "application/json" }); res.end('{"error":"isolated QA outage"}'); return; }
    if (req.url?.startsWith("/home/")) { req.url = req.url.slice(5); home.server.emit("request", req, res); return; }
    sync(req, res);
  } catch (error) { res.writeHead(500, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: error.message })); }
});
server.listen(8196, "0.0.0.0", () => console.log(JSON.stringify({ ready: true, platform: process.platform, arch: process.arch })));
process.on("SIGTERM", () => { actor?.engine.stop(); server.closeAllConnections(); server.close(() => process.exit(0)); });
