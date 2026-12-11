/**
 * The line to the music server, shared by listening and the passage scan. The scan reads whole songs as
 * fast as the server sends them, and with a server on Wi-Fi that fills the line: a preview, a song start
 * or a seek then waits seconds for its first bytes (the user, 2026-12-04). So every listening request to
 * the server (the player, a preview, a cast, a phone at home: jellyfin.ts and subsonic.ts note it) opens
 * a short window in which the scan's reads go slowly, enough to keep ffmpeg reading (its -rw_timeout in
 * passage-worker.ts), little enough to leave the line to the listening. While a server song plays, the
 * page renews the window every few seconds (src/lib/serverLineHold.ts), and so does Song DNA's open card:
 * on a thin Wi-Fi a scan at full speed beside a song made it stutter (the user's server, 2026-12-05, when
 * its Wi-Fi sent 5-8 Mbit/s). Nobody listening, the scan runs at full speed.
 *
 * How slowly: a tenth of what the scan got at full speed lately, so a thin line gets a thin scan, kept
 * between PACED_MIN and PACED_MAX; PACED_DEFAULT until a full-speed read has been measured.
 */

/** How long after a listening request starts the scan keeps to the paced rate. */
export const QUIET_MS = 15_000;
/** At most 2 Mbit/s for a scan read inside a window: a small part of a good Wi-Fi. */
export const PACED_MAX = 256 * 1024;
/** At least 256 kbit/s: ffmpeg keeps reading, and a song still gets through in a few minutes. */
export const PACED_MIN = 32 * 1024;
/** 512 kbit/s while the line hasn't been measured yet. */
export const PACED_DEFAULT = 64 * 1024;
/** The share of the line a scan read may take while somebody listens. */
export const LINE_SHARE = 0.1;
/** A full-speed stretch is measured once it has run this long. */
export const MEASURE_MS = 3_000;
/** @deprecated the paced rate follows the line now (pacedRate); kept for callers passing a fixed rate. */
export const PACED_RATE = PACED_MAX;

let lastListen = Number.NEGATIVE_INFINITY;
/** Bytes a second a scan read got at full speed lately; 0 while nothing was measured. */
let lineRate = 0;

/** A listening request to the server starts now. */
export function noteListening(now = Date.now()): void {
  lastListen = now;
}

/** Whether a listening request started a moment ago. */
export function listeningNow(now = Date.now()): boolean {
  return now - lastListen < QUIET_MS;
}

/** A full-speed scan read just got `bytesPerSecond`: the line's rate, smoothed over the last few measures. */
export function noteLineRate(bytesPerSecond: number): void {
  if (!(bytesPerSecond > 0) || !Number.isFinite(bytesPerSecond)) return;
  lineRate = lineRate > 0 ? lineRate * 0.7 + bytesPerSecond * 0.3 : bytesPerSecond;
}

/** The line's rate as measured (bytes a second; 0: not yet). */
export function measuredLineRate(): number {
  return lineRate;
}

/** Forgets the measured rate (the tests). */
export function forgetLineRate(): void {
  lineRate = 0;
}

/** Bytes a second a scan read may take while somebody listens. */
export function pacedRate(): number {
  return lineRate > 0 ? Math.min(PACED_MAX, Math.max(PACED_MIN, lineRate * LINE_SHARE)) : PACED_DEFAULT;
}

/**
 * Pacing for one scan read (stream-proxy.ts): after relaying `bytes`, how many milliseconds to wait so
 * the read keeps to `rate` while `busy`. Outside a window it waits for nothing, forgets what it sent (every
 * window starts afresh rather than paying for the full-speed reads before it) and measures what the line
 * gives at full speed, for the next window's rate. `rate` is a number of bytes a second, or asked for at
 * the start of each window.
 */
export function scanPacer(
  rate: number | (() => number) = pacedRate,
  busy: (now: number) => boolean = listeningNow,
  clock: () => number = Date.now,
  measure: (bytesPerSecond: number) => void = noteLineRate
): (bytes: number) => number {
  let since = 0;
  let sent = 0;
  let pace = 0;
  let freeSince = -1;
  let freeSent = 0;
  return (bytes: number): number => {
    const now = clock();
    if (!busy(now)) {
      sent = 0;
      // The first chunk only starts the clock: it came in before it.
      if (freeSince < 0) {
        freeSince = now;
        freeSent = 0;
        return 0;
      }
      freeSent += bytes;
      if (now - freeSince >= MEASURE_MS) {
        measure(freeSent / ((now - freeSince) / 1000));
        freeSince = now;
        freeSent = 0;
      }
      return 0;
    }
    freeSince = -1;
    if (sent === 0) {
      since = now;
      pace = typeof rate === "function" ? rate() : rate;
    }
    sent += bytes;
    return Math.max(0, since + (sent / pace) * 1000 - now);
  };
}
