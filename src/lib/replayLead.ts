/**
 * Replay's story of the day (the user's pick A, 2026-12-22): of everything a stretch has to tell, the most
 * striking thing opens it, and never what opened it the day before. Every story is true for the stretch or
 * it isn't in the list; how striking it is, is a number between 0 and about 1. Shared by the computer and the
 * phone; what was shown lately is remembered on the device that showed it.
 */
import { countText } from "./counts";
import { T, textLocale } from "./i18n";
import type { Mover, Movers, ReplayDay, ReplayWindow, RollingPeriod, RollingSummary } from "./replayWindow";
import { variantIndex } from "./replayStories";
import { replayHeadline } from "./replayVariants";

export type LeadKind =
  | "night"
  | "morning"
  | "newArtist"
  | "newSong"
  | "comeback"
  | "albumRun"
  | "repeat"
  | "bigDay"
  | "everyDay"
  | "climber"
  | "more"
  | "less"
  | "tempo"
  | "places"
  | "varied"
  | "loyal"
  | "plain";

/** Whose picture goes with a story. */
export interface LeadPicture {
  song?: { id: string; title: string; artist: string; thumb: string };
  album?: { name: string; artist: string };
  artist?: string;
}

export interface LeadStory {
  kind: LeadKind;
  weight: number;
  headline: string;
  body: string;
  picture?: LeadPicture;
  /** the day it's about, "2026-12-20" */
  day?: string;
}

const MIN = 60_000;
const share = (part: number, whole: number): number => (whole > 0 ? part / whole : 0);
const percent = (x: number): number => Math.round(x * 100);
const clamp = (x: number, max = 1): number => Math.max(0, Math.min(max, x));

/** "38 min", "4.2 hrs". */
export function listenedTime(ms: number): string {
  const h = ms / 3_600_000;
  if (h < 1) return T("{minutes} min", { minutes: Math.round(ms / MIN) });
  return T("{hours} hrs", { hours: hoursText(ms) });
}

/** The hours alone, one decimal under ten. */
export function hoursText(ms: number): string {
  const h = ms / 3_600_000;
  return h < 10 ? h.toLocaleString(textLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : Math.round(h).toLocaleString(textLocale());
}

const noon = (day: string): Date => new Date(`${day}T12:00:00`);
/** "Sunday, 20 December", with its year when it isn't this one */
export const dayText = (day: string): string => noon(day).toLocaleDateString(textLocale(), { weekday: "long", day: "numeric", month: "long", ...(noon(day).getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });

/** "16.–22. Dezember", "23. Dez. 2025 – 22. Dez. 2026": the year only where it isn't this one, or differs. */
export function rangeText(firstDay: string, lastDay: string, now = new Date()): string {
  const a = noon(firstDay);
  const b = noon(lastDay);
  const years = a.getFullYear() !== b.getFullYear() || b.getFullYear() !== now.getFullYear();
  const options: Intl.DateTimeFormatOptions = { day: "numeric", month: years ? "short" : "long", ...(years ? { year: "numeric" } : {}) };
  try {
    const format = new Intl.DateTimeFormat(textLocale(), options) as Intl.DateTimeFormat & { formatRange?: (a: Date, b: Date) => string };
    // The phone's JavaScript engine has no ranges.
    if (typeof format.formatRange === "function") return format.formatRange(a, b);
  } catch {
    /* both days by themselves, below */
  }
  // Big type breaks between the two days, not inside one.
  const one = (d: Date, year: boolean): string => d.toLocaleDateString(textLocale(), { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) }).replace(/ /g, "\u00a0");
  return `${one(a, a.getFullYear() !== b.getFullYear())}\u00a0– ${one(b, years)}`;
}

/** A sentence that ends in "2,6 Std." needs no second full stop. */
const oneStop = (text: string): string => text.replace(/\.\.$/, ".");

/**
 * What a stretch is called: on its pill, over its story and on its ticket, over its album. Week, Month and Year are
 * their names, counted back from today (the user, 2026-12-26: "immer die letzten 7 tage von dem tag an dem man das
 * replay öffnet"); `counted` says so where there's room for it.
 */
export function periodNames(period: RollingPeriod): { pill: string; own: string; album: string; counted?: string } {
  if (period === "week") return { pill: T("replay.week"), own: T("Your week"), album: T("Album of the week"), counted: T("Last 7 days") };
  if (period === "fourWeeks") return { pill: T("replay.month"), own: T("Your month"), album: T("Album of the month"), counted: T("Last 4 weeks") };
  if (period === "twelveMonths") return { pill: T("replay.year"), own: T("Your year"), album: T("Album of the year"), counted: T("Last 12 months") };
  return { pill: T("All time"), own: T("All of it"), album: T("Album of all time") };
}

/** The stretch's own name for lines that take turns: another one every day. All of it counts by today. */
export const windowId = (w: ReplayWindow): string => w.lastDay;

/** Against the stretch before: which way, and by how much; nothing when either is too little to compare. */
export function changeOf(now: number, before: number | undefined, enough: number): { way: "up" | "down" | "same"; percent: number; by: number } | null {
  if (before === undefined || before < enough || now < enough / 2) return null;
  const by = now - before;
  const p = Math.round((by / before) * 100);
  return { way: p >= 3 ? "up" : p <= -3 ? "down" : "same", percent: Math.abs(p), by: Math.abs(by) };
}

/** Beats a minute on average, by time; undefined while less than half of the time is measured. */
export function averageTempo(songs: readonly { id: string; ms: number }[], bpmOf: (id: string) => number | undefined): number | undefined {
  let all = 0;
  let known = 0;
  let sum = 0;
  for (const s of songs) {
    all += s.ms;
    const bpm = bpmOf(s.id);
    if (!bpm || bpm <= 0) continue;
    known += s.ms;
    sum += bpm * s.ms;
  }
  return known > 0 && known >= all / 2 ? sum / known : undefined;
}

const sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0);

/** Every story the stretch has, the most striking first; the plain one is always among them, last. */
export function leadStories(s: RollingSummary, more: { tempo?: number; tempoBefore?: number; here: string } = { here: T("This computer") }): LeadStory[] {
  if (s.totalMs <= 0) return [];
  const id = windowId(s.window);
  const out: LeadStory[] = [];
  const say = (kind: LeadKind, weight: number, headlines: string[], body: string, rest: Partial<LeadStory> = {}): void => {
    out.push({ kind, weight, headline: headlines[variantIndex(kind, id, headlines.length)], body: oneStop(body), ...rest });
  };
  const topArtist = s.artists[0];
  const hourSum = sum(s.hours);

  const night = share(sum(s.hours.slice(22)) + sum(s.hours.slice(0, 5)), hourSum);
  if (night >= 0.3 && night * s.totalMs >= 45 * MIN) say("night", 0.55 + night * 0.5, [T("Night shift."), T("It got going after ten.")], T("{share}% of your music played between 22:00 and 5:00.", { share: percent(night) }));
  const morning = share(sum(s.hours.slice(5, 10)), hourSum);
  if (morning >= 0.3 && morning * s.totalMs >= 45 * MIN) say("morning", 0.5 + morning * 0.5, [T("The first song came early.")], T("{share}% of your music played between 5:00 and 10:00.", { share: percent(morning) }));

  const face = s.newFaces[0];
  if (face && face.ms >= 10 * MIN)
    say("newArtist", 0.6 + clamp((6 - face.rank) / 12, 0.4) + clamp(share(face.ms, s.totalMs), 0.2), [T("{artist} is new to your ears.", { artist: face.name }), T("Say hello to {artist}.", { artist: face.name })], T("Heard for the first time, and {time} already.", { time: listenedTime(face.ms) }), { picture: { artist: face.name } });

  const fresh = [...s.fresh].sort((a, b) => b.plays - a.plays)[0];
  if (fresh && fresh.plays >= 4 && s.window.period !== "all") say("newSong", 0.55 + clamp(fresh.plays / 40, 0.35), [T("“{song}” moved right in.", { song: fresh.title })], T("New here, and {plays} already.", { plays: times(fresh.plays) }), { picture: { song: fresh } });

  const back = [...s.comebacks].sort((a, b) => b.plays - a.plays || b.days - a.days)[0];
  if (back) say("comeback", 0.55 + clamp(back.days / 1500, 0.2) + clamp(back.plays / 30, 0.2), [T("“{song}” is back.", { song: back.title })], T("Not heard for {days} days, and now {plays}.", { days: back.days.toLocaleString(textLocale()), plays: times(back.plays) }), { picture: { song: back } });

  const run = s.albumRun;
  if (run) {
    const at = new Date(run.at);
    const day = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
    say("albumRun", 0.5 + clamp(run.songs / 30, 0.35), [T("“{album}” in one go.", { album: run.name })], T("{date}: {songs}, one after the other.", { date: dayText(day), songs: countText(run.songs, "song") }), { picture: { album: { name: run.name, artist: run.artist } }, day });
  }

  const top = s.topPlayed[0];
  const topShare = share(top?.plays ?? 0, s.plays);
  if (top && top.plays >= 6 && topShare >= 0.08 && top.plays > (s.topPlayed[1]?.plays ?? 0)) say("repeat", 0.45 + clamp(topShare * 1.5, 0.45), [T("“{song}” on repeat.", { song: top.title })], T("{plays}, more than any other song.", { plays: times(top.plays) }), { picture: { song: top } });

  const active = s.days.filter((d) => d.ms > 0);
  const best = active.reduce<{ date: string; ms: number } | null>((b, d) => (!b || d.ms > b.ms ? d : b), null);
  const middle = active.map((d) => d.ms).sort((a, b) => a - b)[Math.floor(active.length / 2)] ?? 0;
  if (best && active.length >= 3 && best.ms >= 90 * MIN && best.ms >= middle * 2.2) say("bigDay", 0.45 + clamp(best.ms / middle / 14, 0.4), [T("One day gave it all.")], T("{date}: {time} on that day alone.", { date: dayText(best.date), time: listenedTime(best.ms) }), { day: best.date });
  if (s.window.period !== "all" && s.window.days <= 28 && active.length >= s.window.days) say("everyDay", s.window.days > 7 ? 0.95 : 0.5, [T("Not a day without music.")], T("Something played on all {days} days.", { days: s.window.days }));

  const climb = climberOf(s);
  if (climb) say("climber", 0.55 + clamp((climb.from ? climb.from - climb.to : 10) / 25, 0.4), [T("{artist} is on the way up.", { artist: climb.name })], s.window.period === "fourWeeks"
      ? climb.from ? T("From number {from} to number {to}, week by week.", { from: climb.from, to: climb.to }) : T("From nowhere to number {to}, week by week.", { to: climb.to })
      : T("From number {from} to number {to}.", { from: climb.from!, to: climb.to }), { picture: { artist: climb.name } });

  const amount = changeOf(s.totalMs, s.before?.totalMs, 60 * MIN);
  if (amount?.way === "up" && amount.percent >= 30 && amount.by >= 60 * MIN) say("more", 0.45 + clamp(amount.percent / 400, 0.35), [T("More music than before.")], T("{time}, {percent}% more than in the same time before.", { time: listenedTime(s.totalMs), percent: amount.percent.toLocaleString(textLocale()) }));
  if (amount?.way === "down" && amount.percent >= 40) say("less", 0.3, [T("A quieter stretch.")], T("{time}, {percent}% less than in the same time before.", { time: listenedTime(s.totalMs), percent: amount.percent }));

  if (more.tempo && more.tempoBefore && Math.abs(more.tempo - more.tempoBefore) >= 6) {
    const faster = more.tempo > more.tempoBefore;
    say("tempo", 0.45 + clamp(Math.abs(more.tempo - more.tempoBefore) / 60, 0.35), [faster ? T("Faster than before.") : T("Down a gear.")], T("{bpm} BPM on average, {before} before.", { bpm: Math.round(more.tempo), before: Math.round(more.tempoBefore) }));
  }

  const played = sum(s.devices.map((d) => d.ms));
  if (s.devices.length > 1 && share(s.devices[1].ms, played) >= 0.2) say("places", 0.4 + clamp(share(s.devices[1].ms, played) * 0.6, 0.3), [T("Music in more than one place.")], s.devices.slice(0, 3).map((d) => `${d.name || more.here}: ${T("{n}%", { n: percent(share(d.ms, played)) })}`).join(" · "));

  if (s.plays >= 25 && share(s.counts.tracks, s.plays) >= 0.8) say("varied", 0.45 + clamp((share(s.counts.tracks, s.plays) - 0.8) * 1.5, 0.3), [T("Hardly a song twice.")], `${countText(s.counts.tracks, "song")} · ${countText(s.plays, "play")}`);

  const lead = share(topArtist?.ms ?? 0, s.totalMs);
  if (topArtist && lead >= 0.2 && topArtist.ms >= 30 * MIN) say("loyal", 0.4 + clamp(lead, 0.5), [T("{artist} carried you through.", { artist: topArtist.name }), T("{artist}, above all.", { artist: topArtist.name })], T("{share}% of your music: {time}.", { share: percent(lead), time: listenedTime(topArtist.ms) }), { picture: { artist: topArtist.name } });

  out.sort((a, b) => b.weight - a.weight);
  out.push({ kind: "plain", weight: 0, headline: replayHeadline("intro", id), body: topArtist ? oneStop(T("Played the most: {artist}, {time}.", { artist: topArtist.name, time: listenedTime(topArtist.ms) })) : listenedTime(s.totalMs), ...(topArtist ? { picture: { artist: topArtist.name } } : {}) });
  return out;
}

/** "3 plays": how often, as every list of the app counts it. */
const times = (n: number): string => countText(n, "play");

/** Who went up: over the four weeks by their halves, else against the stretch before. */
function climberOf(s: RollingSummary): { name: string; from: number | null; to: number } | null {
  const m = s.movers && climberIn(s.movers);
  if (m && (m.from === null || m.from - m.to! >= 2)) return { name: m.name, from: m.from, to: m.to! };
  if (s.window.period === "fourWeeks" || !s.before?.detailed || s.before.totalMs < 60 * MIN) return null;
  const then = new Map(s.before.artists.map((a, i) => [a.name.toLowerCase(), i + 1]));
  let best: { name: string; from: number | null; to: number; gain: number } | null = null;
  s.artists.slice(0, 5).forEach((a, i) => {
    const from = then.get(a.name.toLowerCase()) ?? null;
    // Not among the fifty kept of the stretch before: that's a new face's story, unless they were known.
    if (from === null || a.ms < 20 * MIN) return;
    const gain = from - (i + 1);
    if (gain >= 3 && gain > (best?.gain ?? 0)) best = { name: a.name, from, to: i + 1, gain };
  });
  return best;
}

/** What opened a stretch on the last days, the newest first. */
export type LeadsShown = { day: string; kind: LeadKind }[];

/**
 * Which story opens today: the most striking one that wasn't there yesterday, one from two or three days ago
 * only if it's clearly ahead. The same day keeps its story while it's still true.
 */
export function leadToday(stories: readonly LeadStory[], shown: LeadsShown, today: string): { first: number; shown: LeadsShown } {
  if (!stories.length) return { first: 0, shown };
  const now = shown.find((x) => x.day === today);
  const kept = now ? stories.findIndex((x) => x.kind === now.kind) : -1;
  if (kept >= 0) return { first: kept, shown };
  const earlier = shown.filter((x) => x.day < today).sort((a, b) => b.day.localeCompare(a.day));
  const tired = (kind: LeadKind): number => {
    const i = earlier.findIndex((x) => x.kind === kind);
    return i < 0 ? 1 : i === 0 ? 0 : i === 1 ? 0.6 : i === 2 ? 0.8 : 1;
  };
  let first = 0;
  let best = -1;
  stories.forEach((x, i) => {
    const score = (x.weight + 0.01) * tired(x.kind);
    if (score > best) {
      best = score;
      first = i;
    }
  });
  return { first, shown: [{ day: today, kind: stories[first].kind }, ...earlier].slice(0, 5) };
}

/* ------------------------------------------------------------- the year in chapters */

export type Season = "winter" | "spring" | "summer" | "autumn";
export interface Chapter {
  season: Season;
  /** the first and one past the last of the stretch's months in it */
  from: number;
  to: number;
  ms: number;
  album?: { name: string; artist?: string; thumb?: string; ms: number };
}
export const seasonName = (s: Season): string => ({ winter: T("Winter"), spring: T("Spring"), summer: T("Summer"), autumn: T("Autumn") })[s];
const NORTH: Season[] = ["winter", "winter", "spring", "spring", "spring", "summer", "summer", "summer", "autumn", "autumn", "autumn", "winter"];
const SOUTH = /^(Australia\/|Antarctica\/|Pacific\/(Auckland|Fiji|Tongatapu|Apia)|Africa\/(Johannesburg|Harare|Maputo|Windhoek|Lusaka)|America\/(Sao_Paulo|Bahia|Recife|Fortaleza|Belem|Manaus|Cuiaba|Campo_Grande|Porto_Velho|Rio_Branco|Buenos_Aires|Argentina|Montevideo|Asuncion|Santiago|La_Paz|Lima|Punta_Arenas))/;

/** The season of a month (0–11), the other way round south of the equator. */
export function seasonOf(month: number, zone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone ?? ""; } catch { return ""; } })()): Season {
  return NORTH[SOUTH.test(zone) ? (month + 6) % 12 : month];
}

/** The twelve months as runs of one season each, with the album of each. */
export function chaptersOf(s: RollingSummary, zone?: string): Chapter[] {
  const out: Chapter[] = [];
  const albums: Map<string, NonNullable<Chapter["album"]>>[] = [];
  s.monthRows.forEach((m, i) => {
    const season = seasonOf(Number(m.month.slice(5)) - 1, zone);
    let c = out[out.length - 1];
    if (!c || c.season !== season) {
      c = { season, from: i, to: i, ms: 0 };
      out.push(c);
      albums.push(new Map());
    }
    c.to = i + 1;
    c.ms += m.ms;
    if (m.album) {
      const map = albums[albums.length - 1];
      const key = `${m.album.name}|${m.album.artist ?? ""}`.toLowerCase();
      const a = map.get(key) ?? { ...m.album, ms: 0 };
      a.ms += m.album.ms;
      map.set(key, a);
    }
  });
  out.forEach((c, i) => {
    c.album = [...albums[i].values()].sort((a, b) => b.ms - a.ms)[0];
  });
  return out;
}

/** What the twelve months say over their columns, or null: too little of the year has music. */
export function chaptersText(s: RollingSummary, chapters: readonly Chapter[]): { headline: string; body: string } | null {
  const heard = s.monthRows.filter((m) => m.ms > 0);
  if (heard.length < 3) return null;
  const longest = heard.reduce((a, b) => (b.ms > a.ms ? b : a));
  const month = noon(`${longest.month}-15`).toLocaleDateString(textLocale(), { month: "long" });
  const albums = new Set(chapters.map((c) => c.album?.name.toLowerCase()).filter(Boolean));
  const full = new Set(chapters.filter((c) => c.ms > 0 && c.album).map((c) => c.season)).size === 4 && albums.size >= 4;
  return {
    headline: full ? T("Four seasons, four albums.") : T("Your year, month by month."),
    body: oneStop(longest.album
      ? T("{month} was your longest month: {time}, above all with {album}.", { month, time: listenedTime(longest.ms), album: longest.album.name })
      : T("{month} was your longest month: {time}.", { month, time: listenedTime(longest.ms) })),
  };
}

/* ------------------------------------------------------------------- four weeks */

/** Who the four weeks took furthest up, into the top five. */
export function climberIn(m: Movers): Mover | undefined {
  return m.risers.find((r) => r.to !== null && r.to <= 5 && (r.from === null || r.from > r.to));
}

/** What the four weeks say over their lines. */
export function moversHeadline(m: Movers): string {
  const up = climberIn(m);
  if (up) return up.from === null ? T("{artist} came from nowhere to number {rank}.", { artist: up.name, rank: up.to! }) : T("{artist} climbed to number {rank}.", { artist: up.name, rank: up.to! });
  if (m.back[0]) return T("{artist} is back.", { artist: m.back[0].name });
  if (m.quieter[0]) return T("It got quieter around {artist}.", { artist: m.quieter[0].name });
  return T("Your top five held their places.");
}
/** What's said of one of them: the places in the first and the last week, else the time in each half. */
export function moverText(kind: "riser" | "back" | "quieter", m: Mover): string {
  if (kind === "back") return T("nothing in the first two weeks, then {time}", { time: listenedTime(m.lateMs) });
  const { from, to } = m;
  if (kind === "riser" && to !== null && from === null) return T("from nowhere to number {to}", { to });
  if (kind === "quieter" && from !== null && to === null) return T("number {from} at first, lately not at all", { from });
  if (from !== null && to !== null && (kind === "riser" ? to < from : to > from)) return T("from number {from} to number {to}", { from, to });
  return `${listenedTime(m.earlyMs)} → ${listenedTime(m.lateMs)}`;
}

/** "Wed 16": a day under its bar. */
export const dayLabel = (d: Pick<ReplayDay, "date">): { weekday: string; day: number } => {
  const at = noon(d.date);
  return { weekday: at.toLocaleDateString(textLocale(), { weekday: "short" }).replace(/\.$/, ""), day: at.getDate() };
};
