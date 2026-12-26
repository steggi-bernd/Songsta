// Which copy of a server's song is asked for (electron/stream-quality.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const { outputFiles } = await build({ entryPoints: ["electron/stream-quality.ts"], bundle: true, write: false, format: "esm", logLevel: "silent" });
const { qualityKbps } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);
const FLAC = 1_000_000;

test("the setting decides, but never a copy bigger than the file", () => {
  assert.equal(qualityKbps("original", FLAC, 1), 0);
  assert.equal(qualityKbps("high", FLAC, 0), 320);
  assert.equal(qualityKbps("normal", FLAC, 0), 192);
  assert.equal(qualityKbps("low", FLAC, 0), 128);
  assert.equal(qualityKbps("high", 256_000, 0), 0);
  assert.equal(qualityKbps("low", 256_000, 0), 128);
  assert.equal(qualityKbps("low", undefined, 0), 128, "a song listed without a rate counts as a FLAC");
});

test("automatic: the file while the line carries it, else the best copy it carries", () => {
  assert.equal(qualityKbps("auto", FLAC, 0), 0, "nothing measured yet");
  assert.equal(qualityKbps("auto", FLAC, 2_000_000 / 8), 0);
  assert.equal(qualityKbps("auto", FLAC, 1_000_000 / 8), 320);
  assert.equal(qualityKbps("auto", FLAC, 400_000 / 8), 192);
  assert.equal(qualityKbps("auto", FLAC, 60_000 / 8), 128, "the smallest when nothing fits");
  assert.equal(qualityKbps("auto", 128_000, 60_000 / 8), 0, "no use in a copy as big as the file");
});
