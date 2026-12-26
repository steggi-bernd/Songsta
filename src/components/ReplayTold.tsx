/**
 * Replay's told slides (lib/replayPool.ts): one thing the stretch has to say, with a picture, a number, two
 * to four things side by side or a few bars. Dark, each in a colour of its own that only the number, the
 * bars and a breath of light in the corner have.
 */
import type { ReactNode } from "react";
import { Play } from "lucide-react";
import { T, textLocale } from "../lib/i18n";
import { dayLabel, dayText } from "../lib/replayLead";
import type { DayMark, Figure, Picture, Told } from "../lib/replayPool";
import type { SongRef } from "../lib/replayMoments";
import { Artwork } from "./primitives";
import { CountUp, Slide, enter } from "./ReplayMotion";

/** Red, green and blue of the colours the slides take in turns. */
const TINTS = ["167 139 250", "251 191 36", "125 211 252", "251 113 133", "94 234 212", "249 168 212", "251 146 60"];

export interface ToldRoom {
  /** the slide's height, the space over and under what's in it, and the room inside */
  H: number;
  pad: number;
  w: number;
  h: number;
  headSize: number;
}

/** A number as big as it may be, counting up, with what it counts under it. */
function BigFigure({ figure, size, tint }: { figure: Figure; size: number; tint: string }) {
  return (
    <div style={enter(420)} className="rp-a">
      <div className="font-black tracking-[-0.05em] leading-[0.95]" style={{ fontSize: size, color: `rgb(${tint})` }}>
        <CountUp value={figure.value} format={figure.format} delay={420} />
      </div>
      <div className="mt-2 text-[12px] font-extrabold tracking-[0.16em] text-zinc-400">{figure.label}</div>
    </div>
  );
}

/** The stretch's days as small bars, the ones it's about in the slide's colour. */
function Days({ days, tint, width }: { days: DayMark[]; tint: string; width: number }) {
  const most = Math.max(1, ...days.map((d) => d.ms));
  const week = days.length <= 7;
  return (
    <div style={{ ...enter(620), maxWidth: Math.min(width, week ? 420 : 560) }} className="rp-a mt-8">
      <div className="flex items-end gap-[5px] h-[72px]">
        {days.map((d) => (
          <span key={d.date} title={dayText(d.date)} className="flex-1 rounded-[4px]" style={{ height: `${d.ms > 0 ? Math.max(9, (d.ms / most) * 100) : 4}%`, background: d.on ? `rgb(${tint})` : "rgba(255,255,255,0.14)" }} />
        ))}
      </div>
      <div className="mt-2 flex gap-[5px] text-[11.5px] font-bold text-zinc-500">
        {week ? (
          days.map((d) => (
            <span key={d.date} className={`flex-1 text-center ${d.on ? "text-zinc-200" : ""}`}>
              {dayLabel(d).weekday}
            </span>
          ))
        ) : (
          <>
            <span>{new Date(`${days[0].date}T12:00:00`).toLocaleDateString(textLocale(), { day: "numeric", month: "short" })}</span>
            <span className="flex-1" />
            <span>{new Date(`${days[days.length - 1].date}T12:00:00`).toLocaleDateString(textLocale(), { day: "numeric", month: "short" })}</span>
          </>
        )}
      </div>
    </div>
  );
}

export function ToldSlide({ told, nth, room, headline, art, onPlay, onOpen }: {
  told: Told;
  /** how many told slides came before it: its colour and its side */
  nth: number;
  room: ToldRoom;
  headline: (text: string, size: number, width: number) => ReactNode;
  /** a picture's addresses, the best first */
  art: (p: Picture) => string[];
  onPlay: (songs: SongRef[], at: number) => void;
  onOpen: (p: Picture) => void;
}) {
  const { H, pad, w, h, headSize } = room;
  const { drawing } = told;
  const tint = TINTS[nth % TINTS.length];
  const right = nth % 2 === 1;
  const roomy = w >= 640;
  const back = <div aria-hidden className="absolute inset-0" style={{ background: `radial-gradient(75% 95% at ${right ? 88 : 12}% 12%, rgb(${tint} / 0.15), transparent 72%)` }} />;
  const body = told.body && (
    <p style={enter(220)} className="rp-a mt-4 max-w-[620px] text-[17px] leading-snug text-zinc-300">
      {told.body}
    </p>
  );
  const picture = (p: Picture, size: number, share?: number): ReactNode => {
    const [src = "", ...fallbacks] = art(p);
    const round = "artist" in p;
    const ring = share !== undefined ? 7 : 0;
    return (
      <button
        onClick={() => ("song" in p ? onPlay(told.play ?? [p.song], Math.max(0, (told.play ?? []).findIndex((x) => x.id === p.song.id))) : onOpen(p))}
        title={"song" in p ? T("Play {title}", { title: p.song.title }) : T("Open {name}", { name: "album" in p ? p.album.name : p.artist })}
        className={`relative block shrink-0 ${round ? "rounded-full" : "rounded-2xl"} transition-[filter] duration-200 hover:brightness-110`}
        style={{ width: size, height: size }}
      >
        <span className={`absolute overflow-hidden shadow-[0_40px_90px_-30px_rgba(0,0,0,0.9)] ${round ? "rounded-full" : "rounded-2xl"}`} style={{ inset: ring ? ring + 8 : 0 }}>
          <Artwork src={src} fallbacks={fallbacks} className="w-full h-full" rounded="rounded-none" iconClassName="w-10 h-10" alt="" />
        </span>
        {ring > 0 && (
          <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90" aria-hidden>
            <circle cx={50} cy={50} r={48} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth={2.6} />
            <circle cx={50} cy={50} r={48} fill="none" stroke={`rgb(${tint})`} strokeWidth={2.6} strokeLinecap="round" strokeDasharray={301.6} strokeDashoffset={301.6 * (1 - Math.min(1, share!))} className="rp-a rp-ring" style={{ ["--round" as string]: 301.6, ...enter(420) }} />
          </svg>
        )}
      </button>
    );
  };
  const play = told.play && (
    <button onClick={() => onPlay(told.play!, 0)} style={{ ...enter(760), background: `rgb(${tint})` }} className="rp-a mt-8 h-11 pl-4 pr-5 inline-flex items-center gap-2 rounded-full text-[#0b0b0d] text-[14px] font-extrabold hover:brightness-110 active:scale-95 transition-[filter,scale]">
      <Play className="w-4 h-4 fill-current" />
      {T("Play")}
    </button>
  );

  let content: ReactNode;
  if (drawing.kind === "sides") {
    const n = drawing.items.length;
    const gap = 24;
    // Two stand large side by side; three or four share the row, or two rows where it's narrow.
    const cols = w < 520 && n > 2 ? 2 : n;
    const rows = Math.ceil(n / cols);
    const size = Math.round(Math.max(84, Math.min(n === 2 ? 340 : 240, (w - gap * (cols - 1)) / cols, (h - headSize * 2.4 - 70 - rows * 74) / rows)));
    content = (
      <>
        {headline(told.headline, headSize * 0.92, w)}
        {body}
        <div className="mt-9 grid w-fit" style={{ gap, gridTemplateColumns: `repeat(${cols}, ${size}px)` }}>
          {drawing.items.map((x, i) => (
            <div key={x.label} className="rp-a min-w-0" style={enter(320 + i * 160)}>
              <div className="mb-2.5 truncate font-black tracking-[-0.02em]" style={{ fontSize: Math.min(24, size * 0.12 + 6), color: `rgb(${tint})` }}>
                {x.label}
              </div>
              {picture(x.picture, size)}
              {x.note && (
                <div title={x.note} className="mt-3 truncate text-[14.5px] font-bold text-white">
                  {x.note}
                </div>
              )}
            </div>
          ))}
        </div>
      </>
    );
  } else if (drawing.kind === "bars") {
    content = (
      <>
        {headline(told.headline, headSize, w)}
        {body}
        <div className="mt-11 flex flex-col gap-6 max-w-[860px]">
          {drawing.rows.map((row, i) => (
            <div key={row.label} className="rp-a" style={enter(300 + i * 160)}>
              <div className="flex items-baseline justify-between gap-4 text-[15px] font-bold text-white">
                <span className="truncate">{row.label}</span>
                <span className="shrink-0 tabular-nums text-zinc-300">{row.text}</span>
              </div>
              <div className="mt-2 h-4 rounded-full bg-white/[0.08] overflow-hidden">
                <div className="rp-a rp-growx h-full rounded-full" style={{ width: `${Math.max(1.5, row.share * 100)}%`, background: row.strong ? `rgb(${tint})` : "rgba(255,255,255,0.32)", ...enter(420 + i * 160) }} />
              </div>
            </div>
          ))}
        </div>
      </>
    );
  } else {
    const side = Math.round(roomy ? Math.min(420, w * 0.38, h * 0.74) : Math.max(110, Math.min(300, w * 0.7, h * 0.34)));
    const beside = drawing.picture && roomy;
    const inner = beside ? w - side - 56 : w;
    content = (
      <div className={beside ? `flex items-center gap-14 ${right ? "flex-row-reverse" : ""}` : "flex flex-col gap-7"}>
        {drawing.picture && (
          <div className="rp-a shrink-0" style={enter(0)}>
            {picture(drawing.picture, side, drawing.share)}
          </div>
        )}
        <div className="min-w-0 flex-1">
          {headline(told.headline, beside ? Math.min(headSize, inner * 0.15) : headSize, inner)}
          {body}
          {drawing.figure && (
            <div className="mt-8">
              <BigFigure figure={drawing.figure} size={Math.round(Math.min(132, Math.max(52, h * 0.15), inner * 0.3))} tint={tint} />
            </div>
          )}
          {drawing.days && h > 420 && <Days days={drawing.days} tint={tint} width={inner} />}
          {drawing.covers && (
            <div className="mt-8 flex flex-wrap gap-3">
              {drawing.covers.map((song, i) => (
                <div key={song.id} className="rp-a" style={enter(420 + i * 50)}>
                  {picture({ song }, Math.round(Math.max(56, Math.min(120, (inner - 60) / 6))))}
                </div>
              ))}
            </div>
          )}
          {play && <div>{play}</div>}
        </div>
      </div>
    );
  }
  return (
    <Slide height={H} pad={pad} className="bg-[#0c0c0f]" back={back}>
      {content}
    </Slide>
  );
}
