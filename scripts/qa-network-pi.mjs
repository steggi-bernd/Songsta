/** Real Windows ↔ Pi integration, isolated data/container, existing image only. No production writes. */
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { build } from "esbuild";

const target = process.argv[process.argv.indexOf("--target") + 1];
if (!process.argv.includes("--target") || !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*@[a-zA-Z0-9][a-zA-Z0-9.-]*$/.test(target)) throw Error("Use --target user@known-pi-host");
const soakMinutes = process.argv.includes("--soak-minutes") ? Number(process.argv[process.argv.indexOf("--soak-minutes") + 1]) : 0;
assert.ok(Number.isFinite(soakMinutes) && soakMinutes >= 0 && soakMinutes <= 120, "Soak duration must be between 0 and 120 minutes");
const run = `${Date.now()}-${randomBytes(4).toString("hex")}`, name = `songsta-qa-${run}`, remote = `/tmp/${name}`;
assert.match(remote, /^\/tmp\/songsta-qa-\d+-[a-f0-9]{8}$/);
const dir = path.resolve(".test-build/qa-network-pi", run); fs.mkdirSync(dir, { recursive: true });
const sshArgs = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=5", "-o", "StrictHostKeyChecking=yes"];
const ssh = (command, input) => execFileSync("ssh", [...sshArgs, target, command], { input, encoding: "utf8", windowsHide: true, timeout: 30_000 });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const checks = [], engines = []; let tunnel, base, containerStarted = false, remoteCreated = false;
const report = { target, run, checks, isolated: true, authentication: "synthetic fixtures; no production login used", productionWrites: false, cleanup: {} };
const sourceFiles = ["scripts/qa-network-pi.mjs", "scripts/qa-network-fixture.mjs", "sync-server/server.mjs", "electron/home-link-server.ts", "src/lib/syncEngine.ts", "src/lib/playlistSync.ts", "src/lib/replayStats.ts", "src/lib/replaySummary.ts"];
const hash = file => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
report.startedAt = new Date().toISOString(); report.sourceHashes = Object.fromEntries(sourceFiles.map(file => [file, hash(file)]));
const check = async (label, fn) => { const at = Date.now(); try { await fn(); checks.push({ label, pass: true, ms: Date.now() - at }); console.log(`PASS ${label}`); } catch (e) { checks.push({ label, pass: false, error: e.message }); throw e; } };
async function waitFor(fn, label, timeout = 12_000) { const until = Date.now() + timeout; while (Date.now() < until) { if (await fn()) return; await delay(80); } throw Error(`Timed out: ${label}`); }
async function request(method, url, body, { auth = "Bearer qa-a", device = "qa-pc", prefix = "", timeout = 8000 } = {}) {
  const res = await fetch(`${base}${prefix}${url}`, { method, headers: { ...(auth ? { Authorization: auth } : {}), "X-Songsta-Device": device, ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
  return { status: res.status, body: await res.json() };
}
const control = body => request("POST", "/__qa", body).then(r => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; });
const prodHealth = async () => { const res = await fetch(`http://${target.split("@").pop()}:8196/health`, { signal: AbortSignal.timeout(5000) }); assert.equal(res.status, 200); return res.json(); };
async function connectTunnel(remotePort) {
  if (tunnel && tunnel.exitCode === null) { const closed = new Promise(resolve => tunnel.once("exit", resolve)); tunnel.kill(); await closed; }
  const free = net.createServer(); await new Promise(resolve => free.listen(0, "127.0.0.1", resolve)); const port = free.address().port; await new Promise(resolve => free.close(resolve));
  tunnel = spawn("ssh", [...sshArgs, "-o", "ExitOnForwardFailure=yes", "-N", "-T", "-L", `127.0.0.1:${port}:127.0.0.1:${remotePort}`, target], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
  let tunnelError = ""; tunnel.stderr.on("data", part => { tunnelError += part; }); tunnel.on("error", error => { tunnelError += error.message; }); base = `http://127.0.0.1:${port}`;
  await waitFor(async () => { try { return (await request("GET", "/health")).status === 200; } catch { if (tunnel.exitCode !== null) throw Error(tunnelError || "SSH tunnel stopped"); return false; } }, "Pi fixture ready");
}

try {
  report.productionHealthBefore = await prodHealth();
  // The imported sync service's CLI entry guard must stay false when bundled into this host.
  await build({ entryPoints: ["scripts/qa-network-fixture.mjs"], bundle: true, platform: "node", format: "esm", define: { "import.meta.url": '"qa:isolated-fixture"' }, outfile: path.join(dir, "fixture.mjs"), logLevel: "silent" });
  const built = await build({ stdin: { contents: 'export {createSyncEngine,DEVICE_ONLINE_MS} from "./src/lib/syncEngine";export {toPlaylistDoc} from "./src/lib/playlistSync";export {addReplaySpan,bucketsWithSnapshots,readReplayDoc} from "./src/lib/replayStats";export {summarizeBuckets} from "./src/lib/replaySummary";', resolveDir: process.cwd(), loader: "ts" }, bundle: true, platform: "node", format: "esm", write: false, logLevel: "silent" });
  const { createSyncEngine, DEVICE_ONLINE_MS, toPlaylistDoc, addReplaySpan, bucketsWithSnapshots, readReplayDoc, summarizeBuckets } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString("base64")}`);
  ssh(`mkdir -m 755 ${remote}\nmkdir -m 777 ${remote}/data\ncat > ${remote}/fixture.mjs`, fs.readFileSync(path.join(dir, "fixture.mjs"))); remoteCreated = true;
  const image = ssh("docker image inspect ghcr.io/steggi-bernd/songsta-sync:latest --format '{{.Id}}'").trim(); assert.match(image, /^sha256:[a-f0-9]{64}$/);
  ssh(`docker run --detach --pull never --name ${name} --label songsta.qa=${run} --read-only --tmpfs /tmp:rw,size=32m --memory 192m --cpus 0.5 --pids-limit 64 --cap-drop ALL --security-opt no-new-privileges -v ${remote}:/qa:ro -v ${remote}/data:/qa-data:rw -p 127.0.0.1::8196 --entrypoint node ${image} /qa/fixture.mjs`); containerStarted = true;
  const mapping = ssh(`docker port ${name} 8196/tcp`).trim(); assert.match(mapping, /^127\.0\.0\.1:\d+$/); const remotePort = Number(mapping.split(":")[1]);
  await connectTunnel(remotePort);
  await check("Linux/ARM64 fixture runs on the Raspberry Pi", async () => { report.pi = await control({ op: "info" }); assert.equal(report.pi.platform, "linux"); assert.equal(report.pi.arch, "arm64"); });
  await check("current service supports measured Replay and DNA", async () => { const health = (await request("GET", "/health")).body; assert.ok(health.docs.includes("replay")); assert.ok(health.docs.includes("dna")); });
  await check("unauthenticated and unknown logins cannot read documents", async () => { for (const auth of ["", "Bearer unknown"]) assert.equal((await request("GET", "/v1/docs/playlists", undefined, { auth })).status, 401); });

  function pcActor(options = {}) {
    const song = { id: options.home ? "jf:qa-home-pc" : "jf:qa-pc", title: "QA PC", artist: "QA Artist", album: "QA Album", duration: 200 }, stamp = Date.now();
    const data = { doc: toPlaylistDoc({ playlists: [{ id: "pc-list", name: "QA PC playlist", createdAt: stamp, tracks: [song] }], folders: [] }), own: [{ ...song, at: stamp - 1000, ms: 200_000 }], sent: 0, received: [], upTo: 0, generation: null, reading: null, buckets: [], replay: { devices: {} }, commands: [], devices: [], snapshotAt: stamp, statuses: [] };
    addReplaySpan(data.buckets, { ...song, thumb: "" }, 120_456, 1, stamp);
    Object.assign(data, { playback: null, acceptPlayback: true, dropCommandReply: false });
    const engine = createSyncEngine({ deviceId: "qa-pc", linked: () => true, request: async (method, url, body, timeout) => { const reply = await request(method, url, body, { ...options, timeout }); if (data.dropCommandReply && method === "POST" && body?.command?.action === "takeOver") { data.dropCommandReply = false; throw Error("Synthetic loss after the command was stored"); } return reply; },
      readPlaylists: () => data.doc, applyPlaylists: doc => { data.doc = doc; }, readPlayback: () => data.playback ? { note: data.playback.note, queue: () => data.playback.queue } : null, wantsPlayback: () => false,
      adoptPlayback(note, queue) { if (!data.acceptPlayback) return false; data.playback = { note: { ...note, device: { id: "qa-pc", name: "QA Windows" }, at: Math.max(Date.now(), note.at + 1), playing: false }, queue: queue ?? { id: note.queueId, tracks: [note.track] } }; return true; },
      readPresence: () => ({ name: "QA Windows", kind: "computer", playing: !!data.playback?.note.playing, positionMs: data.playback?.note.positionMs ?? 0, durationMs: (data.playback?.note.track.duration ?? 0) * 1000, track: data.playback?.note.track ?? null, queueId: data.playback?.note.queueId }),
      applyDevices: devices => { data.devices = devices; }, onCommand: command => { data.commands.push(command); if (data.playback && ["takeOver", "pause"].includes(command.action)) { data.playback.note.playing = command.action === "takeOver"; data.playback.note.at = Math.max(Date.now(), data.playback.note.at + 1); engine.playbackChanged(); engine.presenceChanged(); } }, onStatus: status => data.statuses.push(status),
      listens: { device: () => ({ name: "QA Windows", kind: "computer" }), pending: async max => data.own.slice(data.sent, data.sent + max), sent: last => { data.sent = data.own.findIndex(p => p.id === last.id && p.at === last.at) + 1; }, readUpTo: () => data.upTo,
        take: (rows, _devices, upTo, reset) => { if (reset) data.received = []; data.received = [...new Map([...data.received, ...rows].map(r => [`${r.device}|${r.id}|${r.at}`, r])).values()]; data.upTo = upTo; }, generation: () => ({ read: data.generation, afresh: data.reading }), readAfresh: gen => { data.received = []; data.upTo = data.sent = 0; data.reading = gen; }, readThrough: gen => { data.generation = gen; data.reading = null; }, replay: async () => ({ at: data.snapshotAt, name: "QA Windows", buckets: data.buckets }), takeReplay: doc => { data.replay = doc; },
      },
    }); engines.push(engine);
    const total = () => summarizeBuckets(bucketsWithSnapshots(data.buckets, data.received, readReplayDoc({ devices: Object.fromEntries(Object.entries(data.replay.devices).filter(([id]) => id !== "qa-pc")) })), "all").totalMs;
    return { data, engine, total };
  }
  const pc = pcActor(); await control({ op: "actor-start" }); pc.engine.start();
  await check("Windows and Pi independently merge both playlists", async () => { await waitFor(async () => pc.data.doc.playlists.length === 2 && (await control({ op: "actor-state" })).doc.playlists.length === 2, "two-device playlists"); });
  await check("both physical hosts see each other's device presence", async () => { await waitFor(async () => pc.data.devices.some(d => d.id === "qa-pi") && (await control({ op: "actor-state" })).devices.some(d => d.id === "qa-pc"), "two-device presence"); });
  await check("both hosts show identical measured Replay instead of song-length estimates", async () => { await waitFor(async () => pc.total() === 200_579 && (await control({ op: "actor-state" })).totalMs === 200_579, "measured Replay parity"); });
  await check("repeated history sync does not duplicate plays", async () => { await pc.engine.listensNow(); await pc.engine.listensNow(); assert.equal((await request("GET", "/v1/listens?since=0&limit=100")).body.count, 2); });
  await check("Windows command reaches the Pi once", async () => { assert.equal(await pc.engine.sendCommand("qa-pi", { action: "pause" }), true); await waitFor(async () => (await control({ op: "actor-state" })).commands.filter(c => c.action === "pause").length === 1, "Pi command"); });
  await check("Pi command reaches Windows once", async () => { assert.equal((await control({ op: "actor-command", command: { action: "next" } })).sent, true); await waitFor(() => pc.data.commands.filter(c => c.action === "next").length === 1, "Windows command"); });
  let playbackTurn = 0;
  const preparePc = () => { const track = { id: `jf:qa-transfer-${++playbackTurn}`, title: "QA transfer", artist: "QA", duration: 200 }, queue = { id: `qa-transfer-${playbackTurn}`, tracks: [track, { ...track, id: "jf:qa-next" }] }; pc.data.playback = { note: { device: { id: "qa-pc", name: "QA Windows" }, at: Date.now(), playing: true, positionMs: 42_000, track, queueId: queue.id }, queue }; };
  const transferPc = async () => { const sent = await pc.engine.handOver("qa-pi"); if (sent) { pc.data.playback.note.playing = false; pc.engine.presenceChanged(); } return sent; };
  await check("handover Windows to Pi carries the exact track, position and queue", async () => { preparePc(); assert.equal(await transferPc(), true); const target = await control({ op: "actor-state" }); assert.equal(target.playback.note.track.id, pc.data.playback.note.track.id); assert.equal(target.playback.note.positionMs, 42_000); assert.equal(target.playback.queue.tracks.length, 2); assert.equal(target.playback.note.playing, true); assert.equal(pc.data.playback.note.playing, false); });
  await check("a command response lost after storage does not execute the handover twice", async () => { const before = (await control({ op: "actor-state" })).commands.filter(c => c.action === "takeOver").length; preparePc(); pc.data.dropCommandReply = true; assert.equal(await transferPc(), true); assert.equal((await control({ op: "actor-state" })).commands.filter(c => c.action === "takeOver").length, before + 1); });
  await check("explicit target failure leaves the Windows source playing", async () => { await control({ op: "actor-accept", fail: true, pause: true }); preparePc(); assert.equal(await transferPc(), false); assert.equal(pc.data.playback.note.playing, true); assert.equal((await control({ op: "actor-state" })).playback.note.playing, false); });
  await check("a declined handover also leaves the Windows source playing", async () => { await control({ op: "actor-accept", value: false }); preparePc(); assert.equal(await transferPc(), false); assert.equal(pc.data.playback.note.playing, true); await control({ op: "actor-accept", value: true }); });
  await check("handover Pi to Windows carries its queue and listening position", async () => { await control({ op: "actor-play" }); assert.equal((await control({ op: "actor-handover" })).sent, true); assert.equal(pc.data.playback.note.track.id, "jf:qa-pi-stream"); assert.equal(pc.data.playback.note.positionMs, 63_000); assert.equal(pc.data.playback.queue.tracks.length, 2); assert.equal(pc.data.playback.note.playing, true); assert.equal((await control({ op: "actor-state" })).playback.note.playing, false); });
  await check("a declining Windows target leaves the Pi source playing", async () => { pc.data.acceptPlayback = false; await control({ op: "actor-play" }); assert.equal((await control({ op: "actor-handover" })).sent, false); assert.equal((await control({ op: "actor-state" })).playback.note.playing, true); pc.data.acceptPlayback = true; });
  await check("unreachable service is detected without clearing local playlists", async () => { await control({ op: "down", value: true }); pc.engine.lookNow(0); await waitFor(() => pc.engine.status() === "unreachable", "outage status"); assert.equal(pc.data.doc.playlists.length, 2); });
  await check("both hosts retain edits and measured listening time made while offline", async () => {
    const song = { id: "jf:qa-pc-offline", title: "QA PC offline", artist: "QA Artist", duration: 200 }, stamp = Date.now();
    pc.data.doc = toPlaylistDoc({ ...pc.data.doc, playlists: [...pc.data.doc.playlists, { id: "pc-offline-list", name: "QA PC offline", createdAt: stamp, tracks: [song] }] });
    pc.data.own.push({ ...song, at: stamp - 500, ms: 200_000 }); addReplaySpan(pc.data.buckets, { ...song, thumb: "" }, 2345, 0, stamp); pc.data.snapshotAt = Math.max(stamp, pc.data.snapshotAt + 1); pc.engine.playlistsChanged(); pc.engine.listensChanged();
    await control({ op: "actor-change" }); await delay(100); assert.equal(pc.data.doc.playlists.length, 3);
    await control({ op: "down", value: false }); pc.engine.retryNow();
    await waitFor(async () => pc.data.doc.playlists.length === 4 && (await control({ op: "actor-state" })).doc.playlists.length === 4, "offline edits merged");
    await waitFor(async () => pc.total() === 204_158 && (await control({ op: "actor-state" })).totalMs === 204_158, "offline measured time merged");
    assert.equal((await request("GET", "/v1/listens?since=0&limit=100")).body.count, 4);
  });
  await check("a disconnected device ages to offline without losing shared documents", async () => { await control({ op: "actor-stop" }); await control({ op: "clock", ms: 180_000 }); await pc.engine.devicesNow(); assert.ok(pc.data.devices.some(d => d.id === "qa-pi" && d.ageMs >= DEVICE_ONLINE_MS)); assert.equal(pc.data.doc.playlists.length, 4); });
  await check("commands for a missing device expire without execution", async () => { assert.equal(await pc.engine.sendCommand("qa-missing", { action: "next" }), true); await control({ op: "clock", ms: 360_000 }); const inbox = await request("GET", "/v1/devices/qa-missing/commands?keep=1"); assert.equal(inbox.status, 200); assert.equal(inbox.body.commands.length, 0); });
  await control({ op: "clock", ms: 0 }); await control({ op: "actor-resume" }); pc.engine.retryNow();
  await check("a returning Pi is shown online again", async () => { await waitFor(async () => { await pc.engine.devicesNow(); return pc.data.devices.some(d => d.id === "qa-pi" && d.ageMs < DEVICE_ONLINE_MS); }, "Pi returns"); });

  if (soakMinutes) await check("sustained two-host sync preserves exact totals through repeated outages and reconnects", async () => {
    const began = Date.now(), until = began + soakMinutes * 60_000, samples = [];
    let turns = 0, expected = 204_158, journalCount = 4, outages = 0, reconnects = 0;
    while (Date.now() < until) {
      turns++;
      const outage = turns % 11 === 0, reconnect = turns % 9 === 0, play = turns % 10 === 0;
      if (outage) { await control({ op: "down", value: true }); outages++; }
      if (reconnect) { pc.engine.stop(); reconnects++; }
      const stamp = Date.now(), song = { id: "jf:qa-pc-soak", title: "QA PC soak", artist: "QA Artist", duration: 200 };
      addReplaySpan(pc.data.buckets, { ...song, thumb: "" }, 127, play ? 1 : 0, stamp);
      if (play) pc.data.own.push({ ...song, at: stamp, ms: 200_000 });
      pc.data.snapshotAt = Math.max(stamp, pc.data.snapshotAt + 1);
      pc.engine.listensChanged(); pc.engine.presenceChanged();
      await control({ op: "actor-tick", ms: 233, play }); expected += 360;
      if (play) journalCount += 2;
      if (outage) { await delay(350); await control({ op: "down", value: false }); pc.engine.retryNow(); }
      if (reconnect) pc.engine.start();
      await pc.engine.listensNow();
      await waitFor(async () => pc.total() === expected && (await control({ op: "actor-state" })).totalMs === expected, "soak measured parity");
      const journal = await request("GET", "/v1/listens?since=0&limit=1000"); assert.equal(journal.body.count, journalCount);
      assert.equal(pc.data.doc.playlists.length, 4); assert.equal((await control({ op: "actor-state" })).doc.playlists.length, 4);
      if (turns === 1 || turns % 6 === 0) {
        const info = await control({ op: "info" });
        const sample = { elapsedMs: Date.now() - began, turns, expectedMs: expected, journalCount, pc: process.memoryUsage(), pi: info.memory, piResources: info.resources };
        samples.push(sample); console.log(JSON.stringify({ soak: true, seconds: Math.round(sample.elapsedMs / 1000), turns, totalMs: expected, pcRssMiB: Math.round(sample.pc.rss / 1048576), piRssMiB: Math.round(sample.pi.rss / 1048576) }));
        assert.ok(info.memory.rss < 170 * 1048576, "Pi memory remains within the isolated container's budget");
        assert.ok(sample.pc.rss < 384 * 1048576, "Windows sync host memory stays bounded");
      }
      await delay(Math.min(8000, Math.max(0, until - Date.now())));
    }
    report.soak = { requestedMinutes: soakMinutes, elapsedMs: Date.now() - began, turns, outages, reconnects, expectedMs: expected, journalCount, samples };
    assert.ok(report.soak.elapsedMs >= soakMinutes * 60_000);
    if (soakMinutes >= 5) { assert.ok(outages > 0 && reconnects > 0); const warm = samples[Math.min(2, samples.length - 1)], last = samples.at(-1); assert.ok(last.pi.rss - warm.pi.rss < 64 * 1048576, "Pi memory does not grow by 64 MiB after warmup"); assert.ok(last.pc.rss - warm.pc.rss < 96 * 1048576, "Windows memory does not grow by 96 MiB after warmup"); }
  });

  const other = { auth: "Bearer qa-b", device: "qa-guest" }, owner = "a".repeat(32);
  await check("another profile has its own empty documents", async () => { assert.equal((await request("GET", "/v1/docs/playlists", undefined, other)).body.doc, null); });
  await check("profile read-lock blocks another person", async () => { assert.equal((await request("PUT", "/v1/protect", { password: "fixture-password", readLock: true })).status, 200); assert.equal((await request("GET", `/v1/home/profiles/${owner}/docs/playlists`, undefined, other)).status, 403); });
  let grant;
  await check("correct profile password grants this login access", async () => { assert.equal((await request("POST", `/v1/home/profiles/${owner}/unlock`, { password: "fixture-password", name: "QA Guest" }, other)).status, 200); assert.equal((await request("GET", `/v1/home/profiles/${owner}/docs/playlists`, undefined, other)).status, 200); grant = (await request("GET", "/v1/protect")).body.grants[0].id; });
  await check("another login cannot borrow an authorized device ID", async () => { assert.equal((await request("GET", `/v1/home/profiles/${owner}/docs/playlists`, undefined, { ...other, auth: "Bearer qa-b-other" })).status, 403); });
  await check("even an unlocked guest cannot read private Replay", async () => { assert.equal((await request("GET", `/v1/home/profiles/${owner}/docs/replay`, undefined, other)).status, 404); });
  await check("revoked profile access is immediately denied", async () => { assert.equal((await request("DELETE", `/v1/protect/grants/${grant}`)).status, 200); assert.equal((await request("GET", `/v1/home/profiles/${owner}/docs/playlists`, undefined, other)).status, 403); });
  pc.engine.stop(); await control({ op: "actor-stop" });
  await check("reconnecting republishes a queue removed from the test service", async () => { await request("PUT", "/v1/docs/queue", { doc: null }); pc.engine.start(); await waitFor(() => pc.engine.status() === "connected", "source reconnects"); await pc.engine.flushPlayback(); assert.equal((await request("GET", "/v1/docs/queue")).body.doc.id, pc.data.playback.queue.id); pc.engine.stop(); });
  await check("disabled sync keeps subsequent local playlist edits off the service", async () => {
    const before = (await request("GET", "/v1/docs/playlists")).body;
    pc.data.doc = toPlaylistDoc({ ...pc.data.doc, playlists: [...pc.data.doc.playlists, { id: "private-pc", name: "QA private", createdAt: Date.now(), tracks: [] }] });
    pc.engine.playlistsChanged(); pc.engine.listensChanged(); assert.equal(await pc.engine.sendCommand("qa-pi", { action: "pause" }), false);
    await delay(900); assert.deepEqual((await request("GET", "/v1/docs/playlists")).body, before); assert.ok(pc.data.doc.playlists.some(p => p.id === "private-pc"));
  });
  const durable = (await request("GET", "/v1/docs/replay")).body.doc;
  const durableListenCount = (await request("GET", "/v1/listens?since=0&limit=1000")).body.count;
  await check("real container restart preserves Replay, history and profile protection", async () => { ssh(`docker restart --time 2 ${name}`); const mapping = ssh(`docker port ${name} 8196/tcp`).trim(); assert.match(mapping, /^127\.0\.0\.1:\d+$/); await connectTunnel(Number(mapping.split(":")[1])); assert.deepEqual((await request("GET", "/v1/docs/replay")).body.doc, durable); assert.equal((await request("GET", "/v1/listens?since=0&limit=100")).body.count, durableListenCount); assert.equal((await request("GET", "/v1/protect")).body.readLock, true); assert.equal((await request("GET", `/v1/home/profiles/${owner}/docs/playlists`, undefined, other)).status, 403); });

  await check("direct pairing works without Jellyfin or a dedicated sync service", async () => {
    const pairing = await control({ op: "pairing" }); const wrong = pairing.code === "000000" ? "111111" : "000000";
    assert.equal((await request("POST", "/v1/pair", { code: wrong, device: { id: "qa-pc", name: "QA PC", kind: "phone" } }, { prefix: "/home", auth: "" })).status, 403);
    const paired = await request("POST", "/v1/pair", { code: pairing.code, device: { id: "qa-pc", name: "QA PC", kind: "phone" } }, { prefix: "/home", auth: "" }); assert.equal(paired.status, 200);
    const local = pcActor({ prefix: "/home", home: true, auth: `Songsta Token="${paired.body.token}"` });
    await control({ op: "actor-start", home: true }); local.engine.start();
    await waitFor(async () => local.data.doc.playlists.some(p => p.id === "home-pi-list") && (await control({ op: "actor-state" })).doc.playlists.some(p => p.id === "pc-list"), "paired devices sync");
    await waitFor(async () => local.total() === 200_579 && (await control({ op: "actor-state" })).totalMs === 200_579, "home Replay parity");
    assert.ok(!(await request("GET", "/v1/docs/playlists")).body.doc.playlists.some(p => p.id === "home-pi-list"), "independent data spaces");
    await control({ op: "revoke", id: "qa-pc" }); assert.equal((await request("GET", "/v1/docs/playlists", undefined, { prefix: "/home", auth: `Songsta Token="${paired.body.token}"` })).status, 401); assert.equal(local.data.doc.playlists.length, 2); local.engine.stop();
  });
  report.productionHealthAfter = await prodHealth();
  await check("production service capabilities remain unchanged", async () => assert.deepEqual(report.productionHealthAfter, report.productionHealthBefore));
  report.pass = true;
} catch (error) { report.pass = false; report.error = { name: error.name, message: error.message }; console.error(error.message); process.exitCode = 1; }
finally {
  engines.forEach(engine => engine.stop());
  if (tunnel) { tunnel.kill(); report.cleanup.tunnelStopped = true; }
  if (containerStarted) {
    try { fs.writeFileSync(path.join(dir, "container.log"), ssh(`docker logs --tail 200 ${name}`)); const label = ssh(`docker inspect ${name} --format '{{index .Config.Labels "songsta.qa"}}'`).trim(); assert.equal(label, run); ssh(`docker rm --force ${name}`); report.cleanup.containerRemoved = true; } catch (error) { report.cleanup.error = error.message; report.pass = false; process.exitCode = 1; }
  }
  if (remoteCreated && (!containerStarted || report.cleanup.containerRemoved)) {
    try { ssh("python3 -", `import pathlib, shutil\np=pathlib.Path(${JSON.stringify(remote)})\nassert p.parent == pathlib.Path('/tmp') and p.name == ${JSON.stringify(name)} and not p.is_symlink()\nassert p.resolve() == p\nshutil.rmtree(p)\n`); report.cleanup.remoteDataRemoved = true; } catch (error) { report.cleanup.error = error.message; report.pass = false; process.exitCode = 1; }
  }
  report.finishedAt = new Date().toISOString(); report.changedFiles = sourceFiles.filter(file => hash(file) !== report.sourceHashes[file]);
  if (report.changedFiles.length) { report.pass = false; process.exitCode = 1; }
  fs.writeFileSync(path.join(dir, "report.json"), JSON.stringify(report, null, 2));
  fs.writeFileSync(".test-build/qa-network-pi-latest.json", JSON.stringify({ dir, pass: report.pass, checks: checks.length, report: path.join(dir, "report.json") }, null, 2));
  console.log(JSON.stringify({ pass: report.pass, checks: checks.length, report: path.join(dir, "report.json"), cleanup: report.cleanup }));
}
