/**
 * What the rooms cost while nothing much happens: the service runs day and night on a small computer with an SD card, and
 * each change it tells of has every app at home ask again. And what a word waits for: no disk.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import test from "node:test";
import { home, until, track, ENTITY as KITCHEN, BED, OWNER } from "./qa-ha-harness.mjs";

const songs = [1, 2, 3].map((n) => track(n, { duration: 200 }));
const seq = async (h) => (await h.request("GET", "/v1/changes?since=-1&wait=0")).body.seq;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** Files written from now on, by name; `hold(name)` keeps the next ones of that name waiting until they're let go. */
function disk(t) {
  const { open, rename } = fsp;
  const written = {};
  const held = new Map();
  fsp.open = async (file, ...rest) => {
    await held.get(path.basename(String(file)))?.promise;
    return open(file, ...rest);
  };
  fsp.rename = async (from, to) => {
    await rename(from, to);
    const name = path.basename(String(to));
    written[name] = (written[name] ?? 0) + 1;
  };
  syncBuiltinESMExports();
  t.after(() => {
    Object.assign(fsp, { open, rename });
    syncBuiltinESMExports();
  });
  return {
    written,
    clear: () => { for (const name of Object.keys(written)) delete written[name]; },
    hold(name) {
      let release;
      held.set(`${name}.tmp`, { promise: new Promise((done) => { release = done; }) });
      return () => { held.delete(`${name}.tmp`); release(); };
    },
  };
}

test("a speaker that doesn't say how loud it is wakes nobody each time it says that it plays", async (t) => {
  const { h, room, report, took } = await home(t, { clock: true });
  await room(KITCHEN, { action: "playList", tracks: songs });
  await took();
  await report(KITCHEN, "playing", 0);
  const before = await seq(h);
  for (let sec = 1; sec <= 20; sec++) {
    h.advance(1000);
    await report(KITCHEN, "playing", sec);
  }
  assert.equal(await seq(h), before);
  await report(KITCHEN, "playing", 20, { volume: 0.3 });
  assert.ok((await seq(h)) > before, "turned, it's said");
});

test("where a song is by now isn't written down each time a device says it; what's new is, and everything when the service stops", async (t) => {
  const files = disk(t);
  const { h, room, report, took } = await home(t, { clock: true });
  const presence = (positionMs, more = {}) => h.request("PUT", "/v1/devices/qa-phone", { doc: { name: "Phone", kind: "phone", playing: true, positionMs, track: songs[0], ...more } });
  const kept = () => JSON.parse(fs.readFileSync(path.join(h.dir, "users", OWNER, "devices.json"), "utf8")).devices["qa-phone"].doc;
  await presence(0);
  files.clear();
  for (let n = 1; n <= 10; n++) {
    h.advance(40_000);
    await presence(n * 40_000);
  }
  assert.equal(files.written["devices.json"], undefined);
  assert.equal((await h.request("GET", "/v1/devices")).body.devices.find((d) => d.id === "qa-phone").doc.positionMs, 400_000, "the others hear of it all the same");
  h.advance(5 * 60_000);
  await presence(700_000);
  assert.equal(files.written["devices.json"], 1, "now and then it is");
  await presence(701_000, { playing: false });
  assert.equal(files.written["devices.json"], 2);
  assert.equal(kept().playing, false);
  await presence(720_000, { playing: false });
  assert.equal(kept().positionMs, 701_000);
  await h.restart(undefined, { told: true });
  assert.equal(kept().positionMs, 720_000);
  // A room's word changes something, and is written.
  files.clear();
  await room(KITCHEN, { action: "playList", tracks: songs });
  await took();
  await report(KITCHEN, "playing", 0);
  assert.ok(files.written["devices.json"] >= 1);
});

test("one word is told to Home Assistant in one or two answers, not in a row of them", async (t) => {
  const { h, room } = await home(t);
  let answers = 0;
  let on = true;
  let { revision } = (await h.integration("GET", "/v1/ha/events")).body;
  const reader = (async () => {
    while (on) {
      const said = (await h.integration("GET", `/v1/ha/events?wait=1&since=${revision}`)).body;
      if (said.revision !== revision) answers++;
      revision = said.revision;
    }
  })();
  await wait(100);
  await room(KITCHEN, { action: "playList", tracks: songs });
  await wait(200);
  assert.ok(answers >= 1 && answers <= 2, `${answers} answers`);
  on = false;
  await reader;
  assert.equal((await h.integration("GET", "/v1/ha/events")).body.rooms.find((r) => r.entity === KITCHEN).title, "QA song 1");
});

test("a step louder right after another builds on it", async (t) => {
  const { h, room } = await home(t);
  let on = true;
  let { revision, rooms } = (await h.integration("GET", "/v1/ha/events")).body;
  const reader = (async () => {
    while (on) ({ revision, rooms } = (await h.integration("GET", `/v1/ha/events?wait=1&since=${revision}`)).body);
  })();
  await room(KITCHEN, { action: "playList", tracks: songs });
  // A script in Home Assistant with "volume up" three times: each takes the level it knows.
  const level = () => rooms.find((r) => r.entity === KITCHEN).volumeLevel;
  const first = level();
  for (let n = 0; n < 3; n++) {
    await wait(5);
    await h.integration("POST", "/v1/ha/commands", { room: KITCHEN, command: { action: "volume", level: Math.round((level() + 0.1) * 100) / 100 } });
  }
  await wait(5);
  assert.equal(Math.round((level() - first) * 100), 30);
  on = false;
  await reader;
});

test("a word that comes after a pause finds the line open", async (t) => {
  const { h } = await home(t);
  // Home Assistant goes on using a quiet connection for 15 s, and doesn't send a word again that went out as it closed.
  const res = await h.fetch("/health");
  await res.arrayBuffer();
  assert.ok(Number(/timeout=(\d+)/.exec(res.headers.get("keep-alive"))[1]) > 15, res.headers.get("keep-alive"));
});

test("what came of a word is forgotten after a while", async (t) => {
  const { h, room, took } = await home(t, { clock: true });
  await room(KITCHEN, { action: "playList", tracks: songs });
  for (let n = 0; n < 20; n++) await room(KITCHEN, { action: "volume", level: n / 20 });
  await took();
  const results = async () => (await h.integration("GET", "/v1/ha/events")).body.results.length;
  assert.ok((await results()) >= 20);
  h.advance(11 * 60_000);
  assert.equal(await results(), 0);
});

test("the names one can ask for don't have the whole server read again and again", async (t) => {
  const { h } = await home(t, { clock: true });
  const copy = track(1, { id: "local:copy" });
  await h.request("PUT", "/v1/docs/playlists", { rev: 0, doc: { playlists: [{ id: "p1", name: "Mine", tracks: [copy, songs[1]] }], removed: {} } });
  const read = () => h.calls.filter((c) => c.path === "/Items").length;
  const lists = async () => (await h.integration("GET", "/v1/ha/lists")).body.playlists;
  assert.deepEqual((await lists()).map((l) => [l.name, l.songs]), [["Mine", 2]], "a computer's copy of a song the server has counts");
  const before = read();
  // Home Assistant asks every ten minutes.
  for (let n = 0; n < 60; n++) {
    h.advance(10 * 60_000);
    await h.integration("POST", "/v1/ha/link/states", { players: [] });
    assert.equal((await lists())[0].songs, 2);
  }
  await wait(50);
  assert.ok(read() - before <= 1, `read ${read() - before} times in ten hours`);
});

test("a word goes out before anything is written", async (t) => {
  const files = disk(t);
  const { h, room, report, took, words, doc } = await home(t, { clock: true });
  await room(KITCHEN, { action: "playList", tracks: songs });
  await room(BED, { action: "join" });
  await took();
  for (const entity of [KITCHEN, BED]) await report(entity, "playing", 0);
  await words();
  h.advance(45_000);
  // A slow disk: the listening of the song before would hold the next one up.
  const release = ["replay.json", "ha.json", "devices.json", "position.json"].map(files.hold);
  const answer = room(KITCHEN, { action: "next" });
  assert.deepEqual((await until(async () => { const said = await words(); return said.length && said; }, "the next song")).sort(), ["bedroom play 2 0", "kitchen play 2 0"]);
  for (const go of release) go();
  assert.equal(await answer, "done", "and once it's answered, all is written");
  const heard = Object.values((await doc("replay")).devices.ha.buckets[0].tracks);
  assert.deepEqual(heard.map((r) => [r.title, r.ms]), [["QA song 1", 45_000]]);
});

test("a volume turned step by step while music plays doesn't write the replay each time", async (t) => {
  const { h, room, report, took } = await home(t, { clock: true });
  await room(KITCHEN, { action: "playList", tracks: songs });
  await took();
  await report(KITCHEN, "playing", 0);
  const rev = async () => (await h.doc("replay")).rev ?? 0;
  const before = await rev();
  for (let n = 0; n < 10; n++) {
    h.advance(500);
    await room(KITCHEN, { action: "volume", level: n / 10 });
  }
  await room(KITCHEN, { action: "repeat", mode: "all" });
  assert.equal(await rev(), before);
  await room(KITCHEN, { action: "pause" });
  assert.equal(await rev(), before + 1);
  assert.equal(Object.values((await h.doc("replay")).doc.devices.ha.buckets[0].tracks)[0].ms, 5000, "all of it");
});

test("a room busy with a slow server doesn't keep the rooms out of the apps' lists", async (t) => {
  const real = globalThis.setInterval;
  const rounds = [];
  globalThis.setInterval = (run, ms, ...args) => {
    if (ms === 40_000) rounds.push(run);
    return real(run, ms, ...args);
  };
  t.after(() => { globalThis.setInterval = real; });
  const { h, gate, room, report, took } = await home(t, { clock: true, catalogHeld: true });
  await room(KITCHEN, { action: "playList", tracks: songs });
  await took();
  await report(KITCHEN, "playing", 0);
  const list = room(KITCHEN, { action: "playList", tracks: [track(2, { id: "local:copy" })] });
  await wait(60);
  h.advance(40_000);
  const heardOf = async () => (await h.request("GET", "/v1/devices")).body.devices.find((d) => d.id.endsWith("qa_bedroom")).updatedAt;
  const before = await heardOf();
  // The clock's round: each app takes a room not heard of for a while for gone.
  for (const round of rounds) round();
  await until(async () => (await heardOf()) > before, "the bedroom heard of");
  gate.release();
  assert.equal(await list, "done");
});
