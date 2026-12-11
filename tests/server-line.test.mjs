// Listening first (electron/server-line.ts; the user, 2026-12-04: previews waited for the server while the
// passage scan read whole songs over its Wi-Fi): a listening request opens a short window in which a scan
// read keeps to a slow rate; outside it the scan runs at full speed, and each window starts afresh.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const out = await build({ entryPoints: [fileURLToPath(new URL("../electron/server-line.ts", import.meta.url))], bundle: true, platform: "node", format: "esm", write: false });
const s = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

test("a listening request opens a window of QUIET_MS", () => {
  s.noteListening(1_000_000);
  assert.equal(s.listeningNow(1_000_000), true);
  assert.equal(s.listeningNow(1_000_000 + s.QUIET_MS - 1), true);
  assert.equal(s.listeningNow(1_000_000 + s.QUIET_MS), false);
});

test("inside a window a scan read keeps to the rate; outside it waits for nothing and starts afresh", () => {
  let now = 0;
  let busy = true;
  const pace = s.scanPacer(256 * 1024, () => busy, () => now);
  const chunk = 64 * 1024;
  assert.equal(pace(chunk), 250);
  now += 250;
  assert.equal(pace(chunk), 250);
  now += 100; // the relay was slower than the rate: only the rest is waited for
  assert.equal(pace(chunk), 400);
  now += 400;
  busy = false;
  assert.equal(pace(chunk * 16), 0);
  now += 10;
  busy = true; // a new window: what went at full speed before it isn't paid for
  assert.equal(pace(chunk), 250);
});

test("by default the scan reads give way to a listening request just made", () => {
  s.forgetLineRate();
  const pace = s.scanPacer();
  s.noteListening(Date.now() - s.QUIET_MS - 1);
  assert.equal(pace(s.PACED_DEFAULT), 0);
  s.noteListening();
  // Not measured yet: the default rate.
  const wait = pace(s.PACED_DEFAULT);
  assert.ok(wait > 900 && wait <= 1000, `waited ${wait} ms`);
});

// The user's server, 2026-12-05: its Wi-Fi sent 5-8 Mbit/s, and 2 Mbit/s of scan beside a song was a third of
// it. The paced rate is a tenth of what the scan got at full speed lately, between PACED_MIN and PACED_MAX.
test("the paced rate follows the line the scan measured at full speed", () => {
  s.forgetLineRate();
  assert.equal(s.pacedRate(), s.PACED_DEFAULT);
  s.noteLineRate(750 * 1024); // about 6 Mbit/s
  assert.equal(Math.round(s.pacedRate()), 75 * 1024);
  s.forgetLineRate();
  s.noteLineRate(11 * 1024 * 1024); // a good Wi-Fi: capped
  assert.equal(s.pacedRate(), s.PACED_MAX);
  s.forgetLineRate();
  s.noteLineRate(100 * 1024); // a very thin line: still enough to keep ffmpeg reading
  assert.equal(s.pacedRate(), s.PACED_MIN);
  s.noteLineRate(Number.NaN);
  s.noteLineRate(0);
  assert.equal(s.measuredLineRate(), 100 * 1024, "nonsense isn't measured");
  s.forgetLineRate();
});

test("outside a window a scan read measures the line; the next window keeps to a tenth of it", () => {
  let now = 0;
  let busy = false;
  const measured = [];
  const pace = s.scanPacer(() => 100 * 1024, () => busy, () => now, (rate) => measured.push(rate));
  const chunk = 64 * 1024;
  assert.equal(pace(chunk), 0); // starts the clock only
  for (let i = 0; i < 30; i++) {
    now += 100;
    assert.equal(pace(chunk), 0);
  }
  assert.equal(measured.length, 1, "one measure after MEASURE_MS");
  assert.equal(Math.round(measured[0]), 640 * 1024); // 64 KB every 100 ms
  busy = true;
  now += 10;
  assert.equal(pace(chunk), 640); // 64 KB at 100 KB/s
});

test("the default pacer feeds what it measured into the next window's rate", () => {
  s.forgetLineRate();
  let now = 0;
  let busy = false;
  const pace = s.scanPacer(undefined, () => busy, () => now);
  pace(64 * 1024);
  for (let i = 0; i < 40; i++) {
    now += 100;
    pace(64 * 1024);
  }
  assert.equal(Math.round(s.measuredLineRate()), 640 * 1024);
  busy = true;
  now += 10;
  assert.equal(pace(64 * 1024), 1000); // a tenth of 640 KB/s is 64 KB/s: 64 KB take a second
  s.forgetLineRate();
});
