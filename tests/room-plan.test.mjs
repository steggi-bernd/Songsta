/** Which rooms play together, and what they're told so that just the chosen ones do (src/lib/roomGroups.ts). */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";

const { outputFiles } = await build({ entryPoints: ["src/lib/roomGroups.ts"], bundle: true, format: "cjs", write: false, platform: "node" });
const module = { exports: {} };
new Function("module", "exports", "require", outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
const { planRooms, roomsWith } = module.exports;

const ME = "pc-1";
const room = (id, along) => ({ id, ageMs: 0, presence: { name: id, kind: "room", playing: !!along, positionMs: 0, durationMs: 0, track: null, room: { area: id, player: id, entity: id, state: "idle", ...(along ? { along } : {}) } } });
const phone = { id: "phone-1", ageMs: 0, presence: { name: "Phone", kind: "phone", playing: true, positionMs: 0, durationMs: 0, track: null } };
const before = (plan) => words({ steps: plan.before });
const words = (plan) => plan.steps.map((s) => [s.room, s.command.action, ...(s.command.to ? [s.command.to] : [])]);

test("who plays with whom: a room's group from any of it, a computer's rooms", () => {
  const devices = [room("bed", "kitchen"), room("kitchen"), room("bath"), room("hall", ME), phone];
  assert.deepEqual(roomsWith(devices, "kitchen"), ["kitchen", "bed"]);
  assert.deepEqual(roomsWith(devices, "bed"), ["kitchen", "bed"]);
  assert.deepEqual(roomsWith(devices, "bath"), ["bath"]);
  assert.deepEqual(roomsWith(devices, ME), ["hall"]);
  assert.deepEqual(roomsWith(devices, "phone-1"), []);
});

test("this computer and rooms: the new ones join it, the ones no longer wanted leave", () => {
  const devices = [room("bed", ME), room("kitchen"), room("bath")];
  const plan = planRooms(devices, { chosen: ["kitchen", "bath"], here: true, me: ME, musicAt: null });
  assert.equal(plan.takeTo, null);
  assert.deepEqual(words(plan), [["kitchen", "join", ME], ["bath", "join", ME], ["bed", "leave"]]);
  // Nothing changed: nobody is told anything, so nothing stops for a moment.
  assert.deepEqual(words(planRooms(devices, { chosen: ["bed"], here: true, me: ME, musicAt: null })), []);
  // Only this computer again.
  assert.deepEqual(words(planRooms(devices, { chosen: [], here: true, me: ME, musicAt: null })), [["bed", "leave"]]);
});

test("rooms only: the first takes the music, the others come along", () => {
  const plan = planRooms([room("kitchen"), room("bath"), phone], { chosen: ["kitchen", "bath"], here: false, me: ME, musicAt: null });
  assert.equal(plan.takeTo, "kitchen");
  assert.deepEqual(words(plan), [["bath", "join", "kitchen"]]);
  // From the phone's music too; and one that plays along with it takes it over with the others along.
  assert.equal(planRooms([room("kitchen"), phone], { chosen: ["kitchen"], here: false, me: ME, musicAt: "phone-1" }).takeTo, "kitchen");
  const along = planRooms([room("kitchen"), room("bath", "phone-1"), room("bed", "phone-1"), phone], { chosen: ["kitchen", "bath"], here: false, me: ME, musicAt: "phone-1" });
  assert.equal(along.takeTo, "bath");
  assert.deepEqual(before(along), [["bed", "leave"]]);
  assert.deepEqual(words(along), [["kitchen", "join", "bath"]]);
  // With the phone itself: its rooms, by its id.
  assert.deepEqual(words(planRooms([room("kitchen"), room("bath", "phone-1"), phone], { chosen: ["kitchen"], here: true, me: "phone-1", musicAt: "phone-1" })), [["kitchen", "join", "phone-1"], ["bath", "leave"]]);
});

test("rooms only, where one of them plays already: it goes on there", () => {
  const devices = [room("bed", "kitchen"), room("kitchen"), room("bath")];
  let plan = planRooms(devices, { chosen: ["bed", "bath"], here: false, me: ME, musicAt: "kitchen" });
  assert.equal(plan.takeTo, null);
  assert.deepEqual(words(plan), [["bath", "join", "bed"], ["kitchen", "leave"]]);
  // The one whose music it is goes last, so it's one of the chosen that it goes on with.
  const four = [room("kitchen"), room("bed", "kitchen"), room("bath", "kitchen"), room("hall", "kitchen")];
  assert.deepEqual(words(planRooms(four, { chosen: ["hall"], here: false, me: ME, musicAt: "bath" })), [["bath", "leave"], ["bed", "leave"], ["kitchen", "leave"]]);
  // Another room altogether: the music moves there.
  plan = planRooms(devices, { chosen: ["bath"], here: false, me: ME, musicAt: "kitchen" });
  assert.equal(plan.takeTo, "bath");
  assert.deepEqual(words(plan), []);
});

test("without this computer any more: a room along with it takes over, and the others come with it", () => {
  const devices = [room("bed", ME), room("kitchen", ME), room("bath"), room("hall")];
  const plan = planRooms(devices, { chosen: ["bath", "kitchen"], here: false, me: ME, musicAt: null });
  assert.equal(plan.takeTo, "kitchen");
  // The one no longer wanted goes first: the takeover would give it the song once more.
  assert.deepEqual(before(plan), [["bed", "leave"]]);
  assert.deepEqual(words(plan), [["bath", "join", "kitchen"]]);
});
