/**
 * Home, as on the desktop: a greeting, six quick tiles (what was played from
 * last, as on Spotify: albums, playlists, Liked Songs, artists, mixes; topped up
 * with mixes), "Made for you", what was added last, top artists and songs
 * played last.
 */
import { useNavigation } from "@react-navigation/native";
import { LinearGradient } from "expo-linear-gradient";
import { CloudOff, Heart, Speaker } from "lucide-react-native";
import { ProfileButton } from "../components/ProfileParts";
import { useNewerVersion } from "../newVersion";
import { useCallback, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { tinted } from "../color";
import { refreshEverything, whenTold } from "../refreshAll";
import { GreetingTicker } from "../components/GreetingTicker";
import { PullRefreshScroll } from "../components/PullRefresh";
import { useSongMenu } from "../components/SongMenu";
import { useTileMenu, type Subject } from "../components/TileMenu";
import { Card, CARD_SIZE, Chip, Cover, CoverGrid, LoadingBars, Shelf, useLikedPicture } from "../components/ui";
import { splitCredits, type Track } from "../shared";
import { useConnection } from "../stores/connection";
import { useHeard } from "../stores/heard";
import { useSession } from "../stores/session";
import { useArtistPhoto, useCoverColor, useLibrary } from "../stores/library";
import { usePlayed } from "../stores/played";
import { usePlayer } from "../stores/player";
import { usePlaylists } from "../stores/playlists";
import { feel } from "../stores/settings";
import { factsOf, keyOfSubject, picturesOf, quickSubjects } from "../subjects";
import { colors, PAGE_END } from "../theme";
import { T } from "../shared";

function greeting(): string {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return T("Good morning");
  if (h >= 12 && h < 18) return T("Good afternoon");
  return T("Good evening");
}

type Filter = "all" | "mixes" | "albums";

function Tile({ art, title, onPress, onLongPress }: { art: React.ReactNode; title: string; onPress: () => void; onLongPress: () => void }) {
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} style={styles.tile}>
      {art}
      <Text numberOfLines={2} style={styles.tileText}>
        {title}
      </Text>
    </Pressable>
  );
}

/** Held, everything here offers its menu (components/TileMenu.tsx). */
const hold = (subject: Subject): void => useTileMenu.getState().open(subject);

/** An artist's quick tile picture: their photo, round, inside the tile's square (as Spotify draws artists). */
function ArtistTileArt({ name, thumb }: { name: string; thumb: string }) {
  const photo = useArtistPhoto(name);
  return (
    <View style={styles.artistArt}>
      <Cover uri={photo} fallback={thumb} size={46} radius={23} />
    </View>
  );
}

/** Liked Songs' quick tile picture: the accent with a heart, as Your Library shows it. */
function LikedTileArt() {
  const picture = useLikedPicture();
  if (picture) return <Cover uri={picture} size={56} radius={0} />;
  return (
    <View style={styles.likedArt}>
      <Heart size={24} color="#fff" fill="#fff" />
    </View>
  );
}

function ArtistCard({ name, thumb, plays }: { name: string; thumb: string; plays: number }) {
  const nav = useNavigation<any>();
  const photo = useArtistPhoto(name);
  return (
    <Card
      art={<Cover uri={photo} fallback={thumb} size={CARD_SIZE} radius={CARD_SIZE / 2} />}
      title={name}
      subtitle={`${plays} ${plays === 1 ? T("play") : T("plays")}`}
      onPress={() => nav.navigate("Artist", { name })}
      onLongPress={() => hold({ kind: "artist", name })}
    />
  );
}

export function HomeScreen() {
  const newer = useNewerVersion();
  const nav = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState<Filter>("all");
  const loaded = useLibrary((s) => s.loaded);
  // Pulled down: everything read again, as at a start (refreshAll.ts), while the sound lines dance
  // (components/PullRefresh.tsx) and the greeting tells each step (components/GreetingTicker.tsx).
  // The lines dance until the greeting's place has told the last word of it ("All up to date").
  const refresh = useCallback(() => refreshEverything().then(() => whenTold()), []);
  const error = useLibrary((s) => s.error);
  const unreachable = useConnection((s) => s.reach === "offline");
  const hasServer = useSession((s) => !!s.session);
  const offline = unreachable && hasServer;
  const heard = useHeard((s) => s.count > 0);
  const data = useLibrary((s) => s.data);
  // The songs as shown: album names, pictures and artists as edited, the same as on the computer.
  const tracks = useLibrary((s) => s.tracks);
  const albums = useLibrary((s) => s.albums);
  const artists = useLibrary((s) => s.artists);
  const mixes = useLibrary((s) => s.mixes);
  const playTracks = usePlayer((s) => s.playTracks);
  const color = useCoverColor(usePlayer((s) => s.queue[s.index]?.thumb));
  const played = usePlayed((s) => s.at);
  const homeSince = usePlayed((s) => s.homeSince ?? Number.MAX_SAFE_INTEGER);
  const playlists = usePlaylists((s) => s.playlists);

  const { recentlyAdded, topArtists, recentSongs } = useMemo(() => {
    const plays = new Map<string, number>();
    for (const t of tracks) {
      const n = data.counts[t.id]?.plays ?? 0;
      if (!n) continue;
      // Every credited artist earns the plays, as on the desktop.
      for (const name of splitCredits(t.artist)) plays.set(name.toLowerCase(), (plays.get(name.toLowerCase()) ?? 0) + n);
    }
    return {
      recentlyAdded: [...albums].sort((a, b) => b.addedAt - a.addedAt).slice(0, 14),
      topArtists: artists
        .filter((a) => plays.has(a.name.toLowerCase()))
        .sort((a, b) => plays.get(b.name.toLowerCase())! - plays.get(a.name.toLowerCase())!)
        .slice(0, 12)
        .map((a) => ({ ...a, plays: plays.get(a.name.toLowerCase())! })),
      recentSongs: tracks
        .filter((t) => data.counts[t.id]?.lastAt)
        .sort((a, b) => data.counts[b.id].lastAt - data.counts[a.id].lastAt)
        .slice(0, 14),
    };
  }, [data, tracks, albums, artists]);

  // The quick tiles: what was played from last (subjects.ts), each with its page behind it.
  const quick = useMemo(
    () =>
      quickSubjects(6).flatMap((subject) => {
        const facts = factsOf(subject);
        if (!facts) return [];
        const page = (): void => {
          if (subject.kind === "album") nav.navigate("Album", { albumKey: subject.key });
          else if (subject.kind === "artist") nav.navigate("Artist", { name: subject.name });
          else nav.navigate("Collection", subject);
        };
        const thumb = picturesOf(subject, facts.tracks)[0] ?? "";
        const art =
          subject.kind === "liked" ? (
            <LikedTileArt />
          ) : subject.kind === "album" ? (
            <Cover uri={thumb} size={56} radius={0} />
          ) : subject.kind === "artist" ? (
            <ArtistTileArt name={subject.name} thumb={artists.find((a) => a.name === subject.name)?.thumb ?? ""} />
          ) : (
            <CoverGrid tracks={facts.tracks} size={56} radius={0} cover={subject.kind === "playlist" ? playlists.find((p) => p.id === subject.id)?.cover : undefined} />
          );
        return [{ key: keyOfSubject(subject), title: facts.title, art, open: page, subject }];
      }),
    [played, homeSince, albums, artists, playlists, mixes, nav]
  );

  if (!loaded) {
    return (
      <View style={[styles.center, { backgroundColor: colors.base }]}>
        <LoadingBars />
        <Text style={styles.loading}>{T("Reading your library…")}</Text>
      </View>
    );
  }

  const songCard = (t: Track, i: number) => (
    <Card
      key={t.id}
      art={<Cover uri={t.thumb} size={CARD_SIZE} radius={8} />}
      title={t.title}
      subtitle={t.artist}
      onPress={() => playTracks(recentSongs, i, T("Recently played"))}
      onLongPress={() => {
        feel("press");
        useSongMenu.getState().open(t);
      }}
    />
  );

  return (
    <PullRefreshScroll
      onRefresh={refresh}
      contentContainerStyle={{ paddingBottom: PAGE_END + insets.bottom }}
      backdrop={<LinearGradient colors={[tinted(color, 0.16), "rgba(0,0,0,0)"]} style={styles.wash} />}
    >
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <GreetingTicker greeting={greeting()} />
        <Pressable onPress={() => nav.navigate("Devices")} accessibilityLabel={T("Devices")} style={styles.headerButton}>
          <Speaker size={23} color={colors.ink} />
        </Pressable>
        {/* The profile button where Settings was (mockup D): Settings is in its menu, a newer version dotted on it. */}
        <ProfileButton dot={!!newer} newer={newer} />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        <Chip label={T("All")} active={filter === "all"} onPress={() => setFilter("all")} />
        <Chip label={T("Mixes")} active={filter === "mixes"} onPress={() => setFilter("mixes")} />
        <Chip label={T("Albums")} active={filter === "albums"} onPress={() => setFilter("albums")} />
      </ScrollView>

      {offline && (
        <Pressable onPress={() => nav.navigate("Collection", { kind: "downloads" })} style={styles.offline}>
          <CloudOff size={16} color={colors.dim} />
          <Text style={styles.offlineText}>{heard ? T("Your server is out of reach. Downloads and what you've heard lately play.") : T("Your server is out of reach. Downloaded music plays.")}</Text>
        </Pressable>
      )}
      {!!error && !data.tracks.length && <Text style={styles.error}>{error}</Text>}
      {!error && !data.tracks.length && <Text style={styles.empty}>{T("No music on the server yet.")}</Text>}

      {filter === "all" && (
        <View style={styles.tiles}>
          {quick.map((q) => (
            <Tile key={q.key} art={q.art} title={q.title} onPress={q.open} onLongPress={() => hold(q.subject)} />
          ))}
        </View>
      )}

      {filter !== "albums" && mixes.length > 0 && (
        <Shelf title={T("Made for you")}>
          {mixes.map((m) => (
            <Card
              key={m.id}
              art={<CoverGrid tracks={m.tracks} size={CARD_SIZE} radius={8} />}
              title={m.title}
              subtitle={m.subtitle}
              onPress={() => nav.navigate("Collection", { kind: "mix", id: m.id })}
              onLongPress={() => hold({ kind: "mix", id: m.id })}
            />
          ))}
        </Shelf>
      )}

      {filter !== "mixes" && recentlyAdded.length > 0 && (
        <Shelf title={T("Recently added")}>
          {recentlyAdded.map((a) => (
            <Card
              key={a.key}
              art={<Cover uri={a.thumb} size={CARD_SIZE} radius={8} />}
              title={a.title}
              subtitle={`${a.year ? `${a.year} · ` : ""}${a.artist}`}
              onPress={() => nav.navigate("Album", { albumKey: a.key })}
              onLongPress={() => hold({ kind: "album", key: a.key })}
            />
          ))}
        </Shelf>
      )}

      {filter === "all" && topArtists.length > 0 && (
        <Shelf title={T("Your top artists")}>
          {topArtists.map((a) => (
            <ArtistCard key={a.name} name={a.name} thumb={a.thumb} plays={a.plays} />
          ))}
        </Shelf>
      )}

      {filter === "all" && recentSongs.length > 0 && <Shelf title={T("Recently played")}>{recentSongs.map(songCard)}</Shelf>}
    </PullRefreshScroll>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.base },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  loading: { color: colors.dim, fontSize: 14 },
  wash: { height: 300 },
  header: { flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 8, paddingBottom: 8 },
  greeting: { flex: 1, color: colors.ink, fontSize: 26, fontWeight: "800", letterSpacing: -0.7 },
  headerButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  newVersionDot: { position: "absolute", right: 9, bottom: 9, width: 9, height: 9, borderRadius: 5, backgroundColor: colors.accent, borderWidth: 2, borderColor: colors.base },
  chips: { gap: 8, paddingHorizontal: 16, paddingBottom: 14 },
  error: { color: "#FF9D9D", fontSize: 14, marginHorizontal: 16, marginTop: 12 },
  offline: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 16, marginTop: 2, marginBottom: 14 },
  offlineText: { flexShrink: 1, color: colors.dim, fontSize: 13 },
  empty: { color: colors.dim, fontSize: 14, marginHorizontal: 16, marginTop: 12 },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 16 },
  tile: {
    width: "48.7%",
    height: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 6,
    overflow: "hidden",
    backgroundColor: colors.tile,
  },
  tileText: { flex: 1, color: colors.ink, fontSize: 13, fontWeight: "700", paddingRight: 6 },
  artistArt: { width: 56, height: 56, alignItems: "center", justifyContent: "center" },
  likedArt: { width: 56, height: 56, alignItems: "center", justifyContent: "center", backgroundColor: colors.accent },
});
