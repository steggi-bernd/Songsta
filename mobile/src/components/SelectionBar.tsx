/**
 * While songs are being picked in a list (stores/selection.ts): where the mini player and the tabs were,
 * how many there are and what can be done with all of them. Back lets go of them.
 */
import { CircleArrowDown, CircleMinus, Heart, ListPlus, ListStart, X, type LucideIcon } from "lucide-react-native";
import { useEffect, useMemo } from "react";
import { BackHandler, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { plural, T, type Track } from "../shared";
import { useLibrary } from "../stores/library";
import { usePlayer } from "../stores/player";
import { usePlaylists } from "../stores/playlists";
import { toast } from "../stores/popups";
import { allPicked, pickedSongs, rowId, useSelection } from "../stores/selection";
import { feel } from "../stores/settings";
import { colors, MINI_PLAYER_HEIGHT, TAB_BAR_HEIGHT } from "../theme";
import { takeOutOfPlaylist, toastUndo } from "../undo";
import { startDownload } from "./SongMenu";

const songsText = (n: number): string => plural(n, T("song"), T("songs"));

function Action({ Icon, label, hint, active, disabled, onPress }: { Icon: LucideIcon; label: string; /** what a screen reader says */ hint?: string; active?: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hint ?? label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      android_ripple={{ color: "rgba(255,255,255,0.1)", borderless: true, radius: 40 }}
      onPress={() => {
        feel("press");
        onPress();
      }}
      style={[styles.action, disabled && styles.off]}
    >
      <Icon size={22} strokeWidth={1.9} color={active ? colors.accent : colors.ink} fill={active ? colors.accent : "transparent"} />
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={styles.actionText}>
        {label}
      </Text>
    </Pressable>
  );
}

export function SelectionBar() {
  const insets = useSafeAreaInsets();
  const list = useSelection((s) => s.list);
  const picked = useSelection((s) => s.picked);
  const favorites = useLibrary((s) => s.favorites);
  const { close, toggleAll } = useSelection.getState();
  // While the "Add to playlist" sheet is up, Back is the sheet's.
  const choosing = usePlaylists((s) => !!s.picking);
  const songs = useMemo(() => pickedSongs({ list, picked }), [list, picked]);
  // A playlist's song this library doesn't have can only be taken out.
  const here = useMemo(() => songs.filter((t: Track & { missing?: boolean }) => !t.missing), [songs]);

  useEffect(() => {
    if (!list || choosing) return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => back.remove();
  }, [list, choosing, close]);

  if (!list) return null;
  const all = allPicked({ list, picked });
  const liked = here.length > 0 && here.every((t) => favorites.has(t.id));
  const none = here.length === 0;

  const like = (): void => {
    const library = useLibrary.getState();
    const before = library.data.favorites;
    if (liked) {
      library.setLiked(here, false);
      toastUndo(here.length === 1 ? T("Removed from Liked Songs") : T("{songs} removed from Liked Songs", { songs: songsText(here.length) }), () => useLibrary.getState().setLiked(here, true, before));
    } else {
      const fresh = here.filter((t) => !favorites.has(t.id));
      library.setLiked(fresh, true);
      toast(fresh.length === 1 ? T("Added to Liked Songs") : T("{songs} added to Liked Songs", { songs: songsText(fresh.length) }));
    }
    close();
  };

  return (
    <View style={[styles.bar, { height: insets.bottom + TAB_BAR_HEIGHT + MINI_PLAYER_HEIGHT + 10, paddingBottom: insets.bottom }]}>
      <View style={styles.head}>
        <Pressable onPress={close} accessibilityRole="button" accessibilityLabel={T("Stop selecting")} style={styles.close}>
          <X size={22} color={colors.ink} />
        </Pressable>
        <Text numberOfLines={1} accessibilityLiveRegion="polite" style={styles.count}>
          {T("{songs} selected", { songs: songsText(picked.size) })}
        </Text>
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => {
            feel("tick");
            toggleAll();
          }}
          style={styles.all}
        >
          <Text style={styles.allText}>{all ? T("Select none") : T("Select all")}</Text>
        </Pressable>
      </View>
      <View style={styles.actions}>
        <Action
          Icon={ListStart}
          label={T("Queue")}
          hint={T("Add to queue")}
          disabled={none}
          onPress={() => {
            usePlayer.getState().addToQueue(here);
            toast(here.length === 1 ? T("Added “{title}” to the queue", { title: here[0].title }) : T("{songs} added to the queue", { songs: songsText(here.length) }));
            close();
          }}
        />
        <Action Icon={ListPlus} label={T("Playlist")} hint={T("Add to playlist")} disabled={none} onPress={() => usePlaylists.getState().setPicking(here)} />
        <Action Icon={Heart} label={T("Favorite")} hint={liked ? T("Remove from Liked Songs") : T("Add to Liked Songs")} active={liked} disabled={none} onPress={like} />
        {here.some((t) => !t.localPath) && (
          <Action
            Icon={CircleArrowDown}
            label={T("Download")}
            onPress={() => {
              startDownload(here.filter((t) => !t.localPath));
              close();
            }}
          />
        )}
        {!!list.playlistId && (
          <Action
            Icon={CircleMinus}
            label={T("Remove")}
            hint={T("Remove from this playlist")}
            disabled={!songs.length}
            onPress={() => {
              if (list.playlistId) takeOutOfPlaylist(list.playlistId, songs.map(rowId));
              close();
            }}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 20,
    elevation: 20,
    backgroundColor: colors.sheet,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
  },
  head: { flexDirection: "row", alignItems: "center", height: 48, paddingLeft: 6, paddingRight: 18 },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  count: { flex: 1, minWidth: 0, color: colors.ink, fontSize: 15.5, fontWeight: "700" },
  all: { height: 40, justifyContent: "center" },
  allText: { color: colors.accent, fontSize: 14, fontWeight: "700" },
  actions: { flex: 1, flexDirection: "row", paddingHorizontal: 6 },
  action: { flex: 1, alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 3, paddingBottom: 4 },
  off: { opacity: 0.35 },
  actionText: { color: colors.soft, fontSize: 11.5, fontWeight: "600" },
});
