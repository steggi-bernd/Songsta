import assert from "node:assert/strict";
import test from "node:test";
import { boot, flushMicrotasks, play, read, sounding, track } from "./automix-harness.mjs";
const stage = async t => { const h = await boot(); t.after(() => h.restore()); for (const id of ["A", "B", "C"]) h.setDuration(id, 10); await play(h, [track("A", 10), track("B", 10), track("C", 10)]); return h; };

test("audio resilience: stalled outgoing media cannot trigger a fade from wall-clock time alone", async t => {
  const h = await stage(t); await h.advance(5500); const outgoing = h.elements.find(e => e.src === "fake:A"), tick = outgoing.tick;
  outgoing.tick = () => outgoing.emit("timeupdate"); await h.advance(4500);
  assert.equal(read(h).id, "A"); assert.equal(sounding(h).filter(d => d.src === "fake:B").length, 0);
  outgoing.tick = tick; await h.advance(5000); assert.equal(read(h).id, "B");
});

test("audio resilience: turning crossfade off while prebuffered cancels the planned blend", async t => {
  const h = await stage(t); await h.advance(5500); h.engine.useSettings.getState().setCrossfadeSeconds(0); await h.advance(4000);
  assert.equal(read(h).id, "A"); assert.equal(sounding(h).filter(d => d.src === "fake:B").length, 0);
  await h.advance(800); assert.equal(read(h).id, "B");
});

test("audio resilience: changing fade length while prebuffered applies to the upcoming transition", async t => {
  const h = await stage(t); await h.advance(5500); h.engine.useSettings.getState().setCrossfadeSeconds(2); await h.advance(2700);
  assert.equal(sounding(h).filter(d => d.src === "fake:B").length, 1, "the new two-second blend starts before the former 0.6-second blend");
});

for (const outcome of ["missing", "rejected"]) test(`audio resilience: a ${outcome} prefetch is attempted once before the normal end fallback`, async t => {
  const h = await boot(), calls = []; t.after(() => h.restore()); for (const id of ["A", "B"]) h.setDuration(id, 10);
  h.setResolver(id => { calls.push(id); return id === "B" ? outcome === "missing" ? null : Promise.reject(Error("fixture unavailable")) : "fake:" + id; });
  await play(h, [track("A", 10), track("B", 10)]); await h.advance(9500); assert.equal(calls.filter(id => id === "B").length, 1);
  h.setResolver(id => "fake:" + id); await h.advance(1000); assert.equal(read(h).id, "B"); assert.equal(sounding(h).length, 1);
});

test("audio resilience: a rejected standby play restores the outgoing deck and permits normal fallback", async t => {
  const h = await stage(t); await h.advance(5500); const standby = h.elements.find(e => e.src === "fake:B"); standby.play = () => Promise.reject(Object.assign(Error("fixture cannot play"), { name: "NotSupportedError" }));
  await h.advance(4100); assert.equal(read(h).id, "A"); assert.ok(sounding(h).some(d => d.src === "fake:A"));
  await h.advance(1200); assert.equal(read(h).id, "B"); assert.equal(sounding(h).length, 1);
});

test("audio resilience: a standby media error cannot promote a silent dead deck", async t => {
  const h = await stage(t); await h.advance(9500); const standby = h.elements.find(e => e.src === "fake:B"); standby.pause(); standby.error = { code: 3 }; standby.emit("error"); await flushMicrotasks();
  await h.advance(1200); assert.equal(read(h).id, "B"); assert.equal(sounding(h).length, 1);
});

for (const skip of [false, true]) test(`audio resilience: a late standby play rejection ${skip ? "cannot break a newer song" : "recovers after the deck was promoted"}`, async t => {
  const h = await stage(t); let reject; await h.advance(5500); const standby = h.elements.find(e => e.src === "fake:B"), originalPlay = standby.play; standby.play = () => new Promise((_resolve, fail) => { reject = fail; });
  await h.advance(4800); standby.play = originalPlay; if (skip) { h.engine.usePlayer.getState().next(true); await flushMicrotasks(); }
  reject(Object.assign(Error("late fixture play failure"), { name: "NotSupportedError" })); await flushMicrotasks(); await h.advance(300);
  assert.equal(read(h).id, skip ? "C" : "B"); assert.equal(sounding(h).length, 1);
});
