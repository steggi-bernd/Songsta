/**
 * A playlist worked on from its own page: songs added by searching the library (a name, or a tempo or key
 * like "120–130 bpm" and "8A"), and its order changed by dragging. Both take effect at once, on all devices.
 */
import { Check, GripVertical, Plus } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { askedText, matchesQuery, plural, searchSongs, soundLine, soundQuery, T, type Track, type WirePlaylist } from "../shared";
import { useLibrary } from "../stores/library";
import { entryOf, playlistTracks, usePlaylists, type PlaylistTrack } from "../stores/playlists";
import { rowId } from "../stores/selection";
import { feel } from "../stores/settings";
import { sharedSoundOf } from "../stores/soundShare";
import { colors } from "../theme";
import { useHoldDrag } from "./HoldDrag";
import { SheetFrame } from "./Sheet";
import { Cover, SearchField } from "./ui";

const ROW_H = 60;
/** As many as a search shows, and as many as stand there before anything is typed. */
const FOUND_SHOWN = 60;
const SUGGESTED = 30;

/** The sheet's own head: what it does, for which playlist, and the way out. */
function Head({ title, line, onDone }: { title: string; line: string; onDone: () => void }) {
  return (
    <View style={styles.head}>
      <View style={styles.text}>
        <Text numberOfLines={1} style={styles.headTitle}>
          {title}
        </Text>
        <Text numberOfLines={1} style={styles.sub}>
          {line}
        </Text>
      </View>
      <Pressable accessibilityRole="button" hitSlop={8} onPress={onDone} style={styles.done}>
        <Text style={styles.doneText}>{T("Done")}</Text>
      </Pressable>
    </View>
  );
}

const lineOf = (playlist: WirePlaylist): string => `${playlist.name} · ${plural(playlist.tracks.length, T("song"), T("songs"))}`;

export function AddSongsSheet({ playlist, visible, onClose }: { playlist: WirePlaylist; visible: boolean; onClose: () => void }) {
  const { height } = useWindowDimensions();
  const [query, setQuery] = useState("");
  const tracks = useLibrary((s) => s.tracks);
  const counts = useLibrary((s) => s.data.counts);
  useEffect(() => {
    if (visible) setQuery("");
  }, [visible]);
  const asked = useMemo(() => soundQuery(query), [query]);
  // Heard last, or, in a library nobody has played yet, what joined it last.
  const suggested = useMemo(() => {
    if (!visible) return { title: "", songs: [] as Track[] };
    const heard = tracks.filter((t) => counts[t.id]?.lastAt).sort((a, b) => counts[b.id].lastAt - counts[a.id].lastAt);
    return heard.length ? { title: T("Recently played"), songs: heard.slice(0, SUGGESTED) } : { title: T("Recently added"), songs: [...tracks].sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0)).slice(0, SUGGESTED) };
    // While it's open the list stands still: a song playing on would shuffle the rows under the finger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, tracks]);
  const found = useMemo(() => {
    const words = query.trim().toLowerCase();
    if (!words) return null;
    const songs = searchSongs(tracks, query, { factsOf: sharedSoundOf, textFits: matchesQuery });
    // Songs called that come first, then those by an artist or from an album called that.
    const named = (t: Track): boolean => t.title.toLowerCase().includes(words);
    return [...songs.filter(named), ...songs.filter((t) => !named(t))];
  }, [query, tracks]);
  const shown = found ? found.slice(0, FOUND_SHOWN) : suggested.songs;
  const inIt = useMemo(() => new Map(visible ? shown.map((t) => [t.id, entryOf(playlist, t)?.id] as const) : []), [visible, shown, playlist]);

  const toggle = (track: Track): void => {
    feel("tick");
    const entry = inIt.get(track.id);
    if (entry) usePlaylists.getState().removeTrack(playlist.id, entry);
    else usePlaylists.getState().addTrack(playlist.id, track);
  };

  return (
    <SheetFrame visible={visible} onClose={onClose} keyboard>
      <Head title={T("Add songs")} line={lineOf(playlist)} onDone={onClose} />
      <SearchField autoFocus value={query} onChange={setQuery} placeholder={T("Search your library")} style={styles.field} />
      <FlatList
        data={shown}
        keyExtractor={(t) => t.id}
        keyboardShouldPersistTaps="handled"
        // One height whatever is found: the field must not jump about while typing.
        style={{ height: height * 0.62, flexShrink: 1 }}
        ListHeaderComponent={shown.length ? <Text style={styles.section}>{asked ? askedText(asked) : found ? T("Songs") : suggested.title}</Text> : undefined}
        ListEmptyComponent={query.trim() ? <Text style={styles.empty}>{T("Nothing in your library matches “{q}”.", { q: query.trim() })}</Text> : undefined}
        renderItem={({ item }) => {
          const has = !!inIt.get(item.id);
          return (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: has }}
              accessibilityLabel={`${item.title}, ${item.artist}`}
              android_ripple={{ color: "rgba(255,255,255,0.08)" }}
              onPress={() => toggle(item)}
              style={styles.row}
            >
              <Cover uri={item.thumb} size={44} radius={4} />
              <View style={styles.text}>
                <Text numberOfLines={1} style={styles.title}>
                  {item.title}
                </Text>
                <Text numberOfLines={1} style={styles.sub}>
                  {[asked ? soundLine(sharedSoundOf(item)) : "", item.artist].filter(Boolean).join(" · ")}
                </Text>
              </View>
              <View style={[styles.mark, has && styles.markOn]}>{has ? <Check size={18} color={colors.onAccent} strokeWidth={3} /> : <Plus size={18} color={colors.ink} />}</View>
            </Pressable>
          );
        }}
      />
    </SheetFrame>
  );
}

/**
 * A row of the order: while another one is dragged past it, it slides a place up or down, so the gap
 * shows where the held one lands. Let go, the new order is there in the same moment, nothing slides back.
 */
function Making({ shift, dragging, children }: { shift: number; dragging: boolean; children: ReactNode }) {
  const y = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (dragging) Animated.timing(y, { toValue: shift, duration: 130, useNativeDriver: false }).start();
    else y.setValue(0);
  }, [y, shift, dragging]);
  return <Animated.View style={dragging ? { transform: [{ translateY: y }] } : undefined}>{children}</Animated.View>;
}

export function PlaylistOrderSheet({ playlist, visible, onClose }: { playlist: WirePlaylist; visible: boolean; onClose: () => void }) {
  const { height } = useWindowDimensions();
  const rows = useMemo(() => (visible ? playlistTracks(playlist) : []), [visible, playlist]);
  const move = (held: PlaylistTrack, target: PlaylistTrack, after: boolean): void => usePlaylists.getState().moveTrack(playlist.id, rowId(held), rowId(target), after);
  const drag = useHoldDrag<PlaylistTrack>({
    rows,
    rowHeight: ROW_H,
    keyOf: rowId,
    dropOn: () => "place",
    // It takes the place of the row under the finger, and that one makes room.
    onDrop: (held, target) => move(held, target, placeOf(held) < placeOf(target)),
    onHold: () => {},
    pastEnd: true,
  });
  const held = drag.held;
  const placeOf = (t: PlaylistTrack): number => rows.findIndex((r) => rowId(r) === rowId(t));
  const from = held ? placeOf(held) : -1;
  const over = drag.over;
  const to = held && over ? rows.findIndex((r) => rowId(r) === over.key) : from;
  /** How far row `i` steps aside: the rows between where the held one came from and where it goes. */
  const shiftOf = (i: number): number => (i > from && i <= to ? -ROW_H : i < from && i >= to ? ROW_H : 0);

  return (
    <SheetFrame visible={visible} onClose={onClose}>
      <Head title={T("Change the order")} line={lineOf(playlist)} onDone={onClose} />
      <View {...drag.wrapProps} style={{ height: height * 0.68, flexShrink: 1 }}>
        <FlatList
          {...drag.listProps}
          data={rows}
          keyExtractor={rowId}
          initialNumToRender={14}
          extraData={`${from}:${to}`}
          renderItem={({ item, index }) => (
            <Making dragging={!!held} shift={shiftOf(index)}>
              <Pressable
                delayLongPress={280}
                onLongPress={(e) => drag.lift(item, e.nativeEvent.pageY)}
                onPressOut={drag.pressOut}
                accessibilityLabel={T("{title}, {n} of {total}", { title: item.title, n: index + 1, total: rows.length })}
                accessibilityActions={[
                  { name: "increment", label: T("Move down") },
                  { name: "decrement", label: T("Move up") },
                ]}
                onAccessibilityAction={(e) => {
                  const down = e.nativeEvent.actionName === "increment";
                  const target = rows[index + (down ? 1 : -1)];
                  if (target) move(item, target, down);
                }}
                style={[styles.row, held && rowId(held) === rowId(item) && styles.heldRow]}
              >
                <Text style={styles.number}>{index + 1 + Math.sign(shiftOf(index))}</Text>
                <Cover uri={item.thumb} size={44} radius={4} />
                <View style={styles.text}>
                  <Text numberOfLines={1} style={styles.title}>
                    {item.title}
                  </Text>
                  <Text numberOfLines={1} style={styles.sub}>
                    {item.artist}
                  </Text>
                </View>
                {/* The handle lifts at the first touch, the row when it's held. */}
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                  onStartShouldSetResponder={() => true}
                  onResponderGrant={(e) => {
                    drag.lift(item, e.nativeEvent.pageY);
                    // The list must not scroll away with it.
                    return true;
                  }}
                  onResponderRelease={drag.pressOut}
                  style={styles.handle}
                >
                  <GripVertical size={22} color="rgba(255,255,255,0.45)" />
                </View>
              </Pressable>
            </Making>
          )}
        />
        {!!held && (
          <Animated.View pointerEvents="none" style={[styles.float, { transform: [{ translateY: drag.floatY }, { scale: 1.03 }] }]}>
            <Cover uri={held.thumb} size={44} radius={4} />
            <View style={styles.text}>
              <Text numberOfLines={1} style={styles.title}>
                {held.title}
              </Text>
              <Text numberOfLines={1} style={styles.sub}>
                {held.artist}
              </Text>
            </View>
            <GripVertical size={22} color={colors.ink} />
          </Animated.View>
        )}
      </View>
    </SheetFrame>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 18, paddingRight: 14, paddingBottom: 12 },
  headTitle: { color: colors.ink, fontSize: 18, fontWeight: "800", letterSpacing: -0.2 },
  done: { height: 36, paddingHorizontal: 16, borderRadius: 18, backgroundColor: colors.chip, justifyContent: "center" },
  doneText: { color: colors.ink, fontSize: 14, fontWeight: "700" },
  field: { marginHorizontal: 18, marginBottom: 6 },
  section: { color: colors.dim, fontSize: 13, fontWeight: "600", marginHorizontal: 18, marginTop: 8, marginBottom: 4 },
  empty: { color: colors.dim, fontSize: 14, marginHorizontal: 18, marginTop: 14 },
  row: { height: ROW_H, flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 18, paddingRight: 14 },
  heldRow: { opacity: 0 },
  text: { flex: 1, minWidth: 0 },
  title: { color: colors.ink, fontSize: 15, fontWeight: "500" },
  sub: { color: colors.dim, fontSize: 13, marginTop: 2 },
  mark: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.chip, alignItems: "center", justifyContent: "center" },
  markOn: { backgroundColor: colors.accent },
  number: { width: 24, color: colors.dim, fontSize: 12.5, textAlign: "center", fontVariant: ["tabular-nums"] },
  handle: { width: 48, height: ROW_H, marginRight: -14, alignItems: "center", justifyContent: "center" },
  float: {
    position: "absolute",
    left: 8,
    right: 8,
    top: 0,
    height: ROW_H,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: "#34343A",
    elevation: 16,
  },
});
