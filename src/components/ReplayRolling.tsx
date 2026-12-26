/**
 * What Replay's rolling stretches show (the user's pick A, 2026-12-22): which days it's about with the way
 * back and the comparison, the seven days as bars, the four weeks as the top five's ways up and down, the
 * twelve months as a river in seasons, and the numbers with what changed. The counting is
 * lib/replayWindow.ts, the words lib/replayLead.ts, the movement components/ReplayMotion.tsx.
 */
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Dices, RotateCcw, TrendingUp } from "lucide-react";
import { T, textLocale } from "../lib/i18n";
import { changeOf, dayLabel, dayText, hoursText, listenedTime, moverText, rangeText, seasonName, type Chapter, type Season } from "../lib/replayLead";
import type { Mover, Movers, ReplayDay, ReplayMonth, RollingSummary } from "../lib/replayWindow";
import { Artwork } from "./primitives";
import { CountUp, enter } from "./ReplayMotion";

export type CoverOf = (e: { id: string; title: string; artist: string; thumb: string }) => string;

/** The room an element has now. */
function useBox<E extends HTMLElement>(): [RefObject<E>, { w: number; h: number }] {
  const ref = useRef<E>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = (): void => setBox((b) => (b.w === el.clientWidth && b.h === el.clientHeight ? b : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [ref, box];
}

/** Which days it's about, the arrows to the ones before and after, and what it's compared with. */
export function RangeBar({ summary, onStep, story }: { summary: RollingSummary; onStep: (by: 1 | -1) => void; story?: ReactNode }) {
  const { window: w, before, older } = summary;
  const range = rangeText(w.firstDay, w.lastDay);
  const arrow = "w-8 h-8 rounded-full grid place-items-center text-white enabled:hover:bg-white/15 enabled:active:scale-90 disabled:opacity-25 transition";
  return (
    <div className="flex items-center gap-x-3 gap-y-2 flex-wrap mt-3.5 text-[13px]">
      {w.period === "all" ? (
        <span className="inline-flex items-center h-[34px] rounded-full bg-white/[0.08] px-4 font-extrabold text-white">{range}</span>
      ) : (
        <span className="inline-flex items-center h-[34px] rounded-full bg-white/[0.08] px-px font-extrabold text-white whitespace-nowrap">
          <button className={arrow} disabled={!older} onClick={() => onStep(1)} aria-label={T("The stretch before")} title={T("The stretch before")}>
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-1.5">{range}</span>
          <button className={arrow} disabled={w.running} onClick={() => onStep(-1)} aria-label={T("The stretch after")} title={T("The stretch after")}>
            <ChevronRight className="w-4 h-4" />
          </button>
        </span>
      )}
      {before && (
        <span className="inline-flex items-center gap-2 text-zinc-400 font-semibold">
          {w.period === "week" && <span aria-hidden className="w-4 border-t-2 border-dashed border-white/45" />}
          {T("compared with {range}", { range: rangeText(before.firstDay, before.lastDay) })}
        </span>
      )}
      <span className="flex-1" />
      {story}
    </div>
  );
}

/** "Story 1 of 6 · Show another"; where there's little room only "1/6", the words in its title. */
export function StoryChip({ at, count, short, onNext }: { at: number; count: number; short: boolean; onNext: () => void }) {
  const words = T("Story {number} of {count} · Show another", { number: at + 1, count });
  return (
    <button onClick={onNext} title={short ? words : undefined} aria-label={words} className="group inline-flex items-center gap-2 h-[34px] px-3.5 rounded-full bg-accent/15 hover:bg-accent/25 text-accent text-[13px] font-bold whitespace-nowrap transition active:scale-95">
      <Dices className="w-4 h-4 transition-transform duration-500 group-hover:rotate-180" />
      {short ? `${at + 1}/${count}` : words}
    </button>
  );
}

function Change({ way, text }: { way: "up" | "down" | "new"; text: string }) {
  const look = way === "up" ? "bg-emerald-400/15 text-emerald-300" : way === "new" ? "bg-accent/20 text-accent" : "bg-white/10 text-zinc-300";
  return (
    <span style={enter(1250)} className={`rp-a inline-flex items-center gap-1 h-5 px-2 rounded-full text-[11px] font-extrabold whitespace-nowrap ${look}`}>
      {way === "up" && <ArrowUp className="w-3 h-3" strokeWidth={3} />}
      {way === "down" && <ArrowDown className="w-3 h-3" strokeWidth={3} />}
      {text}
    </span>
  );
}

/** Hours, plays, songs and artists, with what changed against the stretch before. */
export function Numbers({ summary, size, delay = 0 }: { summary: RollingSummary; size: number; delay?: number }) {
  const { before } = summary;
  const short = summary.totalMs < 3_600_000;
  const whole = (n: number): string => Math.round(n).toLocaleString(textLocale());
  const time = changeOf(summary.totalMs, before?.totalMs, 30 * 60_000);
  const plays = before?.detailed ? changeOf(summary.plays, before.plays, 10) : null;
  const cells: { value: number; format: (n: number) => string; label: string; change?: ReactNode }[] = [
    {
      value: summary.totalMs,
      format: short ? (n) => whole(n / 60_000) : hoursText,
      label: short ? T("MINUTES") : T("HOURS"),
      change: time && time.way !== "same" && <Change way={time.way} text={T("{n}%", { n: whole(time.percent) })} />,
    },
    { value: summary.plays, format: whole, label: T("PLAYS"), change: plays && plays.way !== "same" && <Change way={plays.way} text={whole(plays.by)} /> },
    { value: summary.counts.tracks, format: whole, label: T("SONGS") },
    { value: summary.counts.artists, format: whole, label: T("ARTISTS"), change: summary.window.period !== "all" && summary.newFaceCount > 0 && <Change way="new" text={T("{count} new", { count: summary.newFaceCount })} /> },
  ];
  return (
    <div className="flex gap-x-12 gap-y-3 flex-wrap items-start">
      {cells.map((c, i) => (
        <div key={i} style={enter(delay + i * 90)} className="rp-a whitespace-nowrap">
          <div className="font-black tracking-[-0.05em] leading-none text-white" style={{ fontSize: size }}>
            <CountUp value={c.value} format={c.format} delay={delay + i * 90} />
          </div>
          <div className="mt-2 flex items-center gap-2 h-5 text-[11px] font-extrabold tracking-[0.16em] text-zinc-400">
            {c.label}
            {c.change && <span className="tracking-normal inline-flex">{c.change}</span>}
          </div>
        </div>
      ))}
    </div>
  );
}

/** The seven days: each as tall as it was long, the longest in the accent, the week before dashed behind it. */
export function DayBars({ days, running, coverOf }: { days: ReplayDay[]; running: boolean; coverOf: CoverOf }) {
  const [box, room] = useBox<HTMLDivElement>();
  const most = Math.max(1, ...days.map((d) => Math.max(d.ms, d.beforeMs ?? 0)));
  const best = days.reduce((top, d, i) => (d.ms > days[top].ms ? i : top), 0);
  const cell = room.w / Math.max(1, days.length);
  const small = cell < 92;
  // What stands over a bar and under it; the bars share the rest.
  const top = small ? 24 : 42;
  const barRoom = Math.max(24, room.h - top - 30);
  return (
    <div ref={box} className="flex-1 min-h-[120px] max-h-[330px] flex" style={{ gap: small ? 6 : 14 }}>
      {days.map((d, i) => {
        const lit = i === best && d.ms > 0;
        const h = d.ms > 0 ? Math.max(5, (d.ms / most) * barRoom) : 3;
        const before = (d.beforeMs ?? 0) > 0 ? (d.beforeMs! / most) * barRoom : 0;
        const { weekday, day } = dayLabel(d);
        const today = running && i === days.length - 1;
        const delay = 260 + i * 70;
        const cover = d.top ? coverOf(d.top) : "";
        return (
          <div key={d.date} className="group flex-1 min-w-0 flex flex-col justify-end" title={d.top ? `${dayText(d.date)} · ${listenedTime(d.ms)} · ${d.top.title}, ${d.top.artist}` : dayText(d.date)}>
            <div className="relative" style={{ height: barRoom + top }}>
              {before > 0 && <span aria-hidden style={{ height: before, ...enter(delay + 500) }} className="rp-a absolute inset-x-0 bottom-0 z-[1] rounded-t-xl border-2 border-b-0 border-dashed border-white/35 mix-blend-difference" />}
              <span style={{ height: h, ...enter(delay) }} className={`rp-a rp-grow absolute inset-x-0 bottom-0 rounded-t-xl rounded-b transition-[filter] duration-200 group-hover:brightness-110 ${lit ? "bg-accent" : d.ms > 0 ? "bg-white/[0.82]" : "bg-white/20"}`} />
              {d.ms > 0 && (
                <span style={{ bottom: Math.max(h, before) + 8, ...enter(delay + 330) }} className="rp-a absolute left-0 right-0 flex items-center gap-2 text-[13px] font-extrabold text-white whitespace-nowrap">
                  {!small && cover && <Artwork src={cover} className="w-8 h-8 shrink-0" rounded="rounded-md" alt="" />}
                  {small ? <span className="mx-auto text-[12px]">{Math.round(d.ms / 60_000)}</span> : listenedTime(d.ms)}
                </span>
              )}
            </div>
            <div className={`mt-2 h-[22px] text-[13px] font-bold truncate ${small ? "text-center text-[11px]" : ""} ${today ? "text-accent" : "text-zinc-300"}`}>
              {small ? weekday : today ? T("{day} · today", { day: `${weekday} ${day}` }) : `${weekday} ${day}`}
            </div>
          </div>
        );
      })}
    </div>
  );
}

const LINES = ["#a78bfa", "#7dd3fc", "#5eead4", "#f9a8d4", "#fb923c"];
const UP = "#fbbf24";

/** The top five of each week, and the ways between them. */
export function WeeksChart({ movers, rising }: { movers: Movers; rising?: string }) {
  const [box, room] = useBox<HTMLDivElement>();
  const names = Math.round(Math.min(190, Math.max(96, room.w * 0.24)));
  const left = 34;
  const right = Math.max(left + 90, room.w - names - 14);
  const top = 16;
  const bottom = Math.max(top + 120, room.h - 34);
  // Five places, and one line under them for everyone else.
  const step = (bottom - top) / 5.6;
  const y = (rank: number | null): number => (rank !== null && rank <= 5 ? top + (rank - 1) * step : bottom);
  const x = (week: number): number => left + ((right - left) / 3) * week;
  const heard = movers.weeks.map((w, i) => (w.ms > 0 ? i : -1)).filter((i) => i >= 0);
  const last = heard[heard.length - 1];
  let next = 0;
  const lines = movers.lines.map((m) => {
    const out = (m.ranks[last] ?? 99) > 5;
    const up = !out && m.key === rising;
    return { m, out, up, color: out ? "#5b5b63" : up ? UP : LINES[next++ % LINES.length], width: up ? 6 : out ? 2.5 : 4 };
  });
  // The one on the way up lies over the others.
  lines.sort((a, b) => Number(a.up) - Number(b.up) || Number(b.out) - Number(a.out));
  const time = (week: number): number => 200 + (week / 3) * 1150;
  return (
    <div ref={box} className="relative w-full h-full min-h-[190px]">
      {room.w > 0 && (
        <>
          <svg width={room.w} height={room.h} className="absolute inset-0 overflow-visible" role="img" aria-label={T("Your top five, week by week")}>
            {[1, 2, 3, 4, 5].map((r) => (
              <text key={r} x={0} y={y(r) + 5} fontSize={13} fontWeight={800} fill="rgba(255,255,255,0.42)">
                {r}
              </text>
            ))}
            {movers.weeks.map((w, i) => (
              <line key={w.firstDay} x1={x(i)} x2={x(i)} y1={top - 8} y2={bottom} stroke="rgba(255,255,255,0.08)" />
            ))}
            <g className="rp-a rp-sweep" style={enter(200)}>
              {lines.map(({ m, out, color, width }) => (
                <path
                  key={m.key}
                  d={heard
                    .map((week, i) => {
                      if (!i) return `M${x(week)} ${y(m.ranks[week])}`;
                      const middle = (x(heard[i - 1]) + x(week)) / 2;
                      return `C${middle} ${y(m.ranks[heard[i - 1]])} ${middle} ${y(m.ranks[week])} ${x(week)} ${y(m.ranks[week])}`;
                    })
                    .join(" ")}
                  fill="none"
                  stroke={color}
                  strokeWidth={width}
                  strokeLinecap="round"
                  strokeDasharray={out ? "2 8" : undefined}
                />
              ))}
            </g>
            {lines.flatMap(({ m, color, width }) =>
              heard
                .filter((week) => (m.ranks[week] ?? 99) <= 5)
                .map((week) => <circle key={`${m.key}${week}`} className="rp-a" style={{ transformBox: "fill-box", transformOrigin: "center", ...enter(time(week)) }} cx={x(week)} cy={y(m.ranks[week])} r={width + 3} fill={color} />)
            )}
          </svg>
          {lines
            .filter((l) => !l.out)
            .map(({ m, up }) => (
              <span key={m.key} title={m.name} className="rp-a absolute truncate text-[15px] font-extrabold leading-5" style={{ left: x(last) + 18, top: y(m.ranks[last]) - 10, width: room.w - x(last) - 18, color: up ? UP : "#fff", ...enter(time(3) + 60) }}>
                {m.name}
              </span>
            ))}
          {lines.some((l) => l.out) && (
            <span className="absolute truncate text-[12.5px] font-bold text-zinc-500 leading-5" style={{ left: x(3) + 18, top: bottom - 10, width: names }}>
              {T("no longer in the top five")}
            </span>
          )}
          {movers.weeks.map((w, i) => (
            <span key={w.firstDay} className={`absolute -translate-x-1/2 text-[12.5px] font-bold whitespace-nowrap ${i === 3 ? "text-accent" : "text-zinc-400"}`} style={{ left: Math.max(30, x(i)), top: bottom + 13 }}>
              {weekText(w.firstDay, w.lastDay, (right - left) / 3 < 104)}
            </span>
          ))}
        </>
      )}
    </div>
  );
}

/** "2.–8. Dez.", or only where it begins when there's no room. */
function weekText(first: string, last: string, short: boolean): string {
  const one = (day: string): string => new Date(`${day}T12:00:00`).toLocaleDateString(textLocale(), { day: "numeric", month: "numeric" });
  return short ? one(first) : `${one(first)} – ${one(last)}`;
}

/** Who went up, came back and grew quieter: a column beside the lines (`room` is its height), or side by side under them (`room` is their width). */
export function MoverLists({ movers, photo, onOpen, beside, room }: { movers: Movers; photo: (m: Mover) => string; onOpen: (name: string) => void; beside: boolean; room: number }) {
  const groups = [
    { kind: "riser" as const, title: T("Climbers"), icon: TrendingUp, color: UP, list: movers.risers },
    { kind: "back" as const, title: T("Back again"), icon: RotateCcw, color: "#f9a8d4", list: movers.back },
    { kind: "quieter" as const, title: T("Grown quieter"), icon: ArrowDown, color: "#a1a1aa", list: movers.quieter },
  ]
    .filter((g) => g.list.length > 0)
    .slice(0, beside ? 3 : Math.max(1, Math.floor(room / 190)));
  // One of each first; then second ones as long as there's room (a title takes 26 px, a row 56).
  const show = groups.map(() => 1);
  let left = beside ? room - groups.length * (26 + 56 + 14) : 0;
  for (const more of [2, 3]) groups.forEach((g, i) => g.list.length >= more && show[i] === more - 1 && left >= 56 && ((show[i] = more), (left -= 56)));
  let n = 0;
  return (
    <div className={beside ? "flex flex-col gap-3.5 min-w-0" : "grid gap-5"} style={beside ? undefined : { gridTemplateColumns: `repeat(${groups.length}, minmax(0, 1fr))` }}>
      {groups.map((g, i) => (
        <div key={g.kind} className="min-w-0">
          <div style={{ color: g.color, ...enter(500 + n * 90) }} className="rp-a flex items-center gap-2 h-5 mb-1.5 text-[12px] font-black tracking-[0.14em] uppercase">
            <g.icon className="w-3.5 h-3.5" strokeWidth={3} />
            {g.title}
          </div>
          {g.list.slice(0, show[i]).map((m) => (
            <button key={m.key} onClick={() => onOpen(m.name)} title={T("Open {name}", { name: m.name })} style={enter(560 + n++ * 90)} className="rp-a w-full h-14 flex items-center gap-3 text-left rounded-xl hover:bg-white/[0.06] transition-colors">
              <Artwork src={photo(m)} className="w-12 h-12 shrink-0" rounded="rounded-lg" iconClassName="w-5 h-5" alt="" />
              <span className="min-w-0">
                <span className="block text-[15px] font-extrabold text-white truncate">{m.name}</span>
                <span className="block text-[12.5px] leading-snug text-zinc-400 line-clamp-2">{moverText(g.kind, m)}</span>
              </span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

const SEASON: Record<Season, string> = { winter: "#7dd3fc", spring: "#5eead4", summer: "#fbbf24", autumn: "#f9a8d4" };

/** The twelve months: each as wide as its days and as tall as it was long, filled with its album, under its season. */
export function YearRiver({ months, chapters, coverOf, onOpen }: { months: ReplayMonth[]; chapters: Chapter[]; coverOf: (a: { name: string; artist?: string; thumb?: string }) => string; onOpen: (a: { name: string; artist?: string }) => void }) {
  const [box, room] = useBox<HTMLDivElement>();
  const gap = room.w < 620 ? 3 : 6;
  const days = months.reduce((sum, m) => sum + m.days, 0);
  const per = Math.max(0, room.w - gap * (months.length - 1)) / Math.max(1, days);
  const most = Math.max(1, ...months.map((m) => m.ms));
  const head = room.w < 620 ? 40 : 50;
  const barRoom = Math.max(40, room.h - head - 14 - 22 - 28);
  const name = (m: ReplayMonth, style: "short" | "long" | "narrow"): string => new Date(`${m.month}-15T12:00:00`).toLocaleDateString(textLocale(), { month: style }).replace(/\.$/, "");
  return (
    <div ref={box} className="flex-1 min-h-[230px] max-h-[440px] flex flex-col">
      {room.w > 0 && (
        <>
          <div className="flex" style={{ gap, height: head, marginBottom: 14 }}>
            {chapters.map((c, i) => {
              const own = months.slice(c.from, c.to);
              const width = own.reduce((sum, m) => sum + m.days, 0) * per + gap * (own.length - 1);
              return (
                <div key={i} className="shrink-0 relative pt-2 overflow-hidden whitespace-nowrap" style={{ width }}>
                  <span className="rp-a rp-growx absolute inset-x-0 top-0 h-[3px] rounded-full" style={{ background: SEASON[c.season], ...enter(200 + i * 170) }} />
                  {width > 54 && <span className="rp-a block truncate text-[14px] leading-[18px] font-extrabold text-white" style={enter(300 + i * 170)}>{seasonName(c.season)}</span>}
                  {width > 54 && <span className="rp-a block truncate text-[12.5px] leading-[18px] font-semibold text-zinc-400" style={enter(340 + i * 170)}>{c.album?.name ?? ""}</span>}
                </div>
              );
            })}
          </div>
          <div className="flex items-end flex-1 min-h-0" style={{ gap }}>
            {months.map((m, i) => {
              const width = m.days * per;
              const h = m.ms > 0 ? Math.max(8, (m.ms / most) * barRoom) : 3;
              const peak = m.ms === most;
              const cover = m.album ? coverOf(m.album) : "";
              const delay = 260 + i * 62;
              const hours = width >= 66 ? listenedTime(m.ms) : m.ms >= 1_800_000 ? Math.round(m.ms / 3_600_000).toLocaleString(textLocale()) : "";
              return (
                <button
                  key={m.month}
                  disabled={!m.album}
                  onClick={() => m.album && onOpen(m.album)}
                  title={[name(m, "long"), listenedTime(m.ms), m.album?.name].filter(Boolean).join(" · ")}
                  className="group shrink-0 text-left"
                  style={{ width }}
                >
                  <span className="rp-a block h-[22px] text-[12px] font-extrabold text-white whitespace-nowrap" style={enter(delay + 420)}>{m.ms > 0 ? hours : ""}</span>
                  <span className="rp-a block transition-transform duration-200 group-enabled:group-hover:-translate-y-1.5" style={{ height: h, ...enter(delay) }}>
                    {cover ? (
                      <Artwork src={cover} className="w-full h-full" rounded="rounded-t-[10px] rounded-b" iconClassName="w-4 h-4" alt="" style={peak ? { boxShadow: "0 0 0 3px #fbbf24" } : undefined} />
                    ) : (
                      <span className="block w-full h-full rounded-t-[10px] rounded-b bg-white/25" style={peak ? { boxShadow: "0 0 0 3px #fbbf24" } : undefined} />
                    )}
                  </span>
                  <span className={`block mt-1.5 h-[22px] text-[13px] font-bold whitespace-nowrap ${peak ? "text-[#fbbf24]" : "text-zinc-300"}`}>{name(m, width >= 32 ? "short" : "narrow")}</span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
