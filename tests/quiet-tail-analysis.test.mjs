// The whole-song analysis (electron/full-sound-analysis.ts) cuts a song into 30-s pieces. A piece whose loudest
// block lies between -70 and -60 dBFS (a quiet fade-out) reached no block above the near-silence floor in
// analyseSamples: its loudness came out 0/0, the song's energy NaN, and the passage scan threw the analysis away
// and read the song again on every pass, for good (44 songs on the user's server, 2026-12-05).
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

async function load(file) {
  const out = await build({ entryPoints: [fileURLToPath(new URL(file, import.meta.url))], bundle: true, platform: "node", format: "esm", write: false });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
}
const { FullSoundAnalysis } = await load("../electron/full-sound-analysis.ts");
const { analyseSamples, validCompleteSound } = await load("../electron/sound-analysis.ts");

const RATE = 11025;
let seed = 7;
const noise = () => {
  seed = (seed * 16807) % 2147483647;
  return (seed / 2147483647) * 2 - 1;
};

/** Beats over a tone for `loud` seconds, then noise peaking at `tailDb` dBFS for `tail` seconds. */
function song(loud, tail, tailDb) {
  const n = Math.round((loud + tail) * RATE);
  const out = new Float32Array(n);
  const end = Math.round(loud * RATE);
  const tailLevel = 10 ** (tailDb / 20);
  for (let i = 0; i < n; i++) out[i] = i < end ? 0.3 * (i % 5512 < 400 ? 1 : 0.15) * noise() : tailLevel * noise();
  return out;
}

async function whole(samples) {
  const analysis = new FullSoundAnalysis(RATE);
  for (let at = 0; at < samples.length; at += 32768) await analysis.push(samples.subarray(at, at + 32768));
  return analysis.finish();
}

test("a piece quieter than the floor but louder than silence counts as silence", async () => {
  // Noise peaking at -62 dBFS: blocks of about -67 dB, above -70, all under the -60 floor.
  const piece = new Float32Array(8 * RATE).map(() => 10 ** (-62 / 20) * noise());
  const facts = await analyseSamples(piece, RATE, undefined, false);
  assert.equal(facts.loudness, -120);
  assert.equal(facts.energy, 0);
  assert.ok(Number.isFinite(facts.introSilence) && Number.isFinite(facts.outroSilence));
});

for (const tailDb of [-65, -62, -58]) {
  test(`a song ending in a fade at ${tailDb} dBFS keeps a whole analysis`, async () => {
    const facts = await whole(song(210, 8, tailDb));
    assert.ok(Number.isFinite(facts.energy), `energy ${facts.energy}`);
    assert.ok(facts.energy > 0.2 && facts.energy < 0.5, `energy ${facts.energy}`);
    assert.ok(validCompleteSound(facts), "the scan stores it and doesn't read the song again");
  });
}

test("pieces outside the gap are measured as before", async () => {
  // Louder and quieter tails never hit the gap, so their facts don't change and no new analysis version is
  // needed: under -70 dBFS a piece was silence already, above the floor it is still measured as sound.
  const quiet = await analyseSamples(new Float32Array(8 * RATE).map(() => 10 ** (-80 / 20) * noise()), RATE, undefined, false);
  assert.equal(quiet.loudness, -120);
  const audible = await analyseSamples(new Float32Array(8 * RATE).map(() => 10 ** (-50 / 20) * noise()), RATE, undefined, false);
  assert.ok(audible.loudness > -70 && Number.isFinite(audible.energy), `loudness ${audible.loudness}`);
  for (const tailDb of [-80, -50]) {
    const facts = await whole(song(210, 8, tailDb));
    assert.ok(validCompleteSound(facts), `whole at ${tailDb} dBFS`);
  }
});
