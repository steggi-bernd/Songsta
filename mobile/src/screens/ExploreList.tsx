/**
 * Explore, as on the desktop: the whole library as four big lists, albums,
 * artists, playlists (Liked Songs among them; the smart ones are the
 * computer's) and genres, each in any of its orders, as rows or as tiles. Tab,
 * layout and every tab's order are remembered. Each tab has groups of its own,
 * apart from Your Library's (lib/libraryGroups.ts): a long press puts something
 * in one; a group stands folded, under its own name while the list runs A–Z
 * and else where its first member would, opens where it stands, and plays all
 * of it, in its own order or shuffled. While a list runs by name, the A–Z bar at
 * its edge goes through it (components/AzBar.tsx).
 */
import { useNavigation } from "@react-navigation/native";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight, FolderMinus, FolderPlus, LayoutGrid, List, ListStart, Pencil, Play, Plus, Shuffle, Ungroup } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Animated, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type FlatList, type LayoutChangeEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AzBar, AzSlides, BAR_FROM, BAR_ROOM, useAzList, type AzLines, type BarStop } from "../components/AzBar";
import { GroupOrderSheet } from "../components/GroupOrderSheet";
import { NameDialog } from "../components/PlaylistSheets";
import { MenuSheet, type SheetRow } from "../components/Sheet";
import { glideList } from "../components/SwipeRow";
import { SubjectMenu, type Subject } from "../components/TileMenu";
import { Card, Chip, Cover, CoverGrid, LikedArt } from "../components/ui";
import {
  addedLabel,
  albumFormat,
  albumListKey,
  albumOrders,
  albumRowsOf,
  arrangeGroups,
  artistGroupKey,
  artistOrders,
  artistRowsOf,
  artistTracks,
  azLetter,
  azStops,
  dayLabel,
  DEFAULT_EXPLORE_SORTS,
  fmtLength,
  genreGroupKey,
  genreOrders,
  genreRowsOf,
  groupFiling,
  groupOf,
  LIKED_LIST,
  newGroupId,
  newGroupName,
  nextSort,
  playlistListKey,
  playlistOrders,
  playlistRowsOf,
  plural,
  RELEASE_LABEL,
  sortRows,
  withGroupNamed,
  withItemIn,
  withItemMoved,
  withItemOut,
  withNewGroup,
  type AlbumRow,
  type Arranged,
  type ArtistRow,
  familyOf,
  type ExploreOrder,
  type ExploreTab,
  type Filing,
  type GenreFamily,
  type GenreRow,
  type Group,
  type PlaylistEntry,
  type PlaylistRow,
  type Track,
} from "../shared";
import { useAlbumEdits } from "../stores/albumEdits";
import { useExplore } from "../stores/explore";
import { likedSongIds, useArtistPhoto, useLibrary } from "../stores/library";
import { usePlayer } from "../stores/player";
import { playlistTracks, usePlaylists, type PlaylistTrack } from "../stores/playlists";
import { toast } from "../stores/popups";
import { feel } from "../stores/settings";
import { colors, MINI_PLAYER_HEIGHT, PAGE_END, TAB_BAR_HEIGHT } from "../theme";
import { dissolveGroup } from "../undo";
import { LIKED_KEY, T } from "../shared";

type Item =
  | { kind: "album"; key: string; row: AlbumRow }
  | { kind: "artist"; key: string; row: ArtistRow }
  | { kind: "playlist"; key: string; row: PlaylistRow }
  | { kind: "genre"; key: string; row: GenreRow };

/** A place in a line: something on its own, or a group standing folded. */
type Cell = { kind: "item"; item: Item; inGroup?: string } | { kind: "group"; group: Group; members: Item[] };

/** A line of the list: one row, or up to three tiles; `inGroup`: what an open group holds, framed. */
interface Line {
  key: string;
  cells: Cell[];
  inGroup?: string;
  /** the first line of a letter's or a year's part on the timeline: its label and how much stands under it */
  mark?: { label: string; count: number };
}

/** Covers in a row: three on a phone, more on a tablet or an unfolded one. */
const columnsIn = (width: number): number => Math.max(3, Math.floor((width - SIDE * 2 + GAP) / (170 + GAP)));
const GAP = 12;
const SIDE = 16;
/** How tall a line's parts are: a row, a line of genres, what stands under a line of tiles, over an open group's, and a letter's head. */
const ROW = 68;
const GENRE = 100;
const GENRE_FOOT = 10;
const TILES_FOOT = 18;
const FRAME_HEAD = 10;
const MARK = 62;

/** In the order the user asked for (2026-12-11), the same as on the computer. */
const TABS: { key: ExploreTab; label: string }[] = [
  { key: "albums", label: T("Albums") },
  { key: "artists", label: T("Artists") },
  { key: "playlists", label: T("Playlists") },
  { key: "genres", label: T("Genres") },
];

/** A tab without groups (as saved before a tab had any): one array, so the list isn't laid out anew. */
const NO_GROUPS: Group[] = [];

function titleOf(item: Item): string {
  switch (item.kind) {
    case "album":
      return item.row.album.title;
    case "artist":
      return item.row.artist.name;
    case "playlist":
      return item.row.list.name;
    case "genre":
      return item.row.genre.name;
  }
}

/** How a group knows a row (lib/libraryGroups.ts). */
function groupKeyOf(item: Item): string {
  switch (item.kind) {
    case "album":
      return albumListKey(item.row.album.key);
    case "artist":
      return artistGroupKey(item.row.artist.name);
    case "playlist":
      return item.row.list.key;
    case "genre":
      return genreGroupKey(item.row.genre.key);
  }
}

/** A playlist's songs this library has: one it hasn't stays in the list, greyed out, and can't play. */
const playableOf = (tracks: PlaylistTrack[]): Track[] => tracks.filter((t) => !t.missing);

/** A tab's orders put to work on the list's items: where its groups stand (lib/exploreRows.ts groupFiling). */
function filingOf<R>(orders: ExploreOrder<R>[], sort: { by: string; desc: boolean }): Filing<Item> {
  const { compare } = groupFiling(orders, sort);
  const row = (item: Item): R => item.row as R;
  return { compare: (a, b) => compare({ entry: row(a.entry), group: a.group }, { entry: row(b.entry), group: b.group }) };
}

/** The value the list is ordered by, where that isn't the name itself. */
function valueOf(item: Item, by: string): string | null {
  if (by === "plays") return plural(item.row.plays, T("play"), T("plays"));
  if (item.kind === "album") {
    const { album } = item.row;
    if (by === "released") return dayLabel(album.date, album.year);
    if (by === "type") return RELEASE_LABEL[album.kind];
    if (by === "format") return albumFormat(album).text;
    if (by === "songs") return plural(album.tracks.length, T("song"), T("songs"));
    if (by === "length") return fmtLength(album.duration);
    return by === "added" ? addedLabel(album.addedAt) : null;
  }
  if (item.kind === "artist") {
    const { artist } = item.row;
    if (by === "albums") return plural(artist.albumCount, T("album"), T("albums"));
    if (by === "songs") return plural(artist.trackCount, T("song"), T("songs"));
    return by === "added" ? addedLabel(item.row.addedAt) : null;
  }
  if (item.kind === "playlist") {
    const { list, duration } = item.row;
    if (by === "songs") return plural(list.tracks.length, T("song"), T("songs"));
    if (by === "length") return fmtLength(duration);
    return by === "created" ? addedLabel(list.createdAt) : null;
  }
  const { genre } = item.row;
  if (by === "artists") return plural(genre.artistCount, T("artist"), T("artists"));
  if (by === "albums") return plural(genre.albumCount, T("album"), T("albums"));
  return by === "songs" ? plural(genre.tracks.length, T("song"), T("songs")) : null;
}

/** A row's line under the title: there is room for who it is by as well. */
function lineOf(item: Item, by: string): string {
  const value = valueOf(item, by);
  if (item.kind === "album") {
    const { album } = item.row;
    return [album.artist, value ?? album.year].filter(Boolean).join(" · ");
  }
  if (item.kind === "artist") {
    const { artist } = item.row;
    return value ?? `${plural(artist.albumCount, T("album"), T("albums"))} · ${plural(artist.trackCount, T("song"), T("songs"))}`;
  }
  return value ?? shortOf(item, by);
}

/** A tile's line: one thing fits. */
function shortOf(item: Item, by: string): string {
  const value = valueOf(item, by);
  if (value) return value;
  if (item.kind === "album") return item.row.album.artist;
  if (item.kind === "artist") return plural(item.row.artist.trackCount, T("song"), T("songs"));
  return plural((item.kind === "playlist" ? item.row.list : item.row.genre).tracks.length, T("song"), T("songs"));
}

/** "3 albums": how much stands under a letter or a year on the timeline, or in a group. */
function unitLine(tab: ExploreTab, count: number): string {
  switch (tab) {
    case "albums":
      return plural(count, T("album"), T("albums"));
    case "artists":
      return plural(count, T("artist"), T("artists"));
    case "playlists":
      return plural(count, T("playlist"), T("playlists"));
    case "genres":
      return plural(count, T("genre"), T("genres"));
  }
}

/** "Group · 3 albums" */
const groupLine = (tab: ExploreTab, count: number): string => T("Group · {count}", { count: unitLine(tab, count) });

function coverOf(item: Item): string {
  if (item.kind === "album") return item.row.album.thumb;
  if (item.kind === "artist") return item.row.artist.thumb;
  if (item.kind === "playlist" && item.row.list.cover) return item.row.list.cover;
  if (item.kind === "playlist" && item.row.list.kind === "liked") {
    const liked = useAlbumEdits.getState().covers[LIKED_KEY];
    if (liked) return liked;
  }
  return (item.kind === "playlist" ? item.row.list : item.row.genre).tracks.find((t) => t.thumb)?.thumb ?? "";
}

function ArtistArt({ name, thumb, size }: { name: string; thumb: string; size: number }) {
  const photo = useArtistPhoto(name);
  return <Cover uri={photo} fallback={thumb} size={size} radius={size / 2} />;
}

function Art({ item, size }: { item: Item; size: number }) {
  if (item.kind === "album") return <Cover uri={item.row.album.thumb} size={size} />;
  if (item.kind === "artist") return <ArtistArt name={item.row.artist.name} thumb={item.row.artist.thumb} size={size} />;
  if (item.kind === "playlist") return item.row.list.kind === "liked" ? <LikedArt size={size} /> : <CoverGrid tracks={item.row.list.tracks} size={size} cover={item.row.list.cover} />;
  return <CoverGrid tracks={item.row.genre.tracks} size={size} />;
}

/** A genre's own colour: its family's hue, turned a little by its name, so neighbours differ. */
const FAMILY_HUE: Record<GenreFamily, number> = {
  Electronic: 188,
  Pop: 318,
  Rock: 132,
  "Hip-Hop": 50,
  "R&B & Soul": 286,
  "Folk & Country": 30,
  "Jazz & Blues": 12,
  Classical: 348,
  Soundtrack: 222,
  Metal: 0,
  World: 92,
  Other: 258,
};
/**
 * Each genre's tile colour: its family's hue, and siblings of one family (Electronic, Synthwave, Ambient)
 * spread evenly around it so they don't look alike. Alphabetical within the family, so the colours stay
 * put whichever way the list is sorted.
 */
function genreTints(names: string[]): Map<string, string> {
  const families = new Map<GenreFamily, string[]>();
  for (const name of names) {
    const family = familyOf(name);
    families.set(family, [...(families.get(family) ?? []), name]);
  }
  const out = new Map<string, string>();
  for (const [family, members] of families) {
    const sorted = [...new Set(members)].sort((a, b) => a.localeCompare(b));
    const spread = Math.min(64, (sorted.length - 1) * 22);
    sorted.forEach((name, i) => {
      const offset = sorted.length > 1 ? -spread / 2 + (spread * i) / (sorted.length - 1) : 0;
      const hue = Math.round(FAMILY_HUE[family] + offset + 360) % 360;
      out.set(name, `hsl(${hue}, 58%, ${i % 2 ? 33 : 37}%)`);
    });
  }
  return out;
}

/**
 * The genres as coloured tiles with a cover of theirs tilted into the corner (the user's pick from the
 * search mockups, 2026-11-16): two to a row, the name big, what the order counts small under it.
 */
function GenreTile({ name, line, art, tint, width, onPress, onLongPress }: { name: string; line: string; art: ReactNode; tint: string; width: number; onPress: () => void; onLongPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} onLongPress={onLongPress} style={({ pressed }) => [styles.genreTile, { width, backgroundColor: tint, opacity: pressed ? 0.85 : 1 }]}>
      <Text numberOfLines={2} style={styles.genreName}>
        {name}
      </Text>
      <Text numberOfLines={1} style={styles.genreLine}>
        {line}
      </Text>
      <View style={styles.genreArt}>{art}</View>
    </Pressable>
  );
}

/** A group folded: its first covers in a small grid, the way Discord shows a folder of servers. */
function GroupArt({ members, size, round }: { members: Item[]; size: number; round: boolean }) {
  const pad = Math.round(size / 14);
  const cover = Math.floor((size - pad * 3) / 2);
  return (
    <View style={[styles.groupArt, { width: size, height: size, padding: pad, gap: pad, borderRadius: Math.round(size / 8) }]}>
      {members.slice(0, 4).map((m) => (
        <Cover key={m.key} uri={coverOf(m)} size={cover} radius={round ? cover / 2 : 3} />
      ))}
    </View>
  );
}

/** How far the tabs' row was pushed: each tab's list comes with the row anew, which then stands where it was. */
let chipsAt: number | null = null;

/**
 * The four tabs, wider together than the phone: pushed sideways, with the one that's on in sight. The one
 * tapped lights up at once; its list, which takes a moment to make in a large library, comes a frame later.
 */
function TabChips({ tab, totals, onChoose }: { tab: ExploreTab; totals: Record<ExploreTab, number>; onChoose: (tab: ExploreTab) => void }) {
  const row = useRef<ComponentRef<typeof ScrollView>>(null);
  const [lit, setLit] = useState(tab);
  const next = useRef<number | null>(null);
  const waitNoMore = (): void => {
    if (next.current !== null) cancelAnimationFrame(next.current);
    next.current = null;
  };
  useEffect(() => setLit(tab), [tab]);
  useEffect(() => waitNoMore, []);
  const choose = (to: ExploreTab): void => {
    setLit(to);
    // Tapped on before its list was begun: only the last one is made.
    waitNoMore();
    next.current = requestAnimationFrame(() => {
      next.current = null;
      onChoose(to);
    });
  };
  return (
    <ScrollView
      ref={row}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.chips}
      scrollEventThrottle={16}
      onScroll={(e) => {
        chipsAt = e.nativeEvent.contentOffset.x;
      }}
      onContentSizeChange={(wide) => row.current?.scrollTo({ x: chipsAt ?? (tab === TABS[TABS.length - 1].key ? wide : 0), animated: false })}
    >
      {TABS.map((t) => (
        <Chip key={t.key} label={`${t.label} ${totals[t.key]}`} active={lit === t.key} onPress={() => choose(t.key)} />
      ))}
    </ScrollView>
  );
}

/** What a held one is to its menu; a genre has none of that kind. */
const subjectOf = (item: Item): Subject | null =>
  item.kind === "album"
    ? { kind: "album", key: item.row.album.key }
    : item.kind === "artist"
      ? { kind: "artist", name: item.row.artist.name }
      : item.kind === "playlist"
        ? item.row.list.kind === "liked"
          ? { kind: "liked" }
          : { kind: "playlist", id: item.row.list.id }
        : null;

export function ExploreList() {
  const nav = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const tab = useExplore((s) => s.tab);
  const layout = useExplore((s) => s.layout);
  const sorts = useExplore((s) => s.sorts);
  const groups = useExplore((s) => s.groups[tab] ?? NO_GROUPS);
  const { setTab, setLayout, setSort } = useExplore.getState();
  const tracks = useLibrary((s) => s.data.tracks);
  const counts = useLibrary((s) => s.data.counts);
  const albums = useLibrary((s) => s.albums);
  const artists = useLibrary((s) => s.artists);
  const genres = useLibrary((s) => s.genres);
  const favorites = useLibrary((s) => s.data.favorites);
  const byId = useLibrary((s) => s.byId);
  const playlists = usePlaylists((s) => s.playlists);
  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  /** the long-pressed one: something on its own or in a group, or a group */
  const [holding, setHolding] = useState<{ item: Item; inGroup?: string } | { group: Group; members: Item[] } | null>(null);
  const [grouping, setGrouping] = useState<Item | null>(null);
  const [naming, setNaming] = useState<{ item: Item } | { group: Group } | null>(null);
  const [ordering, setOrdering] = useState<string | null>(null);
  const list = useRef<FlatList<Line>>(null);
  /** a group just made or renamed: it stands under its name, which can be far from here, and the list goes there */
  const [seek, setSeek] = useState<string | null>(null);
  const sort = sorts[tab] ?? DEFAULT_EXPLORE_SORTS[tab];
  const columns = columnsIn(width);
  /** Each tab's items as they were last made, and from what: from tab to tab and back, none are made anew. */
  const made = useRef<Partial<Record<ExploreTab, { from: readonly unknown[]; items: Item[] }>>>({});
  const items = useMemo<Item[]>(() => {
    const from = [sort, counts, ...{ albums: [albums], artists: [artists, tracks], playlists: [playlists, favorites, byId], genres: [genres] }[tab]];
    const last = made.current[tab];
    if (last && from.every((x, i) => x === last.from[i])) return last.items;
    const now = makeItems();
    made.current[tab] = { from, items: now };
    return now;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, sort, albums, artists, genres, playlists, favorites, byId, tracks, counts]);
  function makeItems(): Item[] {
    if (tab === "albums") return sortRows(albumRowsOf(albums, counts), albumOrders, sort).map((row) => ({ kind: "album", key: row.album.key, row }));
    if (tab === "artists") return sortRows(artistRowsOf(artists, tracks, counts), artistOrders, sort).map((row) => ({ kind: "artist", key: row.artist.name, row }));
    if (tab === "playlists") {
      // Known by the same keys as on the computer, so a group made there holds the same lists here.
      const liked = likedSongIds(favorites, byId).map((id) => byId.get(id)).filter((t): t is Track => !!t);
      const lists: PlaylistEntry[] = [
        { key: LIKED_LIST, id: LIKED_LIST, kind: "liked", name: T("Liked Songs"), tracks: liked, createdAt: 0 },
        ...playlists.map((p): PlaylistEntry => ({ key: playlistListKey(p.id), id: p.id, kind: "playlist", name: p.name, tracks: playlistTracks(p), createdAt: p.createdAt, cover: p.cover })),
      ];
      return sortRows(playlistRowsOf(lists, counts), playlistOrders, sort).map((row) => ({ kind: "playlist", key: row.list.key, row }));
    }
    return sortRows(genreRowsOf(genres, counts), genreOrders, sort).map((row) => ({ kind: "genre", key: row.genre.key, row }));
  }

  const byKey = useMemo(() => new Map(items.map((item) => [groupKeyOf(item), item])), [items]);
  /**
   * Tiles sorted by name stand under their letter, albums sorted by release under their year, on a
   * timeline that runs down, as on the computer (the user's wish, 2026-11-27). In the other orders
   * they stand in stretches on the same line: their kind, count, length, month or plays (2026-12-18).
   */
  const section = useMemo(() => {
    const orders = (tab === "albums" ? albumOrders : tab === "artists" ? artistOrders : tab === "playlists" ? playlistOrders : genreOrders) as ExploreOrder<unknown>[];
    return orders.find((o) => o.key === sort.by)?.section;
  }, [tab, sort.by]);
  const timeline: "letters" | "years" | "words" | null =
    layout !== "grid" || tab === "genres"
      ? null
      : tab === "albums"
        ? sort.by === "title" || sort.by === "artist"
          ? "letters"
          : sort.by === "released"
            ? "years"
            : section
              ? "words"
              : null
        : sort.by === "name"
          ? "letters"
          : section
            ? "words"
            : null;
  const tints = useMemo(() => genreTints(genres.map((g) => g.name)), [genres]);

  /** What something is filed under while the list runs by name: a group goes by its own. */
  const byArtist = tab === "albums" && sort.by === "artist";
  const filedAs = (item: Item): string => (byArtist && item.kind === "album" ? item.row.album.artist : titleOf(item));

  const lines = useMemo<Line[]>(() => {
    const out: Line[] = [];
    // The genres always stand as coloured tiles, two to a row.
    const size = tab === "genres" ? 2 : layout === "grid" ? columns : 1;
    let line: Cell[] = [];
    const cellKey = (c: Cell): string => (c.kind === "group" ? `group:${c.group.id}` : c.item.key);
    /** the mark the next line pushed opens with, while a new part is just starting */
    let opening: Line["mark"];
    const flush = (): void => {
      if (line.length) out.push({ key: cellKey(line[0]), cells: line, ...(opening ? { mark: opening } : {}) });
      if (line.length) opening = undefined;
      line = [];
    };
    const place = new Map(items.map((item, i) => [groupKeyOf(item), i]));
    const at = (item: Item): number => place.get(groupKeyOf(item)) ?? Number.MAX_SAFE_INTEGER;
    /** What something stands under on the timeline: a group under its own name's letter, or its first one's year. */
    const markOf = (e: Arranged<Item>): string => {
      if (timeline === "letters") return azLetter("entry" in e ? filedAs(e.entry) : e.group.name);
      const first = "entry" in e ? e.entry : e.members.reduce((a, b) => (at(b) < at(a) ? b : a), e.members[0]);
      if (timeline === "words") return first && section ? section(first.row) : "";
      return first?.kind === "album" && first.row.album.year ? String(first.row.album.year) : T("No year");
    };
    const filing =
      tab === "albums" ? filingOf(albumOrders, sort) : tab === "artists" ? filingOf(artistOrders, sort) : tab === "playlists" ? filingOf(playlistOrders, sort) : filingOf(genreOrders, sort);
    /** the part the list is in: each counts its own, also the two that "#" can stand for (digits first, other scripts last) */
    let part: Line["mark"];
    for (const e of arrangeGroups(groups, items, groupKeyOf, filing)) {
      if (timeline) {
        const mark = markOf(e);
        if (mark !== part?.label) {
          flush();
          part = { label: mark, count: 0 };
          opening = part;
        }
        part.count += "entry" in e ? 1 : e.members.length;
      }
      if ("entry" in e) line.push({ kind: "item", item: e.entry });
      else {
        line.push({ kind: "group", group: e.group, members: e.members });
        if (open.has(e.group.id)) {
          // What an open group holds comes right under it, framed, in its own order.
          flush();
          for (let i = 0; i < e.members.length; i += size) {
            out.push({ key: `${e.group.id}:${e.members[i].key}`, inGroup: e.group.id, cells: e.members.slice(i, i + size).map((m) => ({ kind: "item", item: m, inGroup: e.group.id })) });
          }
          continue;
        }
      }
      if (line.length === size) flush();
    }
    flush();
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups, items, open, layout, columns, tab, timeline, sort, section]);

  /** The A–Z bar's letters, each with the line it begins in; null while the list is short or doesn't run by name. */
  const letters = useMemo<{ letter: string; line: number | null }[] | null>(() => {
    if (items.length < BAR_FROM || !(sort.by === "name" || sort.by === "title" || byArtist)) return null;
    const names: string[] = [];
    const at: number[] = [];
    lines.forEach((line, i) => {
      if (line.inGroup) return;
      for (const c of line.cells) {
        names.push(c.kind === "group" ? c.group.name : filedAs(c.item));
        at.push(i);
      }
    });
    const found = azStops(names, sort.desc);
    if (found.filter((s) => s.at !== null).length < 4) return null;
    return found.map((s) => ({ letter: s.letter, line: s.at === null ? null : at[s.at] }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length, lines, sort, byArtist]);

  /** What the list leaves free at its right: with the bar there, room for it and the same margin again as at the left. */
  const right = letters ? SIDE + BAR_ROOM : SIDE;
  const tile = (width - SIDE - right - GAP * (columns - 1)) / columns;
  /**
   * How tall what depends on the font turned out, by what it is and the screen it was on: with that the list
   * knows where every line is without drawing it, and the A–Z bar can go anywhere at once. Guessed until seen.
   */
  const [heights, setHeights] = useState<Record<string, number>>({});
  const screen = `${Math.round(width)}:${fontScale}`;
  /** The tiles are as wide as the bar leaves them, and their height goes with that. */
  const known = (part: "heading" | "controls" | "tiles" | "groups"): string => (part === "tiles" || part === "groups" ? `${part}:${screen}:${right}` : `${part}:${screen}`);
  const tall = (part: "heading" | "controls" | "tiles" | "groups"): number =>
    heights[known(part)] ?? { heading: 20 + 23 * fontScale, controls: 54 + 32 * fontScale, tiles: tile + 10 + 35 * fontScale, groups: tile + 48 + 18 * fontScale }[part];
  const seen = (part: "heading" | "controls" | "tiles" | "groups", height: number): void => {
    // One that turned out taller holds for all: the others are made as tall (tilesHeight below).
    const key = known(part);
    setHeights((h) => (h[key] !== undefined && (part === "tiles" || part === "groups" ? height <= h[key] + 0.3 : Math.abs(height - h[key]) <= 0.3) ? h : { ...h, [key]: height }));
  };
  const heading = tall("heading");
  const controls = tall("controls");
  const tiles = tall("tiles");
  const groupTiles = Math.max(tiles, tall("groups"));
  /** What a new list is made with before it shows: the lines a screen holds, and one more. */
  const atFirst = Math.ceil((height * 0.8) / (tab === "genres" ? GENRE + GENRE_FOOT : layout === "list" ? ROW : tiles + TILES_FOOT)) + 1;
  /** The list on the screen: another tab's, or the same one in the other layout, is a new one and starts at its top. */
  const shown = `${tab}:${layout}`;
  const az = useAzList(shown, (y) => list.current?.scrollToOffset({ offset: y, animated: false }));
  /**
   * The heading goes up with the list, the tabs stay under the search. They stand over the list rather than
   * in it: a sticky head of its own came a frame late, and flickered when the A–Z bar sent the list far.
   * Each list moves it by a value of its own, so what's still on its way from the last one can't.
   */
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const scrolled = useMemo(() => new Animated.Value(0), [shown]);
  const [onScroll, headUp] = useMemo(
    () => [
      Animated.event([{ nativeEvent: { contentOffset: { y: scrolled } } }], { useNativeDriver: true, listener: az.listProps.onScroll }),
      { transform: [{ translateY: scrolled.interpolate({ inputRange: [0, heading], outputRange: [0, -heading], extrapolate: "clamp" }) }] },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scrolled, heading]
  );

  /** Where each line begins and how tall it is, under the room the heading and the tabs have. */
  const laid = useMemo(() => {
    const length: number[] = [];
    const offset: number[] = [];
    let y = heading + controls;
    for (const line of lines) {
      const frame = line.inGroup ? FRAME_HEAD : 0;
      const h =
        tab === "genres"
          ? GENRE + GENRE_FOOT + frame
          : layout === "list"
            ? ROW
            : (line.mark ? MARK : 0) + frame + (line.cells.some((c) => c.kind === "group") ? groupTiles : tiles) + TILES_FOOT;
      offset.push(y);
      length.push(h);
      y += h;
    }
    return { offset, length, end: y };
  }, [lines, tab, layout, heading, controls, tiles, groupTiles]);
  const itemLayout = useCallback((_: unknown, index: number) => ({ index, length: laid.length[index] ?? 0, offset: laid.offset[index] ?? 0 }), [laid]);

  /** The bar's letters, each with where the list stands with it right under the tabs. */
  const stops = useMemo<BarStop[] | null>(
    () => letters && letters.map((l) => ({ letter: l.letter, at: l.line === null ? null : laid.offset[l.line] - controls })),
    [letters, laid, controls]
  );

  const goTo = (line: number): void => list.current?.scrollToIndex({ index: line, viewPosition: 0.25, animated: true });
  useEffect(() => {
    if (!seek) return undefined;
    const at = lines.findIndex((l) => l.cells.some((c) => c.kind === "group" && c.group.id === seek));
    // Once the list is laid out with it.
    const soon = setTimeout(() => {
      setSeek(null);
      if (at >= 0) goTo(at);
    }, 80);
    return () => clearTimeout(soon);
  }, [seek, lines]);

  const openItem = useCallback(
    (item: Item) => {
      if (item.kind === "album") nav.navigate("Album", { albumKey: item.row.album.key });
      else if (item.kind === "artist") nav.navigate("Artist", { name: item.row.artist.name });
      else if (item.kind === "playlist") nav.navigate("Collection", item.row.list.kind === "liked" ? { kind: "liked" } : { kind: "playlist", id: item.row.list.id });
      else nav.navigate("Collection", { kind: "genre", key: item.row.genre.key });
    },
    [nav]
  );

  if (!tracks.length) return <Text style={styles.none}>{T("Nothing to explore yet.")}</Text>;

  const groupsNow = (): Group[] => useExplore.getState().groups[tab] ?? NO_GROUPS;
  const save = (next: Group[]): void => {
    glideList();
    useExplore.getState().setGroups(tab, next);
  };
  const toggle = (id: string): void => {
    feel("tick");
    glideList();
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  /** A group's members, whatever the library has of them right now, in its order. */
  const wholeGroup = (group: Group): Item[] => group.items.map((k) => byKey.get(k)).filter((m): m is Item => !!m);
  const songsOf = (members: Item[]): Track[] =>
    members.flatMap((m) =>
      m.kind === "album" ? m.row.album.tracks : m.kind === "artist" ? artistTracks(tracks, m.row.artist.name) : m.kind === "playlist" ? playableOf(m.row.list.tracks) : m.row.genre.tracks
    );
  const play = (group: Group, shuffled: boolean): void => {
    const songs = songsOf(wholeGroup(group));
    if (!songs.length) return;
    feel("press");
    usePlayer.getState().playAll(songs, group.name, shuffled);
  };
  const hold = (what: NonNullable<typeof holding>): void => {
    feel("press");
    setHolding(what);
  };

  const menuRows = (what: NonNullable<typeof holding>): SheetRow[] => {
    if ("group" in what) {
      const { group } = what;
      return [
        { label: T("Play in order"), Icon: Play, run: () => play(group, false) },
        { label: T("Shuffle"), Icon: Shuffle, run: () => play(group, true) },
        ...(wholeGroup(group).length > 1 ? [{ label: T("Change the order"), Icon: ArrowUpDown, run: () => setOrdering(group.id) }] : []),
        { label: T("Rename group"), Icon: Pencil, run: () => setNaming({ group }) },
        {
          label: T("Dissolve group"),
          Icon: Ungroup,
          run: () => dissolveGroup(group, groupsNow, save),
        },
      ];
    }
    const mine = groupOf(groups, groupKeyOf(what.item));
    const rows: SheetRow[] = [{ label: T("Add to group"), Icon: FolderPlus, run: () => setGrouping(what.item) }];
    // A genre has only these; the others the menu they have everywhere, with these in it (components/TileMenu.tsx).
    const songs = what.item.kind === "genre" ? songsOf([what.item]) : [];
    if (songs.length) rows.unshift({ label: T("Add to queue"), Icon: ListStart, run: () => usePlayer.getState().addAllToQueue(songs, titleOf(what.item)) });
    if (mine) rows.push({ label: T("Take out of “{name}”", { name: mine.name }), Icon: FolderMinus, run: () => save(withItemOut(groupsNow(), groupKeyOf(what.item))) });
    return rows;
  };

  const heldSubject = holding && "item" in holding ? subjectOf(holding.item) : null;

  const groupingRows = (item: Item): SheetRow[] => {
    const mine = groupOf(groups, groupKeyOf(item));
    return [
      { label: T("New group…"), Icon: Plus, run: () => setNaming({ item }) },
      ...groups
        .filter((g) => g.id !== mine?.id)
        .map((g) => ({
          label: g.name,
          Icon: FolderPlus,
          run: () => {
            save(withItemIn(groupsNow(), g.id, groupKeyOf(item)));
            toast(T("Put in “{name}”", { name: g.name }));
          },
        })),
    ];
  };

  const orders: { key: string; label: string; numeric?: boolean }[] = { albums: albumOrders, artists: artistOrders, playlists: playlistOrders, genres: genreOrders }[tab];
  const sortLabel = orders.find((o) => o.key === sort.by)?.label ?? orders[0].label;
  // Liked Songs is one of the playlists, as on the computer.
  const totals: Record<ExploreTab, number> = { albums: albums.length, artists: artists.length, playlists: playlists.length + 1, genres: genres.length };
  const round = tab === "artists";
  const orderingGroup = ordering ? groups.find((g) => g.id === ordering) : undefined;

  const groupButtons = (group: Group) => (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={T("Shuffle")} hitSlop={4} onPress={() => play(group, true)} style={styles.groupButton}>
        <Shuffle size={18} color={colors.ink} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={T("Play in order")} hitSlop={4} onPress={() => play(group, false)} style={styles.groupPlay}>
        <Play size={16} color={colors.onAccent} fill={colors.onAccent} />
      </Pressable>
    </>
  );

  const tileOf = (cell: Cell) => {
    if (cell.kind === "item") {
      const { item } = cell;
      return (
        <Card
          key={item.key}
          width={tile}
          art={<Art item={item} size={tile} />}
          title={titleOf(item)}
          subtitle={shortOf(item, sort.by)}
          onPress={() => openItem(item)}
          onLongPress={() => hold({ item, inGroup: cell.inGroup })}
        />
      );
    }
    const { group, members } = cell;
    const isOpen = open.has(group.id);
    return (
      <Pressable
        key={`group:${group.id}`}
        style={[{ width: tile }, isOpen && styles.openTile]}
        onPress={() => toggle(group.id)}
        onLongPress={() => hold({ group, members })}
        accessibilityState={{ expanded: isOpen }}
      >
        <GroupArt members={members} size={tile} round={round} />
        <View style={styles.tileHead}>
          <Text numberOfLines={1} style={styles.tileTitle}>
            {group.name}
          </Text>
          {isOpen ? <ChevronDown size={16} color={colors.dim} /> : <ChevronRight size={16} color={colors.dim} />}
        </View>
        <View style={styles.tileFoot}>{groupButtons(group)}</View>
      </Pressable>
    );
  };

  const genreWidth = (width - SIDE - right - 10) / 2;
  const genreTileOf = (cell: Cell) => {
    if (cell.kind === "item") {
      const { item } = cell;
      const name = titleOf(item);
      return (
        <GenreTile
          key={item.key}
          name={name}
          line={shortOf(item, sort.by)}
          tint={tints.get(name) ?? colors.panel}
          width={genreWidth}
          art={<Cover uri={coverOf(item)} size={74} radius={6} />}
          onPress={() => openItem(item)}
          onLongPress={() => hold({ item, inGroup: cell.inGroup })}
        />
      );
    }
    const { group, members } = cell;
    return (
      <GenreTile
        key={`group:${group.id}`}
        name={group.name}
        line={groupLine(tab, members.length)}
        tint={colors.panel}
        width={genreWidth}
        art={<GroupArt members={members} size={74} round={false} />}
        onPress={() => toggle(group.id)}
        onLongPress={() => hold({ group, members })}
      />
    );
  };

  const rowOf = (cell: Cell) => {
    if (cell.kind === "item") {
      const { item } = cell;
      return (
        <Pressable style={[styles.row, { paddingRight: right }, !!cell.inGroup && styles.inGroup]} onPress={() => openItem(item)} onLongPress={() => hold({ item, inGroup: cell.inGroup })}>
          <Art item={item} size={56} />
          <View style={styles.rowText}>
            <Text numberOfLines={1} style={styles.rowTitle}>
              {titleOf(item)}
            </Text>
            <Text numberOfLines={1} style={styles.rowSub}>
              {lineOf(item, sort.by)}
            </Text>
          </View>
        </Pressable>
      );
    }
    const { group, members } = cell;
    const isOpen = open.has(group.id);
    return (
      <Pressable style={[styles.row, { paddingRight: right }, isOpen && styles.openRow]} onPress={() => toggle(group.id)} onLongPress={() => hold({ group, members })} accessibilityState={{ expanded: isOpen }}>
        <GroupArt members={members} size={56} round={round} />
        <View style={styles.rowText}>
          <Text numberOfLines={1} style={styles.rowTitle}>
            {group.name}
          </Text>
          <Text numberOfLines={1} style={styles.rowSub}>
            {groupLine(tab, members.length)}
          </Text>
        </View>
        {groupButtons(group)}
        {isOpen ? <ChevronDown size={20} color={colors.dim} /> : <ChevronRight size={20} color={colors.dim} />}
      </Pressable>
    );
  };

  /** A line's tiles, all lines as tall as each other; what they turned out is what the list goes by. */
  const tilesOf = (line: Line) => {
    const part = line.cells.some((c) => c.kind === "group") ? "groups" : "tiles";
    const rest = TILES_FOOT + (line.inGroup ? FRAME_HEAD : 0);
    return (
      <View
        style={[styles.tiles, !!line.inGroup && styles.groupFrame, { minHeight: rest + (part === "groups" ? groupTiles : tiles) }]}
        onLayout={(e: LayoutChangeEvent) => seen(part, e.nativeEvent.layout.height - rest)}
      >
        {line.cells.map(tileOf)}
      </View>
    );
  };

  const drawLine = (line: Line) =>
    tab === "genres" ? (
      <View style={[styles.genreRow, !!line.inGroup && styles.groupFrame]}>{line.cells.map(genreTileOf)}</View>
    ) : layout === "grid" && timeline ? (
      <View style={styles.timeLine}>
        <View style={styles.timeBody}>
          {!!line.mark && (
            <View style={styles.markHead} pointerEvents="none">
              <Text
                style={[styles.markLabel, timeline === "years" && styles.yearLabel, timeline === "words" && styles.wordLabel]}
                numberOfLines={1}
                adjustsFontSizeToFit={timeline === "words"}
              >
                {line.mark.label}
              </Text>
              <Text style={styles.markCount}>{unitLine(tab, line.mark.count)}</Text>
            </View>
          )}
          {tilesOf(line)}
        </View>
      </View>
    ) : layout === "grid" ? (
      tilesOf(line)
    ) : (
      rowOf(line.cells[0])
    );
  const slides: AzLines = { count: lines.length, top: (i) => laid.offset[i] ?? laid.end, draw: (i) => drawLine(lines[i]) };

  return (
    <>
      <View style={styles.page}>
        <Animated.FlatList<Line>
          ref={list}
          key={shown}
          {...az.listProps}
          onScroll={onScroll}
          getItemLayout={itemLayout}
          // The bar is there to go by.
          showsVerticalScrollIndicator={!stops}
          data={lines}
          keyExtractor={(line) => line.key}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          initialNumToRender={atFirst}
          removeClippedSubviews={false}
          contentContainerStyle={{ paddingBottom: PAGE_END + insets.bottom }}
          ListHeaderComponent={<View style={{ height: heading + controls }} />}
          renderItem={({ item: line }) => drawLine(line)}
        />
        <AzSlides key={shown} {...az.slides} lines={slides} />
        <Animated.View pointerEvents="box-none" style={[styles.head, headUp]}>
          <View pointerEvents="none" onLayout={(e) => seen("heading", e.nativeEvent.layout.height)}>
            <Text style={styles.heading}>{T("Explore your library")}</Text>
          </View>
          <View style={styles.controls} onLayout={(e) => seen("controls", e.nativeEvent.layout.height)}>
            <TabChips tab={tab} totals={totals} onChoose={setTab} />
            <View style={styles.tools}>
              <Pressable onPress={() => setMenu(true)} accessibilityLabel={T("Sorted by {sortLabel}", { sortLabel })} style={styles.sort}>
                <ArrowUpDown size={16} color={colors.ink} />
                <Text style={styles.sortText}>{sortLabel}</Text>
              </Pressable>
              {tab !== "genres" && (
                <Pressable
                  onPress={() => setLayout(layout === "grid" ? "list" : "grid")}
                  accessibilityLabel={layout === "grid" ? T("Show as list") : T("Show as tiles")}
                  style={styles.layout}
                >
                  {layout === "grid" ? <List size={20} color={colors.ink} /> : <LayoutGrid size={20} color={colors.ink} />}
                </Pressable>
              )}
            </View>
          </View>
        </Animated.View>
        {stops && (
          <AzBar
            key={shown}
            ref={az.bar}
            stops={stops}
            top={heading + controls}
            bottom={TAB_BAR_HEIGHT + MINI_PLAYER_HEIGHT + insets.bottom + 14}
            place={az.place}
            onAim={az.aim}
            onLetGo={az.letGo}
          />
        )}
  </View>

      <MenuSheet
        visible={menu}
        title={T("Sort by")}
        onClose={() => setMenu(false)}
        rows={orders.map((o) => {
          const active = sort.by === o.key;
          return {
            label: o.label,
            active,
            trailing: active ? sort.desc ? <ArrowDown size={18} color={colors.accent} /> : <ArrowUp size={18} color={colors.accent} /> : undefined,
            run: () => setSort(tab, nextSort(sort, o)),
          };
        })}
      />
      <MenuSheet
        visible={!!holding && !heldSubject}
        title={holding ? ("group" in holding ? holding.group.name : titleOf(holding.item)) : undefined}
        onClose={() => setHolding(null)}
        rows={holding ? menuRows(holding) : []}
      />
      <SubjectMenu subject={heldSubject} between={holding ? menuRows(holding) : []} onClose={() => setHolding(null)} />
      <MenuSheet visible={!!grouping} title={T("Add to group")} subtitle={grouping ? titleOf(grouping) : undefined} onClose={() => setGrouping(null)} rows={grouping ? groupingRows(grouping) : []} />
      <GroupOrderSheet
        visible={!!orderingGroup}
        title={orderingGroup?.name}
        items={(orderingGroup ? wholeGroup(orderingGroup) : []).map((m) => ({ key: groupKeyOf(m), label: titleOf(m), line: lineOf(m, sort.by), art: <Art item={m} size={40} /> }))}
        onMove={(key, by) => save(withItemMoved(groupsNow(), key, by, (k) => byKey.has(k)))}
        onClose={() => setOrdering(null)}
      />
      <NameDialog
        visible={!!naming}
        title={naming && "group" in naming ? T("Rename group") : T("New group")}
        placeholder={T("Group name")}
        initial={naming && "group" in naming ? naming.group.name : newGroupName(groups, (n) => T("Group {count}", { count: n }))}
        action={naming && "group" in naming ? T("Save") : T("Create")}
        onCancel={() => setNaming(null)}
        onDone={(name) => {
          const now = groupsNow();
          if (naming && "group" in naming) {
            save(withGroupNamed(now, naming.group.id, name));
            setSeek(naming.group.id);
          } else if (naming && "item" in naming) {
            const id = newGroupId();
            const named = name || newGroupName(now, (n) => T("Group {count}", { count: n }));
            save(withNewGroup(now, id, named, [groupKeyOf(naming.item)]));
            setOpen((prev) => new Set(prev).add(id));
            setSeek(id);
            toast(T("Made the group “{name}”", { name: named }));
          }
          setNaming(null);
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  /** the heading goes out at its top */
  page: { flex: 1, overflow: "hidden" },
  /** nothing of the list ever shows through it */
  head: { position: "absolute", top: 0, left: 0, right: 0, backgroundColor: colors.base },
  none: { color: colors.dim, fontSize: 14, margin: SIDE },
  heading: { color: colors.ink, fontSize: 17, fontWeight: "700", marginHorizontal: SIDE, marginTop: 8, marginBottom: 12 },
  controls: { paddingBottom: 8 },
  chips: { flexDirection: "row", gap: 8, paddingHorizontal: SIDE },
  tools: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", height: 40, paddingLeft: SIDE, paddingRight: 8, marginTop: 6 },
  sort: { flexDirection: "row", alignItems: "center", gap: 8, height: 40 },
  sortText: { color: colors.ink, fontSize: 13, fontWeight: "500" },
  layout: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  tiles: { flexDirection: "row", gap: GAP, paddingHorizontal: SIDE, paddingBottom: TILES_FOOT },
  /** a part of the timeline: its letter or year at the very left over its tiles (no rail on the phone: the user, 2026-11-27) */
  timeLine: { flexDirection: "row" },
  timeBody: { flex: 1, minWidth: 0 },
  /** the letter or the year, large, upright and readable, only its very foot behind the first row's covers */
  markHead: { flexDirection: "row", alignItems: "flex-end", gap: 12, paddingHorizontal: SIDE, height: MARK + 8, marginBottom: -8 },
  markLabel: { color: "rgba(255,255,255,0.62)", fontSize: 72, fontWeight: "900", lineHeight: 78, letterSpacing: -2, includeFontPadding: false },
  yearLabel: { fontSize: 56, lineHeight: 62, letterSpacing: -2 },
  wordLabel: { flexShrink: 1, fontSize: 32, lineHeight: 38, letterSpacing: -1, marginBottom: 12 },
  markCount: { color: colors.dim, fontSize: 13, fontWeight: "600", marginBottom: 18 },
  /** what an open group holds, as tiles: framed under it */
  groupFrame: { backgroundColor: "rgba(255,255,255,0.04)", paddingTop: FRAME_HEAD },
  openTile: { opacity: 1 },
  tileHead: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 8 },
  tileTitle: { flex: 1, color: colors.ink, fontSize: 14, lineHeight: 18, fontWeight: "600" },
  tileFoot: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 4, marginTop: 4 },
  groupArt: { flexDirection: "row", flexWrap: "wrap", backgroundColor: colors.panel },
  groupButton: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  groupPlay: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: colors.accent },
  row: { flexDirection: "row", alignItems: "center", gap: 12, height: ROW, paddingHorizontal: SIDE },
  openRow: { backgroundColor: "rgba(255,255,255,0.04)" },
  inGroup: { paddingLeft: 32, backgroundColor: "rgba(255,255,255,0.025)" },
  rowText: { flex: 1, minWidth: 0 },
  rowTitle: { color: colors.ink, fontSize: 15, fontWeight: "600" },
  rowSub: { color: colors.dim, fontSize: 13, marginTop: 3 },
  genreRow: { flexDirection: "row", gap: 10, paddingHorizontal: SIDE, paddingBottom: GENRE_FOOT },
  genreTile: { height: GENRE, borderRadius: 10, overflow: "hidden", padding: 12 },
  genreName: { maxWidth: "72%", color: "#FFFFFF", fontSize: 16, fontWeight: "900", letterSpacing: -0.2 },
  genreLine: { maxWidth: "62%", color: "rgba(255,255,255,0.78)", fontSize: 11.5, marginTop: 3 },
  genreArt: { position: "absolute", right: -14, bottom: -8, transform: [{ rotate: "24deg" }], elevation: 6, shadowColor: "#000", shadowOpacity: 0.4, shadowRadius: 8, shadowOffset: { width: 0, height: 6 } },
});
