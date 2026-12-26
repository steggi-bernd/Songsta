/**
 * When a lyric line lights up and how its words fill, from the provider's timings (SyncedLyrics.tsx).
 *
 * Two faults the user still saw on some songs (2026-12-22), both in word-timed lyrics:
 * - the next line took over while the singer was still on the last words of this one: the next line
 *   lit up a fixed lead before its stamp, and some catalogues stamp a line before the voice comes in,
 *   or while the line before is still being held;
 * - the words filled too early: one word timed oddly (a held last word running past the next line's
 *   stamp, a backing vocal ahead of the line) threw the whole line onto an even spread.
 */
import type { SyncedLyricLine, SyncedLyricWord } from "../types";

/** How early a line lights up, so the eye is there when the voice is. */
export const LINE_LEAD = 0.35;

/** A word with a length of its own, inside (or close to) the line's stretch. */
function timed(w: SyncedLyricWord, t0: number, t1: number): boolean {
  return w.end > w.start && w.start >= t0 - 0.25 && w.end <= t1 + 0.5;
}

/** Where the voice comes in on this line: its first word timed after the line's stamp, within a few seconds. */
function voiceIn(line: SyncedLyricLine): number {
  const first = line.words?.find((w) => w.end > w.start && w.start >= line.time - 0.25);
  return first && first.start > line.time && first.start < line.time + 3 ? first.start : line.time;
}

/** Until when this line is still being sung, when the provider says. */
function sungUntil(line: SyncedLyricLine): number | null {
  if (line.gap) return null;
  const last = line.words?.length ? line.words[line.words.length - 1].end : line.end;
  return last != null && last > line.time ? last : null;
}

/**
 * The moment each line lights up: a lead before the voice comes in, but not while the line before is
 * still being sung; never later than the voice itself.
 */
export function lineStarts(lines: readonly SyncedLyricLine[], lead = LINE_LEAD): number[] {
  return lines.map((line, i) => {
    const voice = voiceIn(line);
    let start = voice - lead;
    const before = i > 0 ? sungUntil(lines[i - 1]) : null;
    if (before != null && before > start) start = Math.min(voice, before);
    return start;
  });
}

/** The line being sung at `now`: the last whose moment has come; -1 before the first. */
export function lineAt(starts: readonly number[], now: number): number {
  for (let i = starts.length - 1; i >= 0; i--) if (starts[i] <= now) return i;
  return -1;
}

/**
 * The stretch a line's words fill: from its stamp to its last word's end (a held word may run past the
 * next line's stamp), or to the next line when the words say nothing useful.
 */
export function wordWindow(line: SyncedLyricLine, nextTime: number | undefined): [number, number] {
  const t0 = line.time;
  const lastEnd = line.words?.length ? line.words[line.words.length - 1].end : 0;
  let t1 = nextTime ?? t0 + 4;
  if (lastEnd > t0) t1 = Math.min(Math.max(lastEnd, t0 + 1), (nextTime ?? lastEnd) + 2);
  if (t1 <= t0) t1 = t0 + 3;
  return [t0, t1];
}

/**
 * Each word's span inside [t0, t1]: a word timed sensibly keeps its own time; only the odd ones share
 * out the time between the timed words around them. Without any timed word, an even spread.
 */
export function wordSpans(words: readonly SyncedLyricWord[], t0: number, t1: number): Array<{ start: number; end: number }> {
  const n = words.length;
  const ok = words.map((w) => timed(w, t0, t1));
  if (!ok.some(Boolean)) {
    return words.map((_, i) => ({ start: t0 + ((t1 - t0) * i) / n, end: t0 + ((t1 - t0) * (i + 1)) / n }));
  }
  const out: Array<{ start: number; end: number }> = new Array(n);
  for (let i = 0; i < n; i++) {
    if (!ok[i]) continue;
    const start = Math.min(Math.max(t0, words[i].start), t1 - 0.04);
    out[i] = { start, end: Math.max(start + 0.04, Math.min(t1, words[i].end)) };
  }
  for (let i = 0; i < n; i++) {
    if (ok[i]) continue;
    let j = i;
    while (j < n && !ok[j]) j++;
    const from = i > 0 ? out[i - 1].end : t0;
    const to = Math.max(from, j < n ? out[j].start : t1);
    const step = (to - from) / (j - i);
    for (let k = i; k < j; k++) out[k] = { start: from + step * (k - i), end: from + step * (k - i + 1) };
    i = j - 1;
  }
  return out;
}
