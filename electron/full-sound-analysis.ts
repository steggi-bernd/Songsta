import { analyseSamples, type SoundFacts } from "./sound-analysis";
import { SOUND_ANALYSIS_VERSION, TonalAnalysis } from "./key-analysis";

/** One bounded PCM window at a time; all windows contribute, including the actual two ends. */
export class FullSoundAnalysis {
  private readonly buffer: Float32Array;
  private used = 0;
  private parts: { facts: SoundFacts; seconds: number }[] = [];
  private readonly tonal: TonalAnalysis;
  constructor(private rate = 11025) { this.buffer = new Float32Array(rate * 30); this.tonal = new TonalAnalysis(rate); }
  async push(samples: Float32Array): Promise<void> {
    for (let at = 0; at < samples.length;) {
      const count = Math.min(samples.length - at, this.buffer.length - this.used);
      for (let n = 0; n < count; n++) { const value = samples[at + n]; this.buffer[this.used + n] = Number.isFinite(value) ? value : 0; }
      this.tonal.push(this.buffer.subarray(this.used, this.used + count));
      at += count; this.used += count;
      if (this.used === this.buffer.length) await this.flush();
    }
  }
  private async flush(): Promise<void> {
    if (!this.used) return;
    const seconds = this.used / this.rate;
    this.parts.push({ facts: await analyseSamples(this.buffer.subarray(0, this.used), this.rate, undefined, false), seconds });
    this.used = 0;
  }
  async finish(): Promise<SoundFacts> {
    await this.flush();
    if (!this.parts.length) return analyseSamples(new Float32Array(), this.rate);
    const tempos: { bpm: number; weight: number }[] = [];
    let seconds = 0, energy = 0, power = 0, sounding = 0, intro = 0, outro = 0, begun = false;
    for (const part of this.parts) {
      const f = part.facts, active = f.loudness >= -70;
      // A piece without a measurable energy counts as a silent one, rather than making the song's NaN.
      seconds += part.seconds; energy += Number.isFinite(f.energy) ? f.energy * part.seconds : 0;
      if (!begun) { intro += active ? f.introSilence : part.seconds; if (active) begun = true; }
      outro = active ? f.outroSilence : outro + part.seconds;
      const duration = Math.max(0, part.seconds - f.introSilence - f.outroSilence);
      if (active) { power += 10 ** (f.loudness / 10) * duration; sounding += duration; }
      if (f.bpm > 0) tempos.push({ bpm: f.bpm, weight: Math.max(duration, .001) });
    }
    const key = this.tonal.finish();
    const best = tempos.map(t => ({ ...t, peers: tempos.filter(other => Math.abs(other.bpm - t.bpm) <= Math.max(3, t.bpm * .025)) }))
      .sort((a, b) => b.peers.reduce((sum, t) => sum + t.weight, 0) - a.peers.reduce((sum, t) => sum + t.weight, 0))[0];
    const weight = best?.peers.reduce((sum, t) => sum + t.weight, 0) ?? 0, total = tempos.reduce((sum, t) => sum + t.weight, 0);
    const bpm = best && weight >= total * .6 ? best.peers.reduce((sum, t) => sum + t.bpm * t.weight, 0) / weight : 0;
    const round = (n: number, precision = 2) => Math.round(n * 10 ** precision) / 10 ** precision;
    return { ...key,
      analysisVersion: SOUND_ANALYSIS_VERSION, bpm: round(bpm, 1), energy: round(energy / seconds), loudness: sounding ? round(10 * Math.log10(power / sounding), 1) : -120,
      introSilence: round(intro), outroSilence: round(outro), headDb: this.parts[0].facts.headDb, tailDb: this.parts[this.parts.length - 1].facts.tailDb };
  }
}
