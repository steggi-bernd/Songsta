/**
 * A song's loudness over time, for Song DNA's strands: plain lines that turn into the songs' waves when
 * pointed at (the user's wish, 2026-11-27). Read from the song itself, the way it plays (lib/librarySource.ts):
 * fetched once, decoded at a low rate, a few values a second, kept for the songs looked at last.
 */
import { resolveLibrarySource } from "./librarySource";
import type { Track } from "../types";

/** values a second */
export const WAVE_RATE = 4;
const KEEP = 40;
const waves = new Map<string, Promise<Float32Array | null>>();

/** 0..1 loudness, WAVE_RATE values a second; null when the song can't be read. */
export function songWave(track: Track): Promise<Float32Array | null> {
  const known = waves.get(track.id);
  if (known) return known;
  const job = readWave(track).catch(() => null);
  waves.set(track.id, job);
  // A song that couldn't be read may be reachable next time.
  void job.then((w) => {
    if (!w) waves.delete(track.id);
  });
  while (waves.size > KEEP) waves.delete(waves.keys().next().value as string);
  return job;
}

async function readWave(track: Track): Promise<Float32Array | null> {
  const source = await resolveLibrarySource(track);
  if (!source) return null;
  const response = await fetch(source.url);
  if (!response.ok) return null;
  const data = await response.arrayBuffer();
  // 8 kHz is plenty for loudness and keeps a long song small once decoded.
  const audio = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(data);
  const count = Math.max(1, Math.round(audio.duration * WAVE_RATE));
  const channels = Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c));
  const per = audio.length / count;
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const from = Math.floor(i * per);
    const to = Math.max(from + 1, Math.floor((i + 1) * per));
    let sum = 0;
    for (const ch of channels) for (let k = from; k < to && k < ch.length; k++) sum += ch[k] * ch[k];
    out[i] = Math.sqrt(sum / ((to - from) * channels.length));
  }
  // Scaled to the loud parts, not to one spike: the 98th percentile is full height.
  const sorted = Float32Array.from(out).sort();
  const top = sorted[Math.floor((sorted.length - 1) * 0.98)] || 1;
  for (let i = 0; i < count; i++) out[i] = Math.min(1, out[i] / top);
  return out;
}

/** The wave as `bars` heights 0..1 across `seconds` of the song (the loudest moment in each bar's time). */
export function waveBars(wave: Float32Array, seconds: number, bars: number): number[] {
  const out: number[] = [];
  const total = Math.max(seconds, wave.length / WAVE_RATE);
  for (let i = 0; i < bars; i++) {
    const from = Math.floor(((i / bars) * total) * WAVE_RATE);
    const to = Math.max(from + 1, Math.floor((((i + 1) / bars) * total) * WAVE_RATE));
    let peak = 0;
    for (let k = from; k < to && k < wave.length; k++) peak = Math.max(peak, wave[k]);
    out.push(peak);
  }
  return out;
}
