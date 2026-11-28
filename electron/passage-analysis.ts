import { frameMagnitudes, hann, tempoOfOnsets } from "./sound-analysis";

export const PASSAGE_RATE = 11025;
export const BLOCK_SECONDS = 4;
export const PASSAGE_BLOCKS = 3;
export type PassageMode = "groove" | "harmony";
export interface PassageHit { id: string; seconds: number; score: number }

const FFT = 1024;
const HOP = 256;
const WINDOW = hann(FFT);
const CHROMA = 4 * 12; // one chromagram per second
const PHASES = 16; // subdivisions of two beats
export const STRIDE = CHROMA + 3 * PHASES;
const FPS = PASSAGE_RATE / HOP;
const FP_STEP = 4; // one pair of spectral signatures per four frames
const pitch = Int8Array.from({ length: FFT / 2 }, (_, k) =>
  (Math.round(69 + 12 * Math.log2(k * PASSAGE_RATE / FFT / 440)) + 120) % 12);

/** Streaming, constant PCM working set. Only the small descriptors grow with duration. */
export class PassageAnalysis {
  private tail = new Float32Array(0);
  private re = new Float64Array(FFT);
  private im = new Float64Array(FFT);
  private mags = new Float64Array(FFT / 2);
  private previous = new Float64Array(FFT / 2);
  private frame = 0;
  private block = 0;
  private chroma = new Float64Array(CHROMA);
  private attacks: number[] = [];
  private blocks: number[] = [];
  private prints: number[] = [];

  push(chunk: Float32Array): void {
    const audio = new Float32Array(this.tail.length + chunk.length);
    audio.set(this.tail);
    audio.set(chunk, this.tail.length);
    let start = 0;
    for (; start + FFT <= audio.length; start += HOP, this.frame++) {
      const second = Math.floor(this.frame / FPS);
      if (Math.floor(second / BLOCK_SECONDS) !== this.block) {
        this.finishBlock();
        this.block++;
      }
      frameMagnitudes(audio, start, WINDOW, this.re, this.im, this.mags);
      const peaks = [0, 0, 0, 0];
      const attack = [0, 0, 0];
      const offset = (second % BLOCK_SECONDS) * 12;
      for (let k = 4; k < 422; k++) {
        const m = this.mags[k];
        const band = k < 23 ? 0 : k < 110 ? 1 : 2;
        const level = Math.log1p(m);
        attack[band] += Math.max(0, level - this.previous[k]);
        this.previous[k] = level;
        if (m < 0.025 || m < this.mags[k - 1] || m <= this.mags[k + 1]) continue;
        if (k >= 7 && k < 205) this.chroma[offset + pitch[k]] += m;
        const zone = k < 30 ? 0 : k < 85 ? 1 : k < 180 ? 2 : 3;
        if (!peaks[zone] || m > this.mags[peaks[zone]]) peaks[zone] = k;
      }
      this.attacks.push(...attack);
      if (this.frame % FP_STEP === 0) {
        // Three simultaneous spectral peaks per signature. Two overlapping band
        // combinations let a missing bass or treble band still cast a vote.
        const bins = peaks.map(k => k ? Math.round(24 * Math.log2(k)) : 0);
        const pack = (a: number, b: number, c: number) => a && b && c ? (a << 16) | (b << 8) | c : 0;
        this.prints.push(pack(bins[0], bins[1], bins[2]), pack(bins[1], bins[2], bins[3]));
      }
    }
    this.tail = audio.slice(start);
  }

  private finishBlock(): void {
    const row = new Uint8Array(STRIDE);
    for (let second = 0; second < 4; second++) {
      const slice = this.chroma.subarray(second * 12, second * 12 + 12);
      const max = Math.max(...slice);
      if (max > 0) slice.forEach((v, i) => { row[second * 12 + i] = Math.round(255 * v / max); });
    }
    const count = this.attacks.length / 3;
    const onsets = Float64Array.from({ length: count }, (_, i) =>
      this.attacks[i * 3] + this.attacks[i * 3 + 1] + this.attacks[i * 3 + 2]);
    const bpm = tempoOfOnsets(onsets, FPS);
    if (bpm) {
      const groove = new Float64Array(3 * PHASES);
      for (let i = 1; i < count; i++) {
        const phase = Math.round(i / FPS * bpm / 120 * PHASES) % PHASES;
        for (let b = 0; b < 3; b++) groove[b * PHASES + phase] += this.attacks[i * 3 + b];
      }
      const max = Math.max(...groove);
      if (max > 0) groove.forEach((v, i) => { row[CHROMA + i] = Math.round(255 * v / max); });
    }
    this.blocks.push(...row);
    this.chroma.fill(0);
    this.attacks = [];
  }

  finish() {
    if (this.attacks.length) this.finishBlock();
    return { sections: Uint8Array.from(this.blocks), prints: Uint32Array.from(this.prints) };
  }
}

/** Return a full window where possible, including when the playhead is near the end. */
export function passageStart(sections: Uint8Array, seconds: number): number {
  return Math.max(0, Math.min(Math.floor(seconds / BLOCK_SECONDS), sections.length / STRIDE - PASSAGE_BLOCKS));
}

/** Whole-track descriptor from indexed four-second blocks. Pitch is relative:
 * a transposition or a different first beat must not become a genre cue. */
export function genreDescriptor(sections: Uint8Array): number[] | null {
  const v = new Array<number>(11).fill(0);
  let sounding = 0;
  for (let off = 0; off + STRIDE <= sections.length; off += STRIDE) {
    let tonal = 0, movement = 0, pairs = 0;
    let lastRoot = -1;
    for (let second = 0; second < 4; second++) {
      const row = sections.subarray(off + second * 12, off + (second + 1) * 12);
      const sum = row.reduce((a, b) => a + b, 0);
      if (!sum) continue;
      tonal += 255 / sum;
      const root = row.indexOf(255);
      if (lastRoot >= 0) {
        const gap = Math.abs(root - lastRoot);
        movement += Math.min(gap, 12 - gap) / 6;
        pairs++;
      }
      lastRoot = root;
    }
    const bands = [0, 0, 0];
    const peaks = [0, 0, 0];
    const contrast = [0, 0, 0];
    for (let band = 0; band < 3; band++) {
      const r = sections.subarray(off + CHROMA + band * PHASES, off + CHROMA + (band + 1) * PHASES);
      for (let i = 0; i < PHASES; i++) {
        bands[band] += r[i];
        peaks[band] = Math.max(peaks[band], r[i]);
        contrast[band] += Math.abs(r[i] - r[(i + 1) % PHASES]);
      }
    }
    const total = bands[0] + bands[1] + bands[2];
    if (lastRoot < 0 && !total) continue;
    sounding++;
    v[0] += tonal / 4;
    v[1] += movement / Math.max(1, pairs);
    if (total) v[2]++;
    for (let b = 0; b < 3; b++) {
      v[3 + b] += bands[b] / Math.max(1, total);
      v[6 + b] += peaks[b] / Math.max(1, bands[b]);
      if (b < 2) v[9 + b] += contrast[b] / Math.max(1, 2 * bands[b]);
    }
  }
  return sounding >= 3 ? v.map(x => x / sounding) : null;
}

// Compare vectors after a cyclic shift (key transposition or beat phase).
function similarity(a: Uint8Array, b: Uint8Array, shift: number, width: number): number {
  let dot = 0, aa = 0, bb = 0;
  for (let j = 0; j < a.length; j += width) {
    for (let i = 0; i < width; i++) {
      const x = a[j + i], y = b[j + (i + shift) % width];
      dot += x * y;
      aa += x * x;
      bb += y * y;
    }
  }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0;
}

export function bestPassage(seed: Uint8Array, seconds: number, other: Uint8Array, mode: PassageMode) {
  const start = passageStart(seed, seconds);
  const count = Math.min(PASSAGE_BLOCKS, seed.length / STRIDE);
  if (!count || other.length < count * STRIDE) return null;
  const harmony = mode === "harmony";
  const offset = harmony ? 0 : CHROMA;
  const width = harmony ? 12 : PHASES;
  const length = harmony ? CHROMA : STRIDE - CHROMA;
  const slice = (data: Uint8Array, i: number) => data.subarray(i * STRIDE + offset, i * STRIDE + offset + length);
  const source = Array.from({ length: count }, (_, i) => slice(seed, start + i));
  let best = 0, at = 0;
  for (let block = 0; block <= other.length / STRIDE - count; block++) {
    const candidates = source.map((_, i) => slice(other, block + i));
    // The same transposition must explain the entire harmonic phrase. Groove
    // phase can change at each block boundary because its tempo is estimated locally.
    let value = 0;
    if (harmony) {
      for (let shift = 0; shift < width; shift++) {
        let sum = 0;
        for (let i = 0; i < count; i++) sum += similarity(source[i], candidates[i], shift, width);
        value = Math.max(value, sum / count);
      }
    } else {
      for (let i = 0; i < count; i++) {
        let local = 0;
        for (let shift = 0; shift < width; shift++) local = Math.max(local, similarity(source[i], candidates[i], shift, width));
        value += local / count;
      }
    }
    if (value > best) { best = value; at = block; }
  }
  return best > 0 ? { seconds: at * BLOCK_SECONDS, score: best } : null;
}

export function fingerprintQuery(prints: Uint32Array): Map<number, number[]> {
  const times = new Map<number, number[]>();
  prints.forEach((hash, i) => {
    if (!hash) return;
    const key = hash * 2 + i % 2;
    const offsets = times.get(key) ?? [];
    offsets.push(i >> 1);
    times.set(key, offsets);
  });
  // Repeated tones have little identifying power.
  for (const [key, offsets] of times) if (offsets.length > 8) times.delete(key);
  return times;
}

export function identifyPassage(query: Map<number, number[]>, reference: Uint32Array) {
  if (query.size < 10) return null;
  const votes = new Map<number, number>();
  let best = 0, at = 0;
  reference.forEach((hash, i) => {
    if (!hash) return;
    for (const time of query.get(hash * 2 + i % 2) ?? []) {
      const delta = (i >> 1) - time;
      if (delta < -1) continue;
      const value = (votes.get(delta) ?? 0) + 1;
      votes.set(delta, value);
      if (value > best) { best = value; at = delta; }
    }
  });
  const possible = [...query.values()].reduce((n, times) => n + times.length, 0);
  return best >= Math.max(10, possible * 0.12)
    ? { score: best / possible, seconds: Math.max(0, at) * FP_STEP / FPS } : null;
}
