/** How loud music begins on a speaker of Home Assistant's, and how loud the speaker is afterwards. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { ENTITY, haHarness, home, track, BED } from "./qa-ha-harness.mjs";

const list = [track(1, { duration: 200 }), track(2, { duration: 200 })];
const PLAYER = `/v1/ha/players/${ENTITY}`;

async function speaker(t, settings, volume) {
  const h = await haHarness(t);
  await h.pair();
  assert.equal((await h.request("PUT", PLAYER, settings)).status, 200);
  await h.report("idle", undefined, { volume });
  let since = (await h.words()).commands.at(-1)?.n ?? 0;
  const words = async () => {
    const said = (await h.words(since)).commands;
    if (said.length) since = said.at(-1).n;
    return said.map((c) => (c.type === "volume" ? ["volume", c.level] : [c.type]));
  };
  const play = () => h.command({ action: "playList", tracks: list });
  return { h, words, play };
}

test("music begins as loud as the speaker is set, and leaves it so", async (t) => {
  const { h, words, play } = await speaker(t, { startVolume: null, maxVolume: 0.7 }, 0.6);
  const shown = (await h.request("GET", "/v1/ha/players")).body.players?.[0];
  if (shown) assert.deepEqual([shown.ownVolume, shown.startVolume], [true, 0.6]);
  await play();
  assert.deepEqual(await words(), [["play"]]);
  await h.report("playing", 0, { volume: 0.6 });
  await h.command({ action: "yield" });
  assert.deepEqual(await words(), [["stop"]]);
});

test("a chosen start volume goes back after the music, once it's silent", async (t) => {
  const { h, words, play } = await speaker(t, { startVolume: 0.25, maxVolume: 0.7 }, 0.6);
  await play();
  assert.deepEqual(await words(), [["volume", 0.25], ["play"]]);
  // It rounds, as some speakers do.
  await h.report("playing", 0, { volume: 0.26 });
  await h.restart();
  await h.report("playing", 1, { volume: 0.26 });
  await h.command({ action: "yield" });
  assert.deepEqual(await words(), [["stop"], ["volume", 0.6]]);
});

test("what somebody turned meanwhile stays", async (t) => {
  const { h, words, play } = await speaker(t, { startVolume: 0.25, maxVolume: 0.7 }, 0.6);
  await play();
  await h.report("playing", 0, { volume: 0.25 });
  await h.report("playing", 5, { volume: 0.4 });
  await words();
  await h.command({ action: "yield" });
  assert.deepEqual(await words(), [["stop"]]);
});

test("a speaker louder than its highest volume is turned down for the music only", async (t) => {
  const { h, words, play } = await speaker(t, { startVolume: null, maxVolume: 0.7 }, 0.9);
  await words();
  await play();
  assert.deepEqual(await words(), [["volume", 0.7], ["play"]]);
  await h.report("playing", 0, { volume: 0.7 });
  await h.command({ action: "yield" });
  assert.deepEqual(await words(), [["stop"], ["volume", 0.9]]);
});

test("the start volume every speaker used to have, saved without having been chosen, is none", async (t) => {
  const { h, words, play } = await speaker(t, { startVolume: 0.3, maxVolume: 0.7 }, 0.6);
  await h.restart(() => {
    const found = fs.readdirSync(h.dir, { recursive: true }).map(String).find((f) => path.basename(f) === "ha.json");
    const file = path.join(h.dir, found);
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    saved.players[ENTITY].startVolume = 0.25;
    delete saved.players[ENTITY].startChosen;
    fs.writeFileSync(file, JSON.stringify(saved));
  });
  await h.report("idle", undefined, { volume: 0.6 });
  await words();
  await play();
  assert.deepEqual(await words(), [["play"]]);
});

test("the highest volume holds however the music begins again: its list was over, or it had moved elsewhere", async (t) => {
  const { h, room, report } = await home(t, { clock: true });
  await h.request("PUT", PLAYER, { startVolume: null });
  const louds = async (since) => (await h.words(since)).commands.filter((c) => c.entity === ENTITY && ["volume", "play"].includes(c.type)).map((c) => (c.type === "volume" ? c.level : "play"));
  const last = async () => (await h.words()).commands.at(-1)?.n ?? 0;
  await room(ENTITY, { action: "playList", tracks: [list[0]] });
  await report(ENTITY, "playing", 0, { volume: 0.2 });
  h.advance(199_000);
  await report(ENTITY, "idle", undefined, { volume: 0.2 });
  // The list is over, and somebody turns the speaker up for something else.
  await report(ENTITY, "idle", undefined, { volume: 0.9 });
  let since = await last();
  await room(ENTITY, { action: "play" });
  assert.deepEqual(await louds(since), [0.5, "play"]);
  await report(ENTITY, "playing", 0, { volume: 0.5 });
  // Its music goes to the bedroom, and comes back later.
  await room(BED, { action: "playList", tracks: list });
  await report(ENTITY, "idle", undefined, { volume: 0.5 });
  await report(ENTITY, "idle", undefined, { volume: 0.9 });
  since = await last();
  await room(ENTITY, { action: "play" });
  assert.deepEqual(await louds(since), [0.5, "play"]);
});

test("a volume turned in very many steps doesn't keep a pause out", async (t) => {
  const { h } = await speaker(t, { startVolume: null, maxVolume: 0.7 }, 0.3);
  await h.command({ action: "playList", tracks: list });
  for (let step = 0; step < 230; step++) {
    const said = await h.integration("POST", "/v1/ha/commands", { room: ENTITY, command: { action: "volume", level: (step % 100) / 100 } });
    assert.equal(said.status, 200, `step ${step}`);
  }
  assert.equal((await h.integration("POST", "/v1/ha/commands", { room: ENTITY, command: { action: "pause" } })).status, 200);
  assert.equal((await h.words()).commands.at(-1).type, "pause");
  // One said twice (its answer got lost) is done once, also after all of these.
  const once = { id: "qa-once", room: ENTITY, command: { action: "play" } };
  const [first, again] = [await h.integration("POST", "/v1/ha/commands", once), await h.integration("POST", "/v1/ha/commands", once)];
  assert.deepEqual(first.body.transportCommands, again.body.transportCommands);
});
