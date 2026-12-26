/**
 * The sleep timer: the music pauses in so many minutes, any number somebody chooses. On this phone the
 * player itself holds it and goes quiet over the last seconds (PlaybackService.kt), so it works with the
 * app gone too. Music on another device is paused from here, as long as the app runs. Pure, for tests.
 */

export const SLEEP_CHOICES = [15, 30, 45, 60, 90];
export const SLEEP_LEAST = 1;
export const SLEEP_MOST = 12 * 60;
/** Minus and plus go to the next of these. */
const STEP = 5;
/** Steering another device, the app may have slept past the moment: later than this it's morning, and nobody wants a pause any more. */
const TOO_LATE_MS = 60_000;

export const sleepMinutes = (value: number): number => Math.min(SLEEP_MOST, Math.max(SLEEP_LEAST, Math.round(value) || SLEEP_LEAST));

/** One press on plus or minus: the next step of five up or down, never below the smallest. */
export function sleepStep(minutes: number, up: boolean): number {
  const next = up ? Math.floor(minutes / STEP) * STEP + STEP : Math.ceil(minutes / STEP) * STEP - STEP;
  return Math.min(SLEEP_MOST, Math.max(STEP, next));
}

/** What was typed, as minutes; null for nothing usable. */
export function typedMinutes(text: string): number | null {
  const value = Number(text.trim());
  return text.trim() && Number.isFinite(value) && value >= SLEEP_LEAST ? sleepMinutes(value) : null;
}

/** Whole minutes left, a begun one counted; 0 when it isn't set or is over. */
export const minutesLeft = (sleepAt: number | null, now: number): number => (sleepAt && sleepAt > now ? Math.ceil((sleepAt - now) / 60_000) : 0);

/**
 * What becomes of the timer now: it waits; it stops the music; or it's just over, since the music was paused
 * when it was up (played again later, that's a new start).
 */
export function sleepDue(o: { sleepAt: number | null; now: number; wasPlaying: boolean; steering: boolean }): "wait" | "stop" | "over" {
  if (!o.sleepAt || o.now < o.sleepAt) return "wait";
  return o.wasPlaying && !(o.steering && o.now - o.sleepAt > TOO_LATE_MS) ? "stop" : "over";
}
