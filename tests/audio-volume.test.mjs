import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const out = await build({ entryPoints: [fileURLToPath(new URL("../src/lib/audioVolume.ts", import.meta.url))], bundle: true, platform: "node", format: "esm", write: false });
const { volumeGain, followPlayerVolume, replayGain } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

function player(initial) {
  let state = initial;
  const listeners = new Set();
  return {
    getState: () => state,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    set(patch) { const before = state; state = { ...state, ...patch }; for (const fn of listeners) fn(state, before); },
    subscribers: () => listeners.size,
  };
}

test("Song DNA preview starts at the same quiet slider level as the main player", () => {
  const s = player({ volume: 0.2, muted: false });
  const audio = { volume: 1 };
  const stop = followPlayerVolume(audio, s);
  assert.equal(audio.volume, volumeGain(s.getState()));
  assert.ok(Math.abs(audio.volume - 0.008) < 1e-12, "20% slider means 0.8% gain, not 20%");
  assert.equal(volumeGain({ volume: 0.5, muted: false }), 0.125);
  stop();
});

test("volume and mute changes apply immediately to a looping preview, also after changing A/B", () => {
  const s = player({ volume: 0.2, muted: false });
  const audio = { volume: 1, src: "song-a" };
  const stop = followPlayerVolume(audio, s);
  s.set({ volume: 0.5 });
  assert.equal(audio.volume, 0.125);
  s.set({ muted: true });
  assert.equal(audio.volume, 0);
  audio.src = "song-b";
  s.set({ volume: 0.75 });
  assert.equal(audio.volume, 0, "changing sides or volume cannot bypass mute");
  s.set({ muted: false });
  assert.equal(audio.volume, 0.75 ** 3);
  s.set({ volume: 0 });
  assert.equal(audio.volume, 0);
  stop();
});

test("a muted preview starts silent and stopping releases the volume subscription", () => {
  const s = player({ volume: 0.9, muted: true });
  const audio = { volume: 1 };
  const stop = followPlayerVolume(audio, s);
  assert.equal(audio.volume, 0);
  assert.equal(s.subscribers(), 1);
  stop(); stop();
  assert.equal(s.subscribers(), 0);
  s.set({ muted: false });
  assert.equal(audio.volume, 0, "a stopped preview no longer receives updates");
  const next = { volume: 1 };
  const release = followPlayerVolume(next, s);
  assert.equal(next.volume, 0.9 ** 3, "a later preview starts at the current setting");
  release();
});

test("volume gain stays within the media element range", () => {
  assert.equal(volumeGain({ volume: -1, muted: false }), 0);
  assert.equal(volumeGain({ volume: 2, muted: false }), 1);
  for (const volume of [NaN, Infinity, -Infinity]) assert.equal(volumeGain({ volume, muted: false }), 0);
});

test("switching A/B keeps each song's ReplayGain and follows leveling settings", () => {
  const s = player({ volume: 0.5, muted: false });
  const settings = player({ replayGainMode: "track", replayGainTarget: -18 });
  const audio = { volume: 1 };
  const songA = { rg: { trackGain: -6, albumGain: -12 } };
  const songB = { rg: { trackGain: -12 } };
  const follow = (track) => followPlayerVolume(audio, s, { getGain: () => replayGain(track, settings.getState()), subscribe: (fn) => settings.subscribe(fn) });
  let release = follow(songA);
  assert.equal(audio.volume, 0.125 * 10 ** (-6 / 20));
  settings.set({ replayGainMode: "album" });
  assert.equal(audio.volume, 0.125 * 10 ** (-12 / 20));
  release(); release = follow(songB);
  assert.equal(s.subscribers(), 1, "changing sides replaces the subscription");
  assert.equal(settings.subscribers(), 1);
  assert.equal(audio.volume, 0.125 * 10 ** (-12 / 20));
  settings.set({ replayGainMode: "off" });
  assert.equal(audio.volume, 0.125);
  s.set({ muted: true }); settings.set({ replayGainMode: "track" });
  assert.equal(audio.volume, 0);
  release();
  assert.equal(settings.subscribers(), 0);
  assert.equal(replayGain({}, settings.getState()), 1);
  assert.equal(replayGain({ rg: { trackGain: 6 } }, settings.getState()), 1, "leveling never boosts a preview");
});
