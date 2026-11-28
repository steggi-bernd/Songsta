/**
 * Explore, as on the desktop: the whole library as three big lists, albums,
 * artists and genres, each in any of its orders, as rows or as tiles. Tab,
 * layout and every tab's order are remembered. Each tab has groups of its own,
 * apart from Your Library's (lib/libraryGroups.ts): a long press puts something
 * in one; a group stands folded where its first member would, opens where it
 * stands, and plays all of it, in its own order or shuffled.
 */
import { useNavigation } from "@react-navigation/native";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight, FolderMinus, FolderPlus, LayoutGrid, List, Pencil, Play, Plus, Shuffle, Ungroup } from "lucide-react-native";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Pressable, SectionList, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GroupOrderSheet } from "../components/GroupOrderSheet";
import { NameDialog } from "../components/PlaylistSheets";
import { MenuSheet, type SheetRow } from "../components/Sheet";
import { glideList } from "../components/SwipeRow";
import { Card, Chip, Cover, CoverGrid } from "../components/ui";
import {
  addedLabel,
  albumListKey,
  albumOrders,
  albumRowsOf,
  arrangeGroups,
  artistGroupKey,
  artistOrders,
  artistRowsOf,
  artistTracks,
  dayLabel,
  fmtLength,
  genreGroupKey,
  genreOrders,
  genreRowsOf,
  groupOf,
  newGroupId,
  newGroupName,
  nextSort,
  plural,
  RELEASE_LABEL,
  sortRows,
  withGroupNamed,
  withItemIn,
  withItemMoved,
  withItemOut,
  withNewGroup,
  withoutGroup,
  type AlbumRow,
  type ArtistRow,
  familyOf,
  type ExploreTab,
  type GenreFamily,
  type GenreRow,
  type Group,
  type Track,
} from "../shared";
import { useExplore } from "../stores/explore";
import { useArtistPhoto, useLibrary } from "../stores/library";
import { usePlayer } from "../stores/player";
import { toast } from "../stores/popups";
import { feel } from "../stores/settings";
import { colors, PAGE_END } from "../theme";
import { T } from "../shared";

type Item =
  | { kind: "album"; key: string; row: AlbumRow }
  | { kind: "artist"; key: string; row: ArtistRow }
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

const COLUMNS = 3;
const GAP = 12;
const SIDE = 16;

/** The letter a name files under: its first letter without accents, "#" for digits and signs (as the computer's A–Z rail). */
function letterOf(name: string): string {
  const first = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().charAt(0).toUpperCase();
  return first >= "A" && first <= "Z" ? first : "#";
}

const TABS: { key: ExploreTab; label: string }[] = [
  { key: "albums", label: T("Albums") },
  { key: "artists", label: T("Artists") },
  { key: "genres", label: T("Genres") },
];

const titleOf = (item: Item): string =>
  item.kind === "album" ? item.row.album.title : item.kind === "artist" ? item.row.artist.name : item.row.genre.name;

/** How a group knows a row (lib/libraryGroups.ts). */
const groupKeyOf = (item: Item): string =>
  item.kind === "album" ? albumListKey(item.row.album.key) : item.kind === "artist" ? artistGroupKey(item.row.artist.name) : genreGroupKey(item.row.genre.key);

/** The value the list is ordered by, where that isn't the name itself. */
function valueOf(item: Item, by: string): string | null {
  const plays = plural(item.row.plays, T("play"), T("plays"));
  if (item.kind === "album") {
    const { album } = item.row;
    if (by === "released") return dayLabel(album.date, album.year);
    if (by === "type") return RELEASE_LABEL[album.kind];
    if (by === "songs") return plural(album.tracks.length, T("song"), T("songs"));
    if (by === "length") return fmtLength(album.duration);
    if (by === "added") return addedLabel(album.addedAt);
    return by === "plays" ? plays : null;
  }
  if (item.kind === "artist") {
    const { artist, addedAt } = item.row;
    if (by === "albums") return plural(artist.albumCount, T("album"), T("albums"));
    if (by === "songs") return plural(artist.trackCount, T("song"), T("songs"));
    if (by === "added") return addedLabel(addedAt);
    return by === "plays" ? plays : null;
  }
  const { genre } = item.row;
  if (by === "artists") return plural(genre.artistCount, T("artist"), T("artists"));
  if (by === "albums") return plural(genre.albumCount, T("album"), T("albums"));
  if (by === "songs") return plural(genre.tracks.length, T("song"), T("songs"));
  return by === "plays" ? plays : null;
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
  return value ?? plural(item.row.genre.tracks.length, T("song"), T("songs"));
}

/** A tile's line: one thing fits. */
function shortOf(item: Item, by: string): string {
  const value = valueOf(item, by);
  if (value) return value;
  if (item.kind === "album") return item.row.album.artist;
  if (item.kind === "artist") return plural(item.row.artist.trackCount, T("song"), T("songs"));
  return plural(item.row.genre.tracks.length, T("song"), T("songs"));
}

/** "Group · 3 albums" */
/** "3 albums": how much stands under a letter or a year on the timeline. */
function unitLine(tab: ExploreTab, count: number): string {
  return tab === "albums" ? plural(count, T("album"), T("albums")) : tab === "artists" ? plural(count, T("artist"), T("artists")) : plural(count, T("genre"), T("genres"));
}

function groupLine(tab: ExploreTab, count: number): string {
  const what = tab === "albums" ? plural(count, T("album"), T("albums")) : tab === "artists" ? plural(count, T("artist"), T("artists")) : plural(count, T("genre"), T("genres"));
  return T("Group · {count}", { count: what });
}

const coverOf = (item: Item): string =>
  item.kind === "album" ? item.row.album.thumb : item.kind === "artist" ? item.row.artist.thumb : item.row.genre.tracks.find((t) => t.thumb)?.thumb ?? "";

function ArtistArt({ name, thumb, size }: { name: string; thumb: string; size: number }) {
  const photo = useArtistPhoto(name);
  return <Cover uri={photo} fallback={thumb} size={size} radius={size / 2} />;
}

function Art({ item, size }: { item: Item; size: number }) {
  if (item.kind === "album") return <Cover uri={item.row.album.thumb} size={size} />;
  if (item.kind === "artist") return <ArtistArt name={item.row.artist.name} thumb={item.row.artist.thumb} size={size} />;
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

export function ExploreList() {
  const nav = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const tab = useExplore((s) => s.tab);
  const layout = useExplore((s) => s.layout);
  const sorts = useExplore((s) => s.sorts);
  const groups = useExplore((s) => s.groups[s.tab]);
  const { setTab, setLayout, setSort } = useExplore.getState();
  const tracks = useLibrary((s) => s.data.tracks);
  const counts = useLibrary((s) => s.data.counts);
  const albums = useLibrary((s) => s.albums);
  const artists = useLibrary((s) => s.artists);
  const genres = useLibrary((s) => s.genres);
  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  /** the long-pressed one: something on its own or in a group, or a group */
  const [holding, setHolding] = useState<{ item: Item; inGroup?: string } | { group: Group; members: Item[] } | null>(null);
  const [grouping, setGrouping] = useState<Item | null>(null);
  const [naming, setNaming] = useState<{ item: Item } | { group: Group } | null>(null);
  const [ordering, setOrdering] = useState<string | null>(null);
  const sort = sorts[tab];

  const items = useMemo<Item[]>(() => {
    if (tab === "albums") return sortRows(albumRowsOf(albums, counts), albumOrders, sort).map((row) => ({ kind: "album", key: row.album.key, row }));
    if (tab === "artists") return sortRows(artistRowsOf(artists, tracks, counts), artistOrders, sort).map((row) => ({ kind: "artist", key: row.artist.name, row }));
    return sortRows(genreRowsOf(genres, counts), genreOrders, sort).map((row) => ({ kind: "genre", key: row.genre.key, row }));
  }, [tab, sort, albums, artists, genres, tracks, counts]);

  const byKey = useMemo(() => new Map(items.map((item) => [groupKeyOf(item), item])), [items]);
  /**
   * Tiles sorted by name stand under their letter, albums sorted by release under their year, on a
   * timeline that runs down, as on the computer (the user's wish, 2026-11-27).
   */
  const timeline: "letters" | "years" | null =
    layout !== "grid" || tab === "genres"
      ? null
      : tab === "albums"
        ? sort.by === "title" || sort.by === "artist"
          ? "letters"
          : sort.by === "released"
            ? "years"
            : null
        : sort.by === "name"
          ? "letters"
          : null;
  const tints = useMemo(() => genreTints(genres.map((g) => g.name)), [genres]);

  const lines = useMemo<Line[]>(() => {
    const out: Line[] = [];
    // The genres always stand as coloured tiles, two to a row.
    const size = tab === "genres" ? 2 : layout === "grid" ? COLUMNS : 1;
    let line: Cell[] = [];
    const cellKey = (c: Cell): string => (c.kind === "group" ? `group:${c.group.id}` : c.item.key);
    /** the mark the next line pushed opens with, while a new part is just starting */
    let opening: string | null = null;
    const flush = (): void => {
      if (line.length) out.push({ key: cellKey(line[0]), cells: line, ...(opening ? { mark: { label: opening, count: 0 } } : {}) });
      if (line.length) opening = null;
      line = [];
    };
    const place = new Map(items.map((item, i) => [groupKeyOf(item), i]));
    const at = (item: Item): number => place.get(groupKeyOf(item)) ?? Number.MAX_SAFE_INTEGER;
    const markOf = (item: Item): string => {
      if (timeline === "years") return item.kind === "album" && item.row.album.year ? String(item.row.album.year) : T("No year");
      if (item.kind === "album") return letterOf(sort.by === "artist" ? item.row.album.artist : item.row.album.title);
      return letterOf(titleOf(item));
    };
    let part: string | null = null;
    const counts = new Map<string, number>();
    for (const e of arrangeGroups(groups, items, groupKeyOf)) {
      if (timeline) {
        // A group stands where its first one in the order would: under that one's letter or year.
        const first = "entry" in e ? e.entry : e.members.reduce((a, b) => (at(b) < at(a) ? b : a), e.members[0]);
        const mark = first ? markOf(first) : "#";
        if (mark !== part) {
          flush();
          part = mark;
          opening = mark;
        }
        counts.set(mark, (counts.get(mark) ?? 0) + ("entry" in e ? 1 : e.members.length));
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
    for (const l of out) if (l.mark) l.mark.count = counts.get(l.mark.label) ?? 0;
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups, items, open, layout, tab, timeline, sort.by]);

  const openItem = useCallback(
    (item: Item) => {
      if (item.kind === "album") nav.navigate("Album", { albumKey: item.row.album.key });
      else if (item.kind === "artist") nav.navigate("Artist", { name: item.row.artist.name });
      else nav.navigate("Collection", { kind: "genre", key: item.row.genre.key });
    },
    [nav]
  );

  if (!tracks.length) return <Text style={styles.none}>{T("Nothing to explore yet.")}</Text>;

  const groupsNow = (): Group[] => useExplore.getState().groups[tab];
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
    members.flatMap((m) => (m.kind === "album" ? m.row.album.tracks : m.kind === "artist" ? artistTracks(tracks, m.row.artist.name) : m.row.genre.tracks));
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
          run: () => {
            save(withoutGroup(groupsNow(), group.id));
            toast(T("What was in “{name}” stands on its own again", { name: group.name }));
          },
        },
      ];
    }
    const mine = groupOf(groups, groupKeyOf(what.item));
    const rows: SheetRow[] = [{ label: T("Add to group"), Icon: FolderPlus, run: () => setGrouping(what.item) }];
    if (mine) rows.push({ label: T("Take out of “{name}”", { name: mine.name }), Icon: FolderMinus, run: () => save(withItemOut(groupsNow(), groupKeyOf(what.item))) });
    return rows;
  };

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

  const orders: { key: string; label: string; numeric?: boolean }[] = tab === "albums" ? albumOrders : tab === "artists" ? artistOrders : genreOrders;
  const sortLabel = orders.find((o) => o.key === sort.by)?.label ?? orders[0].label;
  const totals: Record<ExploreTab, number> = { albums: albums.length, artists: artists.length, genres: genres.length };
  const tile = (width - SIDE * 2 - GAP * (COLUMNS - 1)) / COLUMNS;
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

  const genreWidth = (width - SIDE * 2 - 10) / 2;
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
        <Pressable style={[styles.row, !!cell.inGroup && styles.inGroup]} onPress={() => openItem(item)} onLongPress={() => hold({ item, inGroup: cell.inGroup })}>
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
      <Pressable style={[styles.row, isOpen && styles.openRow]} onPress={() => toggle(group.id)} onLongPress={() => hold({ group, members })} accessibilityState={{ expanded: isOpen }}>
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

  return (
    <>
      <SectionList
        key={`${tab}:${layout}`}
        sections={[{ key: tab, data: lines }]}
        stickySectionHeadersEnabled
        keyExtractor={(line) => line.key}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={12}
        contentContainerStyle={{ paddingBottom: PAGE_END + insets.bottom }}
        ListHeaderComponent={<Text style={styles.heading}>{T("Explore your library")}</Text>}
        renderSectionHeader={() => (
          <View style={styles.controls}>
            <View style={styles.chips}>
              {TABS.map((t) => (
                <Chip key={t.key} label={`${t.label} ${totals[t.key]}`} active={tab === t.key} onPress={() => setTab(t.key)} />
              ))}
            </View>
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
        )}
        renderItem={({ item: line }) =>
          tab === "genres" ? (
            <View style={[styles.genreRow, !!line.inGroup && styles.groupFrame]}>{line.cells.map(genreTileOf)}</View>
          ) : layout === "grid" && timeline ? (
            <View style={styles.timeLine}>
              <View style={styles.timeBody}>
                {!!line.mark && (
                  <View style={styles.markHead} pointerEvents="none">
                    <Text style={[styles.markLabel, timeline === "years" && styles.yearLabel]}>{line.mark.label}</Text>
                    <Text style={styles.markCount}>{unitLine(tab, line.mark.count)}</Text>
                  </View>
                )}
                <View style={[styles.tiles, styles.timeTiles, !!line.inGroup && styles.groupFrame]}>{line.cells.map(tileOf)}</View>
              </View>
            </View>
          ) : layout === "grid" ? (
            <View style={[styles.tiles, !!line.inGroup && styles.groupFrame]}>{line.cells.map(tileOf)}</View>
          ) : (
            rowOf(line.cells[0])
          )
        }
      />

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
        visible={!!holding}
        title={holding ? ("group" in holding ? holding.group.name : titleOf(holding.item)) : undefined}
        onClose={() => setHolding(null)}
        rows={holding ? menuRows(holding) : []}
      />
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
          if (naming && "group" in naming) save(withGroupNamed(now, naming.group.id, name));
          else if (naming && "item" in naming) {
            const id = newGroupId();
            const named = name || newGroupName(now, (n) => T("Group {count}", { count: n }));
            save(withNewGroup(now, id, named, [groupKeyOf(naming.item)]));
            setOpen((prev) => new Set(prev).add(id));
            toast(T("Made the group “{name}”", { name: named }));
          }
          setNaming(null);
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  none: { color: colors.dim, fontSize: 14, margin: SIDE },
  heading: { color: colors.ink, fontSize: 17, fontWeight: "700", marginHorizontal: SIDE, marginTop: 8, marginBottom: 12 },
  controls: { backgroundColor: colors.base, paddingBottom: 8 },
  chips: { flexDirection: "row", gap: 8, paddingHorizontal: SIDE },
  tools: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", height: 40, paddingLeft: SIDE, paddingRight: 8, marginTop: 6 },
  sort: { flexDirection: "row", alignItems: "center", gap: 8, height: 40 },
  sortText: { color: colors.ink, fontSize: 13, fontWeight: "500" },
  layout: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  tiles: { flexDirection: "row", gap: GAP, paddingHorizontal: SIDE, paddingBottom: 18 },
  /** a part of the timeline: its letter or year at the very left over its tiles (no rail on the phone: the user, 2026-11-27) */
  timeLine: { flexDirection: "row" },
  timeBody: { flex: 1, minWidth: 0 },
  timeTiles: {},
  /** the letter or the year, large, upright and readable, only its very foot behind the first row's covers */
  markHead: { flexDirection: "row", alignItems: "flex-end", gap: 12, paddingHorizontal: SIDE, height: 70, marginBottom: -8 },
  markLabel: { color: "rgba(255,255,255,0.62)", fontSize: 72, fontWeight: "900", lineHeight: 78, letterSpacing: -2, includeFontPadding: false },
  yearLabel: { fontSize: 56, lineHeight: 62, letterSpacing: -2 },
  markCount: { color: colors.dim, fontSize: 13, fontWeight: "600", marginBottom: 18 },
  /** what an open group holds, as tiles: framed under it */
  groupFrame: { backgroundColor: "rgba(255,255,255,0.04)", paddingTop: 10 },
  openTile: { opacity: 1 },
  tileHead: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 8 },
  tileTitle: { flex: 1, color: colors.ink, fontSize: 14, fontWeight: "600" },
  tileFoot: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 4, marginTop: 4 },
  groupArt: { flexDirection: "row", flexWrap: "wrap", backgroundColor: colors.panel },
  groupButton: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  groupPlay: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: colors.accent },
  row: { flexDirection: "row", alignItems: "center", gap: 12, height: 68, paddingHorizontal: SIDE },
  openRow: { backgroundColor: "rgba(255,255,255,0.04)" },
  inGroup: { paddingLeft: 32, backgroundColor: "rgba(255,255,255,0.025)" },
  rowText: { flex: 1, minWidth: 0 },
  rowTitle: { color: colors.ink, fontSize: 15, fontWeight: "600" },
  rowSub: { color: colors.dim, fontSize: 13, marginTop: 3 },
  genreRow: { flexDirection: "row", gap: 10, paddingHorizontal: SIDE, paddingBottom: 10 },
  genreTile: { height: 100, borderRadius: 10, overflow: "hidden", padding: 12 },
  genreName: { maxWidth: "72%", color: "#FFFFFF", fontSize: 16, fontWeight: "900", letterSpacing: -0.2 },
  genreLine: { maxWidth: "62%", color: "rgba(255,255,255,0.78)", fontSize: 11.5, marginTop: 3 },
  genreArt: { position: "absolute", right: -14, bottom: -8, transform: [{ rotate: "24deg" }], elevation: 6, shadowColor: "#000", shadowOpacity: 0.4, shadowRadius: 8, shadowOffset: { width: 0, height: 6 } },
});
