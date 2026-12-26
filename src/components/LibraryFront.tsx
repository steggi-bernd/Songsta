/**
 * Home, which holds what the Your Library page had (views/LibraryHomeView.tsx puts it together), after
 * the user's mockup B2 of 2026-11-21:
 *
 *  - HomeHead: a wall of the library's covers behind the greeting and the library's numbers; under
 *    them, at the head's foot, what plays now (or the song to go back to) as a cover with Play/Pause,
 *    and the albums and mixes played last, with the way to everything heard.
 *  - NewOnTheWall, ByGenre: the albums that joined last, and the library by genre.
 *
 * Everything on it is the library's own: no number is made up, and a tile with nothing to show stays
 * away. Nothing that can be clicked lies over anything else that can, and nothing jumps to the front
 * when the pointer is over it: a hover lifts a thing a little, in its place.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, Pause, Play } from "lucide-react";
import { artistTracks, byPlays, useLibraryGenres, useLibraryIndex, type LibAlbum } from "../lib/catalogIndex";
import { coversOf } from "../lib/coversOf";
import { albumMenuItems, likedMenuItems, menuAt, playlistTileItems, songsMenuItems } from "../lib/collectionMenu";
import { plural } from "../lib/format";
import { T, textLocale } from "../lib/i18n";
import { albumKeyOf } from "../lib/libraryTracks";
import { useCatalog } from "../stores/catalog";
import { useLibrary } from "../stores/library";
import { useLibraryOrder } from "../stores/libraryOrder";
import { usePlayer } from "../stores/player";
import { useSettings } from "../stores/settings";
import { useUI, type MenuItem } from "../stores/ui";
import { useRefreshReport, type ReportLine } from "../lib/refreshAll";
import { CoverCollage, QuickTile, playCollection, useArtistPhoto } from "./LibraryCards";
import { LikedListCover } from "./LikedCover";
import { useLibraryMixes } from "./MixGallery";
import { Artwork } from "./primitives";

/** "9 d 4 h", "3 h 20 min": how long everything would play. */
export function fmtLong(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days > 0) return T("{days} d {hours} h", { days, hours });
  if (hours > 0) return T("{hours} h {minutes} min", { hours, minutes: minutes % 60 });
  return T("{minutes} min", { minutes });
}

type PartOfDay = "morning" | "afternoon" | "evening";

function partOfDay(): PartOfDay {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return "morning";
  if (h >= 12 && h < 18) return "afternoon";
  return "evening";
}

/** The greeting for the hour. It changes by itself as the day goes on (looked at twice a minute). */
function useGreeting(): string {
  const [part, setPart] = useState(partOfDay);
  useEffect(() => {
    const look = window.setInterval(() => setPart(partOfDay()), 30_000);
    return () => window.clearInterval(look);
  }, []);
  return part === "morning" ? T("Good morning") : part === "afternoon" ? T("Good afternoon") : T("Good evening");
}

/** How long a line of the refresh stays at least, so it can be read; the last one a little longer (as on the phone). */
const READ_MS = 1250;
const LAST_MS = 2000;

interface TickerItem {
  key: string;
  text: string;
  tone: ReportLine["tone"] | "greeting";
}

const TICKER_TONE: Record<Exclude<TickerItem["tone"], "greeting">, string> = {
  busy: "text-zinc-400",
  ok: "text-white",
  warn: "text-[#FFB4A8]",
  done: "text-accent",
};

/**
 * What the greeting's place shows and since when, and the last line of a refresh told there: kept across
 * Home's remounts, since the refresh reloads the page while it tells its lines.
 */
const ticker: { item: TickerItem | null; at: number; told: number } = { item: null, at: 0, told: 0 };
/** Telling a refresh when Home went: a line shows, and not for long yet. */
const stillTelling = (): boolean => !!ticker.item && ticker.item.tone !== "greeting" && Date.now() - ticker.at < 10_000;

/** "Good evening" as "Good " and "evening", the last word in the accent: upright, with no full stop (the user's wish, 2026-11-23). */
function GreetingWords({ words }: { words: string }) {
  const cut = words.lastIndexOf(" ");
  return (
    <FitLine text={words} max={64} min={30}>
      {cut > 0 ? words.slice(0, cut + 1) : ""}
      <span className="text-accent">{cut > 0 ? words.slice(cut + 1) : words}</span>
    </FitLine>
  );
}

function TickerLine({ item }: { item: TickerItem }) {
  if (item.tone === "greeting") return <GreetingWords words={item.text} />;
  return (
    <FitLine text={item.text} max={40} min={20} className={`tracking-[-0.03em] ${TICKER_TONE[item.tone]}`}>
      {item.text}
    </FitLine>
  );
}

/**
 * Home's greeting, and while the top bar's Refresh runs, what's being read again in its place, as on
 * the phone (the user's wish, 2026-11-23): a line for each step (lib/refreshAll.ts), each pushed up and
 * out by the next and shown long enough to read, ending with "All up to date" or what couldn't be
 * read. Held a moment, then the greeting comes back. A new hour's greeting rolls in the same way.
 * The greeting, never shown, keeps the room's height, so nothing around it moves while lines change.
 */
function GreetingTicker({ greeting }: { greeting: string }) {
  const lines = useRefreshReport((s) => s.lines);
  const running = useRefreshReport((s) => s.running);
  // Put together again in the middle of telling a refresh, it goes on with the line that stood there.
  const [now, setNow] = useState<TickerItem>(() => (stillTelling() && ticker.item ? ticker.item : { key: "greeting", text: greeting, tone: "greeting" }));
  const [before, setBefore] = useState<TickerItem | null>(null);
  const nowRef = useRef(now);
  const shownAt = useRef(now.tone === "greeting" ? 0 : ticker.at);
  const greetingRef = useRef(greeting);
  greetingRef.current = greeting;

  const show = (item: TickerItem): void => {
    setBefore(nowRef.current);
    nowRef.current = item;
    setNow(item);
    shownAt.current = Date.now();
    ticker.item = item;
    ticker.at = shownAt.current;
  };

  // A refresh over before Home came isn't told again; one under way goes on from where it was.
  useEffect(() => {
    const report = useRefreshReport.getState();
    if (!report.running && !stillTelling()) ticker.told = Math.max(ticker.told, report.lines.at(-1)?.id ?? 0);
    useRefreshReport.setState((s) => ({ watching: s.watching + 1 }));
    return () => useRefreshReport.setState((s) => ({ watching: Math.max(0, s.watching - 1) }));
  }, []);

  // The greeting follows the hour while it shows.
  useEffect(() => {
    const current = nowRef.current;
    if (current.tone === "greeting" && current.text !== greeting) show({ key: `greeting-${Date.now()}`, text: greeting, tone: "greeting" });
  }, [greeting]);

  useEffect(() => {
    let timer: number | undefined;
    const step = (): void => {
      const current = nowRef.current;
      const waited = Date.now() - shownAt.current;
      const report = useRefreshReport.getState();
      const waiting = report.lines.find((l) => l.id > ticker.told);
      const isLast = current.tone !== "greeting" && !waiting && !report.running;
      if (waiting && (current.tone === "greeting" || waited >= READ_MS)) {
        ticker.told = waiting.id;
        show({ key: `line-${waiting.id}`, text: waiting.text, tone: waiting.tone });
        timer = window.setTimeout(step, READ_MS);
      } else if (isLast && waited >= LAST_MS) {
        show({ key: `greeting-${Date.now()}`, text: greetingRef.current, tone: "greeting" });
      } else if (current.tone !== "greeting" || waiting) {
        timer = window.setTimeout(step, Math.max(60, (isLast ? LAST_MS : READ_MS) - waited));
      }
    };
    step();
    return () => window.clearTimeout(timer);
  }, [lines, running]);

  return (
    <span className="relative block" aria-live="polite">
      <span aria-hidden className="block invisible">
        <GreetingWords words={greeting} />
      </span>
      {before && (
        <span key={`out-${before.key}`} aria-hidden className="absolute inset-0 flex flex-col justify-end animate-ticker-out" onAnimationEnd={() => setBefore(null)}>
          <TickerLine item={before} />
        </span>
      )}
      <span key={now.key} className={`absolute inset-0 flex flex-col justify-end ${before ? "animate-ticker-in" : ""}`}>
        <TickerLine item={now} />
      </span>
    </span>
  );
}

function Count({ value, label }: { value: string; label: string }) {
  return (
    <div>
      {/* Sized by the head's own width (cqi), not the window's: the panels beside it take their share. */}
      <div className="font-black tracking-[-0.03em] text-white whitespace-nowrap" style={{ fontSize: "clamp(18px, 2.6cqi, 26px)" }}>
        {value}
      </div>
      <div className="text-[10.5px] font-extrabold tracking-[0.18em] text-zinc-400 uppercase whitespace-nowrap">{label}</div>
    </div>
  );
}

/**
 * One line of text as large as its box allows, up to `max` px: a long word in another language makes it
 * smaller instead of breaking it or cutting it off. The class goes on the text itself, so a tracking in
 * em follows the size it ends up with.
 */
export function FitLine({ text, max, min = 16, className = "", children }: { text: string; max: number; min?: number; className?: string; children?: React.ReactNode }) {
  const box = useRef<HTMLSpanElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const outer = box.current;
    const inner = line.current;
    if (!outer || !inner) return;
    const fit = (): void => {
      // Measured at the largest size: the width grows with the size.
      inner.style.fontSize = `${max}px`;
      const natural = inner.getBoundingClientRect().width;
      const room = outer.clientWidth;
      if (natural > room && room > 0) inner.style.fontSize = `${Math.max(min, Math.floor((max * room) / natural))}px`;
    };
    fit();
    const seen = new ResizeObserver(fit);
    seen.observe(outer);
    void document.fonts?.ready.then(fit);
    return () => seen.disconnect();
  }, [text, max, min]);
  return (
    // Clipped sideways only: a "g" or "y" reaching below the line stays whole (overflow hidden cut it off).
    <span ref={box} className="block overflow-x-clip whitespace-nowrap">
      <span ref={line} className={`inline-block ${className}`}>
        {children ?? text}
      </span>
    </span>
  );
}

/** A cover wall: the library's covers in a tilted, receding grid. Nothing when there are too few. */
export function CoverWall({ covers, tilt, columns = 7 }: { covers: string[]; tilt: number; columns?: number }) {
  if (covers.length < 6) return null;
  const count = columns * 4;
  return (
    <div
      aria-hidden
      className="absolute left-1/2 -top-[250px] w-[1700px] -ml-[850px] grid gap-3"
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, transform: `perspective(1300px) rotateX(40deg) rotateZ(${tilt}deg)`, transformOrigin: "50% 40%" }}
    >
      {Array.from({ length: count }, (_, i) => (
        <img key={i} src={covers[(i * 5 + Math.floor(i / columns) * 3) % covers.length]} alt="" loading="lazy" className="w-full aspect-square object-cover rounded-[10px] block" />
      ))}
    </div>
  );
}

/** Over the cover wall the tiles need a ground of their own, or the covers behind show through their names. */
const HEAD_TILE = "bg-[#18181c]/[0.82] hover:bg-[#26262c]/[0.92] backdrop-blur-sm shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]";

/**
 * Quick tiles under the greeting: three full rows, three lanes wide when there's room, else two or one;
 * the way to everything heard is the last cell. A narrower head loses its rightmost lane, and the tiles
 * still come in their order (the first five of eight, not all but the third and the sixth).
 */
const QUICK_ROWS = 3;
const QUICK_LANES = 3;
const QUICK_TILES = QUICK_ROWS * QUICK_LANES - 1;
/** A tile narrower than this cuts its name. */
const QUICK_MIN_WIDTH = 200;
const QUICK_GAP = 10;

interface QuickItem {
  id: string;
  title: string;
  thumb?: string;
  art?: React.ReactNode;
  open: () => void;
  play: () => void;
  menu: () => MenuItem[];
}

/** An artist's tile picture: their photo, round, inside the tile's square (as Spotify draws artists). */
/** The "Everything you heard" tile's picture: the covers heard last, four of them as a mosaic, else the last one. */
function HeardArt({ tracks }: { tracks: { thumb?: string; album?: string; title?: string }[] }) {
  const covers = coversOf(tracks);
  if (covers.length < 4) return <Artwork src={covers[0]} rounded="rounded-none" className="w-16 h-16" iconClassName="w-5 h-5" />;
  return (
    <div className="grid grid-cols-2 w-16 h-16">
      {covers.map((c) => (
        <Artwork key={c} src={c} rounded="rounded-none" className="w-8 h-8" iconClassName="w-3 h-3" />
      ))}
    </div>
  );
}

function ArtistQuickArt({ name, fallback }: { name: string; fallback: string }) {
  const photo = useArtistPhoto(name, fallback);
  return (
    <span className="block w-16 h-16 p-1.5">
      <Artwork src={photo} rounded="rounded-full" className="w-full h-full" iconClassName="w-5 h-5" alt="" />
    </span>
  );
}

const HEAD_FADE = "linear-gradient(180deg, #000 80%, transparent 100%)";

export function HomeHead() {
  const { albums, tracks, artists } = useLibraryIndex();
  const playlists = useLibrary((s) => s.playlists);
  const liked = useLibrary((s) => s.liked);
  const history = useLibrary((s) => s.history);
  const played = useLibraryOrder((s) => s.played);
  // Only what was played from since Home counts that way (stores/libraryOrder.ts homeSince): the times
  // guessed once from the history named the albums of single songs heard from a playlist.
  const homeSince = useLibraryOrder((s) => s.homeSince ?? Number.MAX_SAFE_INTEGER);
  const navigate = useUI((s) => s.navigate);
  const current = usePlayer((s) => s.queue[s.index] ?? null);
  const playing = usePlayer((s) => s.playing);
  const mixes = useLibraryMixes();

  const wall = useMemo(() => [...new Set(albums.map((a) => a.thumb).filter(Boolean))], [albums]);
  const seconds = useMemo(() => tracks.reduce((sum, t) => sum + (t.duration || 0), 0), [tracks]);
  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const albumByKey = useMemo(() => new Map(albums.map((a) => [a.key, a])), [albums]);
  const albumByRoute = useMemo(() => new Map(albums.map((a) => [a.route, a])), [albums]);
  const artistByRoute = useMemo(() => new Map(artists.map((a) => [a.route, a])), [artists]);

  const back = current ?? history[0] ?? null;
  const backAlbum = back ? albumByKey.get(albumKeyOf(byId.get(back.id) ?? back) ?? "") : undefined;

  // Quick access, as on Spotify: what was played last, by where it was started from (an album, a
  // playlist, Liked Songs, an artist: lib/recentlyPlayed.ts), not the albums of single songs; topped up
  // with mixes, playlists and the albums that joined last, so the rows are full whenever the library has
  // that much. The album the cover beside them shows isn't repeated.
  const quick = useMemo(() => {
    const albumTile = (a: LibAlbum): QuickItem => ({
      id: `album:${a.key}`,
      title: a.title,
      thumb: a.thumb,
      open: () => navigate({ name: "album", param: a.route }),
      play: () => usePlayer.getState().playAll(a.tracks),
      menu: () => albumMenuItems(a),
    });
    const playlistTile = (p: (typeof playlists)[number]): QuickItem => ({
      id: `playlist:${p.id}`,
      title: p.name,
      thumb: p.cover ?? p.tracks[0]?.thumb,
      art: p.cover ? undefined : <CoverCollage tracks={p.tracks} className="w-16 h-16" />,
      open: () => navigate({ name: "playlist", param: p.id }),
      play: () => usePlayer.getState().playAll(p.tracks),
      menu: () => playlistTileItems(p),
    });
    const recent: QuickItem[] = [];
    for (const id of Object.keys(played).filter((k) => played[k] >= homeSince).sort((a, b) => played[b] - played[a])) {
      if (recent.length >= QUICK_TILES) break;
      if (id === "__liked__") {
        if (liked.length)
          recent.push({
            id: "liked",
            title: T("Liked Songs"),
            art: <LikedListCover className="w-16 h-16" heartClassName="w-6 h-6" />,
            open: () => navigate({ name: "library", param: "liked" }),
            play: () => usePlayer.getState().playAll(liked),
            menu: () => likedMenuItems(),
          });
        continue;
      }
      const album = albumByRoute.get(id);
      if (album) {
        if (album.key !== backAlbum?.key) recent.push(albumTile(album));
        continue;
      }
      const artist = artistByRoute.get(id);
      if (artist) {
        recent.push({
          id: `artist:${artist.route}`,
          title: artist.name,
          thumb: artist.thumb,
          art: <ArtistQuickArt name={artist.name} fallback={artist.thumb} />,
          open: () => navigate({ name: "artist", param: artist.route }),
          // As the artist's page plays them: their songs, the most played first.
          play: () => playCollection(byPlays(artistTracks(tracks, artist.name), useCatalog.getState().playCounts)),
          menu: () => songsMenuItems(artistTracks(tracks, artist.name), artist.name),
        });
        continue;
      }
      const playlist = playlists.find((p) => p.id === id);
      if (playlist?.tracks.length) recent.push(playlistTile(playlist));
    }
    const all: QuickItem[] = [
      ...recent,
      ...mixes.map((m) => ({
        id: `mix:${m.id}`,
        title: m.title,
        thumb: m.tracks[0]?.thumb,
        art: <CoverCollage tracks={m.tracks} className="w-16 h-16" />,
        open: () => navigate({ name: "mix", param: m.id }),
        play: () => usePlayer.getState().playAll(m.tracks),
        menu: () => songsMenuItems(m.tracks, m.title),
      })),
      ...playlists.filter((p) => p.tracks.length).map(playlistTile),
      ...[...albums]
        .filter((a) => a.key !== backAlbum?.key)
        .sort((a, b) => b.addedAt - a.addedAt)
        .slice(0, QUICK_TILES)
        .map(albumTile),
    ];
    const seen = new Set<string>();
    return all.filter((q) => !seen.has(q.id) && !!seen.add(q.id)).slice(0, QUICK_TILES);
  }, [played, homeSince, liked, albumByRoute, artistByRoute, tracks, mixes, playlists, albums, backAlbum, navigate]);

  // How many lanes the tiles' own width holds; three rows of them, whatever the width.
  const grid = useRef<HTMLDivElement>(null);
  const [lanes, setLanes] = useState(QUICK_LANES);
  useLayoutEffect(() => {
    const el = grid.current;
    if (!el) return;
    const fit = (): void => setLanes(Math.max(1, Math.min(QUICK_LANES, Math.floor((el.clientWidth + QUICK_GAP) / (QUICK_MIN_WIDTH + QUICK_GAP)))));
    fit();
    const seen = new ResizeObserver(fit);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  const shown = quick.slice(0, QUICK_ROWS * lanes - 1);

  const playBack = (): void => {
    if (!back) return;
    if (current) usePlayer.getState().toggle();
    else usePlayer.getState().playTrack(back);
  };

  const words = useGreeting();

  return (
    <div className="page-bleed -mt-5 relative overflow-hidden" style={{ containerType: "inline-size" }}>
      {/* All of the head's ground fades into the page at its foot: scrolled, the page's own tint stood out under it as an edge. */}
      <div aria-hidden className="absolute inset-0 bg-[#08080a]" style={{ maskImage: HEAD_FADE, WebkitMaskImage: HEAD_FADE }}>
      {/* The wall is gone before the head's foot: where the head's layers meet the page below, no cover can show through. */}
      <div className="absolute inset-0" style={{ maskImage: "linear-gradient(180deg, #000 78%, transparent 97%)", WebkitMaskImage: "linear-gradient(180deg, #000 78%, transparent 97%)" }}>
        <CoverWall covers={wall} tilt={12} />
      </div>
      <div className="absolute inset-0" style={{ background: "linear-gradient(90deg, rgb(var(--page-bg) / 0.94) 0%, rgb(var(--page-bg) / 0.6) 50%, rgb(var(--page-bg) / 0.25) 100%), linear-gradient(180deg, transparent 35%, rgb(var(--page-bg)) 100%)" }} />
      {/* The numbers at the top right get a ground of their own: a dark slant out of their corner, as the
          greeting has from the left (the user, 2026-12-25: they were hard to read over bright covers).
          Its reach is in px, not in shares of the head: the numbers are as wide in a wide window. */}
      <div className="absolute inset-0" style={{ background: "linear-gradient(200deg, rgb(var(--page-bg) / 0.86) 0px, rgb(var(--page-bg) / 0.76) 130px, rgb(var(--page-bg) / 0.38) 225px, transparent 330px)" }} />
      </div>
      {/* Taller since 2026-11-23 (the user's wish): the tiles at the foot sit lower, where the wall fades,
          and the head shows more of the wall between them and the greeting. */}
      <div className="relative page-pad w-full pt-9 pb-8 min-h-[540px] flex flex-col gap-10">
        {/* The greeting and the numbers share the head's first line; the block below sits at its foot. */}
        <div className="flex items-end gap-x-8 gap-y-4 flex-wrap">
          {/* Room on the right, so the numbers never touch the greeting. */}
          <h1 className="flex-[1_1_260px] min-w-0 pr-5 font-display font-black tracking-[-0.05em] leading-[1.05] text-white">
            <GreetingTicker greeting={words} />
          </h1>
          <div className="flex gap-x-7 gap-y-2 flex-wrap pb-1">
            <Count value={albums.length.toLocaleString(textLocale())} label={albums.length === 1 ? T("ALBUM") : T("ALBUMS")} />
            <Count value={tracks.length.toLocaleString(textLocale())} label={tracks.length === 1 ? T("SONG") : T("SONGS")} />
            <Count value={playlists.length.toLocaleString(textLocale())} label={playlists.length === 1 ? T("PLAYLIST") : T("PLAYLISTS")} />
            {seconds > 0 && <Count value={fmtLong(seconds)} label={T("OF MUSIC")} />}
          </div>
        </div>

        {/* Too narrow for the cover and the tiles side by side, the tiles go under it: squeezed, their names would be cut. */}
        <div className="mt-auto flex flex-wrap gap-3.5 items-start">
          {/* What plays: its cover, what it is and from which album, Play/Pause. Nothing else, and nothing
              clickable but the button: the words get the cover's whole width under it. */}
          {back && (
            <div
              className="relative shrink-0 aspect-square rounded-2xl overflow-hidden shadow-[0_18px_40px_-16px_rgba(0,0,0,0.9),inset_0_0_0_1px_rgba(255,255,255,0.08)]"
              style={{ width: "clamp(160px, 24cqi, 212px)", containerType: "inline-size" }}
            >
              <Artwork src={back.thumb} className="w-full h-full" rounded="rounded-none" alt="" />
              <span aria-hidden className="absolute inset-0 bg-gradient-to-b from-transparent from-[30%] to-black/[0.9]" />
              <span className="absolute left-3.5 right-3.5 bottom-3 min-w-0">
                <span className="block text-[10px] font-extrabold tracking-[0.2em] text-zinc-300 truncate">{current ? T("NOW PLAYING") : T("JUMP BACK IN")}</span>
                <span className="block mt-1 font-black tracking-[-0.02em] text-white truncate" style={{ fontSize: "clamp(14px, 8.6cqi, 18px)" }}>
                  {back.title}
                </span>
                {(back.album || backAlbum?.title) && <span className="block text-[12.5px] text-zinc-300 truncate">{back.album || backAlbum?.title}</span>}
              </span>
              <button
                onClick={playBack}
                title={current && playing ? T("Pause") : T("Play")}
                aria-label={current && playing ? T("Pause") : T("Play {title}", { title: back.title })}
                className="absolute right-3 top-3 w-12 h-12 rounded-full bg-accent text-[#0b0b0d] grid place-items-center shadow-[0_8px_20px_rgba(0,0,0,0.45)] hover:brightness-110 active:scale-95 transition-all"
              >
                {current && playing ? <Pause className="w-[18px] h-[18px] fill-current" /> : <Play className="w-[18px] h-[18px] fill-current" />}
              </button>
            </div>
          )}
          {/* Three rows, as many lanes as there's room for (QUICK_LANES at most); the way to everything heard last. */}
          <div ref={grid} className="flex-[1_1_270px] min-w-0 grid gap-2.5" style={{ gridTemplateColumns: `repeat(${lanes}, minmax(0, 1fr))` }}>
            {shown.map((q) => (
              <QuickTile key={q.id} title={q.title} thumb={q.thumb} art={q.art} onOpen={q.open} onPlay={q.play} menu={q.menu} className={HEAD_TILE} />
            ))}
            {/* The listening history as a page of its own (HeardView): every song heard, newest first. A tile
                like those beside it, its picture the covers heard last (the user's wish, 2026-11-23). */}
            <QuickTile
              title={T("Everything you heard")}
              thumb={history.find((t) => t.thumb)?.thumb}
              art={<HeardArt tracks={history} />}
              onOpen={() => navigate({ name: "heard" })}
              className={HEAD_TILE}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/** How many covers of the wall hang side by side in this much room, and how many in all: whole rows, one of five or six, else two. */
const WALL_GAP = 22;
const wallColumns = (width: number): number => Math.max(3, Math.min(6, Math.floor((width + WALL_GAP) / (140 + WALL_GAP))));
const wallCovers = (columns: number): number => (columns > 4 ? columns : 2 * columns);

/** The albums that joined last, tilted on the wall. */
export function NewOnTheWall() {
  const { albums } = useLibraryIndex();
  const navigate = useUI((s) => s.navigate);
  const wall = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(6);
  const latest = useMemo(() => [...albums].filter((a) => a.thumb && a.addedAt > 0).sort((a, b) => b.addedAt - a.addedAt).slice(0, wallCovers(4)), [albums]);
  const enough = latest.length >= 3;
  useLayoutEffect(() => {
    const el = wall.current;
    if (!el) return;
    // Without the room at its sides for the corners that lean out.
    const fit = (): void => setColumns(wallColumns(el.clientWidth - 12));
    fit();
    const seen = new ResizeObserver(fit);
    seen.observe(el);
    return () => seen.disconnect();
  }, [enough]);
  const fresh = latest.slice(0, wallCovers(columns));
  if (!enough) return null;
  const turns = [-4, 3, -2, 4, -3, 2];
  const openAdded = (): void => {
    const settings = useSettings.getState();
    settings.setExploreTab("albums");
    settings.setExploreSort("albums", { by: "added", desc: true });
    navigate({ name: "explore" });
  };
  return (
    // As far under the head's tiles as the sections further down stand apart, the head's own foot counted in (the user, 2026-12-26).
    <section className="mt-2">
      {/* The heading leads on to all albums in Explore, the newest first (the user's wish, 2026-11-23). */}
      <h2 className="text-[30px] font-black tracking-[-0.03em] text-ink-hi mb-5">
        <button onClick={openAdded} className="group inline-flex items-center gap-1.5 hover:underline decoration-2 underline-offset-[6px]">
          {T("New on the wall")}
          <ChevronRight className="w-6 h-6 text-ink-hi/40 group-hover:text-ink-hi transition-colors" />
        </button>
      </h2>
      {/* Side by side with room between them: tilted, never over each other; as many a row as the
          section's own width holds (a window's width says nothing while the panels are open). */}
      <div ref={wall} className="grid gap-[22px] py-2 px-1.5" style={{ gridTemplateColumns: `repeat(${Math.min(columns, fresh.length)}, minmax(0, 1fr))` }}>
        {fresh.map((a, i) => (
          <button
            key={a.key}
            onClick={() => navigate({ name: "album", param: a.route })}
            onContextMenu={menuAt(() => albumMenuItems(a))}
            title={`${a.title} · ${a.artist}`}
            className="block rounded-[10px] overflow-hidden shadow-[0_18px_40px_-12px_rgba(0,0,0,0.85)] transition-[transform,box-shadow] duration-200 hover:-translate-y-1.5 hover:shadow-[0_26px_50px_-12px_rgba(0,0,0,0.95)]"
            style={{ rotate: `${turns[i % turns.length]}deg` }}
          >
            <img src={a.thumb} alt="" className="w-full aspect-square object-cover block" />
          </button>
        ))}
      </div>
      <p className="text-[13px] text-ink-dim mt-4">{T("{count} joined last — the newest is {title}.", { count: plural(fresh.length, T("album"), T("albums")), title: fresh[0].title })}</p>
    </section>
  );
}

/** The library by genre: a tile each, its cover blurred behind the name. */
export function ByGenre() {
  const genres = useLibraryGenres();
  const navigate = useUI((s) => s.navigate);
  const byGenre = useMemo(
    () =>
      genres
        .filter((g) => g.albumCount > 0)
        .slice(0, 5)
        .map((g) => ({ ...g, cover: g.tracks.find((t) => t.thumb)?.thumb ?? "" })),
    [genres]
  );
  if (!byGenre.length) return null;
  return (
    <section className="mt-12">
      <h2 className="text-[30px] font-black tracking-[-0.03em] text-ink-hi mb-5">{T("By genre")}</h2>
      <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))" }}>
        {byGenre.map((g) => (
          <button key={g.key} onClick={() => navigate({ name: "genre", param: g.route })} className="relative h-[92px] rounded-[14px] overflow-hidden bg-[#17171b] text-left group">
            {g.cover && <img src={g.cover} alt="" className="absolute -left-[20%] -top-[80%] w-[140%] h-[260%] object-cover blur-[18px] saturate-[1.7] brightness-[0.7] transition-[filter] group-hover:brightness-[0.85]" />}
            <span className="absolute left-3.5 bottom-2.5 right-3">
              <FitLine text={g.name} max={22} min={13} className="font-black tracking-[-0.03em] text-white" />
            </span>
            <span className="absolute right-3 top-2.5 text-[11px] font-extrabold text-white/80">{plural(g.albumCount, T("album"), T("albums"))}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
