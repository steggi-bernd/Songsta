/**
 * Another person's world on the phone (mockup D, phone 4: C's colour and the switch at the top, A's way
 * back): "At Lea's.", their playlists on a shelf, what's popular with them right now, their liked songs.
 * One of their lists opens here too, to play and to copy; songs this phone can't play are shown dimmed.
 * A heart likes the song for this person, and what plays counts here.
 *
 * Profile protection (mockup A, the user's pick of 2026-11-30, without a time limit): with their password,
 * or when they let everybody at home, one of their playlists can be changed here: songs taken out, added
 * from this phone's library, moved by holding and dragging, a new name. They see every change. With their
 * read lock on, a card asks for their password instead of showing their lists.
 *
 * params: { id, list? } — list: "liked" or one of their playlists' ids.
 */
import { useNavigation, useRoute } from "@react-navigation/native";
import { LinearGradient } from "expo-linear-gradient";
import { Check, ChevronLeft, CircleMinus, Copy, GripVertical, Heart, Lock, Pencil, Play, Plus, Search, Unlock } from "lucide-react-native";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Animated, FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { presenceOf, type HomeProfile, type PlaylistEdit, type ProfileDoc } from "../../../src/lib/profiles";
import { Avatar } from "../components/Avatar";
import { useHoldDrag } from "../components/HoldDrag";
import { LockCard, UnlockSheet } from "../components/ProtectionParts";
import { PullDownToClose } from "../components/PullDownToClose";
import { SheetFrame } from "../components/Sheet";
import { Cover, TrackRow } from "../components/ui";
import { matchesQuery, T, toWireTrack, type WirePlaylist, type WireTrack } from "../shared";
import { useLibrary } from "../stores/library";
import { usePlayer } from "../stores/player";
import { changeTheirPlaylist, copyPlaylist, enterGuest, giveBackAccess, leaveGuest, loadOther, ownProfile, playsHere, songHere, useProfiles } from "../stores/profiles";
import { toast } from "../stores/popups";
import { colors, PAGE_END } from "../theme";

type Who = Pick<ProfileDoc, "name" | "color">;
/** The top of their pages: the way back, the switch, and on the right what the page has there. */
type Header = (them: Who, right?: ReactNode) => ReactNode;

const coverOf = (list: { cover?: string; tracks: WireTrack[] }): string =>
  list.cover ||
  list.tracks
    .slice(0, 12)
    .map((t) => songHere(t).thumb)
    .find(Boolean) ||
  "";

function play(list: WireTrack[], at: number, label: string): void {
  const playable = list.filter(playsHere);
  if (!playable.length) return toast(T("These songs can't be played on this phone"));
  usePlayer.getState().playTracks(playable.map(songHere), Math.max(0, playable.indexOf(list[at])), label);
}

/** One of their playlists changed from here; what went wrong said in a word. Answers whether it went through. */
function changeList(id: string, playlistId: string, edit: PlaylistEdit): Promise<boolean> {
  return changeTheirPlaylist(id, playlistId, edit).then((result) => {
    if (result === "denied") toast(T("You may not change this list any more"));
    else if (result === "gone") toast(T("This list isn't there any more"));
    else if (result === "failed") toast(T("The sync service can't be reached right now."));
    return result === "ok";
  });
}

export function ProfileScreen() {
  const nav = useNavigation<any>();
  const { params } = useRoute<any>();
  const id: string = params?.id ?? "";
  const listId: string | undefined = params?.list;
  const insets = useSafeAreaInsets();
  const homeProfile = useProfiles((s) => s.home?.profiles.find((p) => p.id === id));
  // Not at home (any more): nothing of theirs to show, kept or not.
  const gone = useProfiles((s) => !!s.home && !s.home.profiles.some((p) => p.id === id && !p.self));
  const kept = useProfiles((s) => s.others[id]);
  const other = gone ? undefined : kept;
  const own = useProfiles((s) => s.own) ?? ownProfile();
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    void enterGuest(id).then((ok) => setMissing(!ok));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  // Their lists were shut to this phone and aren't any more (they switched their read lock off): what was
  // taken away comes again.
  const reopened = !!other && !other.at && !!homeProfile && !homeProfile.locked;
  useEffect(() => {
    if (reopened) void loadOther(id);
  }, [reopened, id]);
  const close = (): void => {
    // Leaving their page from its first screen leaves their world.
    if (!listId) leaveGuest();
    nav.goBack();
  };

  const header: Header = (them, right) => (
    <View style={[styles.topRow, { paddingTop: insets.top + 8 }]}>
      <Pressable onPress={close} accessibilityLabel={T("Back")} style={styles.back}>
        <ChevronLeft size={28} color={colors.ink} />
      </Pressable>
      <View style={styles.switch}>
        <Avatar profile={own} size={22} />
        <Text style={styles.switchArrow}>⇆</Text>
        <Avatar profile={them} size={22} />
        <Text style={[styles.switchText, { color: them.color }]}>{T("At {name}'s", { name: them.name })}</Text>
      </View>
      {right}
    </View>
  );

  // Their read lock: who it is, and their password to look (mockup A, phone 4).
  const shut = !gone && homeProfile?.locked ? homeProfile.profile : null;
  if (shut) {
    return (
      <PullDownToClose onClose={close}>
        <ScrollView style={styles.root} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: PAGE_END + insets.bottom }}>
          <LinearGradient colors={[`${shut.color}55`, colors.base]} style={styles.wash} />
          {header(shut)}
          <LockCard id={id} owner={shut} />
        </ScrollView>
      </PullDownToClose>
    );
  }

  if (!other) {
    return (
      <PullDownToClose onClose={close}>
        <View style={[styles.root, { paddingTop: insets.top + 60 }]}>
          <Text style={styles.dim}>{missing || gone ? T("Their profile can't be reached right now") : T("Loading…")}</Text>
        </View>
      </PullDownToClose>
    );
  }
  const them = other.profile;

  // One of their lists.
  const list: WirePlaylist | undefined = listId === "liked" ? { id: "liked", name: T("{name}'s Liked Songs", { name: them.name }), tracks: other.likes, createdAt: 0 } : other.playlists.find((p) => p.id === listId);
  if (listId && list) return <ListPage id={id} them={them} list={list} liked={listId === "liked"} access={homeProfile} header={header} close={close} />;

  const presence = homeProfile ? presenceOf(homeProfile) : null;
  const popular = other.played.top.length ? other.played.top : other.played.recent;
  return (
    <PullDownToClose onClose={close}>
      <ScrollView style={styles.root} contentContainerStyle={{ paddingBottom: PAGE_END + insets.bottom }}>
        <LinearGradient colors={[`${them.color}66`, `${them.color}22`, colors.base]} style={styles.washTall} />
        {header(them)}
        <View style={styles.hero}>
          <Avatar profile={them} size={76} />
          <Text style={styles.guestEyebrow}>{T("Visiting")}</Text>
          {(() => {
            // "At Lea's" with the name in her colour: the sentence split where the name goes.
            const [before, after = ""] = T("At {name}'s", { name: "\u0000" }).split("\u0000");
            return (
              <Text style={styles.guestTitle}>
                {before}
                <Text style={{ color: them.color }}>{them.name}</Text>
                {after}.
              </Text>
            );
          })()}
          {presence && <Text style={styles.dim}>{presence.line}</Text>}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelf}>
          <Pressable onPress={() => nav.push("Profile", { id, list: "liked" })} style={styles.shelfItem}>
            <View style={[styles.shelfLiked, { backgroundColor: them.color }]}>
              <Heart size={40} color="#0b0b0d" fill="#0b0b0d" />
            </View>
            <Text numberOfLines={1} style={styles.shelfName}>
              {T("{name}'s Liked Songs", { name: them.name })}
            </Text>
          </Pressable>
          {other.playlists.map((p, i) => (
            <Pressable key={p.id} onPress={() => nav.push("Profile", { id, list: p.id })} style={[styles.shelfItem, { transform: [{ rotate: `${[-3, 2, -1.5, 2.5][i % 4]}deg` }] }]}>
              <Cover uri={coverOf(p)} size={120} radius={8} />
              <Text numberOfLines={1} style={styles.shelfName}>
                {p.name}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
        {popular.length > 0 && <Text style={styles.section}>{T("Popular with {name} right now", { name: them.name })}</Text>}
        {popular.slice(0, 8).map((t, i) => (
          <TrackRow key={`${t.id}-${i}`} track={songHere(t)} missing={!playsHere(t)} onPress={() => play(popular, i, T("At {name}'s", { name: them.name }))} />
        ))}
        <Pressable
          onPress={() => {
            leaveGuest();
            nav.goBack();
          }}
          style={styles.backHome}
        >
          <Text style={styles.backHomeText}>{T("Back to you")}</Text>
        </Pressable>
      </ScrollView>
    </PullDownToClose>
  );
}

/** One of their lists: to play and to copy, and to change with their password or their leave. */
function ListPage({ id, them, list, liked, access, header, close }: { id: string; them: Who; list: WirePlaylist; liked: boolean; access?: HomeProfile; header: Header; close: () => void }) {
  const insets = useSafeAreaInsets();
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  // Their liked songs are theirs to change; a playlist, with their password or their leave.
  const editable = !liked && !!access?.editable;
  const askable = !liked && !editable && !!access?.protected;
  useEffect(() => {
    if (!editable) setEditing(false);
  }, [editable]);
  const playable = list.tracks.filter(playsHere).length;

  if (editing) return <EditPage id={id} them={them} list={list} access={access} header={header} onDone={() => setEditing(false)} />;
  return (
    <PullDownToClose onClose={close}>
      <ScrollView style={styles.root} contentContainerStyle={{ paddingBottom: PAGE_END + insets.bottom }}>
        <LinearGradient colors={[`${them.color}55`, colors.base]} style={styles.wash} />
        {header(them)}
        <View style={styles.listHead}>
          {liked ? (
            <View style={[styles.likedCover, { backgroundColor: them.color }]}>
              <Heart size={56} color="#0b0b0d" fill="#0b0b0d" />
            </View>
          ) : (
            <Cover uri={coverOf(list)} size={180} radius={10} />
          )}
          <Text style={[styles.eyebrow, { color: them.color }]}>{T("Playlist · {name}'s", { name: them.name })}</Text>
          <Text style={styles.listName}>{list.name}</Text>
          <Text style={styles.dim}>{playable < list.tracks.length ? `${T("{count} songs", { count: list.tracks.length })} · ${T("{count} play here", { count: playable })}` : T("{count} songs", { count: list.tracks.length })}</Text>
          <View style={styles.actions}>
            <Pressable onPress={() => copyPlaylist(list, them)} style={styles.chipButton}>
              <Copy size={16} color={colors.ink} />
              <Text style={styles.chipButtonText}>{T("Copy")}</Text>
            </Pressable>
            <Pressable onPress={() => play(list.tracks, 0, list.name)} disabled={!playable} accessibilityLabel={T("Play")} style={[styles.playBig, { backgroundColor: them.color }, !playable && { opacity: 0.4 }]}>
              <Play size={26} color="#0b0b0d" fill="#0b0b0d" />
            </Pressable>
            {editable || askable ? (
              <Pressable onPress={() => (editable ? setEditing(true) : setAsking(true))} accessibilityRole="button" style={styles.chipButton}>
                {editable ? <Pencil size={16} color={colors.ink} /> : <Lock size={16} color={colors.ink} />}
                <Text style={styles.chipButtonText}>{T("Edit")}</Text>
              </Pressable>
            ) : null}
          </View>
          {!liked && !editable && !askable ? (
            <View style={styles.lookOnly}>
              <Lock size={13} color={colors.soft} />
              <Text style={styles.lookOnlyText}>{T("Only to look at")}</Text>
            </View>
          ) : null}
        </View>
        {list.tracks.map((t, i) => (
          <TrackRow key={`${t.id}-${i}`} track={songHere(t)} number={i + 1} missing={!playsHere(t)} onPress={() => play(list.tracks, i, list.name)} />
        ))}
      </ScrollView>
      <UnlockSheet visible={asking} id={id} owner={them} purpose={T("Change “{name}”", { name: list.name })} onDone={() => setEditing(true)} onClose={() => setAsking(false)} />
    </PullDownToClose>
  );
}

/** Their playlist being changed (mockup A, phone 3): a new name on top, songs out, moved, and added. */
function EditPage({ id, them, list, access, header, onDone }: { id: string; them: Who; list: WirePlaylist; access?: HomeProfile; header: Header; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const [name, setName] = useState(list.name);
  const [adding, setAdding] = useState(false);
  useEffect(() => setName(list.name), [list.name]);
  const rename = (): void => {
    const next = name.trim();
    if (!next || next === list.name) return setName(list.name);
    void changeList(id, list.id, { name: next }).then((ok) => {
      if (!ok) setName(list.name);
    });
  };
  return (
    <View style={styles.root}>
      <LinearGradient colors={[`${them.color}55`, colors.base]} style={styles.washShort} />
      {header(
        them,
        <Pressable onPress={onDone} hitSlop={10} accessibilityRole="button" style={styles.done}>
          <Text style={styles.doneText}>{T("Done")}</Text>
        </Pressable>
      )}
      <View style={styles.editHead}>
        <Cover uri={coverOf(list)} size={76} radius={8} />
        <View style={styles.flex}>
          <TextInput
            value={name}
            onChangeText={setName}
            onEndEditing={rename}
            maxLength={200}
            returnKeyType="done"
            accessibilityLabel={T("The list's name")}
            selectionColor={`${colors.accent}66`}
            cursorColor={colors.accent}
            style={styles.nameInput}
          />
          <Text numberOfLines={1} style={styles.editCount}>
            {T("Playlist · {name}'s", { name: them.name })} · {T("{count} songs", { count: list.tracks.length })}
          </Text>
        </View>
      </View>
      <View style={styles.strip}>
        <Unlock size={16} color="#fde68a" />
        <Text style={styles.stripText}>{T("You may change {name}'s playlists. {name} sees every change.", { name: them.name })}</Text>
        {access?.granted ? (
          <Pressable
            onPress={() => {
              onDone();
              void giveBackAccess(id);
            }}
            style={styles.stripPill}
          >
            <Lock size={13} color={colors.ink} />
            <Text style={styles.stripPillText}>{T("Give access back")}</Text>
          </Pressable>
        ) : null}
      </View>
      <EditRows id={id} list={list} bottom={PAGE_END + insets.bottom} onAdd={() => setAdding(true)} />
      <AddSongsSheet visible={adding} id={id} list={list} onClose={() => setAdding(false)} />
    </View>
  );
}

const ROW_H = 60;
interface EditRow {
  key: string;
  at: number;
  track: WireTrack;
}

/** Their songs to take out, or to hold and drag to another place; at the end, songs to add. */
function EditRows({ id, list, bottom, onAdd }: { id: string; list: WirePlaylist; bottom: number; onAdd: () => void }) {
  // What a change makes of the list, shown at once; the service's answer takes its place.
  const [shown, setShown] = useState<WireTrack[] | null>(null);
  useEffect(() => setShown(null), [list.tracks]);
  const tracks = shown ?? list.tracks;
  const rows = useMemo(() => tracks.map((track, at) => ({ key: `${at}:${track.id}`, at, track })), [tracks]);
  const change = (edit: PlaylistEdit, next: WireTrack[]): void => {
    setShown(next);
    void changeList(id, list.id, edit).then((ok) => {
      if (!ok) setShown(null);
    });
  };
  const drag = useHoldDrag<EditRow>({
    rows,
    rowHeight: ROW_H,
    keyOf: (r) => r.key,
    dropOn: (held, target) => (held.key === target.key ? null : "place"),
    onDrop: (held, target, _drop, after) => {
      const next = [...tracks];
      const [moved] = next.splice(held.at, 1);
      let to = target.at + (after ? 1 : 0);
      if (held.at < to) to -= 1;
      next.splice(to, 0, moved);
      if (next.every((t, i) => t === tracks[i])) return;
      change({ order: next.map((t) => t.id) }, next);
    },
    onHold: () => {},
  });
  const placeLine = (r: EditRow) => (drag.over?.key === r.key ? <View pointerEvents="none" style={[styles.placeLine, drag.over.after ? { bottom: -1 } : { top: -1 }]} /> : null);
  return (
    <View style={styles.flex} {...drag.wrapProps}>
      <FlatList
        {...drag.listProps}
        data={rows}
        keyExtractor={(r) => r.key}
        getItemLayout={(_, index) => ({ length: ROW_H, offset: ROW_H * index, index })}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: bottom }}
        renderItem={({ item }) => (
          <Pressable
            delayLongPress={300}
            onLongPress={(e) => drag.lift(item, e.nativeEvent.pageY)}
            onPressOut={drag.pressOut}
            accessibilityHint={T("Hold and drag to move it")}
            style={[styles.editRow, drag.held?.key === item.key && styles.heldRow]}
          >
            {placeLine(item)}
            <Pressable
              onPress={() => change({ remove: [item.track.id] }, tracks.filter((t) => t.id !== item.track.id))}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={T("Take it out of this list")}
              style={styles.minus}
            >
              <CircleMinus size={22} color="#fb7185" />
            </Pressable>
            <Cover uri={songHere(item.track).thumb} size={44} radius={4} />
            <View style={styles.flex}>
              <Text numberOfLines={1} style={styles.editTitle}>
                {item.track.title}
              </Text>
              <Text numberOfLines={1} style={styles.editSub}>
                {item.track.artist}
              </Text>
            </View>
            <GripVertical size={22} color="rgba(255,255,255,0.4)" />
          </Pressable>
        )}
        ListFooterComponent={
          <Pressable onPress={onAdd} accessibilityRole="button" style={styles.addRow}>
            <Plus size={18} color={colors.accent} />
            <Text style={styles.addText}>{T("Add songs")}</Text>
          </Pressable>
        }
      />
      {drag.held && (
        <Animated.View pointerEvents="none" style={[styles.float, { transform: [{ translateY: drag.floatY }, { scale: 1.03 }] }]}>
          <Cover uri={songHere(drag.held.track).thumb} size={44} radius={4} />
          <View style={styles.flex}>
            <Text numberOfLines={1} style={styles.editTitle}>
              {drag.held.track.title}
            </Text>
            <Text numberOfLines={1} style={styles.editSub}>
              {drag.held.track.artist}
            </Text>
          </View>
          <GripVertical size={22} color={colors.ink} />
        </Animated.View>
      )}
    </View>
  );
}

/** Songs from this phone's library, into their playlist one by one. */
function AddSongsSheet({ visible, id, list, onClose }: { visible: boolean; id: string; list: WirePlaylist; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const library = useLibrary((s) => s.tracks);
  useEffect(() => {
    if (!visible) return;
    setQuery("");
    setAdded(new Set());
  }, [visible]);
  const found = useMemo(() => {
    const q = query.trim();
    if (!q) return [];
    // Their list names songs as their device knows them (a computer's local copy, say): what's in it already is
    // found by the song here it stands for, as well as by its own id.
    const inList = new Set(list.tracks.flatMap((t) => [t.id, songHere(t).id]));
    return library.filter((t) => (!inList.has(t.id) || added.has(t.id)) && matchesQuery(t, q)).slice(0, 40);
  }, [query, library, list.tracks, added]);
  const add = (track: (typeof library)[number]): void => {
    setAdded((prev) => new Set(prev).add(track.id));
    void changeList(id, list.id, { add: [toWireTrack(track)] }).then((ok) => {
      if (ok) return;
      setAdded((prev) => {
        const next = new Set(prev);
        next.delete(track.id);
        return next;
      });
    });
  };
  return (
    <SheetFrame visible={visible} onClose={onClose} keyboard>
      <View style={styles.sheetPad}>
        <Text numberOfLines={1} style={styles.sheetTitle}>
          {T("Add songs")}
        </Text>
        <View style={styles.searchField}>
          <Search size={16} color={colors.dim} />
          <TextInput
            autoFocus
            value={query}
            onChangeText={setQuery}
            placeholder={T("Add songs: search your library")}
            placeholderTextColor={colors.dim}
            autoCorrect={false}
            returnKeyType="search"
            selectionColor={`${colors.accent}66`}
            cursorColor={colors.accent}
            style={styles.searchInput}
          />
        </View>
      </View>
      <FlatList
        data={found}
        keyExtractor={(t) => t.id}
        keyboardShouldPersistTaps="handled"
        style={styles.found}
        renderItem={({ item }) => (
          <View style={styles.foundRow}>
            <Cover uri={item.thumb} size={42} radius={4} />
            <View style={styles.flex}>
              <Text numberOfLines={1} style={styles.editTitle}>
                {item.title}
              </Text>
              <Text numberOfLines={1} style={styles.editSub}>
                {item.artist}
              </Text>
            </View>
            {added.has(item.id) ? (
              <View style={styles.plus}>
                <Check size={18} color={colors.accent} />
              </View>
            ) : (
              <Pressable onPress={() => add(item)} accessibilityRole="button" accessibilityLabel={T("Add to this list")} style={styles.plus}>
                <Plus size={18} color={colors.ink} />
              </Pressable>
            )}
          </View>
        )}
        ListEmptyComponent={query.trim() ? <Text style={styles.empty}>{T("No songs match")}</Text> : undefined}
      />
    </SheetFrame>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.base },
  flex: { flex: 1, minWidth: 0 },
  wash: { position: "absolute", left: 0, right: 0, top: 0, height: 420 },
  washTall: { position: "absolute", left: 0, right: 0, top: 0, height: 560 },
  washShort: { position: "absolute", left: 0, right: 0, top: 0, height: 300 },
  dim: { color: colors.dim, fontSize: 13.5, textAlign: "center", marginTop: 4 },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12 },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  switch: { flexDirection: "row", alignItems: "center", gap: 6, height: 36, paddingHorizontal: 10, borderRadius: 18, backgroundColor: "rgba(0,0,0,0.35)" },
  switchArrow: { color: colors.soft, fontSize: 14 },
  switchText: { fontSize: 13.5, fontWeight: "800", marginLeft: 2 },
  hero: { paddingHorizontal: 22, marginTop: 10 },
  guestEyebrow: { color: colors.soft, fontSize: 11.5, fontWeight: "900", letterSpacing: 2.4, textTransform: "uppercase", marginTop: 18 },
  guestTitle: { color: colors.ink, fontSize: 48, fontWeight: "900", letterSpacing: -1.5, marginTop: 4 },
  shelf: { paddingHorizontal: 22, paddingVertical: 20, gap: 14 },
  shelfItem: { width: 120 },
  shelfLiked: { width: 120, height: 120, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  shelfName: { color: colors.ink, fontSize: 13, fontWeight: "700", marginTop: 8 },
  section: { color: colors.soft, fontSize: 11.5, fontWeight: "900", letterSpacing: 1.8, textTransform: "uppercase", paddingHorizontal: 22, marginTop: 6, marginBottom: 4 },
  backHome: { alignSelf: "center", marginTop: 24, height: 44, paddingHorizontal: 22, borderRadius: 22, backgroundColor: colors.chip, justifyContent: "center" },
  backHomeText: { color: colors.ink, fontSize: 14, fontWeight: "800" },
  listHead: { alignItems: "center", paddingHorizontal: 22, paddingTop: 12, paddingBottom: 8 },
  likedCover: { width: 180, height: 180, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  eyebrow: { fontSize: 11.5, fontWeight: "900", letterSpacing: 1.8, textTransform: "uppercase", marginTop: 18 },
  listName: { color: colors.ink, fontSize: 30, fontWeight: "900", letterSpacing: -0.6, textAlign: "center", marginTop: 4 },
  actions: { flexDirection: "row", alignItems: "center", gap: 14, marginTop: 14 },
  chipButton: { flexDirection: "row", alignItems: "center", gap: 8, height: 40, paddingHorizontal: 16, borderRadius: 20, backgroundColor: colors.chip },
  chipButtonText: { color: colors.ink, fontSize: 14, fontWeight: "800" },
  playBig: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  lookOnly: { flexDirection: "row", alignItems: "center", gap: 6, height: 28, paddingHorizontal: 12, borderRadius: 14, backgroundColor: "rgba(255,255,255,0.08)", marginTop: 14 },
  lookOnlyText: { color: colors.soft, fontSize: 12.5, fontWeight: "800" },
  done: { height: 44, paddingHorizontal: 8, justifyContent: "center" },
  doneText: { color: colors.accent, fontSize: 15.5, fontWeight: "800" },
  editHead: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10 },
  nameInput: { color: colors.ink, fontSize: 20, fontWeight: "900", paddingVertical: 4, paddingHorizontal: 8, marginLeft: -8, borderRadius: 8, backgroundColor: "rgba(255,255,255,0.07)" },
  editCount: { color: colors.dim, fontSize: 12.5, marginTop: 4 },
  strip: { flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, backgroundColor: "rgba(252,211,77,0.13)" },
  stripText: { flex: 1, color: "#fef3c7", fontSize: 12.5, lineHeight: 17 },
  stripPill: { flexDirection: "row", alignItems: "center", gap: 6, height: 30, paddingHorizontal: 10, borderRadius: 15, backgroundColor: "rgba(255,255,255,0.12)" },
  stripPillText: { color: colors.ink, fontSize: 12, fontWeight: "800" },
  editRow: { height: ROW_H, flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 10, paddingRight: 16 },
  heldRow: { opacity: 0.35 },
  placeLine: { position: "absolute", left: 16, right: 16, height: 2, borderRadius: 1, backgroundColor: colors.accent },
  minus: { width: 30, height: 30, alignItems: "center", justifyContent: "center" },
  editTitle: { color: colors.ink, fontSize: 15, fontWeight: "700" },
  editSub: { color: colors.dim, fontSize: 12.5, marginTop: 2 },
  addRow: { flexDirection: "row", alignItems: "center", gap: 10, height: 52, paddingHorizontal: 16 },
  addText: { color: colors.accent, fontSize: 14.5, fontWeight: "800" },
  float: {
    position: "absolute",
    left: 10,
    right: 10,
    top: 0,
    height: ROW_H,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: colors.sheet,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    elevation: 14,
  },
  sheetPad: { paddingHorizontal: 20, paddingBottom: 8 },
  sheetTitle: { color: colors.ink, fontSize: 19, fontWeight: "800", marginBottom: 12 },
  searchField: { flexDirection: "row", alignItems: "center", gap: 8, height: 46, borderRadius: 23, backgroundColor: "rgba(255,255,255,0.09)", paddingHorizontal: 14 },
  searchInput: { flex: 1, color: colors.ink, fontSize: 15.5, paddingVertical: 0 },
  found: { maxHeight: 320 },
  foundRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 7 },
  plus: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.chip, alignItems: "center", justifyContent: "center" },
  empty: { color: colors.dim, fontSize: 13.5, textAlign: "center", paddingVertical: 18 },
});
