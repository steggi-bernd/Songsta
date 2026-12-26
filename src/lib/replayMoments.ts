/**
 * What only a listening history can tell of a stretch (the user, 2026-12-24: "eher personalisierte replays …
 * mit vielen möglichen folien aus denen nur die passendsten angezeigt werden"): the song that came back every
 * day, the longest sitting, who has the mornings and who the nights, the song of this time last year, the one
 * that's gone quiet. Found while the stretch is counted (lib/replayWindow.ts); whether one of them is worth a
 * slide is decided in lib/replayPool.ts.
 *
 * Pure and shared by the computer and the phone. Nothing is guessed: what isn't in the history isn't here.
 */
import type { MonthBucket, TrackEntry } from "../../electron/stats";
import type { Listened, ReplayWindow } from "./replayWindow";
import { bucketPlays } from "./replayStats";

export interface SongRef {
  id: string;
  title: string;
  artist: string;
  album?: string;
  thumb: string;
}

export type DayPart = "morning" | "day" | "evening" | "night";
/** The parts of a day and the hours they begin at. */
export const DAY_PARTS: readonly { part: DayPart; from: number; to: number }[] = [
  { part: "morning", from: 5, to: 11 },
  { part: "day", from: 11, to: 17 },
  { part: "evening", from: 17, to: 22 },
  { part: "night", from: 22, to: 5 },
];
export const partOf = (hour: number): DayPart => DAY_PARTS.find((p) => (p.from < p.to ? hour >= p.from && hour < p.to : hour >= p.from || hour < p.to))!.part;

export interface Moments {
  /** one song's plays on a single day, the day with the most of them */
  oneDay?: { song: SongRef; day: string; times: number };
  /** the song heard on the most different days */
  companion?: { song: SongRef; days: string[] };
  /** the longest time with songs one after another on one device */
  sitting?: { from: number; to: number; songs: number; first: SongRef; last: SongRef };
  /** for each part of the day with music: how long, who led it and the song played most in it */
  parts: { part: DayPart; ms: number; artist: string; artistMs: number; song: SongRef; plays: number }[];
  /** the stretch's first and last song */
  ends?: { first: SongRef & { at: number }; last: SongRef & { at: number } };
  /** the same days a year earlier, and the song played most in them */
  yearAgo?: { firstDay: string; lastDay: string; song: SongRef; plays: number };
  /** played a lot in the half year before, and not once in the stretch */
  missed?: { song: SongRef; plays: number; lastAt: number };
  /** a round number of plays was reached in it, and the song that did */
  milestone?: { n: number; song: SongRef; at: number };
  /** the longest song */
  longest?: { song: SongRef; ms: number };
  /** the longest run of days with music that reaches into the stretch */
  streak?: { days: number; firstDay: string; lastDay: string };
  /** the artist with the most different songs */
  depth?: { artist: string; songs: number; ms: number };
}

const DAY = 86_400_000;
const pad = (n: number): string => String(n).padStart(2, "0");
const keyOf = (at: number): string => {
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const nextDay = (day: string): string => {
  const [y, m, d] = day.split("-").map(Number);
  return keyOf(new Date(y, m - 1, d + 1).getTime());
};
/** The round numbers of plays worth a word. */
export const MILESTONES = [100, 250, 500, 1000, 2500, 5000, 7500, 10_000, 15_000, 20_000, 25_000, 30_000, 40_000, 50_000, 75_000, 100_000, 150_000, 200_000];
/** Songs one after another: this long a break ends a sitting. */
const BREAK_MS = 12 * 60_000;
/** What "gone quiet" needs: this many plays in the half year before, the last of them this long before the stretch. */
const MISSED_PLAYS = 8;
const MISSED_DAYS = 30;

interface Input {
  window: ReplayWindow;
  /** the stretch's listens, with the time each counts for */
  own: readonly { l: Listened; ms: number }[];
  /** every listen kept */
  listens: readonly Listened[];
  /** the stretch's months, and the ones before it */
  inside: readonly MonthBucket[];
  before: readonly MonthBucket[];
  /** every month kept */
  kept: readonly MonthBucket[];
  /** measured time per day, all days kept */
  days: ReadonlyMap<string, number>;
  thumbOf: (id: string) => string;
}

export function momentsOf({ window: w, own, listens, inside, before, kept, days, thumbOf }: Input): Moments {
  const ref = (l: { id: string; title: string; artist: string; album?: string }): SongRef => ({ id: l.id, title: l.title, artist: l.artist, ...(l.album ? { album: l.album } : {}), thumb: thumbOf(l.id) });
  const rows = [...own].sort((a, b) => a.l.at - b.l.at);
  const out: Moments = { parts: [] };

  // Each song's days.
  const songs = new Map<string, { l: Listened; byDay: Map<string, number>; plays: number }>();
  for (const { l } of rows) {
    const s = songs.get(l.id) ?? { l, byDay: new Map<string, number>(), plays: 0 };
    const day = keyOf(l.at);
    s.byDay.set(day, (s.byDay.get(day) ?? 0) + 1);
    s.plays++;
    songs.set(l.id, s);
  }
  for (const s of songs.values()) {
    for (const [day, times] of s.byDay) if (times > (out.oneDay?.times ?? 0)) out.oneDay = { song: ref(s.l), day, times };
    if (s.byDay.size > (out.companion?.days.length ?? 0)) out.companion = { song: ref(s.l), days: [...s.byDay.keys()].sort() };
  }

  // The longest sitting, on one device.
  const byDevice = new Map<string, Listened[]>();
  for (const { l } of rows) {
    const list = byDevice.get(l.device ?? "");
    if (list) list.push(l);
    else byDevice.set(l.device ?? "", [l]);
  }
  for (const list of byDevice.values()) {
    let start = 0;
    let until = -Infinity;
    list.forEach((l, i) => {
      if (l.at > until + BREAK_MS) start = i;
      until = Math.max(l.at, l.at + Math.max(0, l.ms));
      const from = list[start].at;
      if (i - start >= 2 && until - from > (out.sitting ? out.sitting.to - out.sitting.from : 0)) out.sitting = { from, to: until, songs: i - start + 1, first: ref(list[start]), last: ref(l) };
    });
  }

  // Who has which part of the day.
  for (const { part } of DAY_PARTS) {
    const here = rows.filter(({ l }) => partOf(new Date(l.at).getHours()) === part);
    const ms = here.reduce((sum, r) => sum + r.ms, 0);
    if (ms <= 0) continue;
    const people = new Map<string, { name: string; ms: number }>();
    const played = new Map<string, { l: Listened; plays: number; ms: number }>();
    for (const r of here) {
      const key = (r.l.artist || "").toLowerCase();
      if (key && key !== "unknown artist") people.set(key, { name: r.l.artist, ms: (people.get(key)?.ms ?? 0) + r.ms });
      const s = played.get(r.l.id) ?? { l: r.l, plays: 0, ms: 0 };
      played.set(r.l.id, { l: r.l, plays: s.plays + 1, ms: s.ms + r.ms });
    }
    const lead = [...people.values()].sort((a, b) => b.ms - a.ms)[0];
    const song = [...played.values()].sort((a, b) => b.plays - a.plays || b.ms - a.ms)[0];
    if (lead && song) out.parts.push({ part, ms, artist: lead.name, artistMs: lead.ms, song: ref(song.l), plays: song.plays });
  }

  if (rows.length >= 2) {
    const first = rows[0].l;
    const last = rows[rows.length - 1].l;
    if (first.id !== last.id) out.ends = { first: { ...ref(first), at: first.at }, last: { ...ref(last), at: last.at } };
  }

  // The same days a year earlier.
  if (w.period === "week" || w.period === "fourWeeks") {
    const back = (at: number): number => {
      const d = new Date(at);
      return new Date(d.getFullYear() - 1, d.getMonth(), d.getDate()).getTime();
    };
    const from = back(w.from);
    const to = new Date(back(new Date(`${w.lastDay}T12:00:00`).getTime())).setHours(24, 0, 0, 0);
    const then = new Map<string, { l: Listened; plays: number; ms: number }>();
    for (const l of listens) {
      if (l.at < from || l.at >= to) continue;
      const s = then.get(l.id) ?? { l, plays: 0, ms: 0 };
      then.set(l.id, { l, plays: s.plays + 1, ms: s.ms + l.ms });
    }
    const top = [...then.values()].sort((a, b) => b.plays - a.plays || b.ms - a.ms)[0];
    if (top && top.plays >= 2) out.yearAgo = { firstDay: keyOf(from), lastDay: keyOf(to - DAY / 2), song: ref(top.l), plays: top.plays };
  }

  // Gone quiet: not one play of it in the stretch, nor of the same song from another place.
  if (w.period !== "all") {
    const same = (t: { title: string; artist: string }): string => `${t.title}|${t.artist}`.toLowerCase();
    const heard = new Set<string>();
    const heardIds = new Set<string>();
    for (const b of inside)
      for (const [id, t] of Object.entries(b.tracks)) {
        heardIds.add(id);
        heard.add(same(t));
      }
    const since = keyOf(w.from - 183 * DAY).slice(0, 7);
    const loved = new Map<string, TrackEntry & { id: string }>();
    for (const b of before) {
      if (b.month < since) continue;
      for (const [id, t] of Object.entries(b.tracks)) {
        const s = loved.get(id) ?? { ...t, id, plays: 0, ms: 0 };
        s.plays += t.plays;
        s.lastAt = Math.max(s.lastAt, t.lastAt);
        loved.set(id, s);
      }
    }
    const top = [...loved.values()].filter((t) => t.plays >= MISSED_PLAYS && t.lastAt <= w.from - MISSED_DAYS * DAY && !heardIds.has(t.id) && !heard.has(same(t))).sort((a, b) => b.plays - a.plays || b.lastAt - a.lastAt)[0];
    if (top) out.missed = { song: { id: top.id, title: top.title, artist: top.artist, thumb: top.thumb || thumbOf(top.id) }, plays: top.plays, lastAt: top.lastAt };
  }

  // A round number of plays, counted back from today's total: the history itself forgets its oldest listens.
  if (w.running && w.period !== "all") {
    const total = kept.reduce((sum, b) => sum + bucketPlays(b), 0);
    const n = [...MILESTONES].reverse().find((m) => m <= total);
    const at = n === undefined ? -1 : rows.length - 1 - (total - n);
    if (n !== undefined && at >= 0) out.milestone = { n, song: ref(rows[at].l), at: rows[at].l.at };
  }

  for (const { l, ms } of rows) if (ms > (out.longest?.ms ?? 0) && l.ms > 0) out.longest = { song: ref(l), ms };

  // Days in a row, however long before the stretch the run began.
  const heardDays = [...days].filter(([, ms]) => ms > 0).map(([day]) => day).sort();
  let first = 0;
  heardDays.forEach((day, i) => {
    if (i && nextDay(heardDays[i - 1]) !== day) first = i;
    if (day < w.firstDay || day > w.lastDay) return;
    // One that goes on to this day is as long as it is; one that's over counts what it had of this stretch.
    const from = w.running && (day === w.lastDay || nextDay(day) === w.lastDay) ? first : Math.max(first, heardDays.findIndex((d) => d >= w.firstDay));
    if (i - from + 1 > (out.streak?.days ?? 1)) out.streak = { days: i - from + 1, firstDay: heardDays[from], lastDay: day };
  });

  const people = new Map<string, { artist: string; songs: Set<string>; ms: number }>();
  for (const b of inside)
    for (const t of Object.values(b.tracks)) {
      const key = (t.artist || "").toLowerCase();
      if (!key || key === "unknown artist" || t.plays < 1) continue;
      const p = people.get(key) ?? { artist: t.artist, songs: new Set<string>(), ms: 0 };
      p.songs.add(t.title.toLowerCase());
      p.ms += t.ms;
      people.set(key, p);
    }
  const deep = [...people.values()].sort((a, b) => b.songs.size - a.songs.size || b.ms - a.ms)[0];
  if (deep) out.depth = { artist: deep.artist, songs: deep.songs.size, ms: deep.ms };
  return out;
}
