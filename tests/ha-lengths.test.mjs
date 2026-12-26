/** Songs of a few seconds, and ones that say they last for months. */
import assert from "node:assert/strict";
import test from "node:test";
import { home, track, ENTITY as KITCHEN, BED } from "./qa-ha-harness.mjs";

for (const [duration, stoppedAt] of [[3, 2], [8, 6], [20, 17.5]]) {
  test(`a song of ${duration} s ends, and the next one comes`, async (t) => {
    const { h, room, report, words, took } = await home(t, { clock: true });
    await room(KITCHEN, { action: "playList", tracks: [track(1, { duration }), track(2, { duration }), track(3)] });
    await room(BED, { action: "join" });
    await took();
    for (const entity of [KITCHEN, BED]) await report(entity, "playing", 0);
    await words();
    // The speaker says a moment late that it began: heard from then on, the song seems to end before its time.
    h.advance(stoppedAt * 1000);
    await report(BED, "idle");
    await report(KITCHEN, "idle");
    assert.deepEqual(await words(), ["kitchen play 2 0", "bedroom play 2 0"]);
  });
}

test("a short song stopped by hand near its start stays stopped", async (t) => {
  const { h, room, report, words, took, now } = await home(t, { clock: true });
  await room(KITCHEN, { action: "playList", tracks: [track(1, { duration: 8 }), track(2)] });
  await took();
  await report(KITCHEN, "playing", 0);
  await words();
  h.advance(2000);
  await report(KITCHEN, "idle");
  assert.deepEqual(await words(), []);
  assert.equal((await now())[KITCHEN].playing, false);
});

test("a song that says it lasts for months keeps nobody busy", async (t) => {
  const real = globalThis.setTimeout;
  const waits = [];
  globalThis.setTimeout = (run, ms, ...args) => {
    waits.push(ms);
    return real(run, ms, ...args);
  };
  t.after(() => { globalThis.setTimeout = real; });
  const { room, report, took } = await home(t);
  await room(KITCHEN, { action: "playList", tracks: [track(1, { duration: 40_000_000 })] });
  await took();
  await report(KITCHEN, "playing", 0);
  await new Promise((done) => real(done, 100));
  // Longer than 24.8 days a timer goes off at once, and was set anew each time.
  assert.ok(Math.max(...waits.filter(Number.isFinite)) < 2 ** 31);
});
