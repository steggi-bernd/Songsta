/**
 * Two of Replay's new stories (Codex's concept, docs/REPLAY-KONZEPT.md step 2; the user, 2026-11-27:
 * "setze dich auch an den replay overhaul"): songs back after a long pause, and artists heard for the first
 * time. Both only from history kept far enough back: a gap in what's kept is no pause, and on a fresh install
 * nobody has been met "for the first time". And which of a card's headlines a period gets.
 * Pure and without imports: the computer (electron/stats.ts) and the phone (mobile/src/replayStory.ts) share it.
 */

/** How long a song must have gone unheard before it counts as back. */
export const PAUSE_DAYS = 90;
const DAY = 86_400_000;

export interface PeriodSong {
  id: string;
  title: string;
  artist: string;
  thumb: string;
  ms: number;
  plays: number;
}

export interface Comeback extends PeriodSong {
  /** when it was last heard before the period */
  lastBefore: number;
  /** whole days from then to the period's start: the pause is at least this long */
  days: number;
}

export interface PeriodArtist {
  /** how the history files the artist (lowercase name) */
  key: string;
  name: string;
  thumb?: string;
  ms: number;
}

export interface NewFace extends PeriodArtist {
  /** where the artist stands among the period's artists, by time, 1 = most */
  rank: number;
}

/** Whether what's kept reaches back far enough before the period for "after a pause" and "first time" to be true. */
export function historyReaches(keptSince: number | undefined, periodStart: number): boolean {
  return keptSince !== undefined && keptSince <= periodStart - PAUSE_DAYS * DAY;
}

/** Songs of the period last heard at least PAUSE_DAYS before it began, the longest listened first. */
export function comebacksOf(
  songs: readonly PeriodSong[],
  lastBefore: (id: string) => number | undefined,
  periodStart: number,
  keptSince: number | undefined,
  minMs = 90_000,
  limit = 6
): Comeback[] {
  if (!historyReaches(keptSince, periodStart)) return [];
  const out: Comeback[] = [];
  for (const s of songs) {
    const last = lastBefore(s.id);
    if (last === undefined || s.ms < minMs) continue;
    const days = Math.floor((periodStart - last) / DAY);
    if (days >= PAUSE_DAYS) out.push({ ...s, lastBefore: last, days });
  }
  return out.sort((x, y) => y.ms - x.ms || y.days - x.days).slice(0, limit);
}

/** Artists of the period never heard before it (in what's kept), with real time listened, the most first. */
export function newFacesOf(
  artists: readonly PeriodArtist[],
  heardBefore: (key: string) => boolean,
  periodStart: number,
  keptSince: number | undefined,
  minMs = 5 * 60_000,
  limit = 5
): NewFace[] {
  if (!historyReaches(keptSince, periodStart)) return [];
  return [...artists]
    .filter((a) => a.key && a.key !== "unknown artist")
    .sort((x, y) => y.ms - x.ms)
    .map((a, i) => ({ ...a, rank: i + 1 }))
    .filter((a) => a.ms >= minMs && !heardBefore(a.key))
    .slice(0, limit);
}

/**
 * Which of a card's `count` headlines a period gets: they take turns from one period to the next, so a
 * month never says what the last one said, and opening it again says the same. `period` is the calendar
 * period itself ("2026-11", "2026"), or the last day of a rolling stretch ("2026-12-22"), which turns every
 * day; all of it ("all") keeps the first.
 */
export function variantIndex(category: string, period: string, count: number): number {
  if (count <= 1) return 0;
  const month = /^(\d{4})-(\d{2})$/.exec(period);
  const year = /^(\d{4})$/.exec(period);
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(period);
  const turn = day ? Math.round(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3])) / DAY) : month ? Number(month[1]) * 12 + Number(month[2]) - 1 : year ? Number(year[1]) : null;
  if (turn === null) return 0;
  let offset = 0;
  for (const ch of category) offset += ch.charCodeAt(0);
  return (turn + offset) % count;
}

/** The calendar period a Replay period stands for, at `now`. */
export function periodId(period: "month" | "lastMonth" | "year" | "all", now: Date): string {
  if (period === "all") return "all";
  if (period === "year") return String(now.getFullYear());
  const d = new Date(now.getFullYear(), now.getMonth() - (period === "lastMonth" ? 1 : 0), 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
