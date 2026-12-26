/** The phone's sleep timer (mobile/src/sleepTimer.ts): its times, and what happens when it's up. */
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const out = await build({ entryPoints: ["mobile/src/sleepTimer.ts"], bundle: true, platform: "node", format: "esm", write: false });
const { sleepMinutes, sleepStep, typedMinutes, minutesLeft, sleepDue } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

test("plus and minus go by fives, from an odd number to the next five", () => {
  assert.equal(sleepStep(40, true), 45);
  assert.equal(sleepStep(40, false), 35);
  assert.equal(sleepStep(37, true), 40);
  assert.equal(sleepStep(37, false), 35);
  assert.equal(sleepStep(5, false), 5);
  assert.equal(sleepStep(1, true), 5);
  assert.equal(sleepStep(720, true), 720);
});

test("any number of minutes can be typed, up to twelve hours", () => {
  assert.equal(typedMinutes("37"), 37);
  assert.equal(typedMinutes(" 7 "), 7);
  assert.equal(typedMinutes("9999"), 720);
  for (const text of ["", " ", "0", "-5", "abc"]) assert.equal(typedMinutes(text), null, JSON.stringify(text));
  assert.equal(sleepMinutes(NaN), 1);
});

test("what's left counts a begun minute, and nothing once it's over", () => {
  assert.equal(minutesLeft(null, 0), 0);
  assert.equal(minutesLeft(60_000 * 30, 1), 30);
  assert.equal(minutesLeft(60_000 * 30, 60_000 * 29.5), 1);
  assert.equal(minutesLeft(1000, 1000), 0);
});

test("it stops music that's playing; music paused before and played again after goes on", () => {
  const at = 1_000_000;
  const due = (more) => sleepDue({ sleepAt: at, now: at, wasPlaying: true, steering: false, ...more });
  assert.equal(due({ sleepAt: null }), "wait");
  assert.equal(due({ now: at - 1 }), "wait");
  assert.equal(due({}), "stop");
  // The news came late, the screen was off: it played all the while.
  assert.equal(due({ now: at + 300_000 }), "stop");
  assert.equal(due({ now: at + 300_000, wasPlaying: false }), "over");
  // Another device, and the app slept past it: no pause hours later.
  assert.equal(due({ steering: true, now: at + 5000 }), "stop");
  assert.equal(due({ steering: true, now: at + 300_000 }), "over");
});
