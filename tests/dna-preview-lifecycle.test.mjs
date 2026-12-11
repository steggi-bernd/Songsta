import test from "node:test";
import assert from "node:assert/strict";
import { dnaPreviewHarness, deferred, settle } from "./qa-dna-preview-harness.mjs";

test("DNA A/B: initial volume, all slider steps, mute and cleanup use the real Compare component", async () => {
  const h = await dnaPreviewHarness();
  try {
    await h.click("A"); const audio = h.elements[0];
    assert.ok(Math.abs(audio.plays[0].volume - 0.008) < 1e-12);
    assert.equal(h.player.getState().playing, false);
    for (let step = 0; step <= 100; step++) { h.player.set({ volume: step / 100 }); assert.equal(audio.volume, (step / 100) ** 3); }
    h.player.set({ muted: true }); assert.equal(audio.volume, 0);
    await h.click("B"); assert.equal(h.elements.length, 1); assert.equal(audio.plays.at(-1).volume, 0);
    h.player.set({ muted: false, volume: 0.5 }); assert.equal(audio.volume, 0.125);
    await h.click("B"); assert.equal(audio.paused, true); assert.equal(audio.src, "");
    assert.equal(h.player.getState().playing, true);
    assert.equal(h.player.subscribers(), 1, "only the component's playback watcher remains"); assert.equal(h.settings.subscribers(), 0);
  } finally { h.close(); }
});

test("DNA A/B: changing sides preserves loop phase and uses the selected song's leveling", async () => {
  const h = await dnaPreviewHarness({ props: { song: { id: "local:a", title: "A", rg: { trackGain: -6 } }, other: { id: "local:b", title: "B", rg: { trackGain: -12 } } } });
  try {
    await h.click("A"); const audio = h.elements[0]; audio.currentTime = 12.25;
    await h.click("B"); assert.equal(audio.currentTime, 32.25);
    assert.ok(Math.abs(audio.volume - 0.2 ** 3 * 10 ** (-12 / 20)) < 1e-12);
    audio.currentTime = 35.1; audio.ontimeupdate(); assert.equal(audio.currentTime, 30);
    await h.click("Loop"); audio.currentTime = 36; audio.ontimeupdate(); assert.equal(audio.currentTime, 36);
    await h.click("A"); assert.equal(audio.currentTime, 16, "loop-off carries the full elapsed offset");
  } finally { h.close(); }
});

test("DNA A/B: a late source response never replaces the more recent choice", async () => {
  const a = deferred(); const h = await dnaPreviewHarness({ url: (id) => id === "local:a" ? a.promise : Promise.resolve(`fake:${id}`) });
  try {
    h.press("A"); await h.click("B"); a.resolve("fake:local:a"); await settle();
    assert.equal(h.elements.length, 1); assert.equal(h.elements[0].src, "fake:local:b");
    assert.equal(h.elements[0].plays.length, 1);
  } finally { a.resolve(null); h.close(); }
});

test("DNA A/B: closing during source lookup cancels playback and leaves no state updates", async () => {
  const pending = deferred(); const h = await dnaPreviewHarness({ url: () => pending.promise });
  h.press("A"); h.close(); pending.resolve("fake:local:a"); await settle();
  assert.equal(h.elements.length, 0); assert.equal(h.player.getState().playing, true);
  assert.equal(h.afterUnmountUpdates(), 0);
});

test("DNA A/B: failed lookup, rejected play and media errors release every listener", async () => {
  for (const mode of ["lookup", "play", "media"]) {
    const h = await dnaPreviewHarness({ ...(mode === "lookup" ? { url: async () => null } : {}), ...(mode === "play" ? { play: async () => { throw new Error("decode failed"); } } : {}) });
    try {
      await h.click("A"); if (mode === "media") { h.elements[0].onerror(); h.render(); }
      assert.equal(h.error(), "Preview unavailable", mode);
      assert.equal(h.player.getState().playing, true, mode);
      assert.equal(h.player.subscribers(), 1, mode); assert.equal(h.settings.subscribers(), 0, mode);
      for (const audio of h.elements) assert.equal(audio.paused, true, mode);
    } finally { h.close(); }
  }
});

test("DNA A/B: passage changes stop the old loop and natural end resumes the original player", async () => {
  const h = await dnaPreviewHarness();
  try {
    await h.click("A"); const old = h.elements[0];
    h.render({ passage: { a: 40, b: 60, length: 8 } });
    assert.equal(old.paused, true); assert.equal(h.player.getState().playing, true);
    await h.click("B"); const audio = h.elements[1]; assert.equal(audio.currentTime, 60);
    audio.onended(); h.render(); assert.equal(audio.paused, true); assert.equal(h.player.getState().playing, true);
  } finally { h.close(); }
});

test("DNA A/B: starting the main player stops a preview instead of mixing both", async () => {
  const h = await dnaPreviewHarness();
  try {
    await h.click("A"); h.player.set({ playing: true }); await settle();
    assert.equal(h.elements[0].paused, true); assert.equal(h.player.getState().playing, true);
  } finally { h.close(); }
});

test("DNA A/B: selecting another main song cancels a preview and never resumes the former song", async () => {
  const h = await dnaPreviewHarness();
  try {
    await h.click("A"); h.player.set({ queue: [{ id: "local:chosen" }], index: 0, playing: false }); await settle();
    assert.equal(h.elements[0].paused, true); assert.equal(h.player.getState().playing, false);
  } finally { h.close(); }
});

test("DNA A/B: a newer main-player choice also cancels a pending source lookup", async () => {
  const pending = deferred(); const h = await dnaPreviewHarness({ url: () => pending.promise });
  try {
    h.press("A"); h.player.set({ queue: [{ id: "local:chosen" }], index: 0, playing: true });
    pending.resolve("fake:local:a"); await settle();
    assert.equal(h.elements.length, 0); assert.equal(h.player.getState().playing, true);
  } finally { pending.resolve(null); h.close(); }
});

test("DNA A/B: the selected audio output is applied before playback and follows device changes", async () => {
  const h = await dnaPreviewHarness({ settings: { audioSinkId: "headphones" } });
  try {
    await h.click("A"); const audio = h.elements[0];
    assert.equal(audio.plays[0].sinkId, "headphones");
    h.settings.set({ audioSinkId: "usb" }); await settle(); assert.equal(audio.sinkId, "usb");
    await h.click("B"); assert.equal(audio.plays.at(-1).sinkId, "usb");
  } finally { h.close(); }
});

test("DNA A/B: rapid output changes settle on the latest device before the first sound", async () => {
  const first = deferred();
  const h = await dnaPreviewHarness({ settings: { audioSinkId: "slow" }, sink: (id) => id === "slow" ? first.promise : Promise.resolve() });
  try {
    h.press("A"); await settle(); assert.equal(h.elements[0].plays.length, 0);
    h.settings.set({ audioSinkId: "latest" }); first.resolve(); await settle();
    assert.equal(h.elements[0].plays[0].sinkId, "latest");
  } finally { first.resolve(); h.close(); }
});

test("DNA A/B: unavailable output retries then falls back; stopping while routing prevents a late play", async () => {
  const h = await dnaPreviewHarness({ settings: { audioSinkId: "gone" }, sink: async (id) => { if (id) throw new Error("gone"); } });
  try { await h.click("A"); assert.deepEqual(h.elements[0].sinks, ["gone", "gone", ""]); assert.equal(h.elements[0].plays[0].sinkId, ""); }
  finally { h.close(); }
  const route = deferred(); const delayed = await dnaPreviewHarness({ settings: { audioSinkId: "slow" }, sink: () => route.promise });
  delayed.press("A"); await settle(); delayed.close(); route.resolve(); await settle();
  assert.equal(delayed.elements[0].plays.length, 0);
  assert.equal(delayed.settings.subscribers(), 0); assert.equal(delayed.player.subscribers(), 0);
});
