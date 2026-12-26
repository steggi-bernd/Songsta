/**
 * Explore — the whole library as four big lists: albums, artists, playlists
 * (Liked Songs and the smart ones among them, the user's wish of 2026-12-05)
 * and genres. Each sorts by any of its columns (a second click on the column
 * turns the order round), filters as you type and shows as a table or as
 * tiles; tab, layout and every tab's order are remembered. Opened from the
 * record in the search field, where ByTune always had its browse button.
 * Each tab has groups of its own, apart from the library panel's: what's in
 * one stands folded in it until it's opened (components/ExploreGroups.tsx).
 * The page stands centred: head, tabs and tools in the middle, the tiles in
 * a raster that fills the width evenly. While a list runs alphabetically an
 * A–Z rail jumps through it; albums sorted by release turn into a timeline.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type HTMLAttributes, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight, DiscAlbum, LayoutGrid, List, Play, Search, Shuffle, User, X } from "lucide-react";
import { albumMenuItems, playlistEntryItems, songsMenuItems } from "../lib/collectionMenu";
import { AlbumTile, ArtistTile, CoverCollage, GenreTile, openPlaylistEntry, playCollection, PlaylistTile, useArtistPhoto, useSeen } from "../components/LibraryCards";
import { CoverStack, DrawerSlot, DropLine, GroupButton, GroupCard, GroupDrawer, useDrawerLinger, useExploreGroups, type ExploreGroupsUi } from "../components/ExploreGroups";
import { AzRail, railLetters } from "../components/AzRail";
import { azLetter } from "../lib/azLetters";
import { LikedListCover } from "../components/LikedCover";
import { YearTimeline } from "../components/YearTimeline";
import { albumListKey, LIKED_LIST, playlistListKey } from "../lib/keptLists";
import { arrangeGroups, artistGroupKey, genreGroupKey, smartGroupKey, type Arranged, type Group } from "../lib/libraryGroups";
import { evaluateSmartPlaylist, readsPlays } from "../lib/smartPlaylists";
import type { Track } from "../types";
import { Artwork, EmptyState, Pills } from "../components/primitives";
import { artistTracks, useLibraryGenres, useLibraryIndex, type LibArtist } from "../lib/catalogIndex";
import {
  addedLabel,
  albumFormat,
  albumOrders,
  albumRowsOf,
  artistOrders,
  artistRowsOf,
  dayLabel,
  DEFAULT_EXPLORE_SORTS,
  genreOrders,
  genreRowsOf,
  groupFiling,
  nextSort,
  playlistOrders,
  playlistRowsOf,
  sortRows,
  type AlbumRow,
  type ArtistRow,
  type ExploreOrder,
  type GenreRow,
  type PlaylistEntry,
  type PlaylistRow,
} from "../lib/exploreRows";
import { shuffleEverything } from "../lib/goingOn";
import { fmtTime, plural } from "../lib/format";
import { RELEASE_LABEL } from "../lib/releases";
import { useCatalog, useFreshPlayCounts, type PlayCounts } from "../stores/catalog";
import { useLibrary } from "../stores/library";
import { usePlayer } from "../stores/player";
import { useSettings, type ExploreSort, type ExploreTab } from "../stores/settings";
import { skipsOf } from "../stores/skips";
import { useSmartPlaylists } from "../stores/smartPlaylists";
import { soundOf, useSound } from "../stores/sound";
import { useUI, type MenuItem } from "../stores/ui";
import { inSentence, T } from "../lib/i18n";
import { useNear } from "../lib/near";
import { useRowWindow } from "../lib/rowWindow";

/** How an order looks as a table column. */
interface ColumnLook<T> {
  /** width — the same classes on the header and on every cell */
  className: string;
  /** shown once the table is at least this wide (px); the page sits between the library and the side panel, so the window's width says little */
  from?: number;
  right?: boolean;
  cell: (row: T) => ReactNode;
}
type Column<T> = ExploreOrder<T> & ColumnLook<T>;

const columnsOf = <T,>(orders: ExploreOrder<T>[], looks: Record<string, ColumnLook<T>>): Column<T>[] => orders.map((o) => ({ ...o, ...looks[o.key] }));

/* ------------------------------------------------------------ the groups */

/** A tab's groups as its list and its tiles show them. */
interface TabGroups<T> {
  ui: ExploreGroupsUi;
  /** what a group knows a row by */
  keyOf: (row: T) => string;
  /** a row's picture in a group's small grid */
  cover: (row: T) => string;
  /** "Group · 3 albums" */
  line: (count: number) => string;
  /** everything in the group, in its order: also what a filter hides */
  songs: (group: Group) => Track[];
  /** a row's own menu, around the entries for its group (lib/collectionMenu.ts) */
  menu: (row: T, between: MenuItem[]) => MenuItem[];
  /** groups stand open while a filter is typed, to show what matched */
  forceOpen: boolean;
  round?: boolean;
}

/** A row's height, a group's too (h-14). */
const ROW_PX = 56;

/** What a list knows something standing in it by: a row's own key, or the group's. */
const standingKey = <T,>(e: Arranged<T>, keyOf: (row: T) => string): string => ("entry" in e ? keyOf(e.entry) : `group:${e.group.id}`);

/* ------------------------------------------------------------ the table */

function Table<T>({
  label,
  entries,
  columns,
  sort,
  onSort,
  lead,
  open,
  play,
  groups,
  az,
  onHides,
}: {
  label: string;
  /** the rows, with the groups standing among them (lib/libraryGroups.ts arrangeGroups) */
  entries: Arranged<T>[];
  columns: Column<T>[];
  sort: ExploreSort;
  onSort: (col: Column<T>) => void;
  /** the picture at the row's start */
  lead: (row: T) => ReactNode;
  open: (row: T) => void;
  play: (row: T) => void;
  groups: TabGroups<T>;
  /** the first of each letter, a row or a group (standingKey), for the A–Z rail */
  az?: Map<string, string> | null;
  /** whether it's too narrow for some of its columns: those can't be sorted by from their heads */
  onHides: (some: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(1200);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // The column the list is sorted by always shows, however narrow: "New on the wall" opens it sorted by date added.
  const shown = columns.filter((c) => !c.from || width >= c.from || c.key === sort.by);
  const hides = shown.length < columns.length;
  useEffect(() => onHides(hides), [hides, onHides]);
  /** what stands in the list, one under the other: rows, groups, and what's in the open ones */
  const lines: ({ row: T; inGroup?: string } | { group: Group; members: T[]; open: boolean })[] = [];
  for (const e of entries) {
    if ("entry" in e) lines.push({ row: e.entry });
    else {
      const isOpen = groups.forceOpen || groups.ui.isOpen(e.group.id);
      lines.push({ group: e.group, members: e.members, open: isOpen });
      if (isOpen) for (const m of e.members) lines.push({ row: m, inGroup: e.group.id });
    }
  }
  const body = useRef<HTMLDivElement | null>(null);
  const rows = useRowWindow(lines.length, ROW_PX, body);
  return (
    <div ref={ref} role="table" aria-label={label} aria-rowcount={lines.length + 1}>
      <div role="row" className="flex items-center gap-4 px-3 pb-2.5 mb-1 border-b border-ink-hi/[0.06] text-[10.5px] font-semibold uppercase tracking-[0.14em] text-ink-ghost">
        <div className="w-10 shrink-0" />
        {shown.map((c) => {
          const active = sort.by === c.key;
          return (
            <button
              key={c.key}
              role="columnheader"
              aria-sort={active ? (sort.desc ? "descending" : "ascending") : "none"}
              onClick={() => onSort(c)}
              title={T("Sort by {toLowerCase}", { toLowerCase: inSentence(c.label) })}
              className={`${c.className} flex items-center gap-1 uppercase transition-colors hover:text-ink-hi ${c.right ? "justify-end" : ""} ${
                active ? "text-ink-hi" : ""
              }`}
            >
              <span className="truncate">{c.label}</span>
              {active && (sort.desc ? <ArrowDown className="w-3 h-3 shrink-0" /> : <ArrowUp className="w-3 h-3 shrink-0" />)}
            </button>
          );
        })}
      </div>
      <div ref={body} className="relative">
        {/* Where each letter starts, for the A–Z rail: also of rows that aren't on the page now. */}
        {az && lines.map((l, i) => {
          const letter = "group" in l ? az.get(`group:${l.group.id}`) : l.inGroup === undefined ? az.get(groups.keyOf(l.row)) : undefined;
          return letter ? <span key={`az:${i}`} aria-hidden data-az={letter} className="absolute left-0" style={{ top: i * ROW_PX }} /> : null;
        })}
        {rows.from > 0 && <div aria-hidden style={{ height: rows.from * ROW_PX }} />}
        {lines.slice(rows.from, rows.to).map((l, at) => ("group" in l ? groupRow(l.group, l.members, l.open, rows.from + at) : rowOf(l.row, l.inGroup, rows.from + at)))}
        {rows.to < lines.length && <div aria-hidden style={{ height: (lines.length - rows.to) * ROW_PX }} />}
      </div>
    </div>
  );

  function groupRow(group: Group, members: T[], isOpen: boolean, line: number) {
    return (
      <div
        key={`group:${group.id}`}
        role="row"
        aria-rowindex={line + 2}
        aria-expanded={isOpen}
        onClick={() => groups.ui.toggle(group.id)}
        {...groups.ui.groupProps(group, () => groups.songs(group))}
        className={`group flex items-center gap-4 h-14 px-3 rounded-lg cursor-pointer select-none hover:bg-ink-hi/[0.05] transition-colors ${
          isOpen ? "bg-ink-hi/[0.035]" : ""
        } ${groups.ui.groupLook(group)}`}
      >
        <CoverStack covers={members.map(groups.cover)} round={groups.round} className="w-11" />
        <div role="cell" className="min-w-0 flex-1 flex items-baseline gap-3">
          <span className="text-[15px] font-semibold text-ink-hi truncate">{group.name}</span>
          <span className="text-[13.5px] text-ink-dim truncate">{groups.line(members.length)}</span>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <GroupButton label={T("Play in order")} onPress={() => groups.ui.play(group, groups.songs(group), false)}>
            <Play className="w-4 h-4 fill-current" />
          </GroupButton>
          <GroupButton label={T("Shuffle")} onPress={() => groups.ui.play(group, groups.songs(group), true)}>
            <Shuffle className="w-4 h-4" />
          </GroupButton>
          {isOpen ? <ChevronDown className="w-4 h-4 text-ink-hi/45" /> : <ChevronRight className="w-4 h-4 text-ink-hi/45" />}
        </div>
      </div>
    );
  }

  function rowOf(r: T, inGroup: string | undefined, line: number) {
    const key = groups.keyOf(r);
    return (
      <div
        key={`${inGroup ?? ""}:${key}`}
        role="row"
        aria-rowindex={line + 2}
        onClick={() => open(r)}
        {...groups.ui.itemProps(key, inGroup, (between) => groups.menu(r, between))}
        className={`group relative flex items-center gap-4 h-14 px-3 rounded-lg cursor-pointer select-none hover:bg-ink-hi/[0.05] transition-colors ${
          inGroup ? "pl-10 bg-ink-hi/[0.025]" : ""
        } ${groups.ui.look(key)}`}
      >
        <DropLine at={groups.ui.lineAt(key)} across={false} />
        <div className="relative w-10 h-10 shrink-0">
          {lead(r)}
          <button
            onClick={(e) => {
              e.stopPropagation();
              play(r);
            }}
            title={T("Play")}
            aria-label={T("Play")}
            className="absolute inset-0 hidden group-hover:grid place-items-center rounded-md bg-black/45 text-white"
          >
            <Play className="w-4 h-4 fill-current" />
          </button>
        </div>
        {shown.map((c, i) => (
          <div
            key={c.key}
            role="cell"
            className={`${c.className} truncate ${i === 0 ? "text-[15px] font-semibold text-ink-hi" : "text-[13.5px] text-ink-dim"} ${
              c.right ? "text-right tabular-nums" : ""
            }`}
          >
            {c.cell(r)}
          </div>
        ))}
      </div>
    );
  }
}

/* ------------------------------------------------------------ the tiles */

/** Columns that stretch to fill the row, so the raster stands centred with even edges. */
const RASTER = { gridTemplateColumns: "repeat(auto-fill, minmax(168px, 1fr))" } as const;

/** How much taller a tile is than wide: its lines under the cover. Every tile's is the same; measured on the first one made. */
let tileLines = 68;

/** A tile's place in the raster. The tile itself is made once it comes near what's in sight (lib/near.ts). */
function TileCell({ now, line, tile, ...box }: { now: boolean; line: ComponentProps<typeof DropLine>["at"]; tile: () => ReactNode } & HTMLAttributes<HTMLDivElement>) {
  const [ref, near] = useNear<HTMLDivElement>(now);
  useLayoutEffect(() => {
    const made = near ? ref.current?.lastElementChild?.getBoundingClientRect() : null;
    if (made?.width) tileLines = made.height - made.width;
  }, [near, ref]);
  return (
    <div ref={ref} {...box}>
      <DropLine at={line} across />
      {near ? tile() : <div aria-hidden style={{ aspectRatio: "1", marginBottom: tileLines }} />}
    </div>
  );
}

/** The tiles, with the groups standing among them; an open group shows what's in it right under it, across the page. */
function Tiles<T>({ entries, tile, groups }: { entries: Arranged<T>[]; tile: (row: T) => ReactNode; groups: TabGroups<T> }) {
  const grid = useRef<HTMLDivElement | null>(null);
  /** how many tiles a row holds, as the grid lays them out (0 until measured) */
  const [columns, setColumns] = useState(0);
  useLayoutEffect(() => {
    const el = grid.current;
    if (!el) return;
    const measure = (): void => setColumns(getComputedStyle(el).gridTemplateColumns.split(" ").filter(Boolean).length || 1);
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  /** `at`: its place in an open group's drawer, where the tiles rise in one after the other. */
  const cell = (r: T, inGroup?: string, at?: number) => {
    const key = groups.keyOf(r);
    return (
      <TileCell
        key={`${inGroup ?? ""}:${key}`}
        {...groups.ui.itemProps(key, inGroup, (between) => groups.menu(r, between))}
        className={`relative min-w-0 rounded-xl ${inGroup === undefined ? "mb-2" : ""} ${at !== undefined ? "animate-drawer-item" : ""} ${groups.ui.look(key)}`}
        style={at !== undefined ? { animationDelay: `${Math.min(at, 12) * 35}ms` } : undefined}
        now={at !== undefined}
        line={groups.ui.lineAt(key)}
        tile={() => tile(r)}
      />
    );
  };
  // An open group's drawer comes out under the whole row its card stands in, not right after the card: the
  // tiles after it keep their places, and opening or closing only moves what's below (right after the card,
  // they were pushed into the next row and jumped back up as it closed: the user felt the jolt, 2026-11-27).
  const nodes: ReactNode[] = [];
  let col = 0;
  let waiting: ReactNode[] = [];
  const endRow = (): void => {
    nodes.push(...waiting);
    waiting = [];
    col = 0;
  };
  for (const e of entries) {
    if ("entry" in e) nodes.push(cell(e.entry));
    else {
      const { group, members } = e;
      const isOpen = groups.forceOpen || groups.ui.isOpen(group.id);
      nodes.push(
        <div key={`group:${group.id}`} className="min-w-0 mb-2">
          <GroupCard
            group={group}
            covers={members.map(groups.cover)}
            line={groups.line(members.length)}
            open={isOpen}
            ui={groups.ui}
            songs={() => groups.songs(group)}
            round={groups.round}
          />
        </div>
      );
      waiting.push(<TilesDrawer key={`drawer:${group.id}`} group={group} members={members} open={isOpen} groups={groups} cell={cell} />);
    }
    col++;
    if (columns > 0 && col >= columns) endRow();
  }
  endRow();
  // The room under each row is the tiles' own margin, not the grid's gap: a drawer shrunk to nothing then
  // takes no room at all, and taking it away moves nothing (a gap stayed until it was gone, a last jolt).
  return (
    <div ref={grid} className="grid -mx-2" style={RASTER}>
      {nodes}
    </div>
  );
}

/**
 * An open group's drawer among the tiles: it slides out when opened and back in when closed, and while
 * something is dragged that isn't in it yet, a free place waits at its end.
 */
function TilesDrawer<T>({ group, members, open, groups, cell }: { group: Group; members: T[]; open: boolean; groups: TabGroups<T>; cell: (r: T, inGroup?: string, at?: number) => ReactNode }) {
  const { shown, closing } = useDrawerLinger(open);
  // Its room grows from nothing as it opens and shrinks back as it closes, so what comes after it moves
  // along instead of jumping (a grid row from 0fr to 1fr: the height it needs, however tall).
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    if (!shown) {
      setGrown(false);
      return undefined;
    }
    const frame = requestAnimationFrame(() => setGrown(true));
    return () => cancelAnimationFrame(frame);
  }, [shown]);
  if (!shown) return null;
  return (
    <div
      className="col-span-full grid"
      style={{ gridTemplateRows: grown && !closing ? "1fr" : "0fr", transition: "grid-template-rows 260ms cubic-bezier(0.22, 1, 0.36, 1)" }}
    >
      {/* No padding on the part that's cut off: padding kept the shrunk drawer a few pixels tall. */}
      <div className="min-h-0 overflow-hidden">
        <div className="px-2 pt-3 pb-3">
          <GroupDrawer group={group} ui={groups.ui} line={groups.line(members.length)} songs={() => groups.songs(group)} round={groups.round} covers={members.map(groups.cover)} closing={closing}>
            <div className="grid gap-y-2" style={RASTER}>
              {members.map((m, i) => cell(m, group.id, i))}
              {!closing && groups.ui.canTake(group) && <DrawerSlot active={groups.ui.bandLook(group) !== ""} />}
            </div>
          </GroupDrawer>
        </div>
      </div>
    </div>
  );
}

/**
 * The tiles sorted A–Z, as the release timeline runs but downwards (the user's wish, 2026-11-23): a
 * line on the left with a dot for each letter, the letter large and upright over the first row of
 * what files under it, its lower part behind the covers. A group stands under its own name's letter.
 * Sorted by kind, count, length, date or plays, the same line runs with words over each stretch
 * ("Single", "2–4 songs", "March 2026"; the user, 2026-12-18), smaller and above the covers.
 */
function LetterTimeline<T>({
  entries,
  tile,
  groups,
  letterOf,
  unit,
  words = false,
}: {
  entries: Arranged<T>[];
  tile: (row: T) => ReactNode;
  groups: TabGroups<T>;
  letterOf: (entry: Arranged<T>) => string;
  unit: (n: number) => string;
  words?: boolean;
}) {
  const sections: { letter: string; entries: Arranged<T>[]; count: number }[] = [];
  for (const e of entries) {
    const letter = letterOf(e);
    const count = "entry" in e ? 1 : e.members.length;
    const last = sections.at(-1);
    if (last && last.letter === letter) {
      last.entries.push(e);
      last.count += count;
    } else sections.push({ letter, entries: [e], count });
  }
  return (
    <div className="relative">
      <span aria-hidden className="absolute left-[15px] top-12 bottom-6 w-[2px] rounded-full bg-gradient-to-b from-ink-hi/[0.04] via-ink-hi/[0.22] to-ink-hi/[0.04]" />
      {sections.map((s, i) => (
        // "#" can come twice: digits stand before A, names in other scripts after Z.
        <section key={`${s.letter}${sections.findIndex((o) => o.letter === s.letter) === i ? "" : i}`} data-az={s.letter} className="relative pl-12 pb-5">
          {!words && <h2 className="sr-only">{s.letter}</h2>}
          <span aria-hidden className={`absolute left-[9px] z-[2] w-3.5 h-3.5 rounded-full border-[3px] border-surface bg-accent ${words ? "top-[30px]" : "top-[52px]"}`} />
          {words ? (
            <div className="flex items-end gap-4 h-[60px] mb-3 select-none pointer-events-none">
              <h2 className="font-display font-black text-[44px] leading-none tracking-[-0.03em] whitespace-nowrap text-transparent bg-clip-text bg-gradient-to-b from-ink-hi/[0.62] to-ink-hi/[0.22] pb-[0.08em] -mb-[0.08em]">
                {s.letter}
              </h2>
              <span className="pb-[6px] text-[12px] font-semibold text-ink-dim whitespace-nowrap">{unit(s.count)}</span>
            </div>
          ) : (
          <div aria-hidden className="flex items-end gap-4 h-[104px] -mb-11 select-none pointer-events-none">
            <span
              // The gradient paints only inside the letter's own box: room around it, or a wide letter
              // (W, M) lost its right edge (the user saw it, 2026-11-27). The margins take the room back.
              className="inline-block font-display font-black leading-[0.8] text-transparent bg-clip-text bg-gradient-to-b from-ink-hi/[0.34] via-ink-hi/[0.14] to-ink-hi/[0.03] pl-[0.06em] pr-[0.22em] pt-[0.04em] pb-[0.1em] -ml-[0.06em] -mr-[0.22em]"
              // Upright since 2026-11-27 (the user's wish): slanted it read as a sticker.
              style={{ fontSize: 150 }}
            >
              {s.letter}
            </span>
            <span className="pb-[52px] text-[12px] font-semibold text-ink-dim whitespace-nowrap">{unit(s.count)}</span>
          </div>
          )}
          <div className="relative z-[1]">
            <Tiles entries={s.entries} tile={tile} groups={groups} />
          </div>
        </section>
      ))}
    </div>
  );
}

/** An artist's round photo, asked for only once its row is on screen. */
function ArtistPhoto({ artist }: { artist: LibArtist }) {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const photo = useArtistPhoto(seen ? artist.name : "", artist.thumb);
  return (
    <div ref={ref} className="w-10 h-10">
      {photo ? (
        <Artwork src={photo} rounded="rounded-full" className="w-10 h-10" iconClassName="w-4 h-4" />
      ) : (
        <span className="w-10 h-10 rounded-full bg-ink-hi/[0.06] grid place-items-center">
          <User className="w-4 h-4 text-ink-hi/55" />
        </span>
      )}
    </div>
  );
}

/** A playlist's picture at its row's start, as its tile shows it. */
function PlaylistLead({ list }: { list: PlaylistEntry }) {
  if (list.kind === "liked") return <LikedListCover className="w-10 h-10 rounded-md" heartClassName="w-4 h-4" />;
  if (list.cover) return <Artwork src={list.cover} rounded="rounded-md" className="w-10 h-10" iconClassName="w-4 h-4" />;
  return <CoverCollage tracks={list.tracks} className="w-10 h-10 rounded-md" />;
}

/* ------------------------------------------------------------ the columns */

const albumColumns = columnsOf<AlbumRow>(albumOrders, {
  title: { className: "flex-[3] min-w-0", cell: (r) => r.album.title },
  artist: { className: "flex-[2] min-w-0", cell: (r) => r.album.artist },
  released: {
    className: "w-28 shrink-0",
    from: 630,
    cell: (r) => <span title={r.album.date ?? undefined}>{dayLabel(r.album.date, r.album.year)}</span>,
  },
  type: { className: "w-24 shrink-0", from: 820, cell: (r) => RELEASE_LABEL[r.album.kind] },
  format: { className: "w-32 shrink-0", from: 1190, cell: (r) => albumFormat(r.album).text },
  songs: { className: "w-16 shrink-0", from: 710, right: true, cell: (r) => r.album.tracks.length },
  length: { className: "w-20 shrink-0", from: 920, right: true, cell: (r) => fmtTime(r.album.duration) },
  added: { className: "w-28 shrink-0", from: 1050, cell: (r) => addedLabel(r.album.addedAt) },
  // Every tab's Plays column as wide as a date: narrower, its German head ("Wiedergaben") was cut (2026-12-06).
  plays: { className: "w-28 shrink-0", from: 500, right: true, cell: (r) => r.plays || "—" },
});
const artistColumns = columnsOf<ArtistRow>(artistOrders, {
  name: { className: "flex-1 min-w-0", cell: (r) => r.artist.name },
  albums: { className: "w-20 shrink-0", from: 420, right: true, cell: (r) => r.artist.albumCount || "—" },
  songs: { className: "w-20 shrink-0", from: 520, right: true, cell: (r) => r.artist.trackCount },
  plays: { className: "w-28 shrink-0", from: 620, right: true, cell: (r) => r.plays || "—" },
  added: { className: "w-28 shrink-0", from: 750, cell: (r) => addedLabel(r.addedAt) },
});
const genreColumns = columnsOf<GenreRow>(genreOrders, {
  name: { className: "flex-1 min-w-0", cell: (r) => r.genre.name },
  artists: { className: "w-20 shrink-0", from: 620, right: true, cell: (r) => r.genre.artistCount },
  albums: { className: "w-20 shrink-0", from: 520, right: true, cell: (r) => r.genre.albumCount },
  songs: { className: "w-20 shrink-0", from: 420, right: true, cell: (r) => r.genre.tracks.length },
  plays: { className: "w-28 shrink-0", from: 720, right: true, cell: (r) => r.plays || "—" },
});
const playlistColumns = columnsOf<PlaylistRow>(playlistOrders, {
  name: {
    className: "flex-1 min-w-0",
    cell: (r) =>
      r.list.kind === "smart" ? (
        <>
          {r.list.name}
          <span className="ml-2 text-[12px] font-medium text-ink-dim">{T("Smart playlist")}</span>
        </>
      ) : (
        r.list.name
      ),
  },
  songs: { className: "w-20 shrink-0", from: 420, right: true, cell: (r) => r.list.tracks.length },
  length: { className: "w-24 shrink-0", from: 640, right: true, cell: (r) => fmtTime(r.duration) },
  created: { className: "w-28 shrink-0", from: 760, cell: (r) => addedLabel(r.list.createdAt) },
  plays: { className: "w-28 shrink-0", from: 520, right: true, cell: (r) => r.plays || "—" },
});

/* ------------------------------------------------------------ the page */

/** What a group knows a row of each tab by (lib/libraryGroups.ts). */
const albumKeyOf = (r: AlbumRow): string => albumListKey(r.album.key);
const artistKeyOf = (r: ArtistRow): string => artistGroupKey(r.artist.name);
const genreKeyOf = (r: GenreRow): string => genreGroupKey(r.genre.key);
const playlistKeyOf = (r: PlaylistRow): string => r.list.key;

/** In the order the user asked for (2026-12-11), the same on the phone. */
const TABS: { key: ExploreTab; label: string }[] = [
  { key: "albums", label: T("Albums") },
  { key: "artists", label: T("Artists") },
  { key: "playlists", label: T("Playlists") },
  { key: "genres", label: T("Genres") },
];

/** A tab's list: its rows as sorted and filtered, and how each looks as a row and as a tile. */
interface TabList<R> {
  label: string;
  rows: R[];
  columns: Column<R>[];
  groups: TabGroups<R>;
  /** the picture at a row's start */
  lead: (row: R) => ReactNode;
  tile: (row: R) => ReactNode;
  open: (row: R) => void;
  play: (row: R) => void;
}

/** "3 albums", "1 playlist": what a tab's list, a group or a letter holds. */
const unitOf = (tab: ExploreTab, n: number): string =>
  tab === "albums"
    ? plural(n, T("album"), T("albums"))
    : tab === "artists"
      ? plural(n, T("artist"), T("artists"))
      : tab === "genres"
        ? plural(n, T("genre"), T("genres"))
        : plural(n, T("playlist"), T("playlists"));

const NO_COUNTS: PlayCounts = {};

/**
 * Explore's playlists: Liked Songs, the user's own and the smart ones. A smart playlist's songs are
 * worked out only while the tab shows: how songs sound, which its rules may ask, changes all through
 * an analysis. Its songs come from the catalogue, as on its own page.
 */
function usePlaylistEntries(counts: PlayCounts, active: boolean): PlaylistEntry[] {
  const liked = useLibrary((s) => s.liked);
  const playlists = useLibrary((s) => s.playlists);
  const smart = useSmartPlaylists((s) => s.playlists);
  const catalog = useCatalog((s) => s.tracks);
  const facts = useSound((s) => (active ? s.facts : null));
  return useMemo(() => {
    const likedIds = new Set(liked.map((t) => t.id));
    return [
      { key: LIKED_LIST, id: LIKED_LIST, kind: "liked", name: T("Liked Songs"), tracks: liked, createdAt: 0 },
      ...playlists.map(
        (p): PlaylistEntry => ({ key: playlistListKey(p.id), id: p.id, kind: "playlist", name: p.name, tracks: p.tracks, createdAt: p.createdAt, cover: p.cover ?? p.artistThumb })
      ),
      ...smart.map(
        (sp): PlaylistEntry => ({
          key: smartGroupKey(sp.id),
          id: sp.id,
          kind: "smart",
          name: sp.name,
          tracks: facts ? evaluateSmartPlaylist(sp, catalog, readsPlays(sp) ? counts : NO_COUNTS, likedIds, (t) => soundOf(t, facts), (t) => skipsOf(t.id)) : [],
          createdAt: sp.createdAt,
        })
      ),
    ];
  }, [liked, playlists, smart, catalog, counts, facts]);
}

export function ExploreView() {
  const { albums, artists, tracks, loaded } = useLibraryIndex();
  const genres = useLibraryGenres();
  const playCounts = useCatalog((s) => s.playCounts);
  useFreshPlayCounts();
  const navigate = useUI((s) => s.navigate);
  const everything = usePlayer((s) => !!s.run);
  const tab = useSettings((s) => s.exploreTab);
  const setTab = useSettings((s) => s.setExploreTab);
  const layout = useSettings((s) => s.exploreLayout);
  const setLayout = useSettings((s) => s.setExploreLayout);
  const sorts = useSettings((s) => s.exploreSort);
  const setSort = useSettings((s) => s.setExploreSort);
  const [query, setQuery] = useState("");
  const [hidesColumns, setHidesColumns] = useState(false);
  const sortButton = useRef<HTMLButtonElement | null>(null);
  const ui = useExploreGroups(tab, layout === "grid");

  const albumRows = useMemo(() => albumRowsOf(albums, playCounts), [albums, playCounts]);
  const artistRows = useMemo(() => artistRowsOf(artists, tracks, playCounts), [artists, tracks, playCounts]);
  const genreRows = useMemo(() => genreRowsOf(genres, playCounts), [genres, playCounts]);
  const playlistEntries = usePlaylistEntries(playCounts, tab === "playlists");
  const playlistRows = useMemo(() => playlistRowsOf(playlistEntries, playCounts), [playlistEntries, playCounts]);

  const q = query.trim().toLowerCase();
  // An order saved before its tab was there (settings from before Playlists) is that tab's default.
  const sortOf = (t: ExploreTab): ExploreSort => sorts[t] ?? DEFAULT_EXPLORE_SORTS[t];
  const sort = sortOf(tab);
  // A group whose name is typed shows with all that's in it.
  const named = useMemo(() => new Set(q ? ui.groups.filter((g) => g.name.toLowerCase().includes(q)).flatMap((g) => g.items) : []), [ui.groups, q]);
  const shownAlbums = useMemo(
    () =>
      sortRows(
        albumRows.filter((r) => !q || r.album.title.toLowerCase().includes(q) || r.album.artist.toLowerCase().includes(q) || named.has(albumKeyOf(r))),
        albumColumns,
        sorts.albums
      ),
    [albumRows, q, sorts.albums, named]
  );
  const shownArtists = useMemo(
    () => sortRows(artistRows.filter((r) => !q || r.artist.name.toLowerCase().includes(q) || named.has(artistKeyOf(r))), artistColumns, sorts.artists),
    [artistRows, q, sorts.artists, named]
  );
  const shownGenres = useMemo(
    () => sortRows(genreRows.filter((r) => !q || r.genre.name.toLowerCase().includes(q) || named.has(genreKeyOf(r))), genreColumns, sorts.genres),
    [genreRows, q, sorts.genres, named]
  );
  const playlistSort = sorts.playlists ?? DEFAULT_EXPLORE_SORTS.playlists;
  const shownPlaylists = useMemo(
    () => sortRows(playlistRows.filter((r) => !q || r.list.name.toLowerCase().includes(q) || named.has(playlistKeyOf(r))), playlistColumns, playlistSort),
    [playlistRows, q, playlistSort, named]
  );

  // What a group of this tab holds, found by key, also what a filter hides.
  const albumByKey = useMemo(() => new Map(albumRows.map((r) => [albumKeyOf(r), r])), [albumRows]);
  const artistByKey = useMemo(() => new Map(artistRows.map((r) => [artistKeyOf(r), r])), [artistRows]);
  const genreByKey = useMemo(() => new Map(genreRows.map((r) => [genreKeyOf(r), r])), [genreRows]);
  const playlistByKey = useMemo(() => new Map(playlistRows.map((r) => [playlistKeyOf(r), r])), [playlistRows]);
  const groupSongs = (group: Group): Track[] =>
    group.items.flatMap((k) => {
      if (tab === "albums") return albumByKey.get(k)?.album.tracks ?? [];
      if (tab === "artists") {
        const artist = artistByKey.get(k)?.artist;
        return artist ? artistTracks(tracks, artist.name) : [];
      }
      if (tab === "playlists") return playlistByKey.get(k)?.list.tracks ?? [];
      return genreByKey.get(k)?.genre.tracks ?? [];
    });
  const groupLine = (n: number): string => T("Group · {count}", { count: unitOf(tab, n) });
  const groupsOf = <R,>(keyOf: (row: R) => string, cover: (row: R) => string, menu: TabGroups<R>["menu"], round = false): TabGroups<R> => ({
    ui,
    keyOf,
    cover,
    line: groupLine,
    songs: groupSongs,
    menu,
    forceOpen: !!q,
    round,
  });

  const tabColumns: { key: string; label: string; numeric?: boolean }[] = { albums: albumColumns, artists: artistColumns, genres: genreColumns, playlists: playlistColumns }[tab];
  const sortBy = (col: { key: string; numeric?: boolean }): void => setSort(tab, nextSort(sort, col));
  const openSortMenu = (): void => {
    const ui = useUI.getState();
    if (ui.contextMenu) {
      ui.closeContextMenu();
      return;
    }
    const rect = sortButton.current?.getBoundingClientRect();
    const items: MenuItem[] = [
      { label: T("Sort by"), header: true },
      ...tabColumns.map((c) => ({
        label: c.label,
        icon: sort.by === c.key ? (sort.desc ? ArrowDown : ArrowUp) : undefined,
        action: () => sortBy(c),
      })),
    ];
    ui.openContextMenu(rect?.right ?? 0, (rect?.bottom ?? 0) + 6, items, { alignRight: true });
  };

  if (!loaded) return null;
  if (!tracks.length) {
    return <EmptyState icon={DiscAlbum} title={T("Nothing to explore yet")} body={T("Add a music folder or connect a server — your albums, artists and genres show up here.")} />;
  }

  const albumGroups = groupsOf(albumKeyOf, (r) => r.album.thumb, (r, between) => albumMenuItems(r.album, between));
  const artistGroups = groupsOf(artistKeyOf, (r) => r.artist.thumb, (r, between) => songsMenuItems(artistTracks(tracks, r.artist.name), r.artist.name, between), true);
  const genreGroups = groupsOf(genreKeyOf, (r) => r.genre.tracks.find((t) => t.thumb)?.thumb ?? "", (r, between) => songsMenuItems(r.genre.tracks, r.genre.name, between));
  const playlistGroups = groupsOf(playlistKeyOf, (r) => r.list.cover ?? r.list.tracks.find((t) => t.thumb)?.thumb ?? "", (r, between) => playlistEntryItems(r.list, between));

  const counts = { albums: albums.length, artists: artists.length, genres: genres.length, playlists: playlistEntries.length };
  // The tab as the interface names it ("Alben"), for the filter's placeholder and the empty answer.
  const tabName = TABS.find((t) => t.key === tab)?.label ?? tab;
  const shown = { albums: shownAlbums.length, artists: shownArtists.length, genres: shownGenres.length, playlists: shownPlaylists.length }[tab];
  const sortLabel = tabColumns.find((c) => c.key === sort.by)?.label ?? tabColumns[0].label;
  // Albums sorted by release show as a timeline in the tiles.
  const timeline = tab === "albums" && layout === "grid" && sort.by === "released";
  /** A tab's list with its groups among it; while it runs alphabetically, with the A–Z rail that jumps through it. */
  const listed = <R,>({ label, rows, columns, groups, lead, tile, open, play }: TabList<R>): ReactNode => {
    const entries = arrangeGroups(ui.groups, rows, groups.keyOf, groupFiling(columns, sort));
    const textOf = columns.find((c) => c.key === sort.by)?.textOf;
    // A group goes by its own name here as well, open or folded.
    const nameOf = (e: Arranged<R>): string => ("entry" in e ? textOf?.(e.entry) ?? "" : e.group.name);
    const letters = textOf ? railLetters(entries, (e) => standingKey(e, groups.keyOf), nameOf, sort.desc) : null;
    const az = letters?.firsts ?? null;
    // Other orders stand in stretches on the same line: a group under its first one's in this order.
    const section = textOf ? undefined : columns.find((c) => c.key === sort.by)?.section;
    const place = new Map(rows.map((r, i) => [groups.keyOf(r), i]));
    const firstOf = (e: Arranged<R>): R =>
      "entry" in e ? e.entry : e.members.reduce((a, b) => ((place.get(groups.keyOf(b)) ?? Infinity) < (place.get(groups.keyOf(a)) ?? Infinity) ? b : a));
    return (
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          {layout === "list" ? (
            <Table label={label} az={az} entries={entries} columns={columns} sort={sort} onSort={sortBy} lead={lead} open={open} play={play} groups={groups} onHides={setHidesColumns} />
          ) : az ? (
            // Tiles sorted A–Z stand under their letters, on a timeline that runs down.
            <LetterTimeline entries={entries} tile={tile} groups={groups} letterOf={(e) => azLetter(nameOf(e))} unit={(n) => unitOf(tab, n)} />
          ) : section ? (
            <LetterTimeline words entries={entries} tile={tile} groups={groups} letterOf={(e) => section(firstOf(e))} unit={(n) => unitOf(tab, n)} />
          ) : (
            <Tiles entries={entries} groups={groups} tile={tile} />
          )}
        </div>
        {letters && rows.length >= 20 && <AzRail letters={letters} />}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <header className="pt-2 text-center">
        <h1 className="font-display text-[44px] font-extrabold tracking-[-0.04em] text-ink-hi leading-none">{T("Explore")}</h1>
        <p className="text-[14px] text-ink-dim mt-3">
          {T("{count} · {count2} · {count3} in your library", { count: plural(albums.length, T("album"), T("albums")), count2: plural(artists.length, T("artist"), T("artists")), count3: plural(genres.length, T("genre"), T("genres")) })}</p>
      </header>

      <div className="flex flex-col items-center gap-3">
        <Pills options={TABS.map((t) => ({ ...t, count: counts[t.key] }))} value={tab} onChange={setTab} />
        <div className="flex flex-wrap items-center justify-center gap-2">
          <label className="relative flex items-center">
            <Search className="absolute left-3 w-4 h-4 text-ink-hi/45 pointer-events-none" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={T("Filter {tab}", { tab: tabName })}
              aria-label={T("Filter {tab}", { tab: tabName })}
              className="h-9 w-56 pl-9 pr-8 rounded-full bg-ink-hi/[0.06] text-[13.5px] text-ink-hi placeholder:text-ink-hi/40 outline-none focus:bg-ink-hi/[0.09] transition-colors"
            />
            {query && (
              <button onClick={() => setQuery("")} title={T("Clear filter")} aria-label={T("Clear filter")} className="absolute right-2 p-1 rounded-full text-ink-hi/55 hover:text-ink-hi">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </label>
          {/* The list sorts by its column heads; the tiles have none, and a narrow list not all of them. */}
          {(layout === "grid" || hidesColumns) && (
            <button
              ref={sortButton}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                openSortMenu();
              }}
              title={T("Sorted by {toLowerCase}, {value}", { toLowerCase: inSentence(sortLabel), value: sort.desc ? T("descending") : T("ascending") })}
              aria-label={T("Sorted by {toLowerCase}", { toLowerCase: inSentence(sortLabel) })}
              className="h-9 px-3 rounded-full flex items-center gap-1.5 text-[13px] font-medium text-ink-hi/80 hover:text-ink-hi bg-ink-hi/[0.06] hover:bg-ink-hi/[0.09] transition-colors"
            >
              <ArrowUpDown className="w-4 h-4" />
              {sortLabel}
            </button>
          )}
          <div className="flex items-center rounded-full bg-ink-hi/[0.06] p-0.5">
            {(
              [
                ["list", List, T("List")],
                ["grid", LayoutGrid, T("Tiles")],
              ] as const
            ).map(([key, Icon, label]) => (
              <button
                key={key}
                onClick={() => setLayout(key)}
                aria-pressed={layout === key}
                title={label}
                aria-label={label}
                className={`w-8 h-8 grid place-items-center rounded-full transition-colors ${
                  layout === key ? "bg-ink-hi/[0.14] text-ink-hi" : "text-ink-hi/55 hover:text-ink-hi"
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            ))}
          </div>
          {/* The whole library, whatever the tab shows: shuffled and without an end (the user's wish, 2026-12-11). */}
          <button
            onClick={shuffleEverything}
            title={T("Shuffle your whole library")}
            aria-pressed={everything}
            className={`h-9 px-3.5 rounded-full flex items-center gap-2 text-[13px] font-medium whitespace-nowrap bg-ink-hi/[0.06] hover:bg-ink-hi/[0.09] transition-colors ${
              everything ? "text-accent" : "text-ink-hi/80 hover:text-ink-hi"
            }`}
          >
            <Shuffle className="w-4 h-4" />
            {T("Shuffle everything")}
          </button>
        </div>
      </div>

      {shown === 0 ? (
        <EmptyState icon={Search} title={T("No {tab} match “{trim}”", { tab: tabName, trim: query.trim() })} body={T("Try another word.")} />
      ) : timeline ? (
        <YearTimeline rows={shownAlbums} desc={sorts.albums.desc} />
      ) : tab === "albums" ? (
        listed({
          label: T("Albums"),
          rows: shownAlbums,
          columns: albumColumns,
          groups: albumGroups,
          lead: (r) => <Artwork src={r.album.thumb} rounded="rounded-md" className="w-10 h-10" iconClassName="w-4 h-4" />,
          // By format, each says its own: one stretch holds several.
          tile: (r) => <AlbumTile fluid plain album={r.album} subtitle={sort.by === "format" ? `${albumFormat(r.album).text} · ${r.album.artist}` : undefined} />,
          open: (r) => navigate({ name: "album", param: r.album.route }),
          play: (r) => playCollection(r.album.tracks),
        })
      ) : tab === "artists" ? (
        listed({
          label: T("Artists"),
          rows: shownArtists,
          columns: artistColumns,
          groups: artistGroups,
          lead: (r) => <ArtistPhoto artist={r.artist} />,
          tile: (r) => <ArtistTile fluid plain name={r.artist.name} route={r.artist.route} subtitle={plural(r.artist.trackCount, T("song"), T("songs"))} fallbackThumb={r.artist.thumb} />,
          open: (r) => navigate({ name: "artist", param: r.artist.route }),
          play: (r) => playCollection(artistTracks(tracks, r.artist.name)),
        })
      ) : tab === "playlists" ? (
        listed({
          label: T("Playlists"),
          rows: shownPlaylists,
          columns: playlistColumns,
          groups: playlistGroups,
          lead: (r) => <PlaylistLead list={r.list} />,
          tile: (r) => <PlaylistTile fluid list={r.list} />,
          open: (r) => openPlaylistEntry(r.list),
          play: (r) => playCollection(r.list.tracks),
        })
      ) : (
        listed({
          label: T("Genres"),
          rows: shownGenres,
          columns: genreColumns,
          groups: genreGroups,
          lead: (r) => <CoverCollage tracks={r.genre.tracks} className="w-10 h-10 rounded-md" />,
          tile: (r) => <GenreTile fluid genre={r.genre} />,
          open: (r) => navigate({ name: "genre", param: r.genre.route }),
          play: (r) => playCollection(r.genre.tracks, true),
        })
      )}
    </div>
  );
}
