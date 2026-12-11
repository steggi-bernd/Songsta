import test from "node:test";
import assert from "node:assert/strict";
import { boot, firstSoundAt, flushMicrotasks, play, read, sounding, track } from "./automix-harness.mjs";
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

test("audio lifecycle: pausing while a source resolves cannot start playback when its URL arrives", async t => {
  const h = await boot({ fadeSeconds: 0 }), gate = deferred(); t.after(() => h.restore()); h.setDuration("A", 30); h.setResolver(() => gate.promise);
  await play(h, [track("A", 30)]); h.engine.usePlayer.getState().setPlaying(false); gate.resolve("fake:A"); await flushMicrotasks();
  assert.equal(read(h).playing, false); assert.equal(sounding(h).length, 0);
});

for (const outcome of ["resolved", "unavailable", "rejected"]) test(`audio lifecycle: an obsolete ${outcome} source lookup cannot cancel a newer transition`, async t => {
  const h = await boot(), old = deferred(), current = deferred(), asks = []; t.after(() => h.restore()); for (const id of ["A", "B", "C"]) h.setDuration(id, 10);
  h.setResolver(id => { asks.push(id); return id === "B" ? old.promise : id === "C" ? current.promise : "fake:" + id; });
  await play(h, [track("A", 10), track("B", 10)]); await h.advance(5500); assert.equal(asks.filter(id => id === "B").length, 1);
  await play(h, [track("A", 10), track("C", 10)]); await h.advance(5500); assert.equal(asks.filter(id => id === "C").length, 1);
  if (outcome === "rejected") old.reject(Error("obsolete failure")); else old.resolve(outcome === "unavailable" ? null : "fake:B");
  await flushMicrotasks(); await h.advance(60); assert.equal(asks.filter(id => id === "C").length, 1, "the valid pending transition must retain ownership");
  current.resolve("fake:C"); await flushMicrotasks(); await h.advance(5000); assert.equal(read(h).id, "C"); assert.equal(sounding(h).length, 1);
});

test("audio lifecycle: turning skip-silence off during analysis prevents a late seek", async t => {
  const h = await boot({ fadeSeconds: 0, skipSilence: true }), gate = deferred(); t.after(() => h.restore()); h.setDuration("A", 30); h.setTrims(gate.promise);
  globalThis.fetch = async () => ({ ok: true, body: {}, arrayBuffer: async () => new ArrayBuffer(8) });
  await play(h, [track("A", 30)]); await h.advance(400); h.engine.useSettings.getState().setSkipSilence(false); gate.resolve({ head: 8, tail: 10 }); await flushMicrotasks();
  assert.ok(read(h).position < 1, `late analysis moved playback to ${read(h).position}`); assert.ok(sounding(h)[0].currentTime < 1);
});

test("audio lifecycle: disabling skip-silence stops an already scheduled tail skip", async t => {
  const h = await boot({ fadeSeconds: 0, skipSilence: true }); t.after(() => h.restore()); for (const id of ["A", "B"]) h.setDuration(id, 30); h.setTrims({ head: 0, tail: 10 });
  globalThis.fetch = async () => ({ ok: true, body: {}, arrayBuffer: async () => new ArrayBuffer(8) });
  await play(h, [track("A", 30), track("B", 30)]); await h.advance(1000); h.engine.useSettings.getState().setSkipSilence(false); await h.advance(20_000);
  assert.equal(read(h).id, "A", "disabled silence skipping must play the original song end");
});

test("audio lifecycle: cached head trims stay inactive after skip-silence was disabled", async t => {
  const h = await boot({ fadeSeconds: 0, skipSilence: true }); t.after(() => h.restore()); for (const id of ["A", "B"]) h.setDuration(id, 30); h.setTrims({ head: 5, tail: 0 });
  globalThis.fetch = async () => ({ ok: true, body: {}, arrayBuffer: async () => new ArrayBuffer(8) });
  await play(h, [track("A", 30)]); await flushMicrotasks(); h.engine.useSettings.getState().setSkipSilence(false);
  await play(h, [track("B", 30)]); await play(h, [track("A", 30)]); assert.ok(sounding(h)[0].currentTime < .1, `disabled cached trim sought to ${sounding(h)[0].currentTime}`);
});

test("audio lifecycle: a prepared next song resolves its source once while waiting for the fade point", async t => {
  const h = await boot(), asks = []; t.after(() => h.restore()); for (const id of ["A", "B"]) h.setDuration(id, 10); h.setResolver(id => { asks.push(id); return "fake:" + id; });
  await play(h, [track("A", 10), track("B", 10)]); await h.advance(9500); assert.equal(asks.filter(id => id === "B").length, 1);
});

test("audio lifecycle: a seek during prebuffering cancels the old scheduled fade", async t => {
  const h = await boot(); t.after(() => h.restore()); for (const id of ["A", "B"]) h.setDuration(id, 10);
  await play(h, [track("A", 10), track("B", 10)]); await h.advance(5500); h.engine.usePlayer.getState().seek(1); await flushMicrotasks(); await h.advance(4100);
  assert.equal(read(h).id, "A"); assert.equal(sounding(h).filter(d => d.src === "fake:B").length, 0, "old wall-clock plan must not fade in after seeking back");
});

test("audio lifecycle: pausing before a prepared fade reschedules it from the resumed media clock", async t => {
  const h = await boot(); t.after(() => h.restore()); for (const id of ["A", "B"]) h.setDuration(id, 10);
  await play(h, [track("A", 10), track("B", 10)]); await h.advance(5500); h.engine.usePlayer.getState().setPlaying(false); await h.advance(1500); h.engine.usePlayer.getState().setPlaying(true); await h.advance(2800);
  assert.equal(read(h).id, "A"); assert.equal(sounding(h).filter(d => d.src === "fake:B").length, 0);
});

test("audio lifecycle: prepared crossfades respect slower and faster playback speeds", async t => {
  for (const speed of [.75, 1.5]) {
    const h = await boot(); try {
      for (const id of ["A", "B"]) h.setDuration(id, 10); h.engine.useSettings.getState().setPlaybackSpeed(speed);
      await play(h, [track("A", 10), track("B", 10)]); await h.advance(10_000 / speed - 400);
      const expected = 10_000 / speed - 600; assert.ok(Math.abs(firstSoundAt(h, "B") - expected) < 70, `speed ${speed}: ${firstSoundAt(h, "B")} vs ${expected}`);
    } finally { h.restore(); }
  }
});
