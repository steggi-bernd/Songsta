import assert from "node:assert/strict";
import test from "node:test";
import { boot, flushMicrotasks, play, track } from "./automix-harness.mjs";
const ms = (h, id = "A") => h.events.filter(e => e.id === id).reduce((n, e) => n + (e.deltaMs ?? 0), 0);

test("desktop Replay clock: short audible listens are flushed on pause", async t => {
  const h = await boot({ fadeSeconds: 0 }); t.after(() => h.restore()); h.setDuration("A", 30); await play(h, [track("A", 30)]); await h.advance(300); h.engine.usePlayer.getState().setPlaying(false); await flushMicrotasks();
  assert.ok(Math.abs(ms(h) - 300) <= 25, `reported ${ms(h)} ms`);
});

test("desktop Replay clock: replacing the queue preserves the previous song's pending heard time", async t => {
  const h = await boot({ fadeSeconds: 0 }); t.after(() => h.restore()); for (const id of ["A", "B"]) h.setDuration(id, 30);
  await play(h, [track("A", 30)]); await h.advance(1200); await play(h, [track("B", 30)]); assert.ok(Math.abs(ms(h) - 1200) <= 25, `reported ${ms(h)} ms`);
});

test("desktop Replay clock: clearing the queue flushes the old song instead of losing its final span", async t => {
  const h = await boot({ fadeSeconds: 0 }); t.after(() => h.restore()); h.setDuration("A", 30); await play(h, [track("A", 30)]); await h.advance(1200);
  h.engine.usePlayer.setState({ queue: [], index: 0, playing: false }); await flushMicrotasks(); assert.ok(Math.abs(ms(h) - 1200) <= 25, `reported ${ms(h)} ms`);
});

test("desktop Replay clock: four playback speeds count wall listening time without duplicate pause credits", async () => {
  for (const speed of [.5, 1, 1.5, 2]) {
    const h = await boot({ fadeSeconds: 0 }); try {
      h.setDuration("A", 60); h.engine.useSettings.getState().setPlaybackSpeed(speed); await play(h, [track("A", 60)]); await h.advance(6200); h.engine.usePlayer.getState().setPlaying(false); await flushMicrotasks();
      assert.ok(Math.abs(ms(h) - 6200) <= 25, `${speed}: ${ms(h)}`); const first = ms(h); h.engine.usePlayer.getState().setPlaying(false); await flushMicrotasks(); assert.equal(ms(h), first);
    } finally { h.restore(); }
  }
});

test("desktop Replay clock: repeated small seeks do not turn skipped positions into heard time", async t => {
  const h = await boot({ fadeSeconds: 0 }); t.after(() => h.restore()); h.setDuration("A", 60); await play(h, [track("A", 60)]);
  for (let n = 0; n < 20; n++) { await h.advance(100); h.engine.usePlayer.getState().seek(h.elements.find(e => e.src === "fake:A").currentTime + .5); }
  h.engine.usePlayer.getState().setPlaying(false); await flushMicrotasks(); assert.ok(Math.abs(ms(h) - 2000) <= 25, `reported ${ms(h)} ms`);
});

for (const publicBefore of [0, 3000]) test(`desktop Replay clock: privacy changes isolate private time${publicBefore ? " without losing the prior public span" : " from later public spans"}`, async t => {
  const h = await boot({ fadeSeconds: 0 }); t.after(() => h.restore()); h.setDuration("A", 60); let recording = true; const kept = [], push = h.events.push.bind(h.events);
  h.events.push = e => { if (recording) kept.push(e); return push(e); };
  const privacy = value => { h.engine.useSettings.getState().setRecordListening(value); recording = value; };
  await play(h, [track("A", 60)]); if (publicBefore) await h.advance(publicBefore); privacy(false); await h.advance(7200); privacy(true); await h.advance(4000); h.engine.usePlayer.getState().setPlaying(false); await flushMicrotasks();
  const heard = kept.reduce((n, e) => n + (e.deltaMs ?? 0), 0); assert.ok(Math.abs(heard - publicBefore - 4000) <= 25, `reported ${heard} ms; expected ${publicBefore + 4000}`);
});
