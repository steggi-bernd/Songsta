import assert from "node:assert/strict";
import test from "node:test";
import { dnaStoreHarness, deferred, settle } from "./qa-analysis-harness.mjs";
const result = (indexed = true) => ({ indexed, compared: indexed ? 1 : 0, matches: [] });

test("DNA playback: request at position zero and prepare the next queued song before it starts", async () => {
  const h = await dnaStoreHarness(); const off = h.api.watchSongDna();
  try { await settle(); assert.deepEqual(h.calls, ["ss:a", "ss:b"]); assert.ok(h.api.useSongDna.getState().entries["ss:b"]); h.player.setState({ index: 1 }); await settle(); assert.deepEqual(h.calls, ["ss:a", "ss:b", "ss:c"]); }
  finally { off(); }
});
test("DNA playback: rapid skipping drops obsolete prefetch jobs and prioritizes the current song", async () => {
  const gate = deferred(); const h = await dnaStoreHarness({ dna: id => id === "ss:a" ? gate.promise : result() }); const off = h.api.watchSongDna();
  try { await settle(); h.player.setState({ index: 2 }); gate.resolve(result()); await settle(); assert.deepEqual(h.calls, ["ss:a", "ss:c"]); }
  finally { gate.resolve(result()); off(); }
});
test("DNA playback: ordinary position and volume ticks do not repeat expensive library comparisons", async () => {
  const h = await dnaStoreHarness(); const off = h.api.watchSongDna();
  try { await settle(); for (let n = 0; n < 2000; n++) h.player.setState({ position: n / 10, volume: n % 100 / 100 }); await settle(); assert.deepEqual(h.calls, ["ss:a", "ss:b"]); }
  finally { off(); }
});
test("DNA playback: completing the passage index refreshes current and upcoming songs immediately", async () => {
  const h = await dnaStoreHarness(); const off = h.api.watchSongDna();
  try { await settle(); h.window.dispatchEvent(new Event(h.api.passageFinished)); await settle(); assert.deepEqual(h.calls, ["ss:a", "ss:b", "ss:a", "ss:b"]); }
  finally { off(); }
});
test("DNA playback: unmount removes subscriptions and cannot start another analysis", async () => {
  const h = await dnaStoreHarness(); const off = h.api.watchSongDna(); await settle(); off();
  const before = h.calls.length; h.player.setState({ index: 2 }); h.window.dispatchEvent(new Event(h.api.passageFinished)); await settle(); assert.equal(h.calls.length, before); assert.equal(h.player.size(), 0); assert.equal(h.catalog.size(), 0);
});
test("DNA requests: identical concurrent requests share one worker and cache result", async () => {
  const gate = deferred(), h = await dnaStoreHarness({ dna: () => gate.promise });
  const a = h.api.loadDna("ss:a"), b = h.api.loadDna("ss:a"); assert.equal(a, b); await settle(); assert.deepEqual(h.calls, ["ss:a"]); gate.resolve(result()); await a; await settle(); await h.api.loadDna("ss:a"); assert.equal(h.calls.length, 1);
});
test("DNA requests: a scan ending during a comparison cannot leave its old negative result cached", async () => {
  const gate = deferred(); let n = 0; const h = await dnaStoreHarness({ dna: () => ++n === 1 ? gate.promise : result() });
  const request = h.api.loadDna("ss:a"); await settle(); h.window.dispatchEvent(new Event(h.api.passageFinished)); gate.resolve(result(false));
  const answer = await request; assert.equal(answer.indexed, true); assert.equal(answer.round, 1); assert.equal(h.calls.length, 2);
});
test("DNA requests: one rejected comparison releases the queue and the song can be retried", async () => {
  let n = 0; const h = await dnaStoreHarness({ dna: () => ++n === 1 ? Promise.reject(Error("injected worker failure")) : result() });
  await assert.rejects(h.api.loadDna("ss:a")); await settle(); assert.equal((await h.api.loadDna("ss:b")).indexed, true); assert.equal((await h.api.loadDna("ss:a")).indexed, true);
});
test("DNA requests: unsupported identifiers never start a worker", async () => {
  const h = await dnaStoreHarness(); for (const id of ["", "youtube:x", "local:wrong", "jf:wrong", "ss:", "ss:../../a", "constructor"]) assert.equal(await h.api.loadDna(id), null); assert.equal(h.calls.length, 0);
});
test("DNA requests: manual requests are not discarded when playback skips past an automatic prefetch", async () => {
  const gate = deferred(); const h = await dnaStoreHarness({ dna: id => id === "ss:a" ? gate.promise : result() }); const off = h.api.watchSongDna();
  try { await settle(); const manual = h.api.loadDna("ss:b"); h.player.setState({ index: 2 }); gate.resolve(result()); assert.equal((await manual).indexed, true); await settle(); assert.deepEqual(h.calls, ["ss:a", "ss:c", "ss:b"]); }
  finally { gate.resolve(result()); off(); }
});
test("DNA automatic index: paused sources do not scan and no work continues after cleanup", async () => {
  const h = await dnaStoreHarness({ status: () => ({ total: 3, indexed: 0, running: false }) }); h.api.setAutomatic("ss", false); const off = h.api.watchAutoPassages(); await h.timers.advance(1500); assert.equal(h.scans.length, 0); off(); h.catalog.setState({ byId: new Map(h.catalog.getState().byId) }); await h.timers.advance(5000); assert.equal(h.scans.length, 0);
});
test("DNA automatic index: pausing while status is loading prevents a late scan", async () => {
  const gate = deferred(); const h = await dnaStoreHarness({ status: () => gate.promise }); const off = h.api.watchAutoPassages();
  try { await h.timers.advance(1500); h.api.setAutomatic("ss", false); gate.resolve({ total: 3, indexed: 0, running: false }); await settle(); assert.equal(h.scans.length, 0); } finally { gate.resolve({ total: 0, indexed: 0 }); off(); }
});
test("DNA automatic index: a busy source waits, then scans once and announces completion", async () => {
  let busy = true; const h = await dnaStoreHarness({ status: () => ({ total: 3, indexed: 0, running: busy }) }); const off = h.api.watchAutoPassages(); let finished = 0; h.window.addEventListener(h.api.passageFinished, () => finished++);
  try { await h.timers.advance(1500); assert.equal(h.scans.length, 0); busy = false; await h.timers.advance(1500); assert.deepEqual(h.scans, ["ss"]); assert.equal(finished, 1); } finally { off(); }
});

test("shared automatic index: complete old DNA still schedules missing full sound facts", async () => {
  const h = await dnaStoreHarness({ status: () => ({ total: 3, indexed: 3, pendingSound: 3, running: false }) }), off = h.api.watchAutoPassages();
  try { await h.timers.advance(1500); assert.deepEqual(h.scans, ["ss"]); } finally { off(); }
});

test("shared automatic index: a global pause blocks DNA work and resuming schedules it again", async () => {
  const h = await dnaStoreHarness({ status: () => ({ total: 3, indexed: 0, pendingSound: 3, running: false }) }); h.settings.setState({ soundAnalysisStarted: true, soundAnalysis: false }); const off = h.api.watchAutoPassages();
  try { await h.timers.advance(1500); assert.equal(h.scans.length, 0); h.settings.setState({ soundAnalysis: true }); await h.timers.advance(1500); assert.deepEqual(h.scans, ["ss"]); } finally { off(); }
});

test("DNA playback: restored queue metadata is usable before the library has hydrated", async () => {
  const h = await dnaStoreHarness({ dna: id => ({ indexed: true, compared: 1, matches: id === "ss:a" ? [{ id: "ss:b", a: 0, b: 0, length: 110, strength: .99, shift: 0 }] : [] }) });
  h.catalog.setState({ byId: new Map(), loaded: false }); const off = h.api.watchSongDna();
  try { await settle(); assert.equal(h.api.useSongDna.getState().entries["ss:a"].relatives[0].kinship, "version"); } finally { off(); }
});
test("DNA playback: changed album metadata reclassifies cached results without comparing audio again", async () => {
  const h = await dnaStoreHarness({ dna: id => ({ indexed: true, compared: 1, matches: id === "ss:a" ? [{ id: "ss:b", a: 10, b: 20, length: 16, strength: .95, shift: 0 }] : [] }) }); const off = h.api.watchSongDna();
  try { await settle(); assert.equal(h.api.useSongDna.getState().entries["ss:a"].relatives[0].kinship, "album"); const catalogue = new Map(h.catalog.getState().byId); catalogue.set("ss:b", { ...catalogue.get("ss:b"), album: "A different album" }); h.catalog.setState({ byId: catalogue }); await settle(); assert.equal(h.api.useSongDna.getState().entries["ss:a"].relatives[0].kinship, "similar"); assert.deepEqual(h.calls, ["ss:a", "ss:b"]); } finally { off(); }
});
