/**
 * The real sync service with its Home Assistant bridge and a stand-in Jellyfin, for the Python tests of
 * custom_components/songsta (test_songsta.py). Nothing here reaches a real server, speaker or Home Assistant.
 *
 * Prints one JSON line when ready: { url, code }. Then takes lines on stdin:
 *   pair                 → { code }            a new pairing code
 *   release <entity>     → { players }         a speaker given to Songsta
 *   withdraw <entity>    → { players }         and taken back
 *   status               → the link as the apps see it (GET /v1/ha)
 *   unlink               → { ok }              Songsta disconnects Home Assistant
 *   computer             → { ok }              a computer plays QA song 2 of its queue, a minute in (to be taken over)
 *   exit
 */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { createSyncServer } from "../../sync-server/server.mjs";

const OWNER = "a".repeat(32);
const ADMIN_TOKEN = "owner";
const KEY = "qaJellyfinKey00000000000000000000";
const songs = [
  { id: "1".repeat(32), title: "QA song 1", album: "QA Album" },
  { id: "2".repeat(32), title: "QA song 2", album: "QA Album" },
  { id: "3".repeat(32), title: "Evening Tide", album: "Night Ferry" },
];
const items = songs.map((s, i) => ({ Id: s.id, Type: "Audio", Name: s.title, Artists: ["QA Artist"], AlbumArtist: "QA Artist", Album: s.album, IndexNumber: i + 1, RunTimeTicks: 180 * 10_000_000, Genres: [s.album === "Night Ferry" ? "Jazz" : "Rock"] }));
const genres = [{ Id: "g".repeat(32), Name: "Jazz" }, { Id: "h".repeat(32), Name: "Rock" }];
const wire = (s) => ({ id: `jf:${s.id}`, title: s.title, artist: "QA Artist", album: s.album, duration: 180 });

const jellyfin = http.createServer((req, res) => {
  const url = new URL(req.url, "http://fixture");
  const token = /Token="([^"]+)"/.exec(req.headers.authorization ?? "")?.[1];
  const send = (status, body) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (url.pathname === "/Users/Me") return send(token === ADMIN_TOKEN ? 200 : 401, token === ADMIN_TOKEN ? { Id: OWNER, Policy: { IsAdministrator: true } } : {});
  if (url.pathname === "/System/Info") return send(token === KEY ? 200 : 401, { Id: "qa-server" });
  if (url.pathname === "/Items") {
    const term = (url.searchParams.get("searchTerm") ?? "").toLowerCase();
    const ids = url.searchParams.get("Ids");
    const genre = url.searchParams.get("Genres");
    const found = items.filter((i) => (!term || i.Name.toLowerCase().includes(term)) && (!ids || ids.split(",").includes(i.Id)) && (!genre || i.Genres.includes(genre)));
    return send(200, { Items: found, TotalRecordCount: found.length });
  }
  if (url.pathname === "/MusicGenres") {
    const term = (url.searchParams.get("searchTerm") ?? "").toLowerCase();
    const found = genres.filter((g) => g.Name.toLowerCase().includes(term));
    return send(200, { Items: found, TotalRecordCount: found.length });
  }
  if (url.pathname.includes("/Audio/") || url.pathname.includes("/Images/")) {
    if (token !== KEY) return send(401, {});
    res.writeHead(200, { "Content-Type": "audio/flac", "Content-Length": 4 });
    return res.end("fLaC");
  }
  send(404, {});
});

const listen = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${server.address().port}`)));
const jellyfinUrl = await listen(jellyfin);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "songsta-ha-integration-"));
const sync = createSyncServer({ dataDir: dir, jellyfinUrl, ha: true });
const url = await listen(sync);

async function ask(method, route, body) {
  const res = await fetch(url + route, {
    method,
    headers: { Authorization: `MediaBrowser Token="${ADMIN_TOKEN}"`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

// The owner's lists: a playlist, the computer's mixes (the mix of the moment among them) and liked songs.
async function seed(name, body) {
  const put = await ask("PUT", `/v1/docs/${name}`, body);
  if (put.status !== 200) throw new Error(`The ${name} doc wasn't taken: ${put.status} ${JSON.stringify(put.body)}`);
}
await seed("playlists", { rev: 0, doc: { playlists: [{ id: "pl-long", name: "Lange Abende", tracks: [wire(songs[2]), wire(songs[0])], createdAt: 1 }], folders: [], deletionSync: {} } });
await seed("mixes", { rev: 0, doc: { at: Date.now(), mixes: [
  { id: "moment", title: "Samstag Abend", subtitle: "2 songs", tracks: [wire(songs[0]), wire(songs[1])] },
  { id: "genre:pop", title: "Pop Mix", subtitle: "1 song", tracks: [wire(songs[1])] },
] } });
await seed("likes", { rev: 0, doc: { tracks: [wire(songs[1])] } });

const pair = async () => (await ask("POST", "/v1/ha/pair", { jellyfinKey: KEY })).body;
const out = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
out({ url, code: (await pair()).code });

const lines = readline.createInterface({ input: process.stdin });
for await (const line of lines) {
  const [word, arg] = line.trim().split(/\s+/);
  try {
    if (word === "pair") out(await pair());
    else if (word === "release") out((await ask("PUT", `/v1/ha/players/${arg}`, { on: true, startVolume: 0.2, maxVolume: 0.5 })).body);
    else if (word === "withdraw") out((await ask("PUT", `/v1/ha/players/${arg}`, { on: false })).body);
    else if (word === "status") out((await ask("GET", "/v1/ha")).body);
    else if (word === "unlink") out((await ask("DELETE", "/v1/ha/link")).body);
    else if (word === "computer") {
      // As a computer's app says where it stands: its queue, and the song in it it plays.
      await seed("queue", { rev: 0, doc: { id: "q-computer", tracks: songs.map(wire), context: "QA Album" } });
      await seed("position", { rev: 0, doc: { device: { id: "computer-1", name: "Computer" }, at: Date.now(), queueId: "q-computer", place: 1, track: wire(songs[1]), positionMs: 60_000, playing: true } });
      out({ ok: true });
    }
    else if (word === "exit") break;
  } catch (err) {
    out({ error: String(err?.message ?? err) });
  }
}
lines.close();
process.stdin.destroy();
sync.closeAllConnections();
jellyfin.closeAllConnections();
await new Promise((resolve) => sync.close(resolve));
await new Promise((resolve) => jellyfin.close(resolve));
fs.rmSync(dir, { recursive: true, force: true });
