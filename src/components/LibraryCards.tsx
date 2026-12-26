/**
 * Shelf tiles for the library: albums, artists, genres, playlists and mixes,
 * in the same shape as the catalogue cards (Cards.tsx) — square cover over
 * title/subtitle, the translucent tile fading in on hover, a play button over
 * the cover.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode, type RefObject } from "react";
import { resolveArtistAbout } from "../lib/artistAbout";
import { coversOf } from "../lib/coversOf";
import { resolveArtistImages } from "../lib/songInfo";
import { artistTracks, type LibAlbum, type LibGenre } from "../lib/catalogIndex";
import { albumMenuItems, menuAt, songsMenuItems } from "../lib/collectionMenu";
import type { PlaylistEntry } from "../lib/exploreRows";
import { LikedListCover } from "./LikedCover";
import { trackAvailable } from "../stores/availability";
import { sameSong, songKey, useCatalog } from "../stores/catalog";
import { usePlayer } from "../stores/player";
import { tintHoverHandlers, useUI, type MenuItem } from "../stores/ui";
import type { Track } from "../types";
import { Artwork, PlayOverlay } from "./primitives";
import { PauseGlyph, PlayGlyph } from "./PlayGlyph";
import { useDrag } from "../lib/dnd";
import { drawnSince } from "../lib/queueAhead";
import { LIKED_ROUTE, usePlayingFrom } from "../lib/recentlyPlayed";
import { countText } from "../lib/counts";
import { T } from "../lib/i18n";

const NO_TRACKS: Track[] = [];

/**
 * Whether the playing song belongs to these tracks: the collection's play
 * button then pauses and resumes it in place instead of starting over.
 * `exact`: only while the queue is these tracks — a few songs picked out of
 * an album (the artist page's liked songs) still start as their own list
 * while the album plays one of them. `from`: the list's own name in "Playing
 * from" (lib/recentlyPlayed.ts), which stays while songs asked for by hand or
 * a branch play in between.
 */
export function useCollectionPlayback(tracks: Track[], exact = false, from?: string): { active: boolean; playing: boolean } {
  const currentId = usePlayer((s) => s.queue[s.index]?.id ?? null);
  const queue = usePlayer((s) => (exact ? s.queue : null));
  const line = usePlayer((s) => (exact ? Math.max(s.index, s.lineEnd) : 0));
  const started = usePlayingFrom((s) => (from ? s.from : null));
  const drawn = usePlayer((s) => s.drawn);
  const playing = usePlayer((s) => s.playing);
  const active = useMemo(() => {
    if (!currentId) return false;
    if (started) return started === from;
    if (!tracks.some((t) => sameSong(t.id, currentId))) return false;
    if (!queue) return true;
    const keys = new Set(tracks.map((t) => songKey(t.id)));
    // What comes by itself after the list isn't of it.
    const own = queue.slice(0, drawnSince(queue, drawn));
    // Songs asked for by hand may stand in between: what comes after them is the list's.
    const rest = own.slice(line + 1);
    return (rest.length ? rest : own).every((q) => keys.has(songKey(q.id)));
  }, [tracks, currentId, queue, drawn, line, started, from]);
  return { active, playing: active && playing };
}

/** Play a collection; songs that can't be reached right now stay out of the queue. */
export function playCollection(tracks: Track[], shuffle = false): void {
  const list = tracks.filter((t) => trackAvailable(t));
  if (!list.length) {
    useUI.getState().toast(T("None of these songs can be reached right now — their drive or server is away"), "warning");
    return;
  }
  if (shuffle) usePlayer.setState({ shuffle: true });
  usePlayer.getState().playAll(list, shuffle);
}

/** The cover/header play button: plays the collection, or pauses/resumes it once it's playing. */
function playOrToggle(active: boolean, play: () => void): () => void {
  return () => (active ? usePlayer.getState().toggle() : play());
}

const CARD_LOOK = "group text-left cursor-pointer active:scale-[0.98] rounded-xl p-2 transition-colors duration-200 hover:bg-ink-hi/[0.08]";
/** a shelf's card keeps its width; a fluid one fills its grid cell (Explore's centred raster) */
const CARD = `${CARD_LOOK} w-[184px] shrink-0`;
const CARD_FLUID = `${CARD_LOOK} w-full min-w-0`;
const CARD_TITLE = "text-[15px] font-semibold text-ink-hi truncate leading-snug";
const CARD_SUB = "text-[13px] text-ink-dim truncate mt-0.5";

function activateOnKey(open: () => void) {
  return (e: KeyboardEvent): void => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      open();
    }
  };
}

function Tile({
  thumb,
  round,
  title,
  subtitle,
  onOpen,
  onPlay,
  playing,
  art,
  rootRef,
  fluid,
  dragProps,
  onMenu,
}: {
  thumb: string;
  round?: boolean;
  title: string;
  subtitle: string;
  onOpen: () => void;
  onPlay?: () => void;
  /** the collection is playing: the button shows pause and stays visible */
  playing?: boolean;
  /** custom artwork (mix collage) instead of a single cover */
  art?: ReactNode;
  rootRef?: RefObject<HTMLDivElement>;
  /** fills its grid cell instead of keeping a shelf card's width */
  fluid?: boolean;
  /** from useDrag: the tile drags as a whole album or mix, into the queue */
  dragProps?: ReturnType<typeof useDrag>["props"];
  /** right-clicked; without it the click goes on to what holds the tile (Explore's rows add their groups) */
  onMenu?: (e: ReactMouseEvent) => void;
}) {
  const shape = round ? "rounded-full" : "rounded-xl";
  return (
    <div
      {...dragProps}
      ref={rootRef}
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onContextMenu={onMenu}
      onKeyDown={activateOnKey(onOpen)}
      {...tintHoverHandlers(thumb)}
      className={`${fluid ? CARD_FLUID : CARD} select-none`}
    >
      <div className={`relative overflow-hidden ${shape}`}>
        {art ?? (
          <Artwork
            src={thumb}
            rounded={shape}
            className="w-full aspect-square transition-transform duration-300 ease-out origin-top group-hover:scale-[1.05]"
            iconClassName="w-7 h-7"
          />
        )}
        {onPlay && <PlayOverlay onClick={onPlay} playing={playing} />}
      </div>
      <div className="mt-2.5">
        <div className={CARD_TITLE} title={title}>
          {title}
        </div>
        <div className={CARD_SUB}>{subtitle}</div>
      </div>
    </div>
  );
}

/** `plain`: what holds it has the menu (Explore's tiles, with their groups in it). */
export function AlbumTile({ album, subtitle, fluid, plain }: { album: LibAlbum; subtitle?: string; fluid?: boolean; plain?: boolean }) {
  const navigate = useUI((s) => s.navigate);
  const { active, playing } = useCollectionPlayback(album.tracks);
  const drag = useDrag({ collection: { title: album.title, sub: T("Album"), thumb: album.thumb, tracks: album.tracks } });
  return (
    <Tile
      dragProps={drag.props}
      fluid={fluid}
      thumb={album.thumb}
      title={album.title}
      subtitle={subtitle ?? `${album.year ? `${album.year} · ` : ""}${album.artist}`}
      onOpen={() => navigate({ name: "album", param: album.route })}
      onPlay={playOrToggle(active, () => playCollection(album.tracks))}
      playing={playing}
      onMenu={plain ? undefined : menuAt(() => albumMenuItems(album))}
    />
  );
}

/**
 * True once the element has been on screen. Lookups that go out to the open
 * databases (artist photos) wait for it, so a list of a thousand artists
 * asks only for the ones scrolled past.
 */
export function useSeen<T extends Element>(): [RefObject<T>, boolean] {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (seen || !el) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setSeen(true);
        io.disconnect();
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return [ref, seen];
}

/**
 * The artist's photo: the open databases' (Wikimedia Commons), else
 * Genius's, else a cover as stand-in. An empty name asks nothing.
 */
export function useArtistPhoto(name: string, fallback = ""): string {
  const [photo, setPhoto] = useState<string>(fallback);
  useEffect(() => {
    let alive = true;
    setPhoto(fallback);
    void resolveArtistAbout(name).then(async (a) => {
      if (!alive) return;
      if (a?.thumb) {
        setPhoto(a.thumb);
        return;
      }
      const g = await resolveArtistImages(name);
      if (alive && g?.photo) setPhoto(g.photo);
    });
    return () => {
      alive = false;
    };
  }, [name, fallback]);
  return photo;
}

export function ArtistTile({
  name,
  route,
  subtitle,
  fallbackThumb,
  fluid,
  plain,
}: {
  name: string;
  route: string;
  subtitle: string;
  fallbackThumb: string;
  fluid?: boolean;
  plain?: boolean;
}) {
  const navigate = useUI((s) => s.navigate);
  const [ref, seen] = useSeen<HTMLDivElement>();
  const photo = useArtistPhoto(seen ? name : "", fallbackThumb);
  return (
    <Tile
      rootRef={ref}
      round
      fluid={fluid}
      thumb={photo}
      title={name}
      subtitle={subtitle}
      onOpen={() => navigate({ name: "artist", param: route })}
      onMenu={plain ? undefined : menuAt(() => songsMenuItems(artistTracks(useCatalog.getState().tracks, name), name))}
    />
  );
}

/** A genre of the library: a collage of its covers, opening the genre's page (all its songs). */
export function GenreTile({ genre, fluid }: { genre: LibGenre; fluid?: boolean }) {
  const navigate = useUI((s) => s.navigate);
  const { active, playing } = useCollectionPlayback(genre.tracks);
  return (
    <Tile
      fluid={fluid}
      thumb={genre.tracks.find((t) => t.thumb)?.thumb ?? ""}
      title={genre.name}
      subtitle={`${countText(genre.tracks.length, "song")} · ${countText(genre.artistCount, "artist")}`}
      onOpen={() => navigate({ name: "genre", param: genre.route })}
      onPlay={playOrToggle(active, () => playCollection(genre.tracks, true))}
      playing={playing}
      art={<CoverCollage tracks={genre.tracks} className="rounded-xl transition-transform duration-300 ease-out origin-top group-hover:scale-[1.05]" />}
    />
  );
}

/** Where one of Explore's playlists opens: Liked Songs' own page, a smart playlist's, or the playlist's. */
export function openPlaylistEntry(list: PlaylistEntry): void {
  const { navigate } = useUI.getState();
  if (list.kind === "liked") navigate({ name: "library", param: "liked" });
  else if (list.kind === "smart") navigate({ name: "smart", param: list.id });
  else navigate({ name: "playlist", param: list.id });
}

const TILE_ART = "rounded-xl transition-transform duration-300 ease-out origin-top group-hover:scale-[1.05]";

/** A playlist of Explore's: the picture chosen for it, the heart for Liked Songs, else a collage of its covers, as its page shows it. */
export function PlaylistTile({ list, fluid }: { list: PlaylistEntry; fluid?: boolean }) {
  const { active, playing } = useCollectionPlayback(list.tracks, true, list.kind === "liked" ? LIKED_ROUTE : list.id);
  const thumb = list.cover ?? list.tracks.find((t) => t.thumb)?.thumb ?? "";
  const drag = useDrag({ collection: { title: list.name, sub: list.kind === "smart" ? T("Smart playlist") : T("Playlist"), thumb, tracks: list.tracks } });
  const songs = countText(list.tracks.length, "song");
  return (
    <Tile
      dragProps={drag.props}
      fluid={fluid}
      thumb={thumb}
      title={list.name}
      subtitle={list.kind === "smart" ? `${T("Smart playlist")} · ${songs}` : songs}
      onOpen={() => openPlaylistEntry(list)}
      onPlay={playOrToggle(active, () => playCollection(list.tracks))}
      playing={playing}
      art={
        list.kind === "liked" ? (
          <LikedListCover className={`w-full aspect-square ${TILE_ART}`} heartClassName="w-14 h-14" />
        ) : list.cover ? undefined : (
          <CoverCollage tracks={list.tracks} className={TILE_ART} />
        )
      }
    />
  );
}

/** 2×2 cover collage — mixes and smart playlists. */
export function CoverCollage({ tracks, className = "" }: { tracks: Track[]; className?: string }) {
  const covers = coversOf(tracks);
  if (covers.length < 4) {
    return <Artwork src={covers[0]} rounded="rounded-xl" className={`w-full aspect-square ${className}`} iconClassName="w-7 h-7" />;
  }
  return (
    <div className={`grid grid-cols-2 w-full aspect-square overflow-hidden ${className}`}>
      {covers.map((c) => (
        <Artwork key={c} src={c} className="w-full aspect-square" rounded="rounded-none" iconClassName="w-4 h-4" />
      ))}
    </div>
  );
}

export function MixTile({ title, subtitle, tracks, route }: { title: string; subtitle: string; tracks: Track[]; route: string }) {
  const navigate = useUI((s) => s.navigate);
  const { active, playing } = useCollectionPlayback(tracks, true);
  const drag = useDrag({ collection: { title, sub: T("Mix"), thumb: tracks[0]?.thumb, tracks } });
  return (
    <Tile
      dragProps={drag.props}
      thumb={tracks[0]?.thumb ?? ""}
      title={title}
      subtitle={subtitle}
      onOpen={() => navigate({ name: "mix", param: route })}
      onPlay={playOrToggle(active, () => playCollection(tracks))}
      playing={playing}
      onMenu={menuAt(() => songsMenuItems(tracks, title))}
      art={<CoverCollage tracks={tracks} className="rounded-xl transition-transform duration-300 ease-out origin-top group-hover:scale-[1.05]" />}
    />
  );
}

/**
 * Spotify's round green play button for page headers. Given the page's
 * tracks, it turns into pause while one of them plays and resumes in place.
 */
export function BigPlayButton({
  onClick,
  label = T("Play"),
  tracks,
}: {
  onClick: () => void;
  label?: string;
  tracks?: Track[];
}) {
  const { active, playing } = useCollectionPlayback(tracks ?? NO_TRACKS);
  const title = playing ? T("Pause") : label;
  return (
    <button
      onClick={playOrToggle(active, onClick)}
      title={title}
      aria-label={title}
      className="w-14 h-14 shrink-0 rounded-full bg-primary text-on-primary grid place-items-center shadow-float hover:scale-105 active:scale-95 transition-transform"
    >
      {playing ? <PauseGlyph /> : <PlayGlyph />}
    </button>
  );
}

/** Compact quick-access tile (the home page's top grid, Spotify-style). */
/** `className`: its own background, as over the cover wall at the head of Home. */
/** Without `onPlay` the tile only leads somewhere (a page of its own): a chevron stands where Play would. */
export function QuickTile({ title, thumb, art, onOpen, onPlay, menu, className }: { title: string; thumb?: string; art?: ReactNode; onOpen: () => void; onPlay?: () => void; /** what a right-click offers (lib/collectionMenu.ts) */ menu?: () => MenuItem[]; className?: string }) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onContextMenu={menu && menuAt(menu)}
      onKeyDown={activateOnKey(onOpen)}
      {...tintHoverHandlers(thumb ?? null)}
      className={`group flex items-center gap-3 h-16 rounded-md ${className ?? "bg-ink-hi/[0.07] hover:bg-ink-hi/[0.14]"} transition-colors overflow-hidden pr-3 cursor-pointer select-none`}
    >
      <div className="w-16 h-16 shrink-0 overflow-hidden">{art ?? <Artwork src={thumb} rounded="rounded-none" className="w-16 h-16" iconClassName="w-5 h-5" />}</div>
      <span className="flex-1 min-w-0 text-[14px] font-bold text-ink-hi truncate">{title}</span>
      {!onPlay ? (
        <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0 text-ink-hi/45 group-hover:text-ink-hi transition-colors" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="m9 18 6-6-6-6" />
        </svg>
      ) : (
      <button
        title={T("Play {title}", { title })}
        aria-label={T("Play {title}", { title })}
        onClick={(e) => {
          e.stopPropagation();
          onPlay();
        }}
        className="w-9 h-9 shrink-0 rounded-full bg-primary text-on-primary grid place-items-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 shadow-float transition-opacity hover:scale-105"
      >
        <PlayGlyph className="w-4 h-4" />
      </button>
      )}
    </div>
  );
}

/** Header for mixes and smart playlists: collage, label, title, length, play/shuffle. */
export function CollectionHeader({
  label,
  title,
  subtitle,
  tracks,
  actions,
}: {
  label: string;
  title: string;
  subtitle?: string;
  tracks: Track[];
  actions?: ReactNode;
}) {
  const length = tracks.reduce((sum, t) => sum + (t.duration || 0), 0);
  const h = Math.floor(length / 3600);
  const m = Math.floor((length % 3600) / 60);
  return (
    <>
      <header className="flex items-end gap-6 pt-4 animate-slide-up">
        <div className="w-[232px] shrink-0 shadow-elev rounded-lg overflow-hidden">
          <CoverCollage tracks={tracks} />
        </div>
        <div className="min-w-0 pb-1">
          <div className="text-[13px] font-semibold text-ink-hi/80">{label}</div>
          <h1 className="font-display font-extrabold tracking-[-0.04em] text-ink-hi leading-[1.15] pb-[0.08em] line-clamp-2" style={{ fontSize: title.length > 24 ? 44 : 64 }}>
            {title}
          </h1>
          <div className="text-[14px] text-ink-hi/75 mt-2">
            {subtitle ? `${subtitle} · ` : ""}
            {countText(tracks.length, "song")}
            {length > 0 && `, ${h > 0 ? T("{h} hr {m} min", { h, m }) : `${m} min`}`}
          </div>
        </div>
      </header>
      <div className="flex items-center gap-5">
        <BigPlayButton onClick={() => tracks.length && playCollection(tracks)} label={T("Play {title}", { title })} tracks={tracks} />
        <button
          onClick={() => tracks.length && playCollection(tracks, true)}
          title={T("Shuffle play")}
          aria-label={T("Shuffle play")}
          className="w-10 h-10 grid place-items-center rounded-full text-ink-hi/70 hover:text-ink-hi hover:scale-105 transition-all"
        >
          <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22" />
            <path d="m18 2 4 4-4 4" />
            <path d="M2 6h1.9c1.5 0 2.9.9 3.6 2.2" />
            <path d="M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8" />
            <path d="m18 14 4 4-4 4" />
          </svg>
        </button>
        {actions}
      </div>
    </>
  );
}
