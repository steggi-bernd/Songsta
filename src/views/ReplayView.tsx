/**
 * Replay — what Songsta counted (electron/stats.ts), told as a story:
 *
 *  the story of the day, loud, over the week's days or the top albums · who climbed and who came back
 *  (four weeks) or the year in seasons (twelve months) · the album of the period · five songs you
 *  couldn't stop (by plays) · your hour, on a clock · the pulse of the period · your day of the week ·
 *  the faces of it all · what was new to you · mostly which genre · how it sounded and where it came
 *  from · a ticket, with the songs to play or keep as a playlist · the listening history.
 *
 * The periods roll (the user, 2026-12-22): the last 7 days, 4 weeks or 12 months up to now, not from
 * Monday or the first; the arrows go back by whole ones (lib/replayWindow.ts). What opens it is another
 * story every day (lib/replayLead.ts), and everything comes in moving (components/ReplayMotion.tsx).
 *
 * No fake numbers: an empty period says so, and a section with nothing to tell stays away. Every
 * section is laid out from the page's own width (useWidth), so each works in a narrow window as in a
 * wide one. Nothing that can be clicked lies over anything else that can, and a hover lifts a thing
 * a little in its place instead of pulling it to the front.
 */
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type CSSProperties, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import { ChevronsDown, Clock3, FileDown, ListPlus, Pause, Play } from "lucide-react";
import { Artwork, Btn, EmptyState, ErrorState, Pills } from "../components/primitives";
import { genreProfileOf, useAlbumGenres } from "../lib/albumGenres";
import { creditGenres, enoughGenreCoverage } from "../lib/genreProfile";
import { useLibraryIndex } from "../lib/catalogIndex";
import { plural } from "../lib/format";
import { artistRoute, leadArtist } from "../lib/libraryCore";
import { useCatalog } from "../stores/catalog";
import { usePlayer } from "../stores/player";
import { useUI } from "../stores/ui";
import { resolveArtistAbout } from "../lib/artistAbout";
import { useLibrary } from "../stores/library";
import type { Track } from "../types";
import { errorWords } from "../lib/errorWords";
import { T, textLocale } from "../lib/i18n";
import { readListensNow } from "../lib/homeSync";
import { LISTENS_UPDATED } from "../lib/listenShare";
import { HistoryList, exportListeningHistory, useListeningHistory } from "../components/ListeningHistory";
import { pageSlides } from "../lib/slidePaging";
import { useSettings } from "../stores/settings";
import { energyOf as energyIn, soundOf, useSound } from "../stores/sound";
import { ListeningCalendar } from "../components/ListeningCalendar";
import { replayFirstHeard, replayLineHeight, replayText, replayTextUnits, replayWordLength } from "../lib/replayCopy";
import { replayHeadline } from "../lib/replayVariants";
import { albumRunOf, decadeName, replayFacts, replayHas, replayLine, replayLineOf, replayLinesSpoken, type ReplayCategory } from "../lib/replayLines";
import { ROLLING_PERIODS, type RollingPeriod, type RollingSummary } from "../lib/replayWindow";
import { averageTempo, chaptersOf, chaptersText, climberIn, leadStories, leadToday, listenedTime as fmtHours, moversHeadline, periodNames, rangeText, windowId, type LeadKind, type LeadsShown } from "../lib/replayLead";
import { Slide, enter, useLively, useReplayFade } from "../components/ReplayMotion";
import { ToldSlide } from "../components/ReplayTold";
import { chooseSlides, energyThirds, slidePool, songsByRow, type ChartId, type Picture, type SlideChoice, type SlidesShown, type SongRow } from "../lib/replayPool";
import type { SongRef } from "../lib/replayMoments";
import { DayBars, MoverLists, Numbers, RangeBar, StoryChip, WeeksChart, YearRiver } from "../components/ReplayRolling";
import { countText, unitCount } from "../lib/counts";
import { replayArtworkIndex } from "../lib/replayArtwork";
import { onPlayEvent } from "../lib/playEvents";

interface Entry {
  id: string;
  title: string;
  artist: string;
  thumb: string;
  ms: number;
  plays: number;
}

type Asked = { period: RollingPeriod; back: number };

/** What opened each stretch on the last days: a small note of this window's, not a setting. */
const SHOWN_KEY = "songsta.replay.stories";
function storiesShown(): Partial<Record<RollingPeriod, LeadsShown>> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(SHOWN_KEY) ?? "{}");
    return kept && typeof kept === "object" && !Array.isArray(kept) ? kept : {};
  } catch {
    return {};
  }
}
/** Today's opening story for a stretch, remembered so tomorrow's is another one. */
function storyOfToday(period: RollingPeriod, stories: ReturnType<typeof leadStories>, today: string): number {
  const kept = storiesShown();
  const list = kept[period];
  const { first, shown } = leadToday(stories, Array.isArray(list) ? list : [], today);
  if (shown !== list) {
    try {
      localStorage.setItem(SHOWN_KEY, JSON.stringify({ ...kept, [period]: shown }));
    } catch {
      /* no room: tomorrow may open with the same story */
    }
  }
  return first;
}

/** Which slides a stretch had on the last days: tomorrow others get their turn. A note of this window's too. */
const SLIDES_KEY = "songsta.replay.slides";
function slidesShown(): Partial<Record<RollingPeriod, SlidesShown>> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(SLIDES_KEY) ?? "{}");
    return kept && typeof kept === "object" && !Array.isArray(kept) ? kept : {};
  } catch {
    return {};
  }
}
/** Today's slides out of the ones there could be (lib/replayPool.ts); a stretch gone by has the same ones every day. */
function slidesOfToday(data: RollingSummary, pool: readonly SlideChoice[], opening: LeadKind | undefined): ReturnType<typeof chooseSlides> {
  const { period, back } = data.window;
  const kept = slidesShown();
  const list = kept[period];
  const chosen = chooseSlides(pool, { period, totalMs: data.totalMs, today: windowId(data.window), shown: back === 0 && Array.isArray(list) ? list : [], opening });
  if (back === 0 && chosen.shown !== list) {
    try {
      localStorage.setItem(SLIDES_KEY, JSON.stringify({ ...kept, [period]: chosen.shown }));
    } catch {
      /* no room: tomorrow may show the same ones */
    }
  }
  return chosen;
}

/** A ring that fills as far as `part` (0–1), its words in the middle: an album's songs heard. */
function Ring({ part, size, label }: { part: number; size: number; label: string }) {
  const r = size / 2 - 5;
  const round = 2 * Math.PI * r;
  return (
    <span className="relative shrink-0 grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth={6} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--accent))" strokeWidth={6} strokeLinecap="round" strokeDasharray={round} strokeDashoffset={round * (1 - Math.min(1, Math.max(0, part)))} className="rp-a rp-ring" style={{ "--round": round, ...enter(700) } as CSSProperties} />
      </svg>
      <span className="relative text-[13px] font-black tabular-nums text-white">{label}</span>
    </span>
  );
}

/** A card's second line (Codex's lines have one): calm, under the headline. */
function Sub({ text, right = false }: { text?: string; right?: boolean }) {
  if (!text) return null;
  return <p style={enter(380)} className={`rp-a mt-3 max-w-[760px] text-[17px] leading-snug text-zinc-300 ${right ? "ml-auto text-right" : ""}`}>{text}</p>;
}

function fmtDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString(textLocale(), { month: "short", day: "numeric" });
}

const fmtClock = (h: number): string => `${String(h).padStart(2, "0")}:00`;

/** The width an element has now, kept up to date. */
function useWidth<E extends HTMLElement>(): [RefObject<E>, number] {
  const ref = useRef<E>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const seen = new ResizeObserver(() => setWidth(el.clientWidth));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [ref, width];
}

/**
 * A section's title, set as Replay sets them: a plain line, then the accent in italics. Its size comes
 * from the page's width (not the window's, which the panels share); a word longer than a line breaks
 * rather than running off the page.
 */
function Headline({ text, size, room, right = false }: { text: string; size: number; room?: number; right?: boolean }) {
  // Its longest word fits the room it has: the type gets smaller rather than a word breaking ("Gleic-her").
  const longest = replayWordLength(text);
  const fitted = Math.max(24, room ? Math.min(size, Math.floor(room / (longest * 0.6)), Math.floor(room * 2 / replayTextUnits(text))) : size);
  return (
    <h2 className={`rp-a font-display font-black tracking-[-0.06em] text-ink-hi break-words ${right ? "text-right" : ""}`} style={{ fontSize: fitted, lineHeight: replayLineHeight(0.92) }}>
      {text}
    </h2>
  );
}

/**
 * A bar of shares with each part's name in it, for formats, sources and genres. A part says its name
 * and share where they fit whole, only the share where that fits, else nothing (the title tells).
 */
function ShareBar({ parts }: { parts: { label: string; share: number; color: string; dark?: boolean }[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  return (
    <div ref={ref} style={enter(320)} className="rp-a rp-growx flex h-[72px] rounded-2xl overflow-hidden text-[14px] font-black">
      {parts.map((p) => {
        const percent = T("{n}%", { n: Math.round(p.share * 100) });
        const full = `${p.label} ${percent}`;
        // The part's room inside its padding, at about 8.8 px a character of 14 px black type.
        const room = p.share * width - 28;
        const text = room >= full.length * 8.8 ? full : room >= percent.length * 8.8 ? percent : "";
        return (
          <div
            key={p.label}
            title={full}
            className={`flex items-center px-3.5 min-w-0 ${p.dark ? "text-white" : "text-[#0b0b0d]"}`}
            style={{ width: `${p.share * 100}%`, background: p.color }}
          >
            <span className="truncate">{text}</span>
          </div>
        );
      })}
    </div>
  );
}

/** The days as up to twelve stretches for the pulse: months for a year or all time, else runs of days. */
function pulseOf(days: { date: string; ms: number }[], byMonth: boolean): { label: string; ms: number }[] {
  if (!days.length) return [];
  if (byMonth) {
    const months = new Map<string, number>();
    for (const d of days) months.set(d.date.slice(0, 7), (months.get(d.date.slice(0, 7)) ?? 0) + d.ms);
    return [...months.entries()].slice(-12).map(([month, ms]) => ({ label: new Date(`${month}-01T00:00:00`).toLocaleDateString(textLocale(), { month: "short" }), ms }));
  }
  const size = Math.max(1, Math.ceil(days.length / 12));
  const out: { label: string; ms: number }[] = [];
  for (let i = 0; i < days.length; i += size) {
    const run = days.slice(i, i + size);
    out.push({ label: fmtDate(run[0].date), ms: run.reduce((sum, d) => sum + d.ms, 0) });
  }
  return out;
}

/** Minutes per weekday, Monday first. */
function weekdaysOf(days: { date: string; ms: number }[]): { label: string; long: string; ms: number }[] {
  const out = Array.from({ length: 7 }, (_, i) => {
    // 2024-01-01 was a Monday.
    const d = new Date(2024, 0, 1 + i);
    return { label: d.toLocaleDateString(textLocale(), { weekday: "short" }), long: d.toLocaleDateString(textLocale(), { weekday: "long" }), ms: 0 };
  });
  for (const d of days) out[(new Date(`${d.date}T12:00:00`).getDay() + 6) % 7].ms += d.ms;
  return out;
}

/** The radial clock of the day's hours: each hour a ray, as long as it was listened. */
function HourClock({ hours, size }: { hours: number[]; size: number }) {
  const peak = hours.reduce((best, ms, h) => (ms > hours[best] ? h : best), 0);
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? peak;
  const max = Math.max(1, ...hours);
  const inner = 74;
  const outer = 190;
  // The hour under the pointer by its angle around the middle: anywhere on the clock, so there are no
  // gaps between the rays where it fell back to the peak. Back to the peak only off the clock.
  const point = (e: ReactPointerEvent<SVGSVGElement>): void => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - (box.left + box.width / 2);
    const y = e.clientY - (box.top + box.height / 2);
    if (Math.hypot(x, y) < (box.width / 420) * 40) return;
    const turn = (Math.atan2(y, x) + Math.PI / 2 + Math.PI * 2) % (Math.PI * 2);
    setHover(Math.round((turn / (Math.PI * 2)) * 24) % 24);
  };
  return (
    <div className="relative mx-auto shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 420 420" width={size} height={size} role="img" aria-label={T("Listening by hour of the day")} onPointerMove={point} onPointerLeave={() => setHover(null)}>
        {/* The whole face takes the pointer, between the rays too. */}
        <circle cx={210} cy={210} r={outer + 14} fill="transparent" />
        {hours.map((ms, h) => {
          const angle = (h / 24) * Math.PI * 2 - Math.PI / 2;
          const len = inner + 6 + (ms / max) * (outer - inner);
          const on = h === shown;
          return (
            <line
              key={h}
              x1={210 + Math.cos(angle) * inner}
              y1={210 + Math.sin(angle) * inner}
              x2={210 + Math.cos(angle) * len}
              y2={210 + Math.sin(angle) * len}
              strokeLinecap="round"
              className="rp-a"
              style={{ ...enter(250 + h * 26), stroke: on ? "rgb(var(--accent))" : "rgba(255,255,255,0.22)", strokeWidth: on ? 14 : 11, transition: "stroke 260ms ease, stroke-width 260ms ease" }}
            />
          );
        })}
        {/* The quarter hours, only where there's room for them beside the time in the middle. */}
        {size >= 280 &&
          [0, 6, 12, 18].map((h) => {
            const angle = (h / 24) * Math.PI * 2 - Math.PI / 2;
            return (
              <text key={h} x={210 + Math.cos(angle) * 52} y={214 + Math.sin(angle) * 52} textAnchor="middle" fontSize={12} fontWeight={800} fill="rgba(255,255,255,0.4)">
                {h}
              </text>
            );
          })}
      </svg>
      <div className="absolute inset-0 grid place-items-center pointer-events-none">
        <div className="rp-a text-center" style={enter(520)}>
          <div className="font-black tracking-[-0.03em] text-white leading-none" style={{ fontSize: Math.round(Math.max(15, Math.min(30, size * 0.072))) }}>
            {fmtClock(shown)}
          </div>
          <div className="font-bold text-zinc-400 mt-1" style={{ fontSize: Math.round(Math.max(10, Math.min(12, size * 0.03))) }}>
            {fmtHours(hours[shown])}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ReplayView() {
  // What was asked for (the pills show it at once) and what stands on the page, a moment later.
  const [asked, setAsked] = useState<Asked>({ period: "week", back: 0 });
  const [shown, setShown] = useState<(Asked & { data: RollingSummary }) | null>(null);
  const data = shown?.data ?? null;
  const period = shown?.period ?? asked.period;
  const back = shown?.back ?? 0;
  const [told, setTold] = useState<LeadKind | null>(null);
  // The slides that didn't make it into today's story, behind the ticket once asked for.
  const [more, setMore] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [artistThumbs, setArtistThumbs] = useState<Record<string, string>>({});
  const [pulseAt, setPulseAt] = useState<number | null>(null);
  const [dayAt, setDayAt] = useState<number | null>(null);
  const playQueue = usePlayer((s) => s.playQueue);
  const playing = usePlayer((s) => s.playing);
  const currentId = usePlayer((s) => s.queue[s.index]?.id ?? null);
  const toast = useUI((s) => s.toast);
  const navigate = useUI((s) => s.navigate);
  const { history, liked, playlists } = useLibrary();
  const byId = useCatalog((s) => s.byId);
  const profiles = useAlbumGenres(s => s.profiles);
  const { albums: libAlbums, artists: libArtists } = useLibraryIndex();
  const [root, width] = useWidth<HTMLDivElement>();
  // The room a section has inside the page's side margins.
  const w = Math.max(220, width - 48);
  // One slide is as tall as the page's scroller shows; while Replay is open the wheel, a swipe or Page
  // Up/Down goes from slide to slide in one move (lib/slidePaging.ts), and the history after them
  // scrolls freely.
  const [slideH, setSlideH] = useState(() => document.getElementById("view-scroll")?.clientHeight ?? 800);
  useLayoutEffect(() => {
    const scroller = document.getElementById("view-scroll");
    if (!scroller) return;
    const measure = (): void => setSlideH(scroller.clientHeight);
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(scroller);
    return () => seen.disconnect();
  }, []);
  useEffect(() => {
    const scroller = document.getElementById("view-scroll");
    const page = root.current;
    if (!scroller || !page) return;
    return pageSlides(scroller, page, { instant: () => useSettings.getState().reduceAnimation });
  }, [root]);

  // With a sync service, the other devices' plays are asked for at once; when some come, it counts again.
  useEffect(() => {
    void readListensNow();
    const again = (): void => setNonce((n) => n + 1);
    let updatedAt = 0;
    const offPlayback = onPlayEvent((event) => {
      if (event.deltaMs <= 0 || Date.now() - updatedAt < 15_000) return;
      updatedAt = Date.now(); again();
    });
    window.addEventListener(LISTENS_UPDATED, again);
    return () => { offPlayback(); window.removeEventListener(LISTENS_UPDATED, again); };
  }, []);

  // The listening calendar shows whole years, whatever the period: every day counted.
  const [allDays, setAllDays] = useState<{ date: string; ms: number }[]>([]);
  useEffect(() => {
    let cancelled = false;
    window.bytune
      ?.statsSummary("all")
      .then((res) => {
        if (!cancelled) setAllDays((res as { days?: { date: string; ms: number }[] }).days ?? []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [nonce]);

  const count = (a: Asked): Promise<RollingSummary> => window.bytune?.statsRolling(a.period, a.back) ?? Promise.reject(new Error("no bridge"));
  const failed = (err: unknown): void => setError(errorWords(err, T("Something went wrong")));
  // Each change of the stretch has a number: only the newest one is put on the page.
  const turn = useRef(0);
  const fade = useReplayFade();
  const goTo = async (next: Asked): Promise<void> => {
    const mine = ++turn.current;
    setAsked(next);
    const coming = count(next).then((res) => ({ res }), (err: unknown) => ({ err }));
    await fade.cover();
    const got = await coming;
    if (mine !== turn.current) return;
    flushSync(() => {
      if ("err" in got) failed(got.err);
      else {
        setTold(null);
        setMore(false);
        setPulseAt(null);
        setDayAt(null);
        setShown({ ...next, data: got.res });
      }
    });
    await fade.uncover();
  };
  const choose = (key: RollingPeriod): void => {
    if (key === asked.period && asked.back === 0) return;
    void goTo({ period: key, back: 0 });
  };
  const step = (by: 1 | -1): void => {
    void goTo({ period: asked.period, back: Math.max(0, asked.back + by) });
  };

  // The first count, and again when something new was heard: the same stretch, without a change of scene.
  const askedNow = useRef(asked);
  askedNow.current = asked;
  useEffect(() => {
    const mine = turn.current;
    const want = askedNow.current;
    setError(null);
    count(want)
      .then((res) => {
        if (mine === turn.current) setShown({ ...want, data: res });
      })
      .catch((err: unknown) => {
        if (mine === turn.current) failed(err);
      })
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce]);

  // Artist photos come from the identity cache; names it doesn't know yet are resolved once and cached.
  useEffect(() => {
    if (!data) return;
    let alive = true;
    void Promise.all(
      data.artists.slice(0, 10).map(async (a) => {
        if (a.thumb || artistThumbs[a.name]) return;
        const meta = await resolveArtistAbout(a.name);
        if (meta?.thumb && alive && !artistThumbs[a.name]) setArtistThumbs((prev) => ({ ...prev, [a.name]: meta.thumb as string }));
      })
    );
    return () => {
      alive = false;
    };
    // artistThumbs intentionally excluded: re-running on our own writes would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  type AlbumEntry = { name: string; artist?: string; thumb?: string };
  const artwork = useMemo(() => replayArtworkIndex([
    ...libAlbums.flatMap((a) => a.tracks.map((t) => ({ ...t, albumArtist: a.artist, thumb: a.thumb || t.thumb }))),
    ...byId.values(), ...history, ...liked, ...playlists.flatMap((p) => p.tracks),
  ]), [libAlbums, byId, history, liked, playlists]);
  const albumThumb = (al: AlbumEntry): string => artwork.album(al)[0] || "";
  const albumFallbacks = (al: AlbumEntry): string[] => artwork.album(al);

  // What the library can tell about the period's songs: genres, formats, sources.
  const facts = useMemo(() => {
    const every = data?.every ?? [];
    const genres = new Map<string, number>();
    const formats = { hires: 0, lossless: 0, lossy: 0 };
    const sources = { local: 0, jf: 0, ss: 0 };
    for (const e of every) {
      const t = byId.get(e.id);
      const source = e.id.startsWith("jf:") ? "jf" : e.id.startsWith("ss:") ? "ss" : e.id.startsWith("local:") ? "local" : null;
      if (source) sources[source] += e.ms;
      if (!t) continue;
      creditGenres(genres, genreProfileOf(t, profiles), e.ms);
      const name = (t.codec || t.container || "").toUpperCase();
      const lossless = t.lossless || /FLAC|ALAC|WAV|AIFF|APE|WV|DSD/.test(name);
      if (lossless && ((t.bitsPerSample ?? 16) > 16 || (t.sampleRate ?? 44100) > 48000)) formats.hires += e.ms;
      else if (lossless) formats.lossless += e.ms;
      else if (name) formats.lossy += e.ms;
    }
    const genreTotal = [...genres.values()].reduce((a, b) => a + b, 0);
    return { genres: [...genres.entries()].sort((a, b) => b[1] - a[1]), genreTotal, formats, sources };
  }, [data, byId, profiles]);

  // The period before's genres, from the library as the period's own (for Codex's comparisons).
  const beforeGenres = useMemo(() => {
    const genres = new Map<string, number>();
    for (const e of data?.before?.every ?? []) {
      const t = byId.get(e.id);
      if (t) creditGenres(genres, genreProfileOf(t, profiles), e.ms);
    }
    return { genres: [...genres.entries()].sort((a, b) => b[1] - a[1]), genreTotal: [...genres.values()].reduce((a, b) => a + b, 0) };
  }, [data, byId, profiles]);

  // The stories the stretch has, and the one it opens with: today's, until another one is asked for.
  const sounds = useSound((s) => s.facts);
  const stories = useMemo(() => {
    if (!data) return [];
    const bpmOf = (id: string): number | undefined => soundOf(byId.get(id), sounds)?.bpm;
    return leadStories(data, { tempo: averageTempo(data.every, bpmOf), tempoBefore: data.before && averageTempo(data.before.every, bpmOf), here: T("This computer") });
  }, [data, byId, sounds]);
  const firstStory = useMemo(() => (stories.length && back === 0 ? storyOfToday(period, stories, windowId(data!.window)) : 0), [stories, back, period, data]);
  // Today's first, then the others, the most striking first.
  const storyOrder = useMemo(() => (stories.length ? [stories[firstStory], ...stories.filter((_, i) => i !== firstStory)] : []), [stories, firstStory]);
  const storyAt = Math.max(0, told ? storyOrder.findIndex((x) => x.kind === told) : 0);
  const lead = storyOrder[storyAt];

  // The period's facts for Codex's lines (lib/replayLines.ts): which of a card's lines is true.
  const story = useMemo(() => {
    if (!data || data.totalMs <= 0) return null;
    const { from, to } = data.window;
    const before = data.before;
    // The top album's run (Codex's "Ein Album am Stück"): the library's album of that name and artist, its
    // songs played at least once.
    const top = data.albums[0];
    const albumHere = top ? libAlbums.find((a) => a.title.toLowerCase() === top.name.toLowerCase() && (!top.artist || a.artist.toLowerCase() === top.artist.toLowerCase())) : undefined;
    const albumRun = albumRunOf(albumHere, new Set(data.every.filter((e) => e.plays > 0).map((e) => e.id)));
    return replayFacts({
      totalMs: data.totalMs,
      plays: data.plays,
      tracks: data.every.map((e) => ({ id: e.id, ms: e.ms, plays: e.plays, year: byId.get(e.id)?.year })),
      artists: data.artists,
      albums: data.albums,
      artistCount: data.counts?.artists,
      albumCount: data.counts?.albums,
      hours: data.hours,
      days: data.days,
      freshCount: data.freshCount ?? 0,
      genres: facts.genres,
      genreTotal: facts.genreTotal,
      formats: facts.formats,
      sources: facts.sources,
      comebacks: data.comebacks ?? [],
      comebackCount: data.comebackCount ?? data.comebacks?.length ?? 0,
      newFaces: data.newFaces ?? [],
      newFaceCount: data.newFaceCount ?? data.newFaces?.length ?? 0,
      from,
      to: to - 1,
      before: before
        ? { id: before.id, complete: before.complete && before.detailed, totalMs: before.totalMs, activeDays: before.activeDays, artists: before.detailed ? before.artists : [], genres: beforeGenres.genres, genreTotal: beforeGenres.genreTotal }
        : undefined,
      albumRun,
    });
  }, [data, facts, byId, beforeGenres, libAlbums]);

  // Everything this stretch could tell, and today's pick of it (lib/replayPool.ts). The two charts whose words
  // only some languages have, and the ones without anything to draw, aren't in it.
  const thirds = useMemo(() => energyThirds([...byId.values()].map((t) => energyIn(t, sounds))), [byId, sounds]);
  const chosen = useMemo(() => {
    if (!data || !story) return null;
    const here = songsByRow(byId.values());
    const likedHere = songsByRow(liked);
    const songOf = (row: SongRow): SongRef | undefined => {
      const t = here(row);
      return t && { id: t.id, title: t.title, artist: t.artist, album: t.album, thumb: t.thumb ?? "" };
    };
    const pool = slidePool({
      summary: data,
      stories,
      facts: story,
      bpmOf: (row) => soundOf(here(row), sounds)?.bpm,
      energyOf: (row) => {
        const t = here(row);
        return t && energyIn(t, sounds);
      },
      thirds,
      yearOf: (row) => here(row)?.year,
      liked: liked.length >= 10 ? (row) => !!likedHere(row) : undefined,
      songOf,
      here: T("This computer"),
    });
    const cant = new Set<string>();
    if (data.window.period === "twelveMonths" && chaptersText(data, chaptersOf(data))) cant.add("pulse");
    if (pulseOf(data.days, data.window.period === "all").length < 3) cant.add("pulse");
    if (!replayHas("weekend", story) || !replayLine("weekend", story, windowId(data.window))) cant.add("rhythm");
    if (!replayHas("decades", story) || !replayLine("decades", story, windowId(data.window), { decade: story.topDecade ? decadeName(story.topDecade) : undefined })) cant.add("decades");
    if (!allDays.some((d) => d.ms > 0)) cant.add("calendar");
    return slidesOfToday(data, pool.filter((x) => !cant.has(x.id)), storyOrder[0]?.kind);
  }, [data, story, stories, storyOrder, byId, sounds, thirds, liked, allDays]);
  // Artists only a told slide names need their photo as well.
  useEffect(() => {
    let alive = true;
    const names = [...(chosen?.story ?? []), ...(more ? chosen?.rest ?? [] : [])].flatMap(({ told: t }) => (!t ? [] : t.drawing.kind === "sides" ? t.drawing.items.map((x) => x.picture) : t.drawing.kind === "card" && t.drawing.picture ? [t.drawing.picture] : [])).flatMap((p) => ("artist" in p ? [p.artist] : []));
    for (const name of new Set(names)) {
      if (artistThumbs[name]) continue;
      void resolveArtistAbout(name).then((meta) => {
        if (meta?.thumb && alive) setArtistThumbs((prev) => (prev[name] ? prev : { ...prev, [name]: meta.thumb as string }));
      }, () => undefined);
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen, more]);
  const lively = useLively();

  if (error) {
    // In the page's own element: another one would leave the measuring and the paging with the one that's gone.
    return (
      <div ref={root} className="page-bleed -mt-5 overflow-x-clip relative">
        <ErrorState title={T("Replay didn't load")} body={T("Give it another try.")} onRetry={() => setNonce((n) => n + 1)} />
      </div>
    );
  }

  const hasData = !!data && data.totalMs > 0;
  // Headlines take turns from day to day (lib/replayVariants.ts).
  const pid = data ? windowId(data.window) : "";
  const line = (category: ReplayCategory, values: Record<string, string | number | undefined> = {}) => (story ? replayLine(category, story, pid, values) : null);
  const openingText = lead?.headline ?? T("Nothing here yet");
  const comebacks = data?.comebacks ?? [];
  const newFaces = data?.newFaces ?? [];
  const names = periodNames(period);
  const periodName = data && back > 0 ? rangeText(data.window.firstDay, data.window.lastDay) : names.own;
  const minutes = Math.round((data?.totalMs ?? 0) / 60000);
  const topAlbum = data?.albums[0];
  const topAlbumThumb = topAlbum ? albumThumb(topAlbum) : "";
  const flowCovers = (data?.albums ?? []).map(albumThumb).filter(Boolean).slice(0, 7);
  const five = (data?.topPlayed ?? [...(data?.tracks ?? [])].sort((a, b) => b.plays - a.plays || b.ms - a.ms)).slice(0, 5);
  const topSongs = (data?.topPlayed ?? data?.tracks ?? []).slice(0, 20);
  const asTrack = (e: Entry): Track => byId.get(e.id) ?? { id: e.id, title: e.title, artist: e.artist, thumb: e.thumb, duration: 0 };
  const coverOf = (e: Entry): string => artwork.song(e)[0] || "";
  const pulse = pulseOf(data?.days ?? [], period === "all");
  const maxPulse = Math.max(1, ...pulse.map((p) => p.ms));
  const pulseCovers = flowCovers.length ? flowCovers : topSongs.map((e) => coverOf(e)).filter(Boolean);
  const weekdays = weekdaysOf(data?.days ?? []);
  const bestDay = weekdays.reduce((best, d, i) => (d.ms > weekdays[best].ms ? i : best), 0);
  const maxDay = Math.max(1, ...weekdays.map((d) => d.ms));
  const faces = (data?.artists ?? []).slice(0, 5).map((a) => ({ ...a, photo: a.thumb || artistThumbs[a.name] || "" }));
  const hourTotal = (data?.hours ?? []).reduce((a, b) => a + b, 0);
  const topLine = five[0] ? line("topTrack", { song: five[0].title, artist: five[0].artist, plays: five[0].plays }) : null;
  const pulseLine = line("pulse", { date: story?.largestDay ? new Date(`${story.largestDay}T12:00:00`).toLocaleDateString(textLocale(), { day: "numeric", month: "long" }) : undefined });
  // With the week's rhythm card there, the day of the week doesn't say "weekend" or "midweek" as well: one
  // thought once (Codex's concept).
  const weekShown = period !== "week" && !!story && replayHas("weekend", story) && !!line("weekend");
  const dayLine = story ? replayLine("weekday", story, pid, { weekday: weekdays[bestDay]?.long }, weekShown ? ["weekday.weekend", "weekday.weekday"] : []) : null;
  const artistLine = line("topArtist", { artist: faces[0]?.name, count: data?.counts?.artists });
  const freshLine = line("discoveries", { count: data?.freshCount });
  const genreLine = facts.genres.length
    ? line("genre", { genre: facts.genres[0][0], genreA: facts.genres[0][0], genreB: facts.genres[Math.min(facts.genres.length - 1, 4)][0] })
    : null;
  const closingLine = line("closing");
  const topDecade = story?.topDecade ? decadeName(story.topDecade) : undefined;
  const decadeLine = story && replayHas("decades", story) ? line("decades", { decade: topDecade }) : null;
  const weekLine = story && replayHas("weekend", story) ? line("weekend") : null;
  const percent = (x: number): string => T("{n}%", { n: Math.round(x * 100) });
  // The seven days say it all themselves: no pulse of them, no weekday, no week's rhythm beside them.
  const week = period === "week";
  const movers = data?.movers;
  const chapters = data && period === "twelveMonths" ? chaptersOf(data) : [];
  const yearText = data && chapters.length ? chaptersText(data, chapters) : null;
  const rising = movers && climberIn(movers)?.key;
  const comebackLine = comebacks.length ? line("comeback", { song: comebacks[0].title }) : null;
  const newFaceLine = newFaces.length ? line("newArtist", { artist: newFaces[0].name, count: data?.newFaceCount }) : null;
  const peakHour = (data?.hours ?? []).reduce((best, ms, h, all) => (ms > all[best] ? h : best), 0);
  const formatTotal = facts.formats.hires + facts.formats.lossless + facts.formats.lossy;
  const sourceTotal = facts.sources.local + facts.sources.jf + facts.sources.ss;

  const albumOf = (name: string, artist?: string) =>
    libAlbums.find((a) => a.title.toLowerCase() === name.toLowerCase() && (!artist || a.artist.toLowerCase() === artist.toLowerCase())) ??
    libAlbums.find((a) => a.title.toLowerCase() === name.toLowerCase());
  const topAlbumInLibrary = topAlbum ? albumOf(topAlbum.name, topAlbum.artist) : undefined;
  // "Almost cover to cover" only while it's almost: with every song heard, the count says it.
  const albumRunLine = story && topAlbum && story.albumHeard < story.albumTracks ? replayLineOf("topAlbum.full", story, { album: topAlbum.name }) : null;

  const playSongs = (list: Entry[], start = 0): void => {
    const tracks = list.map((e) => asTrack(e));
    if (!tracks.length) return;
    playQueue(tracks, start);
    toast(T("Playing {title}", { title: tracks[start].title }), "info");
  };
  const keepAsPlaylist = (): void => {
    const tracks = topSongs.map((e) => byId.get(e.id)).filter((t): t is Track => !!t);
    if (!tracks.length) return;
    const lib = useLibrary.getState();
    const p = lib.createPlaylist(T("Replay · {period}", { period: periodName }));
    lib.setPlaylistTracks(p.id, tracks);
    toast(T("Saved as “{name}”", { name: p.name }), "success", undefined, { label: T("Open"), run: () => navigate({ name: "playlist", param: p.id }) });
  };
  const openArtist = (name: string): void => {
    const lead = leadArtist(name);
    const known = libArtists.find((a) => a.name.toLowerCase() === lead.toLowerCase());
    navigate({ name: "artist", param: known?.route ?? artistRoute(lead) });
  };

  // Layout from the room there is: the page's width, and the height of one slide (the panel between
  // the side panels, under the search and over the player). Every part of Replay is one slide, and one
  // turn of the wheel goes on to the next (the page's scroller snaps while Replay shows), so each part
  // is laid out to fit that box whatever its shape: a size takes the smaller of what the width and
  // the height allow.
  const H = Math.max(360, slideH);
  const padY = Math.round(Math.min(64, Math.max(28, H * 0.07)));
  const h = H - padY * 2;
  const wide = w >= 820;
  const roomy = w >= 600;
  // A laptop's panel: the opening stands closer together, so it still fits.
  const low = h < 540;
  const px = (min: number, share: number, max: number, room = w): number => Math.round(Math.min(max, Math.max(min, room * share)));
  // A two-line title takes at most a fifth of a slide.
  const headSize = Math.round(Math.min(px(38, 0.13, 112), Math.max(32, (h * 0.2) / 1.84)));
  const headH = headSize * replayLineHeight(0.92) * 2;
  const openSize = Math.round(Math.min(px(38, 0.1, 124), Math.max(32, (h * (week ? 0.24 : 0.28)) / (replayLineHeight(0.92) * 2)), Math.max(30, (w * 2) / replayTextUnits(openingText)), Math.max(28, w / (replayWordLength(openingText) * 0.6))));
  const numberSize = Math.round(Math.min(px(28, 0.05, 56), Math.max(26, h * 0.08)));
  const flowBase = Math.round(Math.min(330, w * 0.27, h * (low ? 0.22 : 0.28)));
  // N°1: the cover beside the name when there's room, above it when not.
  // The new stories' picture and name (a comeback, a new face): a little smaller than the album of the period.
  const albumSideFor = roomy ? Math.round(Math.min(480, w * 0.42, h * 0.8)) : Math.round(Math.max(120, Math.min(360, w - 40, h * 0.42)));
  const storySide = Math.round(Math.min(340, albumSideFor * 0.78));
  const storyTitleSize = Math.round(Math.max(30, Math.min(72, storySide * 0.24)));
  const albumSide = roomy ? Math.round(Math.min(480, w * 0.42, h * 0.8)) : Math.round(Math.max(120, Math.min(360, w - 40, h * 0.42)));
  const albumCol = roomy ? w - albumSide + 20 : w;
  const longestWord = Math.max(4, ...(topAlbum?.name ?? "").split(/\s+/).map((word) => word.length));
  const albumTitleSize = Math.round(Math.max(26, Math.min(124, albumCol * 0.17, albumCol / (longestWord * 0.62), h * (roomy ? 0.14 : 0.08))));
  const numberOneSize = Math.round(Math.min(px(56, 0.3, 180, albumCol), Math.max(40, h * (roomy ? 0.2 : 0.1))));
  const tagSize = px(14, 0.024, 20);
  // Five: five across when there's room, else a row to slide sideways; no taller than the slide holds.
  const cardGap = 16;
  const fiveW = Math.round(Math.max(110, Math.min(roomy ? (w - cardGap * 4) / 5 : 210, h - headH - 48 - 92)));
  const rankSize = px(44, 0.5, 104, fiveW);
  const fiveTitleSize = px(14, 0.09, 19, fiveW);
  // Prime time: the clock beside the title, or under it.
  const clockSize = Math.round(Math.min(420, wide ? w * 0.42 : w, wide ? h * 0.92 : Math.max(160, h - headH - 120)));
  // The pulse.
  const pulseStep = pulse.length > 0 ? w / pulse.length : w;
  const pulseMax = Math.round(Math.max(40, Math.min(190, pulseStep * 1.1, (h - headH - 110) / 2.1)));
  const pulseAreaH = Math.round(pulseMax * 2.1) + 40;
  // The four weeks: who moved beside the lines, else under them.
  const moversBeside = w >= 900;
  // The week.
  const barsH = Math.round(Math.min(260, Math.max(120, h - headH - 70)));
  // The faces: one row when they fit, the first the largest; else a row to slide sideways.
  const faceWeights = [1, 0.78, 0.66, 0.56, 0.48].slice(0, faces.length);
  const faceUnit = (w - 20 * Math.max(0, faces.length - 1)) / Math.max(1, faceWeights.reduce((a, b) => a + b, 0));
  const facesNarrow = faceUnit * (faceWeights[faceWeights.length - 1] ?? 1) < 80;
  const faceRoom = Math.max(80, (h - headH - 120) / 1.2);
  const faceSize = (i: number): number =>
    Math.round(
      facesNarrow
        ? Math.min(190, w * 0.62, faceRoom) * (i === 0 ? 1 : 0.8)
        : Math.min([360, 280, 240, 200, 170][i], faceUnit * faceWeights[i], faceRoom * faceWeights[i])
    );
  // New to you: as many rows as the slide holds.
  const freshCols = wide ? 4 : w >= 380 ? 2 : 1;
  const freshRows = Math.max(1, Math.floor((h - headH - 40 + 12) / 84));
  const freshShown = (data?.fresh ?? []).slice(0, freshCols * freshRows);
  // Mostly which genre, and how it sounded: one slide when both fit, two when not.
  const hasGenres = enoughGenreCoverage(facts.genreTotal, data?.totalMs ?? 0);
  const hasSounds = formatTotal > 0 || sourceTotal > 0;
  const barsSideBySide = w >= 760;
  // What the genres did against the stretch before, while there's room for the row.
  const shifts = hasGenres && story && h - headH > 330 ? story.genreShifts : [];
  const soundsTogether = hasGenres && hasSounds && h - headH - 40 - 72 - 44 - (shifts.length ? 54 : 0) >= (barsSideBySide ? 128 : 268);
  // The ticket: beside the title when there's room.
  const ticketRow = w >= 1000;
  const ticketW = Math.min(530, w);
  const ticketH = Math.round(Math.min(300, ticketRow ? h * 0.75 : Math.max(180, h - headH - 150)));
  const ticketArt = ticketW < 460 ? 0.3 : 0.43;
  const ticketText = ticketW * (1 - ticketArt) - 51;
  const ticketSize = Math.round(Math.max(22, Math.min(56, ticketText / (Math.max(4, periodName.length) * 0.56))));

  // Pointing anywhere along the pulse or the week picks the nearest one: no gaps that fall back.
  const pickPulse = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const box = e.currentTarget.getBoundingClientRect();
    setPulseAt(Math.min(pulse.length - 1, Math.max(0, Math.floor((e.clientX - box.left) / pulseStep))));
  };
  const pickDay = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const box = e.currentTarget.getBoundingClientRect();
    setDayAt(Math.min(6, Math.max(0, Math.floor(((e.clientX - box.left) / Math.max(1, box.width)) * 7))));
  };

  const genreBar = (
    <ShareBar
      parts={[
        ...facts.genres.slice(0, 4).map(([name, ms], i) => ({ label: name, share: ms / facts.genreTotal, color: ["rgb(var(--accent))", "#7dd3fc", "#fbbf24", "#5eead4"][i] })),
        ...(facts.genres.length > 4 ? [{ label: T("Other"), share: facts.genres.slice(4).reduce((a, [, ms]) => a + ms, 0) / facts.genreTotal, color: "#3f3f46", dark: true }] : []),
      ]}
    />
  );
  const soundBars = (
    <div className={`flex gap-7 ${barsSideBySide ? "" : "flex-col"}`}>
      {formatTotal > 0 && (
        <div className="flex-1 min-w-0">
          <div className="text-[26px] font-black tracking-[-0.03em] text-white mb-3">{T("How it sounded")}</div>
          <ShareBar
            parts={[
              { label: T("Hi-Res"), share: facts.formats.hires / formatTotal, color: "#5eead4" },
              { label: T("Lossless"), share: facts.formats.lossless / formatTotal, color: "#ffffff" },
              { label: T("Lossy"), share: facts.formats.lossy / formatTotal, color: "#3f3f46", dark: true },
            ].filter((p) => p.share >= 0.005)}
          />
        </div>
      )}
      {sourceTotal > 0 && (
        <div className="flex-1 min-w-0">
          <div className="text-[26px] font-black tracking-[-0.03em] text-white mb-3">{T("Where it came from")}</div>
          <ShareBar
            parts={[
              { label: T("Jellyfin"), share: facts.sources.jf / sourceTotal, color: "rgb(var(--accent))" },
              { label: T("Navidrome"), share: facts.sources.ss / sourceTotal, color: "#fbbf24" },
              { label: T("Your folders"), share: facts.sources.local / sourceTotal, color: "#7dd3fc" },
            ].filter((p) => p.share >= 0.005)}
          />
        </div>
      )}
    </div>
  );
  const blurred = (strong: boolean) =>
    topAlbumThumb ? (
      <img
        src={topAlbumThumb}
        alt=""
        aria-hidden
        className={`absolute -inset-20 w-[calc(100%+160px)] h-[calc(100%+160px)] object-cover ${strong ? "blur-[110px] saturate-150 brightness-[0.32]" : "blur-[80px] saturate-[1.7] brightness-50"}`}
      />
    ) : undefined;

  // The slides with a drawing of their own; which of them come is lib/replayPool.ts's to say.
  const charts: Partial<Record<ChartId, () => ReactNode>> = !data ? {} : {
    // Four weeks: the top five's ways, and who climbed, came back or grew quieter.
    movers: () => (
      <>
          {movers && movers.lines.length > 0 && (
            <Slide height={H} pad={padY} className="bg-[#101013]">
              <div className="rp-a mb-3 text-[13px] font-black tracking-[0.2em] text-accent">{T("WHAT CHANGED")}</div>
              <Headline room={w} size={Math.round(headSize * 0.86)} text={moversHeadline(movers)} />
              <div className={`mt-7 flex-1 flex ${moversBeside ? "gap-10 min-h-[210px] max-h-[440px]" : "flex-col gap-6 max-h-[560px]"}`}>
                <div className={`flex-1 min-w-0 ${moversBeside ? "min-h-0" : "min-h-[210px]"}`}>
                  <WeeksChart movers={movers} rising={rising} />
                </div>
                <div className="shrink-0" style={moversBeside ? { width: Math.round(Math.min(330, w * 0.3)) } : undefined}>
                  <MoverLists movers={movers} photo={(m) => m.thumb || artistThumbs[m.name] || ""} onOpen={openArtist} beside={moversBeside} room={moversBeside ? Math.min(440, h - headH - 60) : w} />
                </div>
              </div>
            </Slide>
          )}
      </>
    ),
    // Twelve months: the year as a river, cut into its seasons.
    chapters: () => (
      <>
          {yearText && (
            <Slide height={H} pad={padY} className="bg-[#101013]">
              <div className="rp-a mb-3 text-[13px] font-black tracking-[0.2em] text-accent">{T("YOUR YEAR IN CHAPTERS")}</div>
              <Headline room={w} size={Math.round(headSize * 0.86)} text={yearText.headline} />
              <Sub text={yearText.body} />
              <div className="mt-7 flex-1 min-h-[230px] flex flex-col">
                <YearRiver months={data.monthRows} chapters={chapters} coverOf={albumThumb} onOpen={(a) => { const found = albumOf(a.name, a.artist); if (found) navigate({ name: "album", param: found.route }); }} />
              </div>
            </Slide>
          )}
      </>
    ),
    // N°1: the album of the period, in its own colours.
    album: () => (
      <>
          {topAlbum && (
            <Slide height={H} pad={padY} back={blurred(false)}>
              <div className={`flex ${roomy ? "items-center gap-10" : "flex-col gap-6"}`}>
                {/* What's tilted stands in what fades, never the same element: it would be drawn anew at the end. */}
                <div className="rp-a shrink-0" style={{ marginLeft: roomy ? -60 : 0, ...enter(80) }}>
                  <div className="rounded-2xl overflow-hidden shadow-[0_60px_140px_-30px_rgba(0,0,0,0.95)]" style={{ width: albumSide, height: albumSide, rotate: "-8deg" }}>
                    <Artwork src={topAlbumThumb} fallbacks={topAlbum ? albumFallbacks(topAlbum) : []} className="w-full h-full" rounded="rounded-none" iconClassName="w-14 h-14" alt="" />
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="rp-a w-fit font-black leading-[0.8] text-transparent" style={{ fontSize: numberOneSize, WebkitTextStroke: "3px rgba(255,255,255,0.4)", ...enter(420) }}>
                    N°1
                  </div>
                  <button
                    onClick={() => topAlbumInLibrary && navigate({ name: "album", param: topAlbumInLibrary.route })}
                    disabled={!topAlbumInLibrary}
                    title={topAlbumInLibrary ? T("Open {name}", { name: topAlbum.name }) : undefined}
                    className="block max-w-full text-left font-display font-black tracking-[-0.06em] leading-[0.92] text-white mt-4 break-words disabled:cursor-default"
                    style={{ fontSize: albumTitleSize }}
                  >
                    {topAlbum.name}
                  </button>
                  <div className="flex items-center gap-3 mt-5 flex-wrap">
                    <span className="rp-a inline-block" style={enter(820)}>
                      <span className="inline-block px-4 py-2 bg-[#0b0b0d] text-white font-extrabold" style={{ fontSize: tagSize, rotate: "2deg" }}>
                        {[topAlbum.artist, fmtHours(topAlbum.ms), plural(topAlbum.plays, T("play"), T("plays"))].filter(Boolean).join(" — ")}
                      </span>
                    </span>
                    {topAlbumInLibrary && (
                      <button
                        onClick={() => usePlayer.getState().playAll(topAlbumInLibrary.tracks)}
                        aria-label={T("Play {title}", { title: topAlbum.name })}
                        style={enter(980)}
                        className="rp-a w-12 h-12 rounded-full bg-white text-[#0b0b0d] grid place-items-center hover:scale-105 active:scale-95 transition-transform"
                      >
                        <Play className="w-5 h-5 fill-current" />
                      </button>
                    )}
                  </div>
                  {/* How much of it the period heard (Codex's "Ein Album am Stück"): a ring for its songs. */}
                  {story && story.albumHeard >= 3 && replayLinesSpoken() && (
                    <div className="rp-a mt-6 flex items-center gap-4" style={enter(960)}>
                      <Ring part={story.albumCompletion} size={64} label={`${story.albumHeard}/${story.albumTracks}`} />
                      <div className="min-w-0">
                        {albumRunLine && <div className="text-[17px] font-black text-white">{albumRunLine.headline}</div>}
                        <div className="text-[14px] text-zinc-300">{T("{heard} of {total} songs heard", { heard: story.albumHeard, total: story.albumTracks })}</div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </Slide>
          )}
      </>
    ),
    // Back after a long pause: the song, and the pause as a line from then to now.
    comeback: () => (
      <>
          {comebacks.length > 0 && (
            <Slide height={H} pad={padY} className="bg-[#0c1624]">
              <Headline room={w} size={headSize} text={comebackLine?.headline ?? replayHeadline("comeback", pid)} />
              <Sub text={comebackLine?.body} />
              <div className={`mt-10 flex ${roomy ? "items-center gap-12" : "flex-col gap-6"}`}>
                <div className="rp-a shrink-0" style={enter(260)}>
                  <button
                    onClick={() => playSongs(comebacks, 0)}
                    title={T("Play {title}", { title: comebacks[0].title })}
                    className="block rounded-2xl overflow-hidden shadow-[0_40px_100px_-30px_rgba(0,0,0,0.95)] hover:brightness-110"
                    style={{ width: storySide, height: storySide, rotate: "-3deg" }}
                  >
                    <Artwork src={coverOf(comebacks[0])} fallbacks={artwork.song(comebacks[0])} className="w-full h-full" rounded="rounded-none" iconClassName="w-12 h-12" alt="" />
                  </button>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-display font-black tracking-[-0.04em] leading-[0.95] text-white break-words" style={{ fontSize: storyTitleSize }}>
                    {comebacks[0].title}
                  </div>
                  <div className="rp-a mt-2 text-[15px] text-zinc-300" style={enter(720)}>{comebacks[0].artist}</div>
                  <div className="mt-8 max-w-[560px]">
                    <div className="rp-a text-center text-[15px] font-extrabold text-white" style={enter(1500)}>{T("{days} days apart", { days: comebacks[0].days })}</div>
                    <div className="relative mt-3 h-3">
                      <span className="rp-a rp-growx absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2 bg-sky-300/50" style={enter(900)} />
                      <span className="rp-a absolute left-0 top-1/2 w-3 h-3 -translate-y-1/2 rounded-full bg-sky-300" style={enter(820)} />
                      <span className="rp-a absolute right-0 top-1/2 w-3 h-3 -translate-y-1/2 rounded-full bg-sky-300" style={enter(1400)} />
                    </div>
                    <div className="rp-a mt-2 flex justify-between text-[12px] text-zinc-400" style={enter(1450)}>
                      <span>
                        {T("then")} · {new Date(comebacks[0].lastBefore).toLocaleDateString(textLocale(), { month: "long", year: "numeric" })}
                      </span>
                      <span>{T("now")}</span>
                    </div>
                  </div>
                  <div className="mt-8 flex items-center gap-3 flex-wrap">
                    <button
                      onClick={() => playSongs(comebacks, 0)}
                      style={enter(980)}
                      className="rp-a h-11 px-5 rounded-full bg-sky-300 text-[#0b0b0d] text-[14px] font-extrabold hover:brightness-110 active:scale-95 transition"
                    >
                      {T("Play the comebacks")}
                    </button>
                    {comebacks.slice(1, 5).map((c, i) => (
                      <button
                        key={c.id}
                        onClick={() => playSongs(comebacks, i + 1)}
                        title={`${c.title} · ${T("{days} days apart", { days: c.days })}`}
                        style={enter(1100 + i * 90)}
                        className="rp-a w-11 h-11 shrink-0 rounded-lg overflow-hidden transition-transform hover:scale-105"
                      >
                        <Artwork src={coverOf(c)} fallbacks={artwork.song(c)} className="w-full h-full" rounded="rounded-none" iconClassName="w-4 h-4" alt="" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </Slide>
          )}
      </>
    ),
    // Prime time, on a clock.
    clock: () => (
      <>
          {hourTotal > 0 && (
            <Slide height={H} pad={padY} className="bg-[#101013]">
              <div className={wide ? "flex items-center gap-12" : "flex flex-col gap-8"}>
                <div className="flex-1 min-w-0">
                  <Headline room={wide ? w - clockSize - 48 : w} size={wide ? Math.round(Math.min(px(38, 0.2, 112, w - clockSize - 48), headSize * 1.1)) : headSize} text={line("timeOfDay", { time: fmtClock(peakHour) })?.headline ?? replayText("peakHour", { time: fmtClock(peakHour) })} />
                  <p className="rp-a text-[16px] text-ink-dim mt-4 max-w-[440px]" style={enter(420)}>{T("Each ray is an hour of the day, as long as you listened then. Point at one.")}</p>
                </div>
                <HourClock hours={data.hours} size={clockSize} />
              </div>
            </Slide>
          )}
      </>
    ),
    // The pulse: the period as records on a wave, the bigger the more played.
    pulse: () => (
      <>
          {!week && !yearText && pulse.length > 2 && (
            <Slide height={H} pad={padY}>
              <Headline room={w} size={headSize} text={pulseLine?.headline ?? replayText("pulse")} />
              <Sub text={pulseLine?.body} />
              <p className="text-[16px] text-ink-dim mt-5 min-h-[24px]">
                {pulseAt !== null ? T("{label}: {time}", { label: pulse[pulseAt].label, time: fmtHours(pulse[pulseAt].ms) }) : T("The bigger the record, the more played then.")}
              </p>
              <div className="relative mt-4" style={{ height: pulseAreaH }} onPointerMove={pickPulse} onPointerLeave={() => setPulseAt(null)}>
                {pulse.map((p, i) => {
                  const share = p.ms / maxPulse;
                  const size = Math.round(Math.max(36, pulseMax * (0.35 + share * 0.65)));
                  const peak = p.ms === maxPulse;
                  const on = pulseAt === i;
                  const centerY = Math.round(pulseMax * (1.5 - share) + Math.sin(i * 1.3) * 10);
                  const cover = pulseCovers.length ? pulseCovers[i % pulseCovers.length] : "";
                  return (
                    <div key={p.label + i} className="absolute text-center pointer-events-none" style={{ left: pulseStep * (i + 0.5), top: centerY, width: size, transform: "translate(-50%, -50%)" }}>
                      <div
                        className={`rp-a rounded-full overflow-hidden shadow-[0_24px_60px_-10px_rgba(0,0,0,0.9)] transition-[box-shadow,filter,transform] duration-300 ease-out ${on || (pulseAt === null && peak) ? "ring-[5px] ring-accent" : ""} ${on ? "scale-[1.06]" : ""} ${pulseAt !== null && !on ? "brightness-75" : ""}`}
                        style={{ width: size, height: size, ...enter(240 + i * 65) }}
                      >
                        <Artwork src={cover} className="w-full h-full" rounded="rounded-full" iconClassName="w-5 h-5" alt="" />
                      </div>
                      <div style={enter(520 + i * 65)} className={`rp-a text-[11px] font-black tracking-[0.12em] mt-2 uppercase whitespace-nowrap transition-colors duration-300 ${on || (pulseAt === null && peak) ? "text-accent" : "text-zinc-500"}`}>{p.label}</div>
                    </div>
                  );
                })}
              </div>
            </Slide>
          )}
      </>
    ),
    // Your day of the week.
    weekday: () => (
      <>
          {!week && weekdays.some((d) => d.ms > 0) && (
            <Slide height={H} pad={padY} className="bg-[#101013]">
              <Headline room={w} size={headSize} text={dayLine?.headline ?? replayText("weekHighlight", { weekday: weekdays[bestDay].long })} />
              <Sub text={dayLine?.body} />
              <div className="flex items-end gap-3 mt-8" style={{ height: barsH }} onPointerMove={pickDay} onPointerLeave={() => setDayAt(null)}>
                {weekdays.map((d, i) => {
                  const lit = dayAt === i || (dayAt === null && i === bestDay);
                  return (
                    <div key={d.label} className="flex-1 h-full flex flex-col justify-end items-center gap-2">
                      <div className={`text-[12px] font-extrabold text-white transition-opacity duration-300 ${lit ? "opacity-100" : "opacity-0"}`}>{fmtHours(d.ms)}</div>
                      <div
                        className={`rp-a rp-grow w-full rounded-t-xl transition-colors duration-300 ${i === bestDay ? "bg-accent" : dayAt === i ? "bg-white/40" : "bg-white/[0.14]"}`}
                        style={{ height: `${Math.max(2, (d.ms / maxDay) * 76)}%`, ...enter(260 + i * 70 + (i === bestDay ? 320 : 0)) }}
                      />
                      <div className={`text-[12px] font-black tracking-[0.1em] uppercase ${i === bestDay ? "text-accent" : "text-zinc-500"}`}>{d.label}</div>
                    </div>
                  );
                })}
              </div>
            </Slide>
          )}
      </>
    ),
    // The week's rhythm: an average weekday against an average weekend day, of the days the period had.
    rhythm: () => (
      <>
          {!week && weekLine && story && (
            <Slide height={H} pad={padY}>
              <Headline room={w} size={headSize} text={weekLine.headline} />
              <Sub text={weekLine.body} />
              <div className="mt-12 flex flex-col gap-6 max-w-[860px]">
                {[
                  { label: T("Monday to Friday"), minutes: story.weekdayMinutes, color: "#a78bfa" },
                  { label: T("Weekend"), minutes: story.weekendMinutes, color: "#fbbf24" },
                ].map((row, i) => (
                  <div key={row.label} className="rp-a" style={enter(300 + i * 180)}>
                    <div className="flex items-baseline justify-between text-[15px] font-bold text-white">
                      <span>{row.label}</span>
                      <span className="tabular-nums text-zinc-300">{T("{minutes} min a day", { minutes: row.minutes })}</span>
                    </div>
                    <div className="mt-2 h-4 rounded-full bg-white/[0.08] overflow-hidden">
                      <div className="rp-a rp-growx h-full rounded-full" style={{ width: `${Math.max(2, (row.minutes / Math.max(1, story.weekdayMinutes, story.weekendMinutes)) * 100)}%`, background: row.color, ...enter(420 + i * 180) }} />
                    </div>
                  </div>
                ))}
              </div>
            </Slide>
          )}
      </>
    ),
    // The listening calendar: the year as days, the brighter the more you listened.
    calendar: () => (
      <>
          {allDays.some((d) => d.ms > 0) && (
            <Slide
              height={H}
              pad={padY}
              back={<div aria-hidden className="absolute inset-0" style={{ background: "radial-gradient(900px 340px at 50% 0%, rgb(var(--accent) / 0.13), transparent 70%)" }} />}
            >
              <div className="rp-a" style={enter(200)}><ListeningCalendar days={allDays} width={w} height={h} head={<Headline room={w} size={headSize} text={replayText("calendar")} />} /></div>
            </Slide>
          )}
      </>
    ),
    // The faces: the top artists side by side, the first the largest.
    faces: () => (
      <>
          {faces.length > 0 && (
            <Slide height={H} pad={padY}>
              <Headline right room={w} size={headSize} text={artistLine?.headline ?? replayText("artists")} />
              <Sub right text={artistLine?.body} />
              <div className={facesNarrow ? "shrink-0 flex items-end overflow-x-auto snap-x snap-mandatory mt-8 pb-4" : "flex items-end justify-center mt-8"} style={{ gap: 20 }}>
                {faces.map((a, i) => {
                  const size = faceSize(i);
                  return (
                    <div key={a.name} className="rp-a shrink-0 snap-start" style={enter(260 + i * 110)}>
                    <button
                      onClick={() => openArtist(a.name)}
                      title={T("Open {name}", { name: a.name })}
                      className="block text-left hover:brightness-110"
                      style={{ width: size, rotate: `${[-3, 2.5, -2, 3, -1.5][i]}deg` }}
                    >
                      <span className="block rounded-2xl overflow-hidden shadow-[0_30px_80px_-20px_rgba(0,0,0,0.95)]" style={{ height: Math.round(size * 1.2) }}>
                        <Artwork src={a.photo} className="w-full h-full" rounded="rounded-none" iconClassName="w-10 h-10" alt="" />
                      </span>
                      <span
                        className={`inline-block mt-3 px-2.5 py-1 font-black text-[#0b0b0d] max-w-full line-clamp-2 break-words align-top ${i === 0 ? "bg-accent" : "bg-white"}`}
                        style={{ fontSize: i === 0 ? px(14, 0.026, 20) : px(11, 0.019, 14) }}
                      >
                        {i + 1} · {a.name}
                      </span>
                      <span className="block text-[12px] text-zinc-400 mt-1">{fmtHours(a.ms)}</span>
                    </button>
                    </div>
                  );
                })}
              </div>
            </Slide>
          )}
      </>
    ),
    // A new face: an artist heard for the first time, and where they stand among the period's artists.
    newFace: () => (
      <>
          {newFaces.length > 0 && (
            <Slide height={H} pad={padY}>
              <Headline room={w} size={headSize} text={newFaceLine?.headline ?? replayHeadline("newFace", pid, { artist: newFaces[0].name })} />
              <Sub text={newFaceLine?.body} />
              <div className={`mt-10 flex ${roomy ? "items-center gap-12" : "flex-col gap-6"}`}>
                <button
                  onClick={() => openArtist(newFaces[0].name)}
                  title={T("Open {name}", { name: newFaces[0].name })}
                  className="rp-a shrink-0 rounded-full overflow-hidden shadow-[0_40px_100px_-30px_rgba(0,0,0,0.95)] transition-transform duration-200 hover:scale-[1.02]"
                  style={{ width: storySide, height: storySide, ...enter(240) }}
                >
                  <Artwork src={newFaces[0].thumb || artistThumbs[newFaces[0].name] || ""} className="w-full h-full" rounded="rounded-none" iconClassName="w-12 h-12" alt="" />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="rp-a text-[13px] font-black tracking-[0.2em] text-accent" style={enter(480)}>{T("FIRST HEARD IN THIS PERIOD")}</div>
                  <div className="mt-3 font-display font-black tracking-[-0.05em] leading-[0.92] text-white break-words" style={{ fontSize: storyTitleSize }}>
                    {newFaces[0].name}
                  </div>
                  <span className="rp-a inline-block mt-5" style={enter(820)}>
                    <span className="inline-block px-4 py-2 bg-white text-[#0b0b0d] text-[15px] font-extrabold" style={{ rotate: "-1.5deg" }}>
                      {fmtHours(newFaces[0].ms)} — {T("No. {rank} of your artists", { rank: newFaces[0].rank })}
                    </span>
                  </span>
                  {newFaces.length > 1 && (
                    <div className="mt-8 flex gap-3 flex-wrap">
                      {newFaces.slice(1).map((a, i) => (
                        <button
                          key={a.key}
                          onClick={() => openArtist(a.name)}
                          style={enter(980 + i * 90)}
                          className="rp-a flex items-center gap-2.5 rounded-full bg-white/[0.07] pr-4 hover:bg-white/[0.13] transition-colors"
                        >
                          <span className="w-10 h-10 rounded-full overflow-hidden">
                            <Artwork src={a.thumb || artistThumbs[a.name] || ""} className="w-full h-full" rounded="rounded-none" iconClassName="w-4 h-4" alt="" />
                          </span>
                          <span className="text-[14px] font-bold text-white">{a.name}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </Slide>
          )}
      </>
    ),
    // New to you.
    fresh: () => (
      <>
          {(data.freshCount ?? 0) > 0 && freshShown.length > 0 && (
            <Slide height={H} pad={padY} className="bg-[#101013]">
              <Headline room={w} size={headSize} text={freshLine?.headline ?? replayFirstHeard(data.freshCount ?? 0)} />
              <Sub text={freshLine?.body} />
              <div className="grid gap-3 mt-8" style={{ gridTemplateColumns: `repeat(${freshCols}, minmax(0, 1fr))` }}>
                {freshShown.map((t, i, list) => (
                  <button key={t.id} onClick={() => playSongs(list, i)} style={enter(260 + i * 55)} className="rp-a flex items-center gap-3 p-2 pr-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] transition-colors text-left min-w-0">
                    <Artwork src={coverOf(t)} fallbacks={artwork.song(t)} className="w-14 h-14 shrink-0" rounded="rounded-lg" iconClassName="w-5 h-5" alt="" />
                    <span className="min-w-0">
                      <span className="block text-[14px] font-bold text-white truncate">{t.title}</span>
                      <span className="block text-[12.5px] text-zinc-400 truncate">{t.artist}</span>
                    </span>
                  </button>
                ))}
              </div>
            </Slide>
          )}
      </>
    ),
    // Mostly which genre, with how it sounded and where it came from while there's room.
    genres: () => (
      <>
          {hasGenres && (
            <Slide height={H} pad={padY}>
              <Headline room={w} size={headSize} text={genreLine?.headline ?? replayText("genreFocus", { genre: facts.genres[0][0] })} />
              <Sub text={genreLine?.body} />
              <div className="mt-8">{genreBar}</div>
              {shifts.length > 0 && (
                <div className="mt-5 flex gap-2.5 flex-wrap">
                  {shifts.map((g, i) => (
                    <span key={g.genre} style={enter(620 + i * 90)} className="rp-a h-[34px] inline-flex items-center gap-2 px-3.5 rounded-full bg-white/[0.07] text-[13px] font-bold text-white whitespace-nowrap">
                      {g.genre}
                      <span className="tabular-nums text-zinc-400">
                        {percent(g.before)} → <b className={g.now >= g.before + 0.02 ? "text-accent" : "text-white"}>{percent(g.now)}</b>
                      </span>
                    </span>
                  ))}
                </div>
              )}
              {soundsTogether && <div className="mt-11">{soundBars}</div>}
            </Slide>
          )}
      </>
    ),
    // How it sounded and where it came from, by themselves.
    sound: () => (
      <>
          {hasSounds && (
            <Slide height={H} pad={padY}>
              {soundBars}
            </Slide>
          )}
      </>
    ),
    // Through the decades: where the period's music comes from in time (songs with a known year).
    decades: () => (
      <>
          {decadeLine && story && (
            <Slide height={H} pad={padY} className="bg-[#15110b]">
              <Headline room={w} size={headSize} text={decadeLine.headline} />
              <Sub text={decadeLine.body} />
              <div className="mt-10 flex items-end gap-3 max-w-[980px]" style={{ height: Math.round(Math.max(160, h * 0.34)) }}>
                {story.decadeList.map(([dec, ms], i) => {
                  const dated = story.decadeList.reduce((sum, [, m]) => sum + m, 0);
                  const most = Math.max(...story.decadeList.map(([, m]) => m));
                  return (
                    <div key={dec} className="flex-1 min-w-0 h-full flex flex-col items-center justify-end">
                      <span className="rp-a mb-2 text-[13px] font-bold tabular-nums text-zinc-300" style={enter(700 + i * 80)}>{percent(ms / dated)}</span>
                      <span className="rp-a rp-grow w-full rounded-t-xl" style={{ height: `${Math.max(3, (ms / most) * 100)}%`, background: dec === story.topDecade ? "#fbbf24" : "rgba(251,191,36,0.35)", ...enter(280 + i * 80) }} />
                      <span className="mt-3 text-[15px] font-black text-white">{T("{decade}s", { decade: decadeName(dec) })}</span>
                    </div>
                  );
                })}
              </div>
            </Slide>
          )}
      </>
    ),
  };

  const today = chosen?.story ?? [];
  const fiveAt = chosen?.five ?? 0;
  const rest = chosen?.rest ?? [];
  const toldBefore = new Map([...today, ...rest].filter((x) => x.told).map((x, i) => [x.id, i]));
  const picturesOf = (p: Picture): string[] =>
    "song" in p ? artwork.song({ ...p.song, thumb: p.song.thumb || byId.get(p.song.id)?.thumb || "" }) : "album" in p ? artwork.album(p.album) : [artistThumbs[p.artist] || data?.artists.find((a) => a.name === p.artist)?.thumb || ""];
  const slideOf = ({ id, told: t }: SlideChoice): ReactNode => (
    <Fragment key={id}>
      {t ? (
        <ToldSlide
          told={t}
          nth={toldBefore.get(id) ?? 0}
          room={{ H, pad: padY, w, h, headSize }}
          headline={(text, size, room) => <Headline text={text} size={Math.round(size)} room={room} />}
          art={picturesOf}
          onPlay={(songs, at) => playSongs(songs.map((x) => ({ ...x, ms: 0, plays: 0 })), at)}
          onOpen={(p) => {
            if ("artist" in p) return openArtist(p.artist);
            const found = "album" in p ? albumOf(p.album.name, p.album.artist) : undefined;
            if (found) navigate({ name: "album", param: found.route });
          }}
        />
      ) : (
        charts[id as ChartId]?.()
      )}
    </Fragment>
  );
  const showMore = (): void => {
    flushSync(() => setMore(true));
    root.current?.querySelector("[data-more] + [data-slide]")?.scrollIntoView({ behavior: lively ? "smooth" : "auto" });
  };

  return (
    <div ref={root} className="page-bleed -mt-5 overflow-x-clip relative">
      {/* The change to another stretch, over the opening. */}
      <div className="absolute inset-x-0 top-0 z-30 pointer-events-none" style={{ height: H }}>{fade.layer}</div>
      <Fragment key={shown ? `${period}${back}` : ""}>
      {/* The opening: the story of the day, loud, over the week's days or the top albums fanned out like a record shelf. */}
      <Slide height={H} pad={padY} back={blurred(true)}>
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="text-[13px] font-black tracking-[0.3em] text-accent">{T("SONGSTA REPLAY")}</div>
          <Pills options={ROLLING_PERIODS.map((key) => ({ key, label: periodNames(key).pill, title: periodNames(key).counted }))} value={asked.period} onChange={choose} />
        </div>
        {data && data.totalMs + (data.older || back ? 1 : 0) > 0 && (
          <RangeBar
            summary={data}
            onStep={step}
            story={storyOrder.length > 1 && <StoryChip at={storyAt} count={storyOrder.length} short={w < 760} onNext={() => setTold(storyOrder[(storyAt + 1) % storyOrder.length].kind)} />}
          />
        )}
        <h1 className={`font-display font-black tracking-[-0.055em] text-ink-hi ${low ? "mt-4" : "mt-6"} break-words`} style={{ fontSize: openSize, lineHeight: replayLineHeight(0.92) }}>
          <span className="rp-a block text-[18px] leading-tight tracking-normal mb-2.5">{back > 0 ? T("Looking back") : names.own}</span>
          <span className="text-accent block" style={{ fontStyle: replayLineHeight() > 1 ? "normal" : "italic" }}><span key={openingText} className="rp-a block">{openingText}</span></span>
        </h1>
        {hasData && <div className="mt-1.5"><Sub key={lead?.kind} text={lead?.body} /></div>}
        {loading && !data && <div className="skeleton rounded-2xl mt-8" style={{ height: Math.round(Math.min(260, h * 0.4)) }} />}
        {data && !hasData && (
          <div className="mt-8">
            <EmptyState icon={Clock3} title={T("Nothing here yet")} body={T("Play something first — Replay fills in as Songsta counts what you actually listen to.")} />
          </div>
        )}
        {hasData && data && (
          <>
            {week ? (
              <div className="flex-1 flex flex-col" style={{ minHeight: w < 360 || low ? 124 : 150, marginTop: w < 360 || low ? 12 : 20 }}>
                <DayBars days={data.dayRows} running={data.window.running} coverOf={(e) => artwork.song(e)[0] || ""} />
              </div>
            ) : (
              flowCovers.length >= 3 && (
                <div aria-hidden className="rp-a relative flex items-center justify-center mt-4" style={{ perspective: 1400, height: flowBase + 20, ...enter(320) }}>
                  {flowCovers.map((src, i) => {
                    const off = i - (flowCovers.length - 1) / 2;
                    const size = Math.round(flowBase * (1 - Math.abs(off) * 0.19));
                    return (
                      <span
                        key={`${src}-${i}`}
                        className="shrink-0 relative"
                        style={{ marginLeft: i === 0 ? 0 : -Math.round(flowBase * 0.1), zIndex: 10 - Math.round(Math.abs(off)), transformStyle: "preserve-3d" }}
                      >
                          <Artwork
                            src={src}
                            fallbacks={data.albums.flatMap((a) => albumThumb(a) === src ? albumFallbacks(a) : [])}
                            alt=""
                            className="object-cover rounded-xl relative shadow-[0_50px_100px_-24px_rgba(0,0,0,0.95)]"
                            style={{ width: size, height: size, transform: `rotateY(${Math.round(-off * 19)}deg)`, filter: `brightness(${1 - Math.abs(off) * 0.16})` }}
                          />
                      </span>
                    );
                  })}
                </div>
              )
            )}
            <div className={w < 360 ? "pt-3" : "pt-5"}>
              <Numbers summary={data} size={numberSize} delay={420} />
              {/* The total is measured to the second; which song had which part of it, only by whole months. */}
              {(data.estimated || !!data.estimatedMs) && <p className="rp-a text-[12.5px] text-ink-dim mt-3" style={enter(900)}>{data.estimatedMs ? T("Some plays include estimated time from song lengths.") : T("The total is measured. Time per song is worked out from the songs' lengths.")}</p>}
            </div>
          </>
        )}
      </Slide>

      {hasData && data && (
        <>
          {today.slice(0, fiveAt).map(slideOf)}

          {/* Five songs, by how often they played: side by side, never over each other. */}
          {five.length > 0 && (
            <Slide height={H} pad={padY}>
              <Headline room={w} size={headSize} text={topLine?.headline ?? replayHeadline("topSongs", pid)} />
              <Sub text={topLine?.body} />
              <div
                className={roomy ? "grid mt-10 justify-center" : "shrink-0 flex overflow-x-auto snap-x snap-mandatory mt-8 pb-4"}
                style={roomy ? { gap: cardGap, gridTemplateColumns: `repeat(5, ${fiveW}px)` } : { gap: cardGap }}
              >
                {five.map((t, i) => {
                  const on = currentId === t.id;
                  return (
                    <div key={t.id} className="rp-a shrink-0 snap-start" style={enter(260 + i * 120)}>
                    <button
                      onClick={() => (on ? usePlayer.getState().toggle() : playSongs(five, i))}
                      title={T("Play {title}", { title: t.title })}
                      className="group relative block rounded-2xl overflow-hidden bg-[#17171b] hover:bg-[#1f1f24] text-left shadow-[0_30px_70px_-24px_rgba(0,0,0,0.95),inset_0_0_0_1px_rgba(255,255,255,0.08)]"
                      style={{ width: fiveW, rotate: `${[-3, 2, -1.5, 2.5, -2][i]}deg` }}
                    >
                      <Artwork src={coverOf(t)} fallbacks={artwork.song(t)} className="w-full aspect-square" rounded="rounded-none" iconClassName="w-10 h-10" alt="" />
                      <span className="absolute left-3 top-1 font-black tracking-[-0.06em] leading-none text-white drop-shadow-[0_6px_30px_rgba(0,0,0,0.8)]" style={{ fontSize: rankSize }}>
                        {i + 1}
                      </span>
                      <span className="absolute right-3 top-3 w-10 h-10 rounded-full bg-accent text-[#0b0b0d] grid place-items-center opacity-0 group-hover:opacity-100">
                        {on && playing ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
                      </span>
                      <span className="block px-4 pt-3 pb-3.5">
                        <span className="block font-black tracking-[-0.02em] text-white truncate" style={{ fontSize: fiveTitleSize }}>
                          {t.title}
                        </span>
                        <span className="block text-[13px] text-zinc-400 truncate">{t.artist}</span>
                        <span className="block text-[13px] font-extrabold text-accent mt-1.5">{plural(t.plays, T("play"), T("plays"))}</span>
                      </span>
                    </button>
                    </div>
                  );
                })}
              </div>
            </Slide>
          )}

          {today.slice(fiveAt).map(slideOf)}

          {/* The ending: a ticket for the period, and its songs to play or keep. */}
          <Slide height={H} pad={padY} className="bg-[#101013]">
            <div className={ticketRow ? "flex items-center gap-12" : "flex flex-col gap-8"}>
              <div className="flex-1 min-w-0">
                <Headline room={ticketRow ? w - ticketW - 48 : w} size={headSize} text={closingLine?.headline ?? replayHeadline("outro", pid)} />
                <Sub text={closingLine?.body} />
                <div className="rp-a flex gap-3 mt-7 flex-wrap" style={enter(520)}>
                  <Btn variant="white" size="md" icon={Play} onClick={() => playSongs(topSongs)}>{T("Play your top songs")}</Btn>
                  <Btn variant="glass" size="md" icon={ListPlus} onClick={keepAsPlaylist}>{T("Keep them as a playlist")}</Btn>
                  {rest.length > 0 && !more && <Btn variant="glass" size="md" icon={ChevronsDown} onClick={showMore}>{`${T("Show more")} (${rest.length})`}</Btn>}
                </div>
              </div>
              <div className="rp-a shrink-0 w-full" style={{ maxWidth: ticketW, ...enter(180) }}>
              <div className="flex rounded-2xl overflow-hidden shadow-[0_50px_120px_-30px_rgba(0,0,0,0.95)]" style={{ height: ticketH, rotate: "3deg" }}>
                <div className="h-full shrink-0" style={{ width: `${ticketArt * 100}%` }}>
                  <Artwork src={topAlbumThumb} fallbacks={topAlbum ? albumFallbacks(topAlbum) : []} className="w-full h-full" rounded="rounded-none" iconClassName="w-10 h-10" alt="" />
                </div>
                <div className="flex-1 min-w-0 h-full bg-[#f4f1ea] text-[#0b0b0d] px-6 py-5 flex flex-col border-l-[3px] border-dashed border-[#0b0b0d]">
                  <div className="text-[11px] font-black tracking-[0.24em] leading-[1.5]">{T("ADMIT ONE · SONGSTA REPLAY")}</div>
                  <div className="font-black tracking-[-0.06em] leading-none pb-[0.16em] mt-2 truncate" style={{ fontSize: ticketSize }}>
                    {periodName}
                  </div>
                  <div className="text-[13px] font-bold leading-[1.7] mt-2">
                    <div className="truncate">{`${unitCount(minutes, "minute")} · ${countText(data.plays, "play")}`}</div>
                    {data.artists[0] && <div className="truncate">{T("Headliner: {name}", { name: data.artists[0].name })}</div>}
                    {topAlbum && <div className="truncate">{T("Album: {name}", { name: topAlbum.name })}</div>}
                  </div>
                  <div className="flex-1" />
                  <div className="h-[34px] shrink-0" style={{ background: "repeating-linear-gradient(90deg, #0b0b0d 0 3px, transparent 3px 6px, #0b0b0d 6px 7px, transparent 7px 12px)" }} />
                </div>
              </div>
              </div>
            </div>
          </Slide>

          {/* What else the stretch has, when it's asked for. */}
          <span data-more="" hidden />
          {more && rest.map(slideOf)}
        </>
      )}
      </Fragment>

      {/* The listening history: the last stop, scrolled freely when it's longer than a slide. */}
      <section data-slide-end="" className="page-pad pt-10" style={{ minHeight: H }}>
        <ListeningHistory />
      </section>
    </div>
  );
}



/**
 * Every listen, newest first and by day (components/ListeningHistory.tsx): a song still in the
 * library plays from its row; "Export…" saves the whole history as a spreadsheet.
 */
function ListeningHistory() {
  const { listens, more, total, shared, loadMore } = useListeningHistory();
  if (!listens.length) return null;
  return (
    <section>
      <div className="flex items-end justify-between gap-4 mb-4">
        <div className="min-w-0">
          <h2 className="section-title text-[21px]">{T("Listening history")}</h2>
          <p className="text-[13px] text-ink-dim mt-1">
            {shared
              ? T("{count} · shared with your devices through your sync service", { count: plural(total, T("listen"), T("listens")) })
              : T("{count} · kept on this computer only", { count: plural(total, T("listen"), T("listens")) })}
          </p>
        </div>
        <div className="shrink-0 whitespace-nowrap">
          <Btn variant="glass" size="sm" icon={FileDown} onClick={() => void exportListeningHistory()}>{T("Export…")}</Btn>
        </div>
      </div>
      <HistoryList listens={listens} more={more} onMore={loadMore} covers />
    </section>
  );
}
