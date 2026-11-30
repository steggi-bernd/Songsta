/**
 * Listening together on the phone (mockup D, phone 5, B's mixes): "Your mix", one song of each in turn
 * from your liked songs, in flowing order; "You both like"; their playlists to copy. Only songs this phone
 * can play go into the mixes.
 *
 * params: { id } — the other person's profile id.
 */
import { useNavigation, useRoute } from "@react-navigation/native";
import { LinearGradient } from "expo-linear-gradient";
import { ChevronLeft, Copy, Play } from "lucide-react-native";
import { useEffect, useMemo } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { bothLike, inTurn, presenceOf } from "../../../src/lib/profiles";
import { Avatar } from "../components/ProfileParts";
import { PullDownToClose } from "../components/PullDownToClose";
import { Cover, TrackRow } from "../components/ui";
import { flowOrder, T, toWireTrack, type Track } from "../shared";
import { likedSongIds, useLibrary } from "../stores/library";
import { usePlayer } from "../stores/player";
import { copyPlaylist, loadOther, ownProfile, playsHere, songHere, useProfiles } from "../stores/profiles";
import { sharedSoundOf } from "../stores/soundShare";
import { colors, PAGE_END } from "../theme";

export function TogetherScreen() {
  const nav = useNavigation<any>();
  const { params } = useRoute<any>();
  const id: string = params?.id ?? "";
  const insets = useSafeAreaInsets();
  // Not at home (any more): nothing of theirs to show, kept or not.
  const gone = useProfiles((s) => !!s.home && !s.home.profiles.some((p) => p.id === id && !p.self));
  const kept = useProfiles((s) => s.others[id]);
  const other = gone ? undefined : kept;
  const homeProfile = useProfiles((s) => s.home?.profiles.find((p) => p.id === id));
  const own = useProfiles((s) => s.own) ?? ownProfile();
  const favorites = useLibrary((s) => s.data.favorites);
  const byId = useLibrary((s) => s.byId);

  useEffect(() => {
    if (!other || Date.now() - other.at > 60_000) void loadOther(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const liked = useMemo(
    () =>
      likedSongIds(favorites, byId)
        .map((x) => byId.get(x))
        .filter((t): t is Track => !!t),
    [favorites, byId]
  );
  const mix = useMemo<Track[]>(() => {
    if (!other) return [];
    const turns = inTurn(liked.map((t) => toWireTrack(t)), other.likes, playsHere, 40).map(songHere);
    return flowOrder(turns.map((t) => ({ item: t, facts: sharedSoundOf(t), artist: t.artist })), { arc: true });
  }, [other, liked]);
  const both = useMemo(() => (other ? bothLike(liked.map((t) => toWireTrack(t)), other.likes, other.played.top).filter(playsHere).map(songHere) : []), [other, liked]);

  const close = (): void => nav.goBack();
  if (!other) {
    return (
      <PullDownToClose onClose={close}>
        <View style={[styles.root, { paddingTop: insets.top + 60 }]}>
          <Text style={styles.dim}>{gone ? T("Their profile can't be reached right now") : T("Loading…")}</Text>
        </View>
      </PullDownToClose>
    );
  }
  const them = other.profile;
  const presence = homeProfile ? presenceOf(homeProfile) : null;
  const covers = mix.map((t) => t.thumb).filter(Boolean).slice(0, 3);
  return (
    <PullDownToClose onClose={close}>
      <ScrollView style={styles.root} contentContainerStyle={{ paddingBottom: PAGE_END + insets.bottom }}>
        <LinearGradient colors={[`${them.color}44`, colors.base]} style={styles.wash} />
        <View style={[styles.topRow, { paddingTop: insets.top + 8 }]}>
          <Pressable onPress={close} accessibilityLabel={T("Back")} style={styles.back}>
            <ChevronLeft size={28} color={colors.ink} />
          </Pressable>
        </View>
        <View style={styles.head}>
          <View style={styles.pair}>
            <Avatar profile={own} size={64} />
            <View style={{ marginLeft: -14 }}>
              <Avatar profile={them} size={64} ring={colors.base} />
            </View>
          </View>
          <Text style={[styles.eyebrow, { color: them.color }]}>{T("Two profiles")}</Text>
          <Text style={styles.title}>{T("{you} and {name}", { you: own.name, name: them.name })}</Text>
          <Text style={styles.dim}>{presence ? `${presence.line} · ${T("Each keeps their own playlists")}` : T("Each keeps their own playlists")}</Text>
        </View>

        <LinearGradient colors={[own.color, them.color]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.mix}>
          <Text style={styles.mixEyebrow}>{T("Your mix")}</Text>
          <Text style={styles.mixTitle}>{T("In turn from your liked songs")}</Text>
          <Text style={styles.mixLine}>{mix.length ? T("{count} songs · one of yours, one of {name}'s", { count: mix.length, name: them.name }) : T("No liked songs that play here yet")}</Text>
          <View style={styles.mixFoot}>
            {covers.map((c, i) => (
              <Cover key={i} uri={c} size={46} radius={6} />
            ))}
            <View style={{ flex: 1 }} />
            <Pressable onPress={() => mix.length && usePlayer.getState().playTracks(mix, 0, T("Your mix"))} disabled={!mix.length} style={[styles.mixPlay, !mix.length && { opacity: 0.4 }]}>
              <Play size={24} color="#ffffff" fill="#ffffff" />
            </Pressable>
          </View>
        </LinearGradient>

        <Text style={styles.section}>{T("You both like · {count}", { count: both.length })}</Text>
        {both.length ? (
          both.slice(0, 8).map((t, i) => <TrackRow key={t.id} track={t} onPress={() => usePlayer.getState().playTracks(both, i, T("You both like · {count}", { count: both.length }))} />)
        ) : (
          <Text style={styles.empty}>{T("Nothing yet: a song you both like, or that one of you plays a lot and the other likes, shows here.")}</Text>
        )}

        <Text style={styles.section}>{T("{name}'s playlists", { name: them.name })}</Text>
        {other.playlists.map((p) => (
          <View key={p.id} style={styles.listRow}>
            <Pressable onPress={() => nav.push("Profile", { id, list: p.id })} style={styles.listMain}>
              <Cover uri={p.cover || p.tracks.slice(0, 8).map((t) => songHere(t).thumb).find(Boolean) || ""} size={48} radius={6} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={styles.listName}>
                  {p.name}
                </Text>
                <Text style={styles.listCount}>{T("{count} songs", { count: p.tracks.length })}</Text>
              </View>
            </Pressable>
            <Pressable onPress={() => copyPlaylist(p, them)} style={styles.copy}>
              <Copy size={15} color={colors.ink} />
              <Text style={styles.copyText}>{T("Copy")}</Text>
            </Pressable>
          </View>
        ))}
        <Text style={styles.note}>{T("A copy is yours; the original stays with {name}.", { name: them.name })}</Text>
      </ScrollView>
    </PullDownToClose>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.base },
  wash: { position: "absolute", left: 0, right: 0, top: 0, height: 380 },
  dim: { color: colors.dim, fontSize: 13, marginTop: 4 },
  topRow: { paddingHorizontal: 12 },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  head: { paddingHorizontal: 22 },
  pair: { flexDirection: "row" },
  eyebrow: { fontSize: 11.5, fontWeight: "900", letterSpacing: 1.8, textTransform: "uppercase", marginTop: 16 },
  title: { color: colors.ink, fontSize: 34, fontWeight: "900", letterSpacing: -0.8, marginTop: 2 },
  mix: { marginHorizontal: 20, marginTop: 20, borderRadius: 18, padding: 18 },
  mixEyebrow: { color: "#0b0b0d", fontSize: 11, fontWeight: "900", letterSpacing: 1.6, textTransform: "uppercase" },
  mixTitle: { color: "#0b0b0d", fontSize: 26, fontWeight: "900", letterSpacing: -0.5, marginTop: 6 },
  mixLine: { color: "#0b0b0d", fontSize: 13.5, fontWeight: "700", marginTop: 6 },
  mixFoot: { flexDirection: "row", alignItems: "flex-end", gap: 8, marginTop: 18 },
  mixPlay: { width: 52, height: 52, borderRadius: 26, backgroundColor: "#0b0b0d", alignItems: "center", justifyContent: "center" },
  section: { color: colors.soft, fontSize: 11.5, fontWeight: "900", letterSpacing: 1.8, textTransform: "uppercase", paddingHorizontal: 22, marginTop: 26, marginBottom: 4 },
  empty: { color: colors.dim, fontSize: 13, lineHeight: 18, paddingHorizontal: 22 },
  listRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 22, paddingVertical: 6 },
  listMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, minWidth: 0 },
  listName: { color: colors.ink, fontSize: 15, fontWeight: "700" },
  listCount: { color: colors.dim, fontSize: 12.5, marginTop: 2 },
  copy: { flexDirection: "row", alignItems: "center", gap: 6, height: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: colors.chip },
  copyText: { color: colors.ink, fontSize: 13, fontWeight: "800" },
  note: { color: colors.dim, fontSize: 12, paddingHorizontal: 22, marginTop: 10 },
});
