// Home Assistant's bridge in the sync service (sync-server/ha.mjs), run against a stand-in for Jellyfin and a
// made-up integration that does what custom_components/songsta will do: link with a code, say its speakers, take
// the words for them and say what they do. The apps' side is plain HTTP here, as src/lib/syncEngine.ts sends it.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { createSyncServer } from "../sync-server/server.mjs";
import { fromHomeNetwork, plain, privateAddress } from "../sync-server/ha.mjs";

const ANNA = "a".repeat(32);
const BEN = "b".repeat(32);
const TOKENS = { anna: { Id: ANNA, Policy: { IsAdministrator: true } }, ben: { Id: BEN, Policy: { IsAdministrator: false } } };
const JELLYFIN_KEY = "k".repeat(32);
const KITCHEN = "media_player.kitchen_echo";
const BEDROOM = "media_player.bedroom_denon";
const ROOM = `ha.${KITCHEN}`;
const SPEAKER_BASE = "http://192.168.1.50:8196";

const song = (n, title, duration, extra = {}) => ({ id: `jf:${String(n).repeat(32)}`, title, artist: "Lumen Harbor", duration, source: "jellyfin", ...extra });
const A = song(1, "Paper Boats", 5, { album: "Night Ferry" });
const B = song(2, "Lanterns", 40, { album: "Night Ferry" });
const C = song(3, "Harbour Lights", 200);
const LOCAL = { id: "local:abc", title: "Only on this PC", artist: "Me", duration: 100, source: "local" };

function listen(server) {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
}
const header = (token) => `MediaBrowser Client="Test", Device="T", DeviceId="t", Version="1", Token="${token}"`;

const item = (id, name, extra = {}) => ({ Id: id, Type: "Audio", Name: name, Artists: ["The Finals"], AlbumArtist: "The Finals", RunTimeTicks: 1_800_000_000, ...extra });
const ALBUM = "d".repeat(32);
const albumItems = [item("e".repeat(32), "Warm Up", { AlbumId: ALBUM, Album: "Arena", IndexNumber: 1, ParentIndexNumber: 1 }), item("c".repeat(32), "Prime Time", { AlbumId: ALBUM, Album: "Arena", IndexNumber: 2, ParentIndexNumber: 1 }), item("f".repeat(32), "Overtime", { AlbumId: ALBUM, Album: "Arena", IndexNumber: 3, ParentIndexNumber: 1 })];

const streamed = [];
const jellyfin = http.createServer((req, res) => {
  const token = /Token="([^"]+)"/.exec(req.headers.authorization ?? "")?.[1];
  const url = new URL(req.url, "http://jellyfin");
  const reply = (status, body) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (url.pathname === "/Users/Me") return TOKENS[token] ? reply(200, TOKENS[token]) : reply(401, {});
  if (url.pathname === "/System/Info") return token === JELLYFIN_KEY ? reply(200, { Id: "server" }) : reply(401, {});
  const audio = /^\/Audio\/([a-z0-9]{32})\/(stream(?:\.mp3)?)$/.exec(url.pathname);
  if (audio) {
    streamed.push({ item: audio[1], path: audio[2], query: url.search, token, range: req.headers.range });
    const body = Buffer.from(audio[2] === "stream" ? `SONG:${audio[1]}` : `MP3:${audio[1]}:${url.searchParams.get("startTimeTicks") ?? 0}`);
    const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? "");
    if (range && audio[2] === "stream") {
      const part = body.subarray(Number(range[1]), Number(range[2]) + 1);
      res.writeHead(206, { "Content-Type": "audio/flac", "Content-Length": part.length, "Content-Range": `bytes ${range[1]}-${range[2]}/${body.length}`, "Accept-Ranges": "bytes" });
      return res.end(part);
    }
    res.writeHead(200, { "Content-Type": audio[2] === "stream" ? "audio/flac" : "audio/mpeg", "Content-Length": body.length, "Accept-Ranges": "bytes" });
    return res.end(body);
  }
  if (/^\/Items\/[a-z0-9]{32}\/Images\/Primary$/.test(url.pathname)) {
    res.writeHead(200, { "Content-Type": "image/jpeg" });
    return res.end("JPEG");
  }
  if (url.pathname === "/Items") {
    if (token !== JELLYFIN_KEY) return reply(401, {});
    if (url.searchParams.get("searchTerm")) {
      const q = url.searchParams.get("searchTerm").toLowerCase();
      return reply(200, { Items: q.includes("prime") ? [albumItems[1], { Id: ALBUM, Type: "MusicAlbum", Name: "Arena", AlbumArtist: "The Finals" }] : [] });
    }
    if (url.searchParams.get("ParentId") === ALBUM) return reply(200, { Items: albumItems });
    // The whole song list, for a computer's own copies.
    if (url.searchParams.get("IncludeItemTypes") === "Audio" && !url.searchParams.get("ArtistIds")) return reply(200, { Items: albumItems });
    return reply(200, { Items: [] });
  }
  reply(404, {});
});

let dataDir;
let service;
let base;
let jellyfinUrl;
/** the integration's key, once linked */
let key = null;
/** the last word the made-up integration did */
let seen = 0;

before(async () => {
  jellyfinUrl = `http://127.0.0.1:${await listen(jellyfin)}`;
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "songsta-ha-"));
  service = createSyncServer({ dataDir, jellyfinUrl, ha: true });
  base = `http://127.0.0.1:${await listen(service)}`;
});
after(() => {
  service.closeAllConnections();
  service.close();
  jellyfin.closeAllConnections();
  jellyfin.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function call(method, url, { token = "anna", body, headers = {}, at = base } = {}) {
  const res = await fetch(`${at}${url}`, {
    method,
    headers: { ...(token ? { Authorization: header(token) } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed, headers: res.headers };
}

/** The made-up integration's requests: its own key, no Jellyfin login. */
const integration = (method, url, body, extra = {}) => call(method, url, { token: null, body, headers: { Authorization: `Bearer ${key}`, ...extra } });

/** What the integration was told since it last looked. */
async function told() {
  const got = await integration("GET", `/v1/ha/link/commands?since=${seen}&wait=0`);
  assert.equal(got.status, 200);
  const commands = got.body.commands;
  if (commands.length) seen = commands[commands.length - 1].n;
  return commands;
}

async function until(check, what, ms = 6000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`waited in vain for ${what}`);
}

/** A word for a room, as an app sends it, and what came of it. */
async function command(roomId, cmd, token = "anna") {
  const sent = await call("POST", `/v1/devices/${roomId}/commands`, { token, body: { command: cmd } });
  assert.equal(sent.status, 200);
  const state = await until(async () => {
    const got = await call("GET", `/v1/devices/${roomId}/commands/${sent.body.id}`, { token });
    return got.status === 200 && got.body.state === "done" ? got.body : null;
  }, `${cmd.action} to be done`);
  return state.result;
}

const roomPresence = async () => (await call("GET", "/v1/devices")).body.devices.find((d) => d.id === ROOM);
const ticketOf = (url) => /\/v1\/ha\/stream\/([A-Za-z0-9_-]+)/.exec(url)[1];

test("addresses: only the home network counts", () => {
  for (const ip of ["192.168.1.50", "10.0.0.4", "172.20.1.1", "127.0.0.1", "::1", "::ffff:192.168.1.2", "fd12:3456::1", "fe80::1"]) assert.equal(privateAddress(ip), true, ip);
  for (const ip of ["8.8.8.8", "172.32.0.1", "100.64.1.1", "2001:db8::1", ""]) assert.equal(privateAddress(ip), false, ip);
  const req = (headers, remoteAddress = "192.168.1.9") => ({ headers, socket: { remoteAddress } });
  assert.equal(fromHomeNetwork(req({})), true);
  assert.equal(fromHomeNetwork(req({ "cf-ray": "abc" })), false);
  assert.equal(fromHomeNetwork(req({ "cdn-loop": "cloudflare" })), false);
  assert.equal(fromHomeNetwork(req({ "x-forwarded-for": "8.8.8.8" }, "172.18.0.5")), false);
  assert.equal(fromHomeNetwork(req({}, "8.8.8.8")), false);
  assert.equal(plain("Küche"), "kuche");
  assert.equal(plain("Den Morgen-Mix!"), "den morgen mix");
});

test("the service says it has Home Assistant, a computer's own service doesn't", async () => {
  const health = await call("GET", "/health", { token: null });
  assert.ok(health.body.features.includes("ha"));
  const plainDir = fs.mkdtempSync(path.join(os.tmpdir(), "songsta-ha-off-"));
  const without = createSyncServer({ dataDir: plainDir, jellyfinUrl });
  const at = `http://127.0.0.1:${await listen(without)}`;
  try {
    assert.ok(!(await call("GET", "/health", { token: null, at })).body.features.includes("ha"));
    assert.equal((await call("GET", "/v1/ha", { at })).status, 404);
  } finally {
    without.closeAllConnections();
    without.close();
    fs.rmSync(plainDir, { recursive: true, force: true });
  }
});

test("linking: an administrator's code, once, from the home network", async () => {
  const status = await call("GET", "/v1/ha");
  assert.equal(status.status, 200);
  assert.equal(status.body.linked, false);
  assert.equal(status.body.admin, true);
  assert.equal((await call("POST", "/v1/ha/pair", { token: "ben", body: {} })).status, 403);
  assert.equal((await call("POST", "/v1/ha/pair", { body: { jellyfinKey: "not a key" } })).status, 400);
  assert.equal((await call("POST", "/v1/ha/pair", { body: { jellyfinKey: "z".repeat(32) } })).status, 400);
  assert.equal((await call("POST", "/v1/ha/pair", { body: {}, headers: { "cf-ray": "abc" } })).status, 403);
  const pair = await call("POST", "/v1/ha/pair", { body: { jellyfinKey: JELLYFIN_KEY } });
  assert.equal(pair.status, 200);
  assert.match(pair.body.code, /^\d{6}$/);
  assert.ok(pair.body.until > Date.now());

  const wrong = pair.body.code === "000000" ? "111111" : "000000";
  const missed = await call("POST", "/v1/ha/link", { token: null, body: { code: wrong } });
  assert.equal(missed.status, 403);
  assert.equal(missed.body.tries, 4);
  assert.equal((await call("POST", "/v1/ha/link", { token: null, body: { code: pair.body.code }, headers: { "cf-connecting-ip": "8.8.8.8" } })).status, 403);
  const linked = await call("POST", "/v1/ha/link", { token: null, body: { code: pair.body.code, name: "Home Assistant" } });
  assert.equal(linked.status, 200);
  assert.match(linked.body.key, /^[a-f0-9]{64}$/);
  key = linked.body.key;
  assert.equal((await call("POST", "/v1/ha/link", { token: null, body: { code: pair.body.code } })).status, 403, "a code links once");

  // What the service keeps: the key's hash, never the key itself.
  const kept = fs.readFileSync(path.join(dataDir, "ha.json"), "utf8");
  assert.ok(!kept.includes(key));
  assert.equal((await integration("GET", "/v1/ha/now", undefined, { "cf-ray": "abc" })).status, 403);
  assert.equal((await call("GET", "/v1/ha/now", { token: null, headers: { Authorization: `Bearer ${"0".repeat(64)}` } })).status, 401);
});

test("speakers: said by the integration, played on only once given to Songsta", async () => {
  const hello = await integration("POST", "/v1/ha/link/hello", {
    version: "0.1.0",
    base: SPEAKER_BASE,
    players: [
      { entity: KITCHEN, name: "Echo", area: "Küche", features: ["play_media", "volume_set"], state: "idle", volume: 0.3 },
      { entity: BEDROOM, name: "Denon", area: "Schlafzimmer", features: ["play_media"], state: "off" },
    ],
  });
  assert.equal(hello.status, 200);
  assert.equal(hello.body.reachable, true);
  assert.deepEqual(
    hello.body.players.map((p) => [p.entity, p.on]),
    [
      [KITCHEN, false],
      [BEDROOM, false],
    ]
  );
  assert.equal(await roomPresence(), undefined, "nothing given yet");
  assert.equal((await call("PUT", `/v1/ha/players/${KITCHEN}`, { token: "ben", body: { on: true } })).status, 403);
  const given = await call("PUT", `/v1/ha/players/${KITCHEN}`, { body: { on: true, startVolume: 0.2, maxVolume: 0.5 } });
  assert.equal(given.status, 200);
  const room = await roomPresence();
  assert.equal(room.doc.kind, "room");
  assert.equal(room.doc.name, "Küche · Echo");
  assert.equal(room.doc.playing, false);
  assert.equal(room.doc.volume, 0.6, "0.3 of a highest 0.5");
  assert.deepEqual(room.doc.abilities, ["lists", "kept", "handover", "branches"]);
  assert.equal(room.doc.room.area, "Küche");
  // Only the bridge says what a room does.
  assert.equal((await call("PUT", `/v1/devices/${ROOM}`, { body: { doc: { name: "fake", kind: "computer" } } })).status, 403);
  const status = await call("GET", "/v1/ha");
  assert.equal(status.body.linked, true);
  assert.equal(status.body.connected, true);
  assert.equal(status.body.jellyfinKey, true);
  assert.equal(status.body.players.length, 2);
  await told();
});

test("a list from an app plays in the room, from the song asked for", async () => {
  const result = await command(ROOM, { action: "playList", start: 1, tracks: [LOCAL, A, B], context: "Night Ferry" });
  assert.equal(result, "done");
  const words = await told();
  assert.deepEqual(
    words.map((w) => w.type),
    ["volume", "play"]
  );
  assert.equal(words[0].level, 0.2, "the start volume");
  const play = words[1];
  assert.equal(play.entity, KITCHEN);
  assert.equal(play.title, "Paper Boats");
  assert.ok(play.url.startsWith(`${SPEAKER_BASE}/v1/ha/stream/`));
  assert.ok(play.cover.startsWith(`${SPEAKER_BASE}/v1/ha/cover/`));
  assert.equal(play.positionMs, 0);

  const room = await roomPresence();
  assert.equal(room.doc.playing, true);
  assert.equal(room.doc.track.id, A.id);
  assert.equal(room.doc.context, "Night Ferry");
  const position = await call("GET", "/v1/docs/position");
  assert.equal(position.body.doc.device.id, ROOM);
  assert.equal(position.body.doc.track.id, A.id);
  const queue = await call("GET", "/v1/docs/queue");
  assert.equal(queue.body.doc.id, position.body.doc.queueId);
  assert.deepEqual(
    queue.body.doc.tracks.map((t) => t.id),
    [A.id, B.id],
    "only what can play from the server"
  );

  // The speaker fetches the song with its ticket: no login, Jellyfin's key on the way, ranges passed through.
  const ticket = ticketOf(play.url);
  const whole = await call("GET", `/v1/ha/stream/${ticket}`, { token: null });
  assert.equal(whole.status, 200);
  assert.equal(whole.body, `SONG:${"1".repeat(32)}`);
  assert.equal(whole.headers.get("content-type"), "audio/flac");
  assert.equal(streamed.at(-1).token, JELLYFIN_KEY);
  const part = await call("GET", `/v1/ha/stream/${ticket}`, { token: null, headers: { Range: "bytes=0-3" } });
  assert.equal(part.status, 206);
  assert.equal(part.body, "SONG");
  assert.equal((await call("GET", `/v1/ha/cover/${ticket}`, { token: null })).body, "JPEG");
  assert.equal((await call("GET", `/v1/ha/stream/${ticket}`, { token: null, headers: { "cf-ray": "x" } })).status, 403);
  assert.equal((await call("GET", `/v1/ha/stream/${"x".repeat(24)}`, { token: null })).status, 404);
});

test("the speaker finishes a song: on to the next, and a play counts once it played long enough", async () => {
  const realNow=Date.now;let time=realNow();Date.now=()=>time;
  try {
  await integration("POST", "/v1/ha/link/states", { players: [{ entity: KITCHEN, state: "playing", volume: 0.2 }] });
  time+=5000;
  await integration("POST", "/v1/ha/link/states", { players: [{ entity: KITCHEN, state: "idle", volume: 0.2 }] });
  const words = await until(async () => {
    const got = await told();
    return got.length ? got : null;
  }, "the next song");
  assert.equal(words.at(-1).type, "play");
  assert.equal(words.at(-1).title, "Lanterns");
  assert.equal((await roomPresence()).doc.track.id, B.id);
  assert.equal((await roomPresence()).doc.volume, 0.4);

  // Actual elapsed playing time, not an instantaneous position jump, earns credit.
  await integration("POST", "/v1/ha/link/states", { players: [{ entity: KITCHEN, state: "playing", position: 0, volume: 0.2 }] });
  time+=35000;
  await integration("POST", "/v1/ha/link/states", { players: [{ entity: KITCHEN, state: "playing", position: 35, volume: 0.2 }] });
  const listens = await until(async () => {
    const got = await call("GET", "/v1/listens");
    return got.body.listens.length ? got.body : null;
  }, "a play counted");
  assert.equal(listens.listens[0].title, "Lanterns");
  assert.equal(listens.listens[0].device, "ha");
  assert.equal(listens.devices.ha.name, "Home Assistant");
  }finally{Date.now=realNow;}
});

test("steered from an app: pause, volume, seek, and the music going elsewhere", async () => {
  // The integration waits for words; the pause reaches it at once.
  const waiting = integration("GET", `/v1/ha/link/commands?since=${seen}&wait=10`);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(await command(ROOM, { action: "pause" }), "done");
  const woke = await waiting;
  assert.deepEqual(
    woke.body.commands.map((c) => c.type),
    ["pause"]
  );
  seen = woke.body.commands.at(-1).n;
  assert.equal((await roomPresence()).doc.playing, false);

  assert.equal(await command(ROOM, { action: "volume", level: 1 }), "done");
  const volume = await told();
  assert.equal(volume.at(-1).level, 0.5, "never above the highest volume");

  assert.equal(await command(ROOM, { action: "play" }), "done");
  const resumed = await told();
  assert.equal(resumed.at(-1).type, "play", "the speaker had stopped meanwhile: the song again from where it was");
  assert.equal(resumed.at(-1).positionMs >= 3000, true);
  assert.ok(resumed.at(-1).url.endsWith(".mp3"));

  assert.equal(await command(ROOM, { action: "seek", positionMs: 20000 }), "done");
  const seek = await told();
  assert.equal(seek.at(-1).type, "play");
  assert.equal(seek.at(-1).positionMs, 20000);
  const fromThere = await call("GET", `/v1/ha/stream/${ticketOf(seek.at(-1).url)}`, { token: null });
  assert.equal(fromThere.body, `MP3:${"2".repeat(32)}:200000000`);

  assert.equal(await command(ROOM, { action: "yield", to: "pc1" }), "done");
  assert.deepEqual(
    (await told()).map((c) => c.type),
    ["stop"]
  );
  const room = await roomPresence();
  assert.equal(room.doc.playing, false);
  assert.equal(room.doc.track, null);

  // Somebody else at home can't play in this person's rooms.
  assert.equal(await command(ROOM, { action: "play" }, "ben"), "declined");
});

test("by name, for automations and voices: a mix, a search, and one stream", async () => {
  await call("PUT", "/v1/docs/mixes", { body: { doc: { at: Date.now(), mixes: [{ id: "moment", title: "Samstag Morgen", tracks: [C, A, B] }] } } });
  await call("PUT", "/v1/docs/playlists", { body: { rev: 0, doc: { playlists: [{ id: "p1", name: "Lange Abende", tracks: [B, C], createdAt: 1 }], folders: [], deletionSync: {} } } });
  // A computer of Anna's plays something itself: the room starting takes the music from it.
  await call("PUT", "/v1/devices/pc1", { body: { doc: { name: "PC", kind: "computer", playing: true, positionMs: 0, durationMs: 100000, track: C } } });

  const lists = await integration("GET", "/v1/ha/lists");
  assert.deepEqual(lists.body.mixes, [{ id: "moment", name: "Samstag Morgen", songs: 3 }]);
  assert.deepEqual(lists.body.playlists, [{ id: "p1", name: "Lange Abende", songs: 2 }]);

  const mix = await integration("POST", "/v1/ha/play", { was: "den Morgen-Mix", raum: "Küche" });
  assert.equal(mix.status, 200);
  assert.equal(mix.body.room, "Küche · Echo");
  assert.equal(mix.body.what, "Samstag Morgen");
  assert.equal(mix.body.kind, "mix");
  const play = (await told()).find((c) => c.type === "play");
  assert.equal(play.title, "Harbour Lights");
  assert.equal((await roomPresence()).doc.room.by, "voice");
  const yielded = await call("GET", "/v1/devices/pc1/commands?keep=1");
  assert.deepEqual(yielded.body.commands, [{ action: "yield", to: ROOM }]);

  const playlist = await integration("POST", "/v1/ha/play", { what: "lange abende", room: "kitchen echo" });
  assert.equal(playlist.body.what, "Lange Abende");

  // Not a list of theirs: the song on the Jellyfin server, then the rest of its album.
  const found = await integration("POST", "/v1/ha/play", { what: "Prime Time", room: "Küche" });
  assert.equal(found.status, 200);
  assert.equal(found.body.kind, "song");
  const queue = await call("GET", "/v1/docs/queue");
  assert.deepEqual(
    queue.body.doc.tracks.map((t) => t.title),
    ["Prime Time", "Overtime", "Warm Up"]
  );
  assert.equal((await integration("POST", "/v1/ha/play", { what: "nothing like it", room: "Küche" })).status, 404);
  assert.equal((await integration("POST", "/v1/ha/play", { what: "Lange Abende", room: "Dachboden" })).status, 404);

  const search = await integration("GET", "/v1/ha/search?q=prime");
  assert.equal(search.body.songs[0].title, "Prime Time");
  assert.equal(search.body.albums[0].name, "Arena");

  const paused = await integration("POST", "/v1/ha/pause", { room: "Küche" });
  assert.equal(paused.status, 200);
  assert.equal(paused.body.now.playing, false);
  const now = await integration("GET", "/v1/ha/now");
  assert.equal(now.body.rooms[0].title, "Prime Time");
  await told();
});

test("handed over from a computer: the room goes on from where it stood", async () => {
  // A computer's own copies of songs the server has play from the server; one it hasn't is left out.
  const copy = (id, title, extra) => ({ id: `local:${id}`, title, artist: "The Finals", duration: 181, album: "Arena", source: "local", ...extra });
  const copies = [copy("w", "Warm Up", { trackNo: 1 }), LOCAL, copy("p", "Prime Time (feat. Somebody)", { trackNo: 2 }), copy("x", "Overtime", { trackNo: 7 })];
  await call("PUT", "/v1/docs/queue", { body: { doc: { id: "q-copies", tracks: copies, from: 0, total: copies.length } } });
  await call("PUT", "/v1/docs/position", { body: { doc: { device: { id: "pc1", name: "PC" }, at: Date.now(), playing: false, positionMs: 30000, track: copies[2], queueId: "q-copies", place: 2 } } });
  assert.equal(await command(ROOM, { action: "takeOver", from: "pc1" }), "done");
  const fromServer = (await told()).find((c) => c.type === "play");
  assert.equal(fromServer.title, "Prime Time");
  assert.equal(fromServer.positionMs, 30000);
  assert.deepEqual(
    (await call("GET", "/v1/docs/queue")).body.doc.tracks.map((t) => t.id),
    [`jf:${"e".repeat(32)}`, `jf:${"c".repeat(32)}`],
    "the server's songs for the copies; another track 7 of the album isn't its track 3"
  );
  // What a list holds that can play here counts the copies too.
  await call("PUT", "/v1/docs/mixes", { body: { doc: { at: Date.now(), mixes: [{ id: "m-copies", title: "Copies", tracks: copies }] } } });
  const lists = await integration("GET", "/v1/ha/lists");
  assert.equal(lists.body.mixes.find((m) => m.name === "Copies").songs, 2);

  const tracks = [A, B, C];
  await call("PUT", "/v1/docs/queue", { body: { doc: { id: "q-pc", tracks, from: 0, total: 3 } } });
  await call("PUT", "/v1/docs/position", { body: { doc: { device: { id: "pc1", name: "PC" }, at: Date.now(), playing: false, positionMs: 61000, track: C, queueId: "q-pc", place: 2, shuffle: false, repeat: "all" } } });
  assert.equal(await command(ROOM, { action: "takeOver", from: "pc1" }), "done");
  const play = (await told()).find((c) => c.type === "play");
  assert.equal(play.title, "Harbour Lights");
  assert.equal(play.positionMs, 61000);
  const room = await roomPresence();
  assert.equal(room.doc.repeat, "all");
  assert.equal(room.doc.playing, true);

  // Nothing of it can play from the server: declined, and the music stays where it was.
  await call("PUT", "/v1/docs/queue", { body: { doc: { id: "q-local", tracks: [LOCAL], from: 0, total: 1 } } });
  await call("PUT", "/v1/docs/position", { body: { doc: { device: { id: "pc1", name: "PC" }, at: Date.now(), playing: true, positionMs: 1000, track: LOCAL, queueId: "q-local", place: 0 } } });
  assert.equal(await command(ROOM, { action: "takeOver", from: "pc1" }), "declined");
});

test("after a restart: still linked, the integration's key still good", async () => {
  service.closeAllConnections();
  await new Promise((resolve) => service.close(resolve));
  service = createSyncServer({ dataDir, jellyfinUrl, ha: true });
  base = `http://127.0.0.1:${await listen(service)}`;
  const status = await call("GET", "/v1/ha");
  assert.equal(status.body.linked, true);
  const hello = await integration("POST", "/v1/ha/link/hello", { base: SPEAKER_BASE, players: [{ entity: KITCHEN, name: "Echo", area: "Küche", state: "idle" }, { entity: BEDROOM, name: "Denon", area: "Schlafzimmer", state: "off" }] });
  assert.equal(hello.status, 200);
  assert.equal(hello.body.players.find((p) => p.entity === KITCHEN).on, true);
  // It was playing when the service stopped: the speaker lost its stream, and the song goes on from where it was.
  seen = 0;
  await told();
  await integration("POST", "/v1/ha/link/states", { players: [{ entity: KITCHEN, state: "idle" }] });
  const again = await until(async () => (await told()).find((c) => c.type === "play"), "the song again");
  assert.equal(again.title, "Harbour Lights");
  assert.ok(again.positionMs >= 61000);
});

test("unlinking: the key stops working and the rooms go", async () => {
  assert.equal((await call("DELETE", "/v1/ha/link", { token: "ben" })).status, 403);
  const gone = await call("DELETE", "/v1/ha/link");
  assert.equal(gone.status, 200);
  assert.equal(await roomPresence(), undefined);
  assert.equal((await integration("GET", "/v1/ha/link/commands?since=0&wait=0")).status, 401);
  assert.equal((await call("GET", "/v1/ha")).body.linked, false);
});
