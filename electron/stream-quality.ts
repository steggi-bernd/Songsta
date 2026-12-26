/**
 * Which copy of a server's song to ask for (Settings → Playback → Streaming quality): the file itself, or a
 * smaller MP3 the server makes. Pure, shared with the page's format line; the phone's rules are its own
 * (mobile/src/quality.ts), as its copies come another way.
 */
export type StreamQuality = "auto" | "original" | "high" | "normal" | "low";

export const QUALITY_KBPS: Record<"high" | "normal" | "low", number> = { high: 320, normal: 192, low: 128 };
/** The best first. */
export const SMALLER_KBPS = [320, 192, 128];
/** Music has to keep flowing through a line's dips. */
const HEADROOM = 1.5;
/** Songs listed without a rate: roughly what a FLAC needs. */
const UNKNOWN_KBPS = 1500;

/** The rate to ask for, 0 for the file itself: never a copy bigger than the file. `line`: bytes a second, 0 unknown. */
export function qualityKbps(quality: StreamQuality, bitrate: number | undefined, line: number): number {
  const own = bitrate ? bitrate / 1000 : UNKNOWN_KBPS;
  if (quality === "original") return 0;
  if (quality !== "auto") return own <= QUALITY_KBPS[quality] ? 0 : QUALITY_KBPS[quality];
  if (!(line > 0)) return 0;
  const carries = (line * 8) / 1000 / HEADROOM;
  if (own <= carries) return 0;
  const kbps = SMALLER_KBPS.find((rate) => rate <= carries) ?? SMALLER_KBPS[SMALLER_KBPS.length - 1];
  return own <= kbps ? 0 : kbps;
}
