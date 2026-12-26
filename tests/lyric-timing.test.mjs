// Lyrics on some songs ran ahead (2026-12-22): the next line lit up while this one was still sung,
// and the words filled too early. src/lib/lyricTiming.ts decides both.
import assert from "node:assert/strict";
import test from "node:test";
import { vmBundle } from "./qa-analysis-harness.mjs";

const api = await vmBundle('export * from "./src/lib/lyricTiming";', {});
const w = (text, start, end) => ({ text, start, end });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);

test("a line still being held keeps the stage until its last word ends", () => {
  const lines = [
    { time: 10, text: "hold me", words: [w("hold", 10, 10.5), w("me", 10.5, 14.2)] },
    { time: 14, text: "now go", words: [w("now", 14.3, 14.8), w("go", 14.8, 15.5)] },
  ];
  const starts = api.lineStarts(lines);
  // Not 14 − 0.35: "me" runs until 14.2, and the voice comes in on the next line at 14.3.
  near(starts[1], 14.2);
  assert.equal(api.lineAt(starts, 14.1), 0);
  assert.equal(api.lineAt(starts, 14.25), 1);
});

test("a line stamped before the voice comes in lights up a lead before the voice, not before the stamp", () => {
  const lines = [
    { time: 5, text: "one", words: [w("one", 5, 6)] },
    { time: 20, text: "late", words: [w("late", 21.5, 22.4)] },
  ];
  const starts = api.lineStarts(lines);
  near(starts[1], 21.5 - api.LINE_LEAD);
  assert.equal(api.lineAt(starts, 20.5), 0);
});

test("lines timed by the line alone keep the lead as before", () => {
  const lines = [{ time: 3, text: "a" }, { time: 8, text: "b" }];
  const starts = api.lineStarts(lines);
  near(starts[0], 3 - api.LINE_LEAD);
  near(starts[1], 8 - api.LINE_LEAD);
  assert.equal(api.lineAt(starts, 2), -1);
  assert.equal(api.lineAt(starts, 7.8), 1);
});

test("one odd word no longer spreads the whole line evenly: the others keep their times", () => {
  // "away" is a backing vocal stamped ahead of the line; before, the whole line got an even spread.
  const words = [w("fly", 30, 30.4), w("away", 27, 27.2), w("with", 33, 33.4), w("me", 33.4, 34)];
  const spans = api.wordSpans(words, 30, 34);
  near(spans[0].start, 30);
  near(spans[2].start, 33);
  near(spans[3].start, 33.4);
  // The odd one fills the gap between its neighbours, not the start of the line.
  near(spans[1].start, 30.4);
  near(spans[1].end, 33);
});

test("a held last word past the next line's stamp keeps its own end", () => {
  const line = { time: 10, text: "hold me", words: [w("hold", 10, 10.5), w("me", 10.5, 14.2)] };
  const [t0, t1] = api.wordWindow(line, 14);
  near(t0, 10);
  near(t1, 14.2);
  const spans = api.wordSpans(line.words, t0, t1);
  near(spans[1].start, 10.5);
  near(spans[1].end, 14.2);
});

test("without any usable word time the words share the line evenly", () => {
  const spans = api.wordSpans([w("a", 1, 1), w("b", 1, 1)], 0, 2);
  assert.deepEqual(spans.map((s) => [s.start, s.end]), [[0, 1], [1, 2]]);
});

test("the dots of a pause come when the last word ends, not a lead before", () => {
  const lines = [
    { time: 10, text: "end", words: [w("end", 10, 12)] },
    { time: 12, text: "", gap: true },
    { time: 30, text: "back", words: [w("back", 30, 31)] },
  ];
  const starts = api.lineStarts(lines);
  near(starts[1], 12);
  near(starts[2], 30 - api.LINE_LEAD);
});
