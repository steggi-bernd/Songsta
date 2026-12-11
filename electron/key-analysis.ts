import { frameMagnitudes, hann, keyOfChroma, keyStrength, type SoundFacts } from "./sound-analysis";

export const SOUND_ANALYSIS_VERSION = 2;
export interface KeyWindow { key: number; minor: boolean; strength: number; weight: number; chroma?: number[] }
export type KeyFacts = Pick<SoundFacts, "key" | "minor" | "keyConfidence" | "keyAgreement" | "keyWindows" | "keyStatus">;

/** Use agreement between informative passages, never an average of incompatible keys. */
export function combineKeys(windows: readonly KeyWindow[]): KeyFacts {
  const informative = windows.filter(w => w.strength >= .5 && w.weight > 0);
  if (informative.length && informative.every(w => w.chroma?.length === 12)) {
    const chroma = Array<number>(12).fill(0);
    let total = 0;
    for (const w of informative) {
      const sum = w.chroma!.reduce((n, value) => n + value, 0), weight = w.weight * w.strength ** 2;
      if (!sum) continue;
      total += weight;
      for (let pc = 0; pc < 12; pc++) chroma[pc] += w.chroma![pc] / sum * weight;
    }
    const candidate = keyOfChroma(chroma);
    // A window may favour the current chord's root; agreement asks whether the global key also fits.
    const support = informative.reduce((sum, w) => keyStrength(w.chroma!, candidate.key, candidate.minor) >= .4 ? sum + w.weight * w.strength ** 2 : sum, 0);
    const agreement = total ? support / total : 0, known = candidate.strength >= .5 && agreement >= .65;
    return { key: known ? candidate.key : -1, minor: known && candidate.minor, keyConfidence: known ? Math.round(candidate.strength * agreement * 1000) / 1000 : 0,
      keyAgreement: Math.round(agreement * 1000) / 1000, keyWindows: windows.length, keyStatus: known ? "known" : new Set(informative.map(w => w.key + (w.minor ? 12 : 0))).size > 1 ? "changing" : "ambiguous" };
  }
  const votes = new Map<number, { weight: number; strength: number }>();
  for (const w of windows) {
    if (w.key < 0 || w.strength < .5 || !Number.isFinite(w.weight) || w.weight <= 0) continue;
    const id = w.key + (w.minor ? 12 : 0), weight = w.weight * w.strength ** 2;
    const vote = votes.get(id) ?? { weight: 0, strength: 0 };
    vote.weight += weight; vote.strength += w.strength * weight; votes.set(id, vote);
  }
  const ranked = [...votes].sort((a, b) => b[1].weight - a[1].weight || a[0] - b[0]);
  const total = ranked.reduce((sum, [, v]) => sum + v.weight, 0), winner = ranked[0];
  const agreement = winner && total ? winner[1].weight / total : 0, known = !!winner && agreement >= .65;
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return { key: known ? winner[0] % 12 : -1, minor: known && winner[0] >= 12,
    keyConfidence: round(known ? agreement * winner[1].strength / winner[1].weight : 0), keyAgreement: round(agreement),
    keyWindows: windows.length, keyStatus: known ? "known" : ranked.length > 1 ? "changing" : windows.length ? "ambiguous" : "insufficient" };
}

/** Bounded PCM working set, twelve-second observations across the entire recording. */
export class TonalAnalysis {
  private readonly size = 4096;
  private readonly hop = 2048;
  private readonly window = hann(this.size);
  private readonly re = new Float64Array(this.size);
  private readonly im = new Float64Array(this.size);
  private readonly mags = new Float64Array(this.size / 2);
  private tail = new Float32Array();
  private chroma = Array<number>(12).fill(0);
  private frames = 0;
  private active = 0;
  private windows: KeyWindow[] = [];
  centroidSum = 0;
  centroidWeight = 0;
  constructor(private rate: number) {}
  push(chunk: Float32Array): void {
    const samples = new Float32Array(this.tail.length + chunk.length); samples.set(this.tail); samples.set(chunk, this.tail.length);
    let at = 0;
    for (; at + this.size <= samples.length; at += this.hop) {
      frameMagnitudes(samples, at, this.window, this.re, this.im, this.mags);
      const chroma = Array<number>(12).fill(0);
      let peak = 0, power = 0;
      for (let k = 1; k < this.mags.length; k++) { peak = Math.max(peak, this.mags[k]); power += this.mags[k] ** 2; }
      // Parseval with the Hann window's mean square: inaudible tails must not vote on key.
      const audible = power * 2 / (this.size * this.size * .375) >= 1e-7;
      for (let k = 1; k < this.mags.length - 1; k++) {
        const m = this.mags[k], hz = k * this.rate / this.size;
        this.centroidSum += m * hz; this.centroidWeight += m;
        // Harmonic peaks count; broad drum and noise energy cannot drown them out.
        if (!audible || hz < 80 || hz > 2100 || m < peak * .025 || m <= this.mags[k - 1] || m < this.mags[k + 1]) continue;
        const pc = ((Math.round(69 + 12 * Math.log2(hz / 440)) % 12) + 12) % 12;
        chroma[pc] += Math.sqrt(m);
      }
      const total = chroma.reduce((sum, v) => sum + v, 0);
      if (total > 0) { this.active++; for (let pc = 0; pc < 12; pc++) this.chroma[pc] += chroma[pc] / total; }
      // Silence must not shift the observation boundaries or split a tonal phrase differently.
      if (audible && ++this.frames >= Math.round(12 * this.rate / this.hop)) this.finishWindow();
    }
    this.tail = samples.slice(at);
  }
  private finishWindow(): void {
    if (this.active) this.windows.push({ ...keyOfChroma(this.chroma), weight: this.active * this.hop / this.rate, chroma: [...this.chroma] });
    this.frames = 0; this.active = 0; this.chroma.fill(0);
  }
  finish(): KeyFacts { this.finishWindow(); return combineKeys(this.windows); }
}
