/**
 * A room's queue goes by the apps' own rules (sync-server/queue-rules.mjs, made from src/lib/queueCore.ts): what's
 * asked for by hand comes first, a branch stays one through shuffle, and the documents say so, so the app showing
 * the room and the device the music goes to next have all of it. The user, 2026-12-25: a branch was lost by shuffle.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { ENTITY, haHarness, ROOM } from "./qa-ha-harness.mjs";

const hex = (name) => Buffer.from(name.padEnd(16, ".")).toString("hex");
const song = (name, extra = {}) => ({ id: `jf:${hex(name)}`, title: name, artist: `Artist ${name}`, album: "QA Album", duration: 180, ...extra });
const songs = (...names) => names.map((n) => song(n));
const names = (tracks) => tracks.map((t) => t.title);
const MIX = ["x1", "x2", "x3", "x4", "x5", "x6", "x7", "x8"];

/** A room playing a, with b c d behind it. */
async function playing(t, tracks = songs("a", "b", "c", "d"), more = {}) {
  const h = await haHarness(t);
  await h.pair();
  assert.equal(await h.command({ action: "playList", tracks, start: 0, context: "Album", ...more }), "done");
  await h.report("playing", 1);
  const queue = async () => (await h.doc("queue")).doc;
  const inQueue = async () => names((await queue()).tracks);
  const place = async () => (await h.doc("position")).doc.place;
  return { ...h, queue, inQueue, place };
}

test("asked for by hand: first come, first played; a branch behind them, with its line, and taken back", async (t) => {
  const { command, queue, inQueue } = await playing(t);
  await command({ action: "enqueue", next: true, tracks: songs("q") });
  await command({ action: "enqueue", next: true, tracks: songs("r") });
  assert.deepEqual(await inQueue(), ["a", "q", "r", "b", "c", "d"]);
  await command({ action: "branchOff", name: "Mix", tracks: songs("x1", "c", "x2") });
  assert.deepEqual(await inQueue(), ["a", "q", "r", "x1", "c", "x2", "b", "d"], "c comes with the branch, once");
  const doc = await queue();
  assert.equal(doc.lineEnd, 6);
  assert.deepEqual(doc.branches.map((b) => [b.name, b.trackId, b.started, b.ids.length]), [["Mix", song("x1").id, false, 3]]);
  await command({ action: "cancelBranch", name: "Mix" });
  assert.deepEqual(await inQueue(), ["a", "q", "r", "b", "c", "d"], "c back where it was");
  assert.deepEqual((await queue()).branches, []);
  // From another song of the same list: it starts there instead, and is there only once.
  await command({ action: "branchOff", name: "Mix", tracks: songs("x1", "x2") });
  await command({ action: "branchOff", name: "Mix", tracks: songs("x2") });
  assert.deepEqual(await inQueue(), ["a", "q", "r", "x2", "b", "c", "d"]);
});

test("shuffle while a branch waits: the branch stays next with its first song, the others mixed; its button puts it in order; off, everything", async (t) => {
  const { command, queue, inQueue } = await playing(t);
  await command({ action: "branchOff", name: "Mix", tracks: songs(...MIX) });
  let now;
  // Eight songs come out in the very same order once in 5,040 times.
  for (let i = 0; i < 5; i++) {
    await command({ action: "shuffle", on: true });
    now = await inQueue();
    if (now.slice(1, 9).join() !== MIX.join()) break;
    await command({ action: "shuffle", on: false });
  }
  assert.equal(now[1], "x1");
  assert.deepEqual(now.slice(1, 9).toSorted(), MIX);
  assert.notDeepEqual(now.slice(1, 9), MIX);
  const doc = await queue();
  assert.equal(doc.branches[0].mixed, true);
  assert.deepEqual(names(doc.unshuffled), ["a", ...MIX, "b", "c", "d"], "the list's own order goes along");
  await command({ action: "mixBranch", name: "Mix", on: false });
  assert.deepEqual(await inQueue(), ["a", ...MIX, ...now.slice(9)], "what comes after it stays shuffled");
  assert.equal("mixed" in (await queue()).branches[0], false);
  await command({ action: "mixBranch", name: "Mix", on: true });
  assert.equal((await queue()).branches[0].mixed, true);
  await command({ action: "shuffle", on: false });
  assert.deepEqual(await inQueue(), ["a", ...MIX, "b", "c", "d"]);
});

test("a branch asked for in an app while the room is shuffled plays in the order that app shows", async (t) => {
  const { command, queue, inQueue } = await playing(t);
  await command({ action: "shuffle", on: true });
  const order = [0, 3, 1, 2];
  await command({ action: "branchOff", name: "Mix", tracks: songs("x1", "x4", "x2", "x3"), order });
  assert.deepEqual((await inQueue()).slice(1, 5), ["x1", "x4", "x2", "x3"]);
  assert.deepEqual((await queue()).branches[0].ids, songs("x1", "x2", "x3", "x4").map((s) => s.id));
  // From an app of before: the room mixes it itself.
  await command({ action: "branchOff", name: "Old", tracks: songs(...MIX.map((n) => `o${n}`)) });
  assert.equal((await inQueue())[5], "ox1");
  assert.equal((await queue()).branches[1].mixed, true);
  // Without shuffle it's the list's own order, whatever order it was sent in.
  await command({ action: "shuffle", on: false });
  await command({ action: "cancelBranch", name: "Mix" });
  await command({ action: "branchOff", name: "Mix", tracks: songs("x1", "x4", "x2", "x3"), order, ahead: 1 });
  assert.deepEqual((await inQueue()).slice(1, 5), ["x1", "x2", "x3", "x4"]);
});

test("the music moves here shuffled, with a branch: the room goes on with all of it", async (t) => {
  const h = await haHarness(t);
  await h.pair();
  const file = (name) => ({ ...song(name), id: `local:${name}` });
  // The computer plays a, a branch mixed behind it; one of its songs only it has.
  const tracks = [song("a"), song("x1"), file("only there"), song("x3"), song("x2"), song("c"), song("b")];
  const at = Date.now();
  await h.request("PUT", "/v1/docs/queue", { doc: { id: "pc-q", from: 0, tracks, total: 7, lineEnd: 5, branches: [{ name: "Mix", trackId: song("x1").id, started: false, ids: [song("x1").id, song("x2").id, song("x3").id, "local:only there"], mixed: true }], unshuffled: songs("a", "x1", "x2", "x3", "b", "c") } });
  await h.request("PUT", "/v1/docs/position", { doc: { device: { id: "pc", name: "PC" }, at, playing: true, positionMs: 5000, track: song("a"), queueId: "pc-q", place: 0, shuffle: true, repeat: "off" } });
  assert.equal(await h.command({ action: "takeOver", from: "pc" }), "done");
  const queue = async () => (await h.doc("queue")).doc;
  let doc = await queue();
  assert.deepEqual(names(doc.tracks), ["a", "x1", "x3", "x2", "c", "b"]);
  assert.equal(doc.lineEnd, 4);
  assert.deepEqual(doc.branches[0].ids, songs("x1", "x2", "x3").map((s) => s.id));
  assert.equal(doc.branches[0].mixed, true);
  await h.command({ action: "shuffle", on: false });
  doc = await queue();
  assert.deepEqual(names(doc.tracks), ["a", "x1", "x2", "x3", "b", "c"], "the list's own order, though it came shuffled");
});

test("the service starting anew keeps a room's branch, and the line", async (t) => {
  const { command, inQueue, queue, restart, integration } = await playing(t);
  await command({ action: "branchOff", name: "Mix", tracks: songs("x1", "x2", "x3") });
  await command({ action: "shuffle", on: true });
  await command({ action: "mixBranch", name: "Mix", on: false });
  await restart();
  await integration("POST", "/v1/ha/link/hello", { base: "http://192.168.1.50:8196", players: [{ entity: ENTITY, name: "QA speaker", state: "playing", volume: 0.2 }] });
  await command({ action: "enqueue", next: true, tracks: songs("q") });
  assert.deepEqual((await inQueue()).slice(0, 5), ["a", "x1", "x2", "x3", "q"]);
  assert.deepEqual((await queue()).branches.map((b) => [b.name, !!b.mixed]), [["Mix", false]]);
  await command({ action: "shuffle", on: false });
  assert.deepEqual(await inQueue(), ["a", "x1", "x2", "x3", "q", "b", "c", "d"]);
  // In the middle of the branch, it still begins at its first song afterwards.
  await command({ action: "next" });
  await command({ action: "next" });
  await restart();
  await integration("POST", "/v1/ha/link/hello", { base: "http://192.168.1.50:8196", players: [{ entity: ENTITY, name: "QA speaker", state: "playing", volume: 0.2 }] });
  await command({ action: "enqueue", next: true, tracks: songs("r") });
  const after = (await queue()).branches[0];
  assert.deepEqual([after.name, after.trackId, after.started], ["Mix", song("x1").id, true]);
});

test("a very long list begun far down plays from the song asked for", async (t) => {
  const many = Array.from({ length: 5000 }, (_, i) => song(`n${i}`));
  const { h, words, queue, place } = await (async () => {
    const h = await haHarness(t);
    await h.pair();
    // An app keeps it in the list store and says which song (src/lib/syncEngine.ts playOn).
    assert.equal((await h.request("PUT", "/v1/lists/qa-long", { doc: { tracks: many } })).status, 200);
    return { h, words: h.words, queue: async () => (await h.doc("queue")).doc, place: async () => (await h.doc("position")).doc.place };
  })();
  for (const start of [4500, 4999, 0]) {
    assert.equal(await h.command({ action: "playList", listStore: true, listId: "qa-long", start }), "done", `from ${start}`);
    assert.equal((await words()).commands.findLast((c) => c.type === "play").title, `n${start}`);
    const doc = await queue();
    assert.equal(doc.tracks[(await place()) - doc.from].title, `n${start}`);
    assert.equal(doc.total, 2000);
  }
});

test("back at the first song: round to the last one where the list goes round, else from its start", async (t) => {
  const { command, integration, place } = await playing(t);
  await command({ action: "previous" });
  assert.equal(await place(), 0);
  await command({ action: "repeat", mode: "all" });
  await command({ action: "previous" });
  assert.equal(await place(), 3);
  await command({ action: "next" });
  assert.equal(await place(), 0);
  // The short word, as an automation says it.
  assert.equal((await integration("POST", "/v1/ha/previous", { room: "QA speaker" })).status, 200);
  assert.equal(await place(), 3);
});

test("a branch that's through isn't one any more, nor does it come again when shuffle goes off", async (t) => {
  const { command, inQueue, queue, place } = await playing(t);
  await command({ action: "shuffle", on: true });
  await command({ action: "branchOff", name: "Mix", tracks: songs("x1", "x2") });
  for (let i = 0; i < 3; i++) await command({ action: "next" });
  assert.equal(await place(), 3);
  await command({ action: "shuffle", on: false });
  const now = await inQueue();
  assert.deepEqual((await queue()).branches, []);
  assert.deepEqual(now.slice(4).filter((n) => n.startsWith("x")), []);
});

test("shuffled, a song further down comes up and what it jumped stays to come; in a branch in its own order it goes on from there", async (t) => {
  const { command, inQueue, place } = await playing(t);
  await command({ action: "branchOff", name: "Mix", tracks: songs("x1", "x2", "x3") });
  await command({ action: "shuffle", on: true });
  await command({ action: "mixBranch", name: "Mix", on: false });
  await command({ action: "jump", trackId: song("x3").id, by: 3 });
  assert.equal(await place(), 3, "gone to where it stands");
  assert.deepEqual((await inQueue()).slice(0, 4), ["a", "x1", "x2", "x3"]);
  const rest = (await inQueue()).slice(4);
  await command({ action: "jump", trackId: song(rest[2]).id, by: 3 });
  assert.equal(await place(), 4);
  assert.deepEqual((await inQueue()).slice(4), [rest[2], rest[0], rest[1]]);
});

test("round again with repeat: what was asked for by hand is the list's by then", async (t) => {
  const { command, queue, place } = await playing(t, songs("a", "b"));
  await command({ action: "repeat", mode: "all" });
  await command({ action: "branchOff", name: "Mix", tracks: songs("x1") });
  for (let i = 0; i < 3; i++) await command({ action: "next" });
  assert.equal(await place(), 0);
  const doc = await queue();
  assert.equal(doc.lineEnd, 0);
  assert.deepEqual(doc.branches, []);
});

test("a long list edited in an app that knows only a stretch of it: the rest of the list stays", async (t) => {
  const h = await haHarness(t);
  await h.pair();
  let lists = 0;
  /** A long list goes through the list store, as the apps send one. */
  const kept = async (tracks) => {
    const listId = `qa-list-${(lists += 1)}`;
    assert.equal((await h.request("PUT", `/v1/lists/${listId}`, { doc: { tracks } })).status, 200);
    return { listId, listStore: true };
  };
  const { command, integration } = h;
  const queue = async () => (await h.doc("queue")).doc;
  assert.equal(await command({ action: "playList", ...(await kept(Array.from({ length: 700 }, (_, i) => song(`s${i}`)))), start: 0 }), "done");
  const doc = await queue();
  assert.equal(doc.tracks.length, 500);
  assert.equal(doc.total, 700);
  const length = async () => (await integration("GET", `/v1/ha/now`)).body.rooms[0].queueLength;
  // It takes s1 out, and says up to which song it knew the list.
  await command({ action: "setUpcoming", ...(await kept(doc.tracks.slice(2))), line: 0, keepAfter: { track: doc.tracks.at(-1), ahead: 499 } });
  assert.equal(await length(), 699);
  // An older app says nothing of that: what it was shown, then.
  const shown = await queue();
  await command({ action: "setUpcoming", ...(await kept(shown.tracks.slice(2))), line: 0 });
  assert.equal(await length(), 698);
  assert.deepEqual(names((await queue()).tracks.slice(0, 3)), ["s0", "s3", "s4"]);
});

test("songs moved in an app keep the line it says; everything cleared there is cleared", async (t) => {
  const { command, inQueue, queue } = await playing(t);
  await command({ action: "setUpcoming", tracks: songs("q", "b", "c"), line: 1 });
  assert.equal((await queue()).lineEnd, 2);
  await command({ action: "enqueue", next: true, tracks: songs("r") });
  assert.deepEqual(await inQueue(), ["a", "q", "r", "b", "c"]);
  await command({ action: "setUpcoming", tracks: [], line: 0 });
  assert.deepEqual(await inQueue(), ["a"]);
});

test("words from outside do what their contract says: next is right after this song, else last; a side list has a button there too", async (t) => {
  const { integration, inQueue, command, queue } = await playing(t);
  const outside = async (word) => (await integration("POST", "/v1/ha/commands", { room: ENTITY, command: word })).status;
  await command({ action: "enqueue", next: true, tracks: songs("q") });
  assert.equal(await outside({ action: "enqueue", next: true, tracks: songs("now") }), 200);
  assert.equal(await outside({ action: "enqueue", tracks: songs("last") }), 200);
  assert.deepEqual(await inQueue(), ["a", "now", "q", "b", "c", "d", "last"]);
  assert.equal(await outside({ action: "branchOff", tracks: songs("x1", "x2"), name: "Side" }), 200);
  assert.deepEqual((await inQueue()).slice(0, 4), ["a", "x1", "x2", "now"]);
  assert.equal(await outside({ action: "mixBranch", name: "Side" }), 400, "mixed or not has to be said");
  assert.equal(await outside({ action: "mixBranch", name: "Side", on: true }), 200);
  assert.equal(await outside({ action: "cancelBranch" }), 400);
  assert.equal(await outside({ action: "cancelBranch", name: "Side" }), 200);
  assert.deepEqual(await inQueue(), ["a", "now", "q", "b", "c", "d", "last"]);
  assert.deepEqual((await queue()).branches, []);
});

test("the room says it knows branches; a word with nonsense in it breaks nothing", async (t) => {
  const { command, inQueue, request } = await playing(t);
  const devices = (await request("GET", "/v1/devices")).body;
  const room = JSON.stringify(devices);
  assert.ok(room.includes(ROOM));
  assert.match(room, /"abilities":\["lists","kept","handover","branches"\]/);
  await command({ action: "mixBranch", name: "Nobody", on: true });
  await command({ action: "cancelBranch" });
  await command({ action: "branchOff", name: "Mix", tracks: songs("x1", "x2", "x3"), order: ["b", null], ahead: "far" });
  assert.deepEqual((await inQueue()).slice(1, 4), ["x1", "x2", "x3"]);
  await command({ action: "setUpcoming", tracks: songs("b"), line: "one", keepAfter: { track: null, ahead: 1 } });
  assert.equal((await inQueue())[0], "a");
});
