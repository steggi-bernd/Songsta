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

/** Songs only a server has, and whether it answers. */
const fromServer = (id) => ({ id: "jf:" + id, title: id, artist: "Test", album: "T", duration: 10, thumb: null, source: "jellyfin" });
const server = async (h, there) => {
  const { useAvailability } = h.engine;
  useAvailability.setState((s) => ({ jellyfinConnected: true, jellyfin: there, version: s.version + 1 }));
  await flushMicrotasks();
};
const away = async (t, songs) => {
  const h = await boot({ fadeSeconds: 0 });
  t.after(async () => { await server(h, null); h.restore(); });
  for (const song of songs) h.setDuration(song.id, 10);
  await play(h, songs);
  await h.advance(4000);
  await server(h, false);
  return h;
};

test("audio resilience: a server away with nothing else to play: the music stands at that song and goes on once it's back", async t => {
  const h = await away(t, ["A", "B", "C", "D"].map(fromServer)), { usePlayer } = h.engine;
  await h.advance(8000);
  assert.deepEqual([read(h).id, usePlayer.getState().playing], ["jf:B", false], "not at the queue's end");
  await h.advance(60_000);
  assert.equal(read(h).id, "jf:B");
  await server(h, true);
  await h.advance(500);
  assert.deepEqual([read(h).id, usePlayer.getState().playing, sounding(h).length], ["jf:B", true, 1]);
});

test("audio resilience: back only much later, or something else chosen meanwhile, nothing starts by itself", async t => {
  const h = await away(t, ["A", "B", "C"].map(fromServer)), { usePlayer } = h.engine;
  await h.advance(8000);
  assert.equal(usePlayer.getState().playing, false);
  await h.advance(6 * 60_000);
  await server(h, true);
  await h.advance(500);
  assert.equal(usePlayer.getState().playing, false, "after six minutes it's the listener's turn");
  usePlayer.getState().setPlaying(true);
  await h.advance(500);
  assert.deepEqual([read(h).id, usePlayer.getState().playing], ["jf:B", true], "a press goes on from there");
});

test("audio resilience: songs out of reach are skipped as long as one behind them can play, however many", async t => {
  const songs = [...["A", "B", "C", "D", "E", "F", "G", "H", "I"].map(fromServer), track("Z", 10)];
  const h = await away(t, songs), { usePlayer } = h.engine;
  const seen = new Set();
  const off = usePlayer.subscribe((s) => seen.add(s.index));
  await h.advance(8000);
  off();
  assert.deepEqual([read(h).id, usePlayer.getState().playing], ["Z", true]);
  // The one that failed, then straight there: a long queue isn't walked through song by song.
  assert.deepEqual([...seen], [0, 1, 9]);
});

test("audio resilience: with Repeat the next one that can be reached may stand before it", async t => {
  const h = await away(t, [track("Y", 10), fromServer("B"), fromServer("C"), fromServer("D")]), { usePlayer } = h.engine;
  usePlayer.setState({ repeat: "all", lineEnd: 2 });
  await h.advance(8000);
  const { index, playing, lineEnd } = usePlayer.getState();
  assert.deepEqual([read(h).id, index, playing, lineEnd], ["Y", 0, true, 0], "round again, and what was asked for by hand is over");
});

test("audio resilience: Repeat one waits for its song instead of leaving it", async t => {
  const h = await away(t, [fromServer("A"), track("Z", 10)]), { usePlayer } = h.engine;
  usePlayer.setState({ repeat: "one", index: 0, position: 0 });
  usePlayer.getState().seek(0);
  usePlayer.setState((s) => ({ queue: [fromServer("Q"), track("Z", 10)], seekNonce: s.seekNonce + 1 }));
  await h.advance(1500);
  assert.deepEqual([read(h).id, usePlayer.getState().playing], ["jf:Q", false]);
});

test("audio resilience: a server that goes away while a song loads: that song waits, it isn't skipped", async t => {
  const songs = ["A", "B", "C"].map(fromServer);
  const h = await away(t, songs), { usePlayer } = h.engine;
  // Not known to be away when the song is asked for; found out by the time its loading breaks off.
  await server(h, true);
  h.setResolver(async (id) => { if (id === "jf:B") h.clock.setTimeout(() => { const e = h.elements.find((x) => x.src === "fake:jf:B"); if (e) { e.pause(); e.error = { code: 2, message: "network" }; e.emit("error"); } }, 300); return "fake:" + id; });
  await h.advance(6500);
  await server(h, false);
  await h.advance(2000);
  assert.deepEqual([read(h).id, usePlayer.getState().playing], ["jf:B", false]);
  h.setResolver((id) => "fake:" + id);
  await server(h, true);
  await h.advance(500);
  assert.deepEqual([read(h).id, usePlayer.getState().playing], ["jf:B", true]);
});
