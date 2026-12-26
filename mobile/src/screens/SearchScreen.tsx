/**
 * Search over the library on this phone; before anything is typed, Explore. A tempo or a key
 * ("120–130 bpm", "8A") finds the songs the computer measured so (src/lib/soundQuery.ts).
 */
import { useNavigation } from "@react-navigation/native";
import { useEffect, useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTileMenu } from "../components/TileMenu";
import { Cover, SearchField, TrackRow } from "../components/ui";
import { askedText, matchesQuery, plural, searchSongs, soundLine, soundQuery } from "../shared";
import { useArtistPhoto, useLibrary } from "../stores/library";
import { usePlayer } from "../stores/player";
import { useSelection } from "../stores/selection";
import { sharedSoundOf, useSoundShare } from "../stores/soundShare";
import { colors, PAGE_END } from "../theme";
import { ExploreList } from "./ExploreList";
import { T } from "../shared";

/** As many songs as a search by name shows, and one by tempo or key, where many fit. */
const SONGS_SHOWN = 50;
const MEASURED_SHOWN = 300;

function ArtistResult({ name, thumb }: { name: string; thumb: string }) {
  const nav = useNavigation<any>();
  const photo = useArtistPhoto(name);
  return (
    <Pressable style={styles.result} onLongPress={() => useTileMenu.getState().open({ kind: "artist", name })} onPress={() => nav.navigate("Artist", { name })}>
      <Cover uri={photo} fallback={thumb} size={48} radius={24} />
      <View style={styles.resultText}>
        <Text numberOfLines={1} style={styles.resultTitle}>
          {name}
        </Text>
        <Text style={styles.resultSub}>{T("Artist")}</Text>
      </View>
    </Pressable>
  );
}

export function SearchScreen() {
  const nav = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState("");
  const tracks = useLibrary((s) => s.tracks);
  const albums = useLibrary((s) => s.albums);
  const artists = useLibrary((s) => s.artists);
  const playTracks = usePlayer((s) => s.playTracks);
  const q = text.trim();
  const asked = useMemo(() => soundQuery(q), [q]);
  const sounds = useSoundShare((s) => s.sounds);
  const keys = useSoundShare((s) => s.keys);

  const results = useMemo(() => {
    if (!q) return null;
    const needle = q.toLowerCase();
    const songs = searchSongs(tracks, q, { factsOf: sharedSoundOf, textFits: matchesQuery });
    return {
      artists: artists.filter((a) => a.name.toLowerCase().includes(needle)).slice(0, 5),
      albums: albums.filter((a) => a.title.toLowerCase().includes(needle)).slice(0, 5),
      songs: songs.slice(0, asked ? MEASURED_SHOWN : SONGS_SHOWN),
      found: songs.length,
    };
  }, [q, asked, tracks, albums, artists, sounds, keys]);
  const list = useMemo(() => ({ tracks: results?.songs ?? [], name: T("Search") }), [results]);
  // Songs picked from one search stay picked through the next.
  useEffect(() => useSelection.getState().follow(list), [list]);
  // Asked for a tempo or key, and the computer hasn't shared any yet.
  const unmeasured = !!asked && !Object.keys(sounds.songs ?? {}).length;

  const none = results && !results.artists.length && !results.albums.length && !results.songs.length;

  return (
    <View style={[styles.root, { paddingTop: insets.top + 14 }]}>
      <Text style={styles.title}>{T("Search")}</Text>
      <SearchField value={text} onChange={setText} placeholder={T("What do you want to play?")} label={T("Search your library")} style={styles.field} />
      {results ? (
        <FlatList
          data={results.songs}
          keyExtractor={(t) => t.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: PAGE_END + insets.bottom }}
          ListHeaderComponent={
            <View>
              {results.artists.map((a) => (
                <ArtistResult key={a.name} name={a.name} thumb={a.thumb} />
              ))}
              {results.albums.map((a) => (
                <Pressable key={a.key} style={styles.result} onLongPress={() => useTileMenu.getState().open({ kind: "album", key: a.key })} onPress={() => nav.navigate("Album", { albumKey: a.key })}>
                  <Cover uri={a.thumb} size={48} />
                  <View style={styles.resultText}>
                    <Text numberOfLines={1} style={styles.resultTitle}>
                      {a.title}
                    </Text>
                    <Text numberOfLines={1} style={styles.resultSub}>{T("Album · {artist}", { artist: a.artist })}
                    </Text>
                  </View>
                </Pressable>
              ))}
              {!!asked && results.found > 0 && (
                <Text style={styles.asked}>
                  {askedText(asked)}
                  <Text style={styles.askedCount}> · {plural(results.found, T("song"), T("songs"))}</Text>
                </Text>
              )}
              {none && (
                <Text style={styles.none}>
                  {unmeasured
                    ? T("Songsta measures tempo and key on your computer (Settings → Media analysis) and shares them with this phone through your sync service.")
                    : T("Nothing in your library matches “{q}”.", { q })}
                </Text>
              )}
            </View>
          }
          renderItem={({ item, index }) => <TrackRow track={item} subtitle={asked ? [soundLine(sharedSoundOf(item)), item.artist].filter(Boolean).join(" · ") : undefined} list={list} onPress={() => playTracks(results.songs, index, T("Search"))} />}
        />
      ) : (
        <ExploreList />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.base },
  title: { color: colors.ink, fontSize: 26, fontWeight: "800", letterSpacing: -0.7, marginHorizontal: 16, marginBottom: 14 },
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    height: 48,
    marginHorizontal: 16,
    marginBottom: 12,
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: "#2C2C2E",
  },
  result: { flexDirection: "row", alignItems: "center", gap: 12, height: 62, paddingHorizontal: 16 },
  resultText: { flex: 1, minWidth: 0 },
  resultTitle: { color: colors.ink, fontSize: 15, fontWeight: "500" },
  resultSub: { color: colors.dim, fontSize: 13, marginTop: 3 },
  asked: { color: colors.ink, fontSize: 14, fontWeight: "600", marginHorizontal: 16, marginTop: 10, marginBottom: 6 },
  askedCount: { color: colors.dim, fontWeight: "400" },
  none: { color: colors.dim, fontSize: 14, margin: 16 },
});
