import assert from "node:assert/strict";
import test from "node:test";
import { vmBundle, state, deferred, settle } from "./qa-analysis-harness.mjs";
const { followPreviewOutput } = await vmBundle('export * from "./src/lib/previewOutput";', {});
test("preview output: a setting changed in the same turn as a completed no-op still reaches the device", async () => {
  const settings = state({ audioSinkId: "" }), calls = [];
  const audio = { sinkId: "", async setSinkId(id) { calls.push(id); this.sinkId = id; } }, follower = followPreviewOutput(audio, settings);
  try { const ready = follower.ready(); settings.setState({ audioSinkId: "headset" }); await ready; await settle(); assert.equal(audio.sinkId, "headset"); assert.deepEqual(calls, ["headset"]); } finally { follower.release(); }
});
test("preview output: a device which recovered after fallback is tried again before the next passage", async () => {
  const settings = state({ audioSinkId: "headset" }), calls = []; let available = false;
  const audio = { sinkId: "", async setSinkId(id) { calls.push(id); if (id && !available) throw Error("temporary device failure"); this.sinkId = id; } }, follower = followPreviewOutput(audio, settings);
  try { await follower.ready(); assert.equal(audio.sinkId, ""); available = true; await follower.ready(); assert.equal(audio.sinkId, "headset"); assert.deepEqual(calls, ["headset", "headset", "", "headset"]); } finally { follower.release(); }
});
test("preview output: all concurrent callers await the newest device when settings change during routing", async () => {
  const settings = state({ audioSinkId: "a" }), gate = deferred(), calls = [];
  const audio = { sinkId: "", async setSinkId(id) { calls.push(id); if (id === "a") await gate.promise; this.sinkId = id; } }, follower = followPreviewOutput(audio, settings);
  try { const first = follower.ready(); settings.setState({ audioSinkId: "b" }); const second = follower.ready(); settings.setState({ audioSinkId: "c" }); gate.resolve(); await Promise.all([first, second]); assert.equal(audio.sinkId, "c"); assert.deepEqual(calls, ["a", "c"]); } finally { gate.resolve(); follower.release(); }
});
