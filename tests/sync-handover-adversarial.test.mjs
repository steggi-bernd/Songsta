import assert from "node:assert/strict";
import test from "node:test";
import { vmBundle, deferred, settle, clock } from "./qa-analysis-harness.mjs";

const song = { id: "jf:handover", title: "Handover", artist: "QA", duration: 200 };
const local = { note: { device: { id: "pc", name: "PC" }, at: 1_800_000_000_000, track: song, queueId: "same-queue", positionMs: 42_000, playing: true }, queue: () => ({ id: "same-queue", tracks: [song] }) };
async function harness(options = {}) {
  const timers = clock(), never = deferred(), requests = [], adopted = [], devices = [];
  let now = 1_800_000_001_000, endpoint = "A", polls = new Set();
  const api = await vmBundle('export {createSyncEngine} from "./src/lib/syncEngine";export {toPlaylistDoc} from "./src/lib/playlistSync";', {}, { Date: class extends Date { static now() { return now; } }, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout });
  const features = options.features ?? ["commands-kept", "command-results", "lists"];
  const targetAbilities = options.abilities ?? ["lists", "kept", "handover"];
  const engine = api.createSyncEngine({ deviceId: "pc", linked: () => true,
    readPlaylists: () => api.toPlaylistDoc({ playlists: [], folders: [] }), applyPlaylists() {},
    readPlayback: () => local, wantsPlayback: () => !!options.follow, adoptPlayback: (note, queue) => adopted.push({ note, queue }), applyDevices: value => devices.push(value),
    async request(method, path, body) {
      requests.push({ endpoint, method, path, body });
      const custom = options.request?.(endpoint, method, path, body); if (custom !== undefined) return custom;
      if (path.startsWith("/v1/changes")) {
        if (polls.has(endpoint)) return never.promise; polls.add(endpoint);
        return { status: 200, body: { seq: 1, revs: { devices: 1, position: 0 } } };
      }
      if (path === "/v1/devices") return { status: 200, body: { rev: 1, now, devices: options.noTargetOnB && endpoint === "B" ? [] : [{ id: "pi", updatedAt: now, doc: { name: "Pi", kind: "computer", playing: false, positionMs: 0, durationMs: 0, track: null, abilities: targetAbilities } }] } };
      if (path === "/health") return { status: 200, body: { service: "songsta-sync", features } };
      if (method === "GET" && /\/commands\//.test(path)) {
        if (options.answer === "network") throw Error("Receipt lost");
        return { status: 200, body: options.answer === "timeout" ? { state: "waiting" } : { state: "done", result: options.answer ?? "done" } };
      }
      return { status: 200, body: { rev: 1, doc: null } };
    },
  });
  engine.start(); await settle();
  return { engine, requests, adopted, devices, async advance(ms) { now += ms; await timers.advance(ms); await settle(); }, async switchToB() { endpoint = "B"; engine.retryNow(); await settle(); }, async complete(promise) { let finished = false, value, error; promise.then(v => { value = v; finished = true; }, e => { error = e; finished = true; }); for (let n = 0; n < 60 && !finished; n++) { await settle(); if (!finished) { now += 250; await timers.advance(250); } } assert.equal(finished, true, "operation settles within its protocol deadline"); if (error) throw error; return value; } };
}

for (const answer of ["done", "declined", "unknown", "failed", "missing", "unsent", "unexpected", ""]) {
  test(`handover receipt '${answer}': only a positive terminal result confirms the transfer`, async t => {
    const h = await harness({ answer }); t.after(() => h.engine.stop());
    assert.equal(await h.complete(h.engine.handOver("pi")), answer === "done");
  });
}
for (const mode of ["no service receipts", "older target"]) {
  test(`handover compatibility: ${mode} retains send-only behaviour`, async t => {
    const h = await harness(mode === "older target" ? { abilities: [], answer: "failed" } : { features: [], answer: "failed" }); t.after(() => h.engine.stop());
    assert.equal(await h.complete(h.engine.handOver("pi")), true);
    assert.ok(!h.requests.some(r => r.method === "GET" && /\/commands\//.test(r.path)));
  });
}
for (const answer of ["network", "timeout"]) {
  test(`handover receipt ${answer}: an indeterminate delivery preserves the existing compatibility contract`, async t => {
    const h = await harness({ answer }); t.after(() => h.engine.stop());
    assert.equal(await h.complete(h.engine.handOver("pi")), true, "true here means sent, not confirmed audio playback");
  });
}
for (const failedPath of ["queue", "position"]) {
  test(`handover refuses to leave a command when publishing ${failedPath} fails`, async t => {
    const h = await harness({ request: (_endpoint, method, path) => method === "PUT" && path === `/v1/docs/${failedPath}` ? { status: 503, body: {} } : undefined }); t.after(() => h.engine.stop());
    assert.equal(await h.complete(h.engine.handOver("pi")), false);
    assert.ok(!h.requests.some(r => r.method === "POST" && r.body?.command?.action === "takeOver"));
  });
}
test("switching services republishes an unchanged queue and position on the new service", async t => {
  const h = await harness(); t.after(() => h.engine.stop());
  await h.engine.flushPlayback(); await h.switchToB(); await h.engine.flushPlayback();
  assert.ok(h.requests.some(r => r.endpoint === "B" && r.method === "PUT" && r.path === "/v1/docs/queue"));
  assert.ok(h.requests.some(r => r.endpoint === "B" && r.method === "PUT" && r.path === "/v1/docs/position"));
});
test("a handover after switching services publishes its queue before the command", async t => {
  const h = await harness({ features: [], abilities: [] }); t.after(() => h.engine.stop());
  await h.engine.flushPlayback(); await h.switchToB(); assert.equal(await h.complete(h.engine.handOver("pi")), true);
  const writes = h.requests.filter(r => r.endpoint === "B"), queue = writes.findIndex(r => r.method === "PUT" && r.path === "/v1/docs/queue"), command = writes.findIndex(r => r.method === "POST" && r.body?.command?.action === "takeOver");
  assert.ok(queue >= 0 && command > queue, "cached queue ID from the old service cannot suppress the new queue");
});
test("the first routine playback update on a new service is not held back by the old service's timer", async t => {
  const h = await harness(); t.after(() => h.engine.stop());
  await h.engine.flushPlayback(); await h.switchToB(); h.engine.playbackChanged(true); await h.advance(1);
  assert.ok(h.requests.some(r => r.endpoint === "B" && r.method === "PUT" && r.path === "/v1/docs/position"));
});
test("polling rest on the same connection retains a successfully sent playback note", async t => {
  const h = await harness(); t.after(() => h.engine.stop());
  await h.engine.flushPlayback(); const count = h.requests.filter(r => r.method === "PUT").length;
  h.engine.rest(); h.engine.start(); await settle(); await h.engine.flushPlayback();
  assert.equal(h.requests.filter(r => r.method === "PUT").length, count);
});
test("an absent device on the new service does not inherit the previous device's capabilities", async t => {
  const h = await harness({ noTargetOnB: true }); t.after(() => h.engine.stop());
  await h.switchToB(); assert.equal(await h.complete(h.engine.sendList("pi", [song], "QA", { action: "enqueue" })), true);
  assert.ok(h.requests.some(r => r.endpoint === "B" && r.method === "PUT" && r.path === "/v1/docs/queue"), "unknown target still gets the compatible queue fallback");
});
test("a mismatched queue on a new service cannot reuse the previous service's waiting marker", async t => {
  const remoteNote = { ...local.note, device: { id: "pi", name: "Pi" }, queueId: "unavailable" };
  const h = await harness({ follow: true, request: (endpoint, method, path) => {
    if (method === "GET" && path === "/v1/docs/position") return { status: 200, body: { rev: endpoint === "A" ? 1 : 2, doc: remoteNote } };
    if (method === "GET" && path === "/v1/docs/queue") return { status: 200, body: { rev: 1, doc: { id: "different", tracks: [song] } } };
  } }); t.after(() => h.engine.stop());
  assert.equal(h.adopted.length, 0); await h.switchToB();
  assert.equal(h.adopted.length, 0, "first mismatch on a new service waits for its own queue update");
});
