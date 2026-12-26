/**
 * Replay's slides to choose from (the user, 2026-12-24: "eher personalisierte replays. also mit vielen
 * möglichen folien aus denen nur die passendsten angezeigt werden"): about forty things a stretch can tell.
 * Each says how striking it is here and now (0 to about 1); the few best come into the story, never two about
 * the same thing, and one from yesterday steps back for another. The rest waits behind the ticket.
 *
 * What a slide says is made here, for the ones with a drawing of their own (the charts of the week, the year,
 * the clock …) only whether they fit; how it's drawn is the screens' (views/ReplayView.tsx, mobile's
 * screens/ReplayScreen.tsx). Pure and shared by the computer and the phone.
 */
import { countText } from "./counts";
import { enoughGenreCoverage } from "./genreProfile";
import { T, textLocale } from "./i18n";
import { changeOf, dayText, hoursText, listenedTime, rangeText, type LeadKind, type LeadStory } from "./replayLead";
import type { ReplayFacts } from "./replayLines";
import type { DayPart, SongRef } from "./replayMoments";
import type { RollingPeriod, RollingSummary } from "./replayWindow";

/** Drawn by the screens themselves. */
export const CHARTS = ["movers", "chapters", "album", "comeback", "clock", "pulse", "weekday", "rhythm", "calendar", "faces", "newFace", "fresh", "genres", "sound", "decades"] as const;
/** Told with a picture, a number, two songs side by side or a few bars. */
export const TOLD = ["repeat", "oneDay", "companion", "newSong", "albumRun", "sitting", "bigDay", "streak", "more", "less", "night", "morning", "dayparts", "loyal", "depth", "climber", "varied", "missed", "yearAgo", "tempo", "mood", "places", "span", "liked", "ends", "milestone", "longest"] as const;
export type ChartId = (typeof CHARTS)[number];
export type ToldId = (typeof TOLD)[number];
export type SlideId = ChartId | ToldId;

export interface Figure {
  value: number;
  format: (value: number) => string;
  /** in capitals, under it */
  label: string;
}
export interface DayMark {
  date: string;
  ms: number;
  on: boolean;
}
export type Picture = { song: SongRef } | { album: { name: string; artist: string } } | { artist: string };
/** What stands under a told slide's words. */
export type Drawing =
  | { kind: "card"; picture?: Picture; figure?: Figure; days?: DayMark[]; /** 0–1: a ring around the picture */ share?: number; covers?: SongRef[] }
  | { kind: "sides"; items: { label: string; note?: string; picture: Picture }[] }
  | { kind: "bars"; rows: { label: string; share: number; text: string; strong?: boolean }[] };

export interface Told {
  headline: string;
  body: string;
  drawing: Drawing;
  /** the songs its button plays */
  play?: SongRef[];
}

export interface SlideChoice {
  id: SlideId;
  weight: number;
  /** what it's about: two slides with one of these in common don't both come */
  about: string[];
  told?: Told;
}

/** A song as the stretch counts it: another device's has an id of its own. */
export type SongRow = Pick<SongRef, "id" | "title" | "artist">;
const nameOf = (t: SongRow): string => `${t.title}|${t.artist}`.toLowerCase();
/** This device's song for a counted one: the same one by its id, else the one with its title and artist. */
export function songsByRow<X extends SongRow>(tracks: Iterable<X>): (row: SongRow) => X | undefined {
  const ids = new Map<string, X>();
  const names = new Map<string, X>();
  for (const t of tracks) {
    ids.set(t.id, t);
    if (!names.has(nameOf(t))) names.set(nameOf(t), t);
  }
  return (row) => names.get(nameOf(row)) ?? ids.get(row.id);
}

export interface PoolInput {
  summary: RollingSummary;
  /** the stretch's stories (lib/replayLead.ts): their words serve here too */
  stories: readonly LeadStory[];
  facts: ReplayFacts;
  /** what the library and the sound analysis know of a song */
  bpmOf?: (row: SongRow) => number | undefined;
  energyOf?: (row: SongRow) => number | undefined;
  /** the energies between the library's calm, middle and lively thirds; none while too little is measured */
  thirds?: [number, number];
  yearOf?: (row: SongRow) => number | undefined;
  /** whether a song is one of the liked ones; not given while they're too few to say anything */
  liked?: (row: SongRow) => boolean;
  /** a song's album and picture here */
  songOf?: (row: SongRow) => SongRef | undefined;
  /** what this device is called */
  here: string;
}

const MIN = 60_000;
const share = (part: number, whole: number): number => (whole > 0 ? part / whole : 0);
const up = (x: number, max: number): number => Math.max(0, Math.min(max, x));
const pct = (x: number): number => Math.round(x * 100);
const whole = (n: number): string => Math.round(n).toLocaleString(textLocale());
const clock = (at: number): string => `${String(new Date(at).getHours()).padStart(2, "0")}:${String(new Date(at).getMinutes()).padStart(2, "0")}`;
const dayOf = (at: number): string => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const shortDay = (at: number): string => new Date(at).toLocaleDateString(textLocale(), { day: "numeric", month: "short" });
const oneStop = (text: string): string => text.replace(/\.\.$/, ".");
const plays = (n: number): string => countText(n, "play");
const partName = (p: DayPart): string => ({ morning: T("Morning"), day: T("Daytime"), evening: T("Evening"), night: T("Night") })[p];
const about = (s: SongRef): string => `song:${s.id}`;
const by = (artist: string): string => `artist:${artist.toLowerCase()}`;

/** Every slide the stretch could show, the most striking first. */
export function slidePool(input: PoolInput): SlideChoice[] {
  const { summary: s, facts: f, stories, here } = input;
  if (s.totalMs <= 0) return [];
  const { period } = s.window;
  const m = s.moments;
  const out: SlideChoice[] = [];
  const chart = (id: ChartId, weight: number, ...on: string[]): void => void out.push({ id, weight, about: on });
  const tell = (id: ToldId, weight: number, on: string[], headline: string, body: string, drawing: Drawing, play?: SongRef[]): void => void out.push({ id, weight, about: on, told: { headline, body: oneStop(body), drawing, ...(play?.length ? { play } : {}) } });
  const lead = (kind: LeadKind): LeadStory | undefined => stories.find((x) => x.kind === kind);
  const count = (value: number, label: string): Figure => ({ value, format: whole, label });
  const hours = (ms: number): Figure => (ms < 60 * MIN ? { value: ms / MIN, format: whole, label: T("MINUTES") } : { value: ms, format: hoursText, label: T("HOURS") });
  const active = s.days.filter((d) => d.ms > 0);
  /** the stretch's days with the ones a slide is about lit, while there are few enough to see */
  const marks = (on: (day: string) => boolean): DayMark[] | undefined => (s.dayRows.length ? s.dayRows.map((d) => ({ date: d.date, ms: d.ms, on: on(d.date) })) : undefined);
  const songOf = (row: SongRow): SongRef => input.songOf?.(row) ?? s.tracks.find((t) => t.id === row.id) ?? { id: row.id, title: row.title, artist: row.artist, thumb: "" };

  /* ---- the ones with a drawing of their own ---- */

  if (s.movers?.lines.length) chart("movers", 0.74 + (s.movers.risers.length ? 0.12 : 0) + (s.movers.back.length ? 0.08 : 0), "movers");
  if (period === "twelveMonths" && s.monthRows.filter((r) => r.ms > 0).length >= 3) chart("chapters", 0.92, "months");
  const album = s.albums[0];
  if (album && album.plays >= 2) chart("album", 0.46 + up(f.topAlbumShare * 0.9, 0.35) + (f.albumTracks >= 4 && f.albumCompletion >= 0.8 ? 0.12 : 0), `album:${album.name.toLowerCase()}`);
  const back = s.comebacks[0];
  if (back) chart("comeback", 0.55 + up(back.days / 1500, 0.2) + up(back.plays / 30, 0.2), `song:${back.id}`);
  const hourSum = s.hours.reduce((a, b) => a + b, 0);
  if (hourSum > 0) {
    const four = Math.max(...s.hours.map((_, h) => [0, 1, 2, 3].reduce((sum, i) => sum + s.hours[(h + i) % 24], 0)));
    chart("clock", 0.3 + up((share(four, hourSum) - 0.3) * 0.7, 0.35), "hours");
  }
  if (period !== "week" && active.length > 2) {
    chart("pulse", 0.32 + up(f.activeDays / Math.max(1, f.periodDays) / 6, 0.12), "days");
    chart("weekday", 0.3 + up(f.weekdayTopTwoDiff * 2.5, 0.35), "weekdays");
    if (f.activeDays >= 4) chart("rhythm", 0.28 + up(Math.abs(f.weekendShare - 0.5) * 1.3, 0.4), "weekdays");
  }
  chart("calendar", period === "all" ? 0.62 : period === "twelveMonths" ? 0.5 : 0.2, "days");
  if (s.artists.length >= 2) chart("faces", 0.6, "people");
  const face = s.newFaces[0];
  if (face && period !== "all") chart("newFace", 0.5 + up((6 - face.rank) / 12, 0.4) + up(share(face.ms, s.totalMs), 0.2), by(face.name));
  if (period !== "all" && s.freshCount >= 3) chart("fresh", 0.34 + up(f.firstListensRatio * 0.5, 0.4), "fresh");
  if (enoughGenreCoverage(f.genreCoverage * s.totalMs, s.totalMs) && f.distinctGenres > 0) chart("genres", 0.4 + up(f.topGenreShare * 0.45, 0.3) + (f.topGenreNew ? 0.25 : 0), "genres", "sound");
  if (f.formatCoverage > 0 || f.sourceCoverage > 0) chart("sound", 0.24 + (f.formatCoverage >= 0.5 ? up(f.hiresShare * 0.4, 0.25) : 0), "sound");
  if (f.yearCoverage >= 0.6 && f.distinctDecades >= 2) chart("decades", 0.34 + up(f.distinctDecades / 25, 0.2) + up((f.topDecadeShare - 0.4) * 0.4, 0.15), "years");

  /* ---- songs ---- */

  const repeat = lead("repeat");
  const top = s.topPlayed[0];
  if (repeat && top) tell("repeat", repeat.weight, [about(top)], repeat.headline, repeat.body, { kind: "card", picture: { song: top }, figure: count(top.plays, T("PLAYS")) }, [top]);

  const one = m.oneDay;
  if (one && one.times >= 4) tell("oneDay", 0.5 + up((one.times - 4) / 14, 0.4), [about(one.song)], T("“{song}”, again and again.", { song: one.song.title }), T("{date}: {plays} on that day alone.", { date: dayText(one.day), plays: plays(one.times) }), { kind: "card", picture: { song: one.song }, figure: count(one.times, T("ON ONE DAY")), days: marks((d) => d === one.day) }, [one.song]);

  const friend = m.companion;
  if (friend && friend.days.length >= (period === "week" ? 4 : 5) && friend.days.length >= active.length * 0.35)
    tell("companion", 0.44 + up(share(friend.days.length, active.length) * 0.45, 0.45), [about(friend.song)], T("“{song}” was nearly always there.", { song: friend.song.title }), T("Played on {days} of your {count} days with music.", { days: friend.days.length, count: active.length }), { kind: "card", picture: { song: friend.song }, figure: count(friend.days.length, T("DAYS")), days: marks((d) => friend.days.includes(d)) }, [friend.song]);

  const moved = lead("newSong");
  if (moved?.picture?.song) {
    const song = moved.picture.song;
    const n = s.fresh.find((t) => t.id === song.id)?.plays ?? 0;
    tell("newSong", moved.weight, [about(song)], moved.headline, moved.body, { kind: "card", picture: { song }, figure: count(n, T("PLAYS")) }, [song]);
  }

  const gone = m.missed;
  if (gone && period !== "week") tell("missed", 0.52 + up(gone.plays / 90, 0.3), [about(gone.song)], T("“{song}” has gone quiet.", { song: gone.song.title }), T("{plays} in the months before, and not one since {date}.", { plays: plays(gone.plays), date: new Date(gone.lastAt).toLocaleDateString(textLocale(), { day: "numeric", month: "long" }) }), { kind: "card", picture: { song: gone.song } }, [gone.song]);

  const past = m.yearAgo;
  if (past) tell("yearAgo", 0.66 + up(past.plays / 60, 0.2), [about(past.song)], T("This time last year: “{song}”.", { song: past.song.title }), T("{range}: {plays}.", { range: rangeText(past.firstDay, past.lastDay), plays: plays(past.plays) }), { kind: "card", picture: { song: past.song }, figure: count(past.plays, T("PLAYS BACK THEN")) }, [past.song]);

  if (m.milestone) tell("milestone", 0.8, [about(m.milestone.song)], T("Play number {count}.", { count: whole(m.milestone.n) }), T("It was “{song}” by {artist}, on {date}.", { song: m.milestone.song.title, artist: m.milestone.song.artist, date: dayText(dayOf(m.milestone.at)) }), { kind: "card", picture: { song: m.milestone.song } }, [m.milestone.song]);

  const long = m.longest;
  if (long && long.ms >= 8 * MIN) tell("longest", 0.34 + up((long.ms / MIN - 8) / 40, 0.3), [about(long.song)], T("{minutes} minutes, one song.", { minutes: Math.round(long.ms / MIN) }), T("“{song}” by {artist} was the longest you played.", { song: long.song.title, artist: long.song.artist }), { kind: "card", picture: { song: long.song } }, [long.song]);

  if (m.ends) tell("ends", period === "twelveMonths" ? 0.52 : period === "fourWeeks" ? 0.38 : 0.3, [], T("From the first song to the latest."), T("What was in between is the rest of this Replay."), { kind: "sides", items: [{ label: T("The first"), note: shortDay(m.ends.first.at), picture: { song: m.ends.first } }, { label: T("The latest"), note: shortDay(m.ends.last.at), picture: { song: m.ends.last } }] }, [m.ends.first, m.ends.last]);

  /* ---- albums and artists ---- */

  const run = s.albumRun;
  const ran = lead("albumRun");
  if (run && ran) tell("albumRun", ran.weight, [`album:${run.name.toLowerCase()}`], ran.headline, ran.body, { kind: "card", picture: { album: { name: run.name, artist: run.artist } }, figure: count(run.songs, T("SONGS IN A ROW")) });

  const person = s.artists[0];
  const loyal = lead("loyal");
  if (person && loyal) {
    const part = share(person.ms, s.totalMs);
    // One name over a third of it all says more than five faces.
    tell("loyal", loyal.weight + (part >= 0.33 ? 0.12 : -0.15), ["people", by(person.name)], loyal.headline, loyal.body, { kind: "card", picture: { artist: person.name }, figure: hours(person.ms), share: part });
  }
  const deep = m.depth;
  if (deep && deep.songs >= 8) tell("depth", 0.36 + up(deep.songs / 60, 0.35), [by(deep.artist)], T("Deep into {artist}.", { artist: deep.artist }), T("{songs} by {artist}, more than by anyone else.", { songs: countText(deep.songs, "song"), artist: deep.artist }), { kind: "card", picture: { artist: deep.artist }, figure: count(deep.songs, T("SONGS")) });
  const climb = lead("climber");
  if (climb?.picture?.artist && !s.movers) tell("climber", climb.weight, [by(climb.picture.artist)], climb.headline, climb.body, { kind: "card", picture: { artist: climb.picture.artist } });
  const varied = lead("varied");
  if (varied) tell("varied", varied.weight, ["fresh"], varied.headline, varied.body, { kind: "card", figure: count(s.counts.tracks, T("SONGS")), covers: s.tracks.slice(0, 12) });

  /* ---- time ---- */

  const sit = m.sitting;
  if (sit && sit.to - sit.from >= 90 * MIN && sit.to - sit.from <= 24 * 60 * MIN) {
    const ms = sit.to - sit.from;
    tell("sitting", 0.38 + up((ms / MIN / 60 - 1.5) / 9, 0.45), ["sitting"], T("{time} without a break.", { time: listenedTime(ms) }), T("{date}, from {from} to {to}: {songs}, one after the other.", { date: dayText(dayOf(sit.from)), from: clock(sit.from), to: clock(sit.to), songs: countText(sit.songs, "song") }), { kind: "sides", items: [{ label: clock(sit.from), note: sit.first.title, picture: { song: sit.first } }, { label: clock(sit.to), note: sit.last.title, picture: { song: sit.last } }] });
  }
  const big = lead("bigDay");
  const best = active.reduce<{ date: string; ms: number } | null>((b, d) => (!b || d.ms > b.ms ? d : b), null);
  if (big && best) {
    const song = s.dayRows.find((d) => d.date === best.date)?.top;
    tell("bigDay", big.weight, ["days"], big.headline, big.body, { kind: "card", ...(song ? { picture: { song } } : {}), figure: hours(best.ms), days: marks((d) => d === best.date) });
  }
  const row = m.streak;
  if (row && row.days >= (period === "week" ? 7 : 5)) {
    const still = s.window.running && row.lastDay >= dayOf(s.window.to - 86_400_000);
    tell("streak", 0.42 + up(row.days / 50, 0.4), ["days"], T("{days} days in a row.", { days: whole(row.days) }), still ? T("Music every day since {date}.", { date: dayText(row.firstDay) }) : T("Music every day, {range}.", { range: rangeText(row.firstDay, row.lastDay) }), { kind: "card", figure: count(row.days, T("DAYS")), days: marks((d) => d >= row.firstDay && d <= row.lastDay) });
  }
  const amount = changeOf(s.totalMs, s.before?.totalMs, 60 * MIN);
  for (const id of ["more", "less"] as const) {
    const said = lead(id);
    if (!said || !amount || !s.before) continue;
    const most = Math.max(s.totalMs, s.before.totalMs);
    tell(id, said.weight, ["amount"], said.headline, said.body, { kind: "bars", rows: [{ label: rangeText(s.window.firstDay, s.window.lastDay), share: s.totalMs / most, text: listenedTime(s.totalMs), strong: true }, { label: rangeText(s.before.firstDay, s.before.lastDay), share: s.before.totalMs / most, text: listenedTime(s.before.totalMs) }] });
  }
  for (const id of ["night", "morning"] as const) {
    const said = lead(id);
    const part = m.parts.find((p) => p.part === id);
    if (!said || !part) continue;
    const of = id === "night" ? share(s.hours.slice(22).concat(s.hours.slice(0, 5)).reduce((a, b) => a + b, 0), hourSum) : share(s.hours.slice(5, 10).reduce((a, b) => a + b, 0), hourSum);
    tell(id, said.weight, ["hours", about(part.song)], said.headline, `${said.body} ${T("Most of all “{song}”.", { song: part.song.title })}`, { kind: "card", picture: { song: part.song }, figure: { value: pct(of), format: (n) => T("{n}%", { n: whole(n) }), label: id === "night" ? T("AFTER TEN") : T("BEFORE TEN") } }, [part.song]);
  }
  const led = m.parts.filter((p) => p.ms >= 15 * MIN);
  if (led.length >= 3 && new Set(led.map((p) => p.artist.toLowerCase())).size >= 3)
    tell("dayparts", 0.5 + (new Set(led.map((p) => p.artist.toLowerCase())).size === 4 ? 0.12 : 0), ["hours"], T("Every time of day has its own star."), T("Who led your mornings, your days, your evenings and your nights."), { kind: "sides", items: led.map((p) => ({ label: partName(p.part), note: p.artist, picture: { artist: p.artist } })) });

  /* ---- how it sounded and where ---- */

  const paced = s.every.filter((t) => t.ms >= MIN).map((row) => ({ row, bpm: input.bpmOf?.(row) ?? 0 })).filter((t) => t.bpm > 0).sort((a, b) => a.bpm - b.bpm);
  const slow = paced[0] && songOf(paced[0].row);
  const fast = paced.length > 1 ? songOf(paced[paced.length - 1].row) : undefined;
  if (slow && fast && paced.length >= 6) {
    const from = Math.round(paced[0].bpm);
    const to = Math.round(paced[paced.length - 1].bpm);
    const changed = lead("tempo");
    if (to - from >= 40)
      tell("tempo", changed?.weight ?? 0.34 + up((to - from) / 600, 0.2), ["tempo"], changed?.headline ?? T("From {slow} to {fast} BPM.", { slow: from, fast: to }), changed?.body ?? T("Your slowest song and your fastest."), { kind: "sides", items: [{ label: `${from} BPM`, note: slow.title, picture: { song: slow } }, { label: `${to} BPM`, note: fast.title, picture: { song: fast } }] }, [slow, fast]);
  }
  if (input.thirds && input.energyOf) {
    let known = 0;
    const third = [0, 0, 0];
    for (const t of s.every) {
      const e = input.energyOf(t);
      if (e === undefined) continue;
      known += t.ms;
      third[e <= input.thirds[0] ? 0 : e >= input.thirds[1] ? 2 : 1] += t.ms;
    }
    const [calm, middle, lively] = third.map((ms) => share(ms, known));
    const strong = Math.max(calm, lively);
    if (known >= s.totalMs * 0.5 && strong >= 0.45)
      tell("mood", 0.4 + up((strong - 0.45) * 0.9, 0.4), ["mood"], calm >= lively ? T("Mostly the quiet ones.") : T("Mostly at full tilt."), calm >= lively ? T("{share}% of your music came from the calmest third of your library.", { share: pct(calm) }) : T("{share}% of your music came from the liveliest third of your library.", { share: pct(lively) }), {
        kind: "bars",
        rows: [
          { label: T("Calm"), share: calm, text: T("{n}%", { n: pct(calm) }), strong: calm >= lively },
          { label: T("In between"), share: middle, text: T("{n}%", { n: pct(middle) }) },
          { label: T("Lively"), share: lively, text: T("{n}%", { n: pct(lively) }), strong: lively > calm },
        ],
      });
  }
  const places = lead("places");
  if (places) {
    const all = s.devices.reduce((sum, d) => sum + d.ms, 0);
    tell("places", places.weight, ["places"], places.headline, T("What played your music, by time."), { kind: "bars", rows: s.devices.slice(0, 4).map((d, i) => ({ label: d.name || here, share: share(d.ms, all), text: T("{n}%", { n: pct(share(d.ms, all)) }), strong: i === 0 })) });
  }
  const dated = s.every.map((row) => ({ row, ms: row.ms, year: input.yearOf?.(row) ?? 0 })).filter((t) => t.year >= 1900 && t.ms >= MIN).sort((a, b) => a.year - b.year || b.ms - a.ms);
  const oldest = dated[0];
  const newest = dated[dated.length - 1];
  if (oldest && newest && newest.year - oldest.year >= 25) {
    const [a, b] = [songOf(oldest.row), songOf(newest.row)];
    tell("span", 0.36 + up((newest.year - oldest.year) / 160, 0.35), ["years"], T("{years} years between two songs.", { years: newest.year - oldest.year }), T("The oldest one you played, and the newest."), { kind: "sides", items: [{ label: String(oldest.year), note: a.title, picture: { song: a } }, { label: String(newest.year), note: b.title, picture: { song: b } }] }, [a, b]);
  }
  if (input.liked) {
    const ms = s.every.reduce((sum, t) => sum + (input.liked!(t) ? t.ms : 0), 0);
    const part = share(ms, s.every.reduce((sum, t) => sum + t.ms, 0));
    const true_ = part >= 0.55;
    if (true_ || part <= 0.2)
      tell("liked", 0.34 + up(Math.abs(part - 0.4) * 0.6, 0.3), ["liked"], true_ ? T("You stand by your favourites.") : T("Far beyond your favourites."), T("{share}% of your music came from Liked Songs.", { share: pct(part) }), { kind: "bars", rows: [{ label: T("Liked Songs"), share: part, text: T("{n}%", { n: pct(part) }), strong: true_ }, { label: T("Everything else"), share: 1 - part, text: T("{n}%", { n: 100 - pct(part) }), strong: !true_ }] });
  }

  return out.sort((a, b) => b.weight - a.weight);
}

/* ----------------------------------------------------------------- which ones come */

/** What was shown on the last days, the newest first. */
export type SlidesShown = { day: string; ids: SlideId[] }[];

/** Less than this isn't worth a slide. */
const WORTH = 0.3;
/** What the story of the day has already said needs no slide of its own. */
const SAID: Partial<Record<LeadKind, SlideId>> = { night: "night", morning: "morning", newSong: "newSong", newArtist: "newFace", comeback: "comeback", albumRun: "albumRun", repeat: "repeat", bigDay: "bigDay", everyDay: "streak", climber: "climber", more: "more", less: "less", tempo: "tempo", places: "places", varied: "varied", loyal: "loyal" };

/** How many come between the opening and the ticket, besides the five songs: a short stretch tells a short story. */
export function slideRoom(period: RollingPeriod, totalMs: number): number {
  const most = { week: 5, fourWeeks: 6, twelveMonths: 8, all: 7 }[period];
  const heard = totalMs / MIN;
  return Math.min(most, heard < 30 ? 2 : heard < 120 ? 4 : most);
}

/** The order a story goes in: what changed, the days, the music, the hours, the people, how it sounded. */
const ORDER: SlideId[] = ["movers", "chapters", "more", "less", "milestone", "streak", "bigDay", "sitting", "album", "albumRun", "repeat", "oneDay", "companion", "newSong", "comeback", "missed", "yearAgo", "longest", "clock", "night", "morning", "dayparts", "pulse", "weekday", "rhythm", "calendar", "faces", "loyal", "depth", "climber", "newFace", "fresh", "varied", "genres", "mood", "tempo", "sound", "decades", "span", "liked", "places", "ends"];
/** The five songs come before the first of these. */
const AFTER_FIVE = ORDER.indexOf("repeat");

/**
 * The slides of today and the ones left over. The most striking first, one about each thing; what was there
 * yesterday or the day before gives way unless it's clearly ahead. Once a day has its slides it keeps them
 * while they're true, so nothing jumps while music plays on.
 */
export function chooseSlides(pool: readonly SlideChoice[], opts: { period: RollingPeriod; totalMs: number; today: string; shown: SlidesShown; opening?: LeadKind }): { story: SlideChoice[]; five: number; rest: SlideChoice[]; shown: SlidesShown } {
  const { today, shown } = opts;
  const room = slideRoom(opts.period, opts.totalMs);
  const said = opts.opening && SAID[opts.opening];
  const now = shown.find((x) => x.day === today);
  const earlier = shown.filter((x) => x.day < today).sort((a, b) => b.day.localeCompare(a.day));
  const tired = (id: SlideId): number => (earlier[0]?.ids.includes(id) ? 0.7 : 1) * (earlier[1]?.ids.includes(id) ? 0.88 : 1);
  const picked: SlideChoice[] = [];
  const taken = new Set<string>();
  const take = (x: SlideChoice): void => {
    if (picked.length >= room || picked.includes(x) || x.id === said || x.about.some((a) => taken.has(a))) return;
    picked.push(x);
    x.about.forEach((a) => taken.add(a));
  };
  for (const id of now?.ids ?? []) {
    const kept = pool.find((x) => x.id === id);
    if (kept) take(kept);
  }
  for (const { x } of pool.map((x) => ({ x, score: x.weight * tired(x.id) })).filter((r) => r.x.weight >= WORTH).sort((a, b) => b.score - a.score)) take(x);
  const story = [...picked].sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
  const at = story.findIndex((x) => ORDER.indexOf(x.id) >= AFTER_FIVE);
  const ids = story.map((x) => x.id);
  const same = !!now && now.ids.length === ids.length && now.ids.every((id) => ids.includes(id));
  return { story, five: at < 0 ? story.length : at, rest: pool.filter((x) => !picked.includes(x)), shown: same ? shown : [{ day: today, ids }, ...earlier].slice(0, 4) };
}

/** The library's calm, middle and lively thirds; nothing while fewer than thirty songs are measured. */
export function energyThirds(energies: readonly (number | undefined)[]): [number, number] | undefined {
  const known = energies.filter((e): e is number => e !== undefined).sort((a, b) => a - b);
  return known.length < 30 ? undefined : [known[Math.floor(known.length / 3)], known[Math.floor((known.length * 2) / 3)]];
}
