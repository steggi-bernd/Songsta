/** What a song's menu offers, and the download buttons of a song and of a whole list. */
import { ArrowDown, AudioWaveform, CircleArrowDown, Disc3, DiscAlbum, ListChecks, ListPlus, ListStart, Speaker, Split, Undo2, User, Volume2, VolumeX, type LucideIcon } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { create } from "zustand";
import { albumKeyOf } from "../playingFrom";
import { leadArtist, plural, type Track } from "../shared";
import { useAlbumEdits, usePutOnAlbum } from "../stores/albumEdits";
import { useConnection } from "../stores/connection";
import { downloadOf, percentOf, useDownloads } from "../stores/downloads";
import { listDownloads, takeListOff } from "../stores/keptLists";
import { useLibrary } from "../stores/library";
import { usePlayer } from "../stores/player";
import { usePlaylists } from "../stores/playlists";
import { showDialog, toast } from "../stores/popups";
import { rowsOf, useSelection } from "../stores/selection";
import { sharedSoundOf } from "../stores/soundShare";
import { canPlay, deviceName, startOwnMusicOn, useZones } from "../stores/zones";
import { colors } from "../theme";
import { toggleMuted } from "../undo";
import { MenuSheet, type SheetRow } from "./Sheet";
import type { RowList } from "./SwipeRow";
import { Cover } from "./ui";
import { T } from "../shared";

interface MenuExtra {
  label: string;
  Icon?: LucideIcon;
  run(): void;
}

interface SongMenuState {
  track: Track | null;
  /** the list its row stands in: several can be picked there */
  list: RowList | null;
  extras: MenuExtra[];
  /** a playlist's song this library doesn't have: only the extras apply */
  plain: boolean;
  /** to a page in the tab that's showing: the bottom bar knows which that is */
  goTo: ((screen: string, params: object) => void) | null;
  open(track: Track, options?: { extras?: MenuExtra[]; plain?: boolean; list?: RowList }): void;
  close(): void;
}

export const useSongMenu = create<SongMenuState>((set) => ({
  track: null,
  list: null,
  extras: [],
  plain: false,
  goTo: null,
  open: (track, options) => set({ track, list: options?.list ?? null, extras: options?.extras ?? [], plain: !!options?.plain }),
  close: () => set({ track: null, list: null, extras: [], plain: false }),
}));

const DOWNLOAD_LABEL = { kept: T("Remove download"), loading: T("Stop downloading"), wifi: T("Stop waiting for Wi-Fi"), failed: T("Try downloading again") } as const;

/** On mobile data the question comes up at once: nothing that silently waits for a Wi-Fi nobody has in mind. */
export function startDownload(tracks: Track[]): void {
  const { add, overMobile, setOverMobile, quality } = useDownloads.getState();
  if (!useConnection.getState().metered || overMobile) {
    add(tracks);
    return;
  }
  showDialog(
    T("You're on mobile data"),
    quality === "original" ? T("Downloading the files themselves takes about 10 MB a minute of music, or wait for Wi-Fi.") : T("Downloading takes about 1.5 MB a minute of music, or wait for Wi-Fi."),
    [
      { text: T("Wait for Wi-Fi"), onPress: () => add(tracks) },
      {
        text: T("Use mobile data"),
        onPress: () => {
          setOverMobile(true);
          add(tracks);
        },
      },
    ],
    { cancelable: true }
  );
}

/** One song's download, the same words wherever it is offered. */
export function useDownloadAction(track: Track | null | undefined): { label: string; run(): void } | null {
  const state = useDownloads((s) => (track ? downloadOf(s, track.id) : null));
  if (!track || track.localPath) return null;
  const { remove } = useDownloads.getState();
  return {
    label: state ? DOWNLOAD_LABEL[state] : T("Download"),
    run: () => (state === "kept" || state === "loading" || state === "wifi" ? remove([track]) : startDownload([track])),
  };
}

export function SongMenu() {
  const { track, list, extras, plain, goTo, close } = useSongMenu();
  const download = useDownloadAction(track);
  const albumKey = track ? albumKeyOf(track) : null;
  const handPut = useAlbumEdits((s) => !!track && !!s.songs[track.id]);
  const muted = useLibrary((s) => !!track && s.muted.has(track.id));
  const [playOn, setPlayOn] = useState<Track | null>(null);
  const found = useZones((s) => s.found);
  const names = useZones((s) => s.names);
  const playable = found.filter(canPlay);
  const branch = track ? usePlayer.getState().branches.find((b) => b.trackId === track.id) : undefined;
  const rows: SheetRow[] = [];
  if (track && !plain) {
    if (download) rows.push({ label: download.label, Icon: CircleArrowDown, run: download.run });
    rows.push({ label: T("Add to playlist"), Icon: ListPlus, run: () => usePlaylists.getState().setPicking([track]) });
    rows.push({
      label: T("Add to queue"),
      Icon: ListStart,
      run: () => {
        const inLine = usePlayer.getState().addToQueue([track]);
        toast(inLine > 1 ? T("Added to queue, after {count}", { count: plural(inLine - 1, T("other song"), T("other songs")) }) : T("Plays next"));
      },
    });
    if (branch) {
      rows.push({
        label: T("Undo branch"),
        Icon: Undo2,
        run: () => {
          usePlayer.getState().cancelBranch(branch.name);
          toast(T("Branch taken back"));
        },
      });
    }
    if (playable.length > 0) rows.push({ label: T("Play on a device"), Icon: Speaker, run: () => setPlayOn(track) });
    if (albumKey) rows.push({ label: T("Go to album"), Icon: Disc3, run: () => goTo?.("Album", { albumKey }) });
    // As on the computer: a song whose tags name no album goes on one by hand, and comes off again.
    if (handPut) {
      rows.push({
        label: T("Take off this album"),
        Icon: Split,
        run: () => {
          useAlbumEdits.getState().clearSongs([track.id]);
          toast(T("{n} {value} without an album again", { n: 1, value: T("song is") }));
        },
      });
    } else if (!albumKey) rows.push({ label: T("Put on an album…"), Icon: DiscAlbum, run: () => usePutOnAlbum.getState().open(track) });
    rows.push({ label: T("Go to artist"), Icon: User, run: () => goTo?.("Artist", { name: leadArtist(track.artist) }) });
    // Songs that sound like this one, by tempo and key — once the computer has measured it.
    if (sharedSoundOf(track)) rows.push({ label: T("Sounds like"), Icon: AudioWaveform, run: () => goTo?.("SoundsLike", { id: track.id }) });
    rows.push({ label: muted ? T("Play again (unmute)") : T("Mute song"), Icon: muted ? Volume2 : VolumeX, run: () => toggleMuted(track) });
  }
  for (const extra of extras) rows.push(extra);
  // Several at once, starting with this one; a playlist's song this library lacks can only be taken out of it.
  if (track && list && (!plain || list.playlistId) && rowsOf(list).length > 1) rows.push({ label: T("Select several"), Icon: ListChecks, run: () => useSelection.getState().start(list, track) });
  return (
    <>
      <MenuSheet visible={!!track} art={track ? <Cover uri={track.thumb} size={46} /> : undefined} title={track?.title} subtitle={track?.artist} rows={rows} onClose={close} />
      <MenuSheet
        visible={!!playOn}
        title={T("Play on")}
        subtitle={playOn?.title}
        rows={playable.map((d) => ({
          label: deviceName(d, names),
          Icon: Speaker,
          run: () => {
            if (playOn) void startOwnMusicOn([d], [playOn]);
          },
        }))}
        onClose={() => setPlayOn(null)}
      />
    </>
  );
}

/** How far a song is: a ring that closes around the arrow. */
function DownloadRing({ size, part }: { size: number; part: number }) {
  const stroke = Math.max(2, size / 11);
  const radius = (size - stroke) / 2;
  const around = 2 * Math.PI * radius;
  const middle = size / 2;
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={middle} cy={middle} r={radius} stroke={colors.hairline} strokeWidth={stroke} fill="none" />
        <Circle
          cx={middle}
          cy={middle}
          r={radius}
          stroke={colors.accent}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${around * part} ${around}`}
          fill="none"
          transform={`rotate(-90 ${middle} ${middle})`}
        />
      </Svg>
      <ArrowDown size={size * 0.55} color={colors.accent} />
    </View>
  );
}

/** One song's arrow: nothing said in words. It also takes the song off again. */
export function SongDownloadButton({ track, size = 24, style }: { track: Track; size?: number; style?: ViewStyle }) {
  const state = useDownloads((s) => downloadOf(s, track.id));
  const percent = useDownloads((s) => percentOf(s, track.id));
  const { remove } = useDownloads.getState();
  if (track.localPath) return null;
  return (
    <Pressable
      accessibilityLabel={state ? DOWNLOAD_LABEL[state] : T("Download")}
      onPress={() => {
        if (state === "kept") {
          showDialog(T("Remove this download?"), T("“{title}” goes from this phone. It stays on your server.", { title: track.title }), [
            { text: T("Cancel"), style: "cancel" },
            { text: T("Remove"), style: "destructive", onPress: () => remove([track]) },
          ]);
        } else if (state === "loading" || state === "wifi") remove([track]);
        else startDownload([track]);
      }}
      style={[styles.button, style]}
    >
      {state === "loading" && percent !== null && percent >= 0 ? (
        <DownloadRing size={size} part={percent / 100} />
      ) : (
        <CircleArrowDown
          size={size}
          color={state === "kept" ? colors.onAccent : state === "failed" ? "#FF9D9D" : state ? colors.accent : colors.ink}
          fill={state === "kept" ? colors.accent : "transparent"}
        />
      )}
    </Pressable>
  );
}

/** What a whole list's download offers right now, and does: on the phone with it, or off again after a question. Null when all of it is the phone's own files. */
export function listDownload(tracks: Track[], list: string | undefined): { label: string; run(): void } | null {
  if (!tracks.some((t) => !t.localPath)) return null;
  const { kept, loading, keepList } = useDownloads.getState();
  const all = tracks.every((t) => !!kept[t.id]);
  const coming = !all && tracks.some((t) => loading[t.id] && !loading[t.id].failed);
  if (!all && !coming) {
    return {
      label: T("Download"),
      run: () => {
        if (list) keepList(list);
        startDownload(tracks);
      },
    };
  }
  return {
    label: all ? T("Remove download") : T("Stop downloading"),
    run: () => {
      // What another downloaded list has stays on the phone (stores/keptLists.ts).
      const { going, staying } = listDownloads(list, tracks);
      const body = [
        going.length ? T("{count} from this phone. They stay on your server.", { count: plural(going.length, T("song"), T("songs")) }) : "",
        staying.length === 1 ? T("1 song stays, because it's on another downloaded list too.") : "",
        staying.length > 1 ? T("{count} songs stay, because they're on other downloaded lists too.", { count: staying.length }) : "",
      ]
        .filter(Boolean)
        .join(" ");
      showDialog(all ? T("Remove these downloads?") : T("Stop these downloads?"), body, [
        { text: T("Cancel"), style: "cancel" },
        { text: T("Remove"), style: "destructive", onPress: () => takeListOff(list, tracks) },
      ]);
    },
  };
}

/** All of a list on the phone: the arrow fills up as its songs arrive. */
export function DownloadButton({ tracks, list, size = 24, style }: { tracks: Track[]; /** which list this is: it then stays whole */ list?: string; size?: number; style?: ViewStyle }) {
  const counts = useDownloads((s) => {
    let kept = 0;
    let loading = 0;
    for (const t of tracks) {
      if (s.kept[t.id]) kept += 1;
      else if (s.loading[t.id] && !s.loading[t.id].failed) loading += 1;
    }
    return `${kept}/${loading}`;
  });
  const [kept, loading] = counts.split("/").map(Number);
  const all = tracks.length > 0 && kept === tracks.length;
  const label = all ? T("Remove download") : loading ? T("Downloading") : T("Download");
  return (
    <Pressable accessibilityLabel={label} onPress={() => listDownload(tracks, list)?.run()} style={[styles.button, style]}>
      <CircleArrowDown size={size} color={all ? colors.onAccent : loading ? colors.accent : colors.ink} fill={all ? colors.accent : "transparent"} />
      {!!loading && (
        <Text style={styles.count}>
          {kept}/{tracks.length}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minWidth: 44, height: 44 },
  count: { color: colors.accent, fontSize: 12, fontWeight: "600" },
});
