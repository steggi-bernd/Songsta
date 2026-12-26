/**
 * Devices: a small smart-home room for everything that can make sound. A press on
 * a tile moves the music there; the plus lets it play along; its menu gives it
 * music of its own. What's playing stands on top as cards, with its volume per
 * device. Your other devices with Songsta share one stream: this page steers it,
 * "This phone" brings it here, and that tile's menu starts a second one. Home
 * Assistant's rooms play together with any of them (stores/rooms.ts). Bluetooth
 * is Android's own list: no app can connect those by itself.
 */
import { useNavigation } from "@react-navigation/native";
import { LinearGradient } from "expo-linear-gradient";
import { PullDownToClose } from "../components/PullDownToClose";
import { Bluetooth, Cable, Check, ChevronDown, CircleStop, Crosshair, Headphones, Heart, Laptop, Link2, ListChecks, ListMusic, Minus, MoreHorizontal, Pause, Pencil, Play, Plus, Power, RefreshCw, Search, SkipBack, SkipForward, Smartphone, Speaker, Split, Timer, Trash2, Tv, Volume2, X, type LucideIcon } from "lucide-react-native";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ActivityIndicator, FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaFrame, useSafeAreaInsets } from "react-native-safe-area-context";
import Player, { type SoundOutput } from "../../modules/media3-player";
import { NameDialog } from "../components/PlaylistSheets";
import { MenuSheet, SheetFrame, SheetHead, SheetRows, type SheetRow } from "../components/Sheet";
import { Cover, CoverGrid, SearchField } from "../components/ui";
import { VolumeBar } from "../components/VolumeBar";
import { canSwitchOff, inputCode, inputName, looksLikeATv, matchesQuery, PLAY_AHEAD_MAX_MS, PLAY_AHEAD_STEP_MS, plural, RECEIVER_INPUTS, ROOM_AHEAD_MAX_MS, ROOM_AHEAD_STEP_MS, type RemoteDevice, type Track } from "../shared";
import { isAround, useDevices } from "../stores/devices";
import { likedSongIds, useLibrary } from "../stores/library";
import { endSecondStream, startSecondStream, tellDevice, usePlayer } from "../stores/player";
import { playlistTracks, usePlaylists } from "../stores/playlists";
import { showDialog, toast, useOverBottomBar } from "../stores/popups";
import { joinRoom, leaveAllRooms, leaveRoom, namesOf, pickMusicOn, playingOn, playTogether, roomName, roomsOn, startOn, type DeviceChoice } from "../stores/rooms";
import { feel, useSettings } from "../stores/settings";
import {
  addDeviceByAddress,
  canPlay,
  cancelPairing,
  deviceName,
  finishPairing,
  forgetDevice,
  keepDeviceOn,
  looksLikeTv,
  moveMusicHere,
  moveMusicTo,
  playAlong,
  plugInto,
  plugIntoWhereItIs,
  renameDevice,
  scanDevices,
  sendMusicToDevice,
  startPairing,
  stopPlayingAlong,
  switchDeviceOff,
  THIS_PHONE,
  unplug,
  useZones,
  zoneNext,
  zonePrevious,
  zoneStop,
  zoneToggle,
  zoneVolume,
  type FoundDevice,
  type ZoneView,
} from "../stores/zones";
import { colors } from "../theme";
import { T } from "../shared";

const SIDE = 16;
const GAP = 10;
/** Inside a room's card. */
const ROOM_PAD = 10;

const iconOf = (d: FoundDevice): LucideIcon => (looksLikeTv(d) ? Tv : d.kind === "echo" ? Bluetooth : Speaker);

function SmallButton({ label, onPress, color, children }: { label: string; onPress: () => void; color?: string; children: ReactNode }) {
  return (
    <Pressable onPress={onPress} accessibilityLabel={label} hitSlop={6} style={({ pressed }) => [styles.small, pressed && { backgroundColor: color ? "rgba(0,0,0,0.12)" : colors.chip }]}>
      {children}
    </Pressable>
  );
}

function Tick({ on }: { on: boolean }) {
  return <View style={[styles.tick, on && styles.tickOn]}>{on && <Check size={16} color={colors.onAccent} strokeWidth={3} />}</View>;
}

/** A device, as a tile: filled while it's the one playing. */
function Tile({
  width,
  Icon,
  name,
  line,
  active,
  busy,
  dim,
  onPress,
  onLongPress,
  picked,
  corner,
}: {
  width: number;
  Icon: LucideIcon;
  name: string;
  line: string;
  active?: boolean;
  busy?: boolean;
  dim?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  /** choosing several: on or off, or null when it can't be one of them */
  picked?: boolean | null;
  corner?: ReactNode;
}) {
  const ink = active ? colors.onAccent : colors.ink;
  return (
    <Pressable
      onPress={() => {
        feel("tick");
        onPress();
      }}
      onLongPress={
        onLongPress &&
        (() => {
          feel("press");
          onLongPress();
        })
      }
      accessibilityLabel={`${name}. ${line}`}
      accessibilityState={picked === undefined || picked === null ? undefined : { checked: picked }}
      style={({ pressed }) => [styles.tile, { width, opacity: dim || picked === null ? 0.62 : 1 }, active && styles.tileActive, picked && styles.tilePicked, pressed && !active && styles.tilePressed]}
    >
      <View style={styles.tileTop}>
        <View style={[styles.tileIcon, active && styles.tileIconActive]}>{busy ? <ActivityIndicator size="small" color={ink} /> : <Icon size={20} color={ink} />}</View>
        {picked === true || picked === false ? (
          <View style={styles.tileCorner}>
            <Tick on={picked} />
          </View>
        ) : (
          corner && <View style={styles.tileCorner}>{corner}</View>
        )}
      </View>
      <Text numberOfLines={1} style={[styles.tileName, { color: ink }]}>
        {name}
      </Text>
      <Text numberOfLines={1} style={[styles.tileLine, { color: active ? "rgba(18,11,36,0.72)" : colors.dim }]}>
        {line}
      </Text>
    </Pressable>
  );
}

/** A receiver the music has left, counting down to switching off. */
function SwitchingOff() {
  const pending = useZones((s) => s.switchingOff);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!pending.length) return;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [pending.length]);
  return (
    <>
      {pending.map((d) => (
        <View key={d.id} style={styles.switchingOff}>
          <Power size={17} color={colors.ink} />
          <Text style={styles.switchingOffText}>{T("{name} switches off in {seconds} s", { name: d.name, seconds: Math.max(0, Math.ceil((d.at - Date.now()) / 1000)) })}</Text>
          <Pressable onPress={() => keepDeviceOn(d.id)} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.switchingOffKeep}>{T("Keep on")}</Text>
          </Pressable>
        </View>
      ))}
    </>
  );
}

/** What's playing on devices: a card per zone, its members with their own volume. */
function ZoneCard({ zone, onMenu }: { zone: ZoneView; onMenu: () => void }) {
  const ink = zone.main ? colors.onAccent : colors.ink;
  const isOn = zone.state === "playing" || zone.state === "loading";
  const names = zone.members.map((m) => m.name).join(" + ");
  const line = zone.error ?? (zone.song ? `${zone.state === "loading" ? T("Waiting for it to start · ") : ""}${zone.song.title} · ${zone.song.artist}` : T("Ready"));
  const fill = ink === colors.onAccent ? ink : "transparent";
  return (
    <View style={[styles.card, zone.main ? styles.cardMain : styles.cardOwn]}>
      <View style={styles.cardHead}>
        <View style={styles.cardText}>
          <Text numberOfLines={1} style={[styles.cardName, { color: ink }]}>
            {names}
          </Text>
          <Text numberOfLines={zone.error ? 3 : 1} style={[styles.cardLine, { color: zone.main ? "rgba(18,11,36,0.72)" : colors.dim }]}>
            {line}
          </Text>
        </View>
        <SmallButton label={T("More")} onPress={onMenu} color={ink}>
          <MoreHorizontal size={20} color={ink} />
        </SmallButton>
      </View>
      {!!zone.song && (
        <View style={styles.cardControls}>
          <Pressable onPress={() => zonePrevious(zone.id)} accessibilityLabel={T("Previous")} hitSlop={8} style={styles.cardButton}>
            <SkipBack size={22} color={ink} fill={ink === colors.ink ? ink : fill} />
          </Pressable>
          <Pressable onPress={() => zoneToggle(zone.id)} accessibilityLabel={isOn ? T("Pause") : T("Play")} hitSlop={8} style={[styles.cardPlay, { backgroundColor: ink }]}>
            {isOn ? <Pause size={20} color={zone.main ? colors.accent : colors.base} fill={zone.main ? colors.accent : colors.base} /> : <Play size={20} color={zone.main ? colors.accent : colors.base} fill={zone.main ? colors.accent : colors.base} />}
          </Pressable>
          <Pressable onPress={() => zoneNext(zone.id)} accessibilityLabel={T("Next")} hitSlop={8} style={styles.cardButton}>
            <SkipForward size={22} color={ink} fill={ink === colors.ink ? ink : fill} />
          </Pressable>
        </View>
      )}
      {zone.members.map((m) => (
        <View key={m.id} style={styles.memberRow}>
          <Volume2 size={16} color={ink} />
          {zone.members.length > 1 && (
            <Text numberOfLines={1} style={[styles.memberName, { color: ink }]}>
              {m.name}
            </Text>
          )}
          {m.volume === null ? (
            <Text style={[styles.noVolume, { color: zone.main ? "rgba(18,11,36,0.72)" : colors.dim }]}>{T("Volume on the device itself")}</Text>
          ) : (
            <VolumeBar value={m.volume} ink={ink} onChange={(v) => zoneVolume(zone.id, m.id, v)} />
          )}
          <SmallButton label={zone.members.length > 1 ? T("{name} stops playing along", { name: m.name }) : T("Stop playing on {name}", { name: m.name })} onPress={() => void stopPlayingAlong(zone.id, m.id)} color={ink}>
            <X size={18} color={ink} />
          </SmallButton>
        </View>
      ))}
    </View>
  );
}

/** The stream on another device with Songsta on it: shown and steered from here, its volume too. */
function FollowedCard() {
  const remote = usePlayer((s) => s.remote);
  const song = usePlayer((s) => s.queue[s.index]);
  const volume = usePlayer((s) => s.remoteVolume);
  const { toggle, next, previous, setRemoteVolume } = usePlayer.getState();
  if (!remote || !song) return null;
  const ink = colors.onAccent;
  const press = (run: () => void) => () => {
    feel("tick");
    run();
  };
  return (
    <View style={[styles.card, styles.cardMain]}>
      <View style={styles.cardHead}>
        <View style={styles.cardText}>
          <Text numberOfLines={1} style={[styles.cardName, { color: ink }]}>
            {remote.name}
          </Text>
          <Text numberOfLines={1} style={[styles.cardLine, { color: "rgba(18,11,36,0.72)" }]}>
            {song.title} · {song.artist}
          </Text>
        </View>
      </View>
      <View style={styles.cardControls}>
        <Pressable onPress={press(previous)} accessibilityLabel={T("Previous")} hitSlop={8} style={styles.cardButton}>
          <SkipBack size={22} color={ink} fill={ink} />
        </Pressable>
        <Pressable onPress={press(toggle)} accessibilityLabel={remote.playing ? T("Pause") : T("Play")} hitSlop={8} style={[styles.cardPlay, { backgroundColor: ink }]}>
          {remote.playing ? <Pause size={20} color={colors.accent} fill={colors.accent} /> : <Play size={20} color={colors.accent} fill={colors.accent} />}
        </Pressable>
        <Pressable onPress={press(next)} accessibilityLabel={T("Next")} hitSlop={8} style={styles.cardButton}>
          <SkipForward size={22} color={ink} fill={ink} />
        </Pressable>
      </View>
      {volume !== null && (
        <View style={styles.memberRow}>
          <Volume2 size={16} color={ink} />
          <VolumeBar value={volume} ink={ink} onChange={setRemoteVolume} />
        </View>
      )}
    </View>
  );
}

/** What was set on a room's volume stays until the room says it itself. */
const VOLUME_HELD_MS = 1500;

/** A room's own volume, beside the others with the same music. */
function RoomVolume({ id, value, ink }: { id: string; value: number; ink: string }) {
  const [held, setHeld] = useState<{ level: number } | null>(null);
  useEffect(() => {
    if (!held) return;
    const timer = setTimeout(() => setHeld(null), VOLUME_HELD_MS);
    return () => clearTimeout(timer);
  }, [held]);
  return (
    <VolumeBar
      value={held?.level ?? value}
      ink={ink}
      onChange={(level) => {
        setHeld({ level });
        tellDevice(id, { action: "volume", level });
      }}
    />
  );
}

/**
 * A room of Home Assistant's (mockup p-ha-b2, B1): what plays there with its buttons, or its speakers and "Choose
 * music". With the music of this phone, or of the device it shows, it has its own volume and can stop playing along.
 */
function RoomCard({
  area,
  speakers,
  width,
  withMusic,
  busy,
  choosing,
  onPick,
  onHold,
  onMusic,
  onJoin,
  onLeave,
  onMenu,
}: {
  area: string;
  speakers: RemoteDevice[];
  width: number;
  /** the rooms with the music this phone plays, or shows */
  withMusic: readonly string[];
  busy: boolean;
  /** choosing several: the ones ticked */
  choosing: ReadonlySet<string> | null;
  onPick: (d: RemoteDevice) => void;
  onHold: (d: RemoteDevice) => void;
  onMusic: () => void;
  onJoin: () => void;
  onLeave: (d: RemoteDevice) => void;
  onMenu: () => void;
}) {
  const remote = usePlayer((s) => s.remote);
  const shownSong = usePlayer((s) => s.queue[s.index]);
  const playsHere = usePlayer((s) => s.playWhenReady);
  const remoteVolume = usePlayer((s) => s.remoteVolume);
  const byId = useLibrary((s) => s.byId);
  const press = (run: () => void) => () => {
    feel("tick");
    run();
  };
  const along = speakers.filter((d) => withMusic.includes(d.id));
  // Its own music has its buttons here: shown by this phone, that one's steer it; playing by itself, a word for it.
  const there = speakers.find((d) => d.id === remote?.id && d.presence.track) ?? (along.length ? undefined : speakers.find((d) => d.presence.playing && d.presence.track));
  const followed = !!there && there.id === remote?.id;
  const on = !!there || along.length > 0;
  const lit = on && !choosing;
  const ink = lit ? colors.onAccent : colors.ink;
  const dim = lit ? "rgba(18,11,36,0.72)" : colors.dim;
  const others = speakers.filter((d) => d !== there && !along.includes(d));
  const speakerName = (d: RemoteDevice): string => d.presence.room?.player || d.presence.name;
  const missing = along.some((d) => d.presence.room?.missing);
  const oneOfSeveral = along.length > 0 && (remote?.kind !== "room" || withMusic.length > 1);
  // Its own song, paused, while music plays here: it's more likely wanted for that.
  const music = remote ? remote.playing : playsHere;
  const canJoin = !on && !!shownSong && (music || !speakers.some((d) => d.presence.track));

  const head = (
    <View style={styles.roomHead}>
      <Text numberOfLines={1} style={[styles.roomName, { color: ink }]}>
        {area}
      </Text>
      {on && (
        <Text numberOfLines={1} style={[styles.roomPlayer, { color: ink }]}>
          {[...new Set([...(there ? [there] : []), ...along])].map(speakerName).join(" + ")}
        </Text>
      )}
      {choosing ? (
        speakers.length === 1 && (
          <View style={styles.roomCorner}>
            <Tick on={choosing.has(speakers[0].id)} />
          </View>
        )
      ) : (
        <View style={styles.roomCorner}>
          {busy ? (
            <View style={styles.small}>
              <ActivityIndicator size="small" color={ink} />
            </View>
          ) : (
            canJoin && (
              <SmallButton label={T("{deviceName} plays along", { deviceName: area })} onPress={press(onJoin)}>
                <Plus size={18} color={ink} />
              </SmallButton>
            )
          )}
          <SmallButton label={T("More about {deviceName}", { deviceName: area })} onPress={press(onMenu)} color={lit ? ink : undefined}>
            <MoreHorizontal size={18} color={ink} />
          </SmallButton>
        </View>
      )}
    </View>
  );

  const chips = (list: RemoteDevice[]): ReactNode =>
    list.length > 0 && (
      <View style={styles.roomChips}>
        {list.map((d) => {
          const name = speakerName(d);
          const off = d.presence.room?.state === "off" || d.presence.room?.state === "unavailable";
          const ticked = !!choosing?.has(d.id);
          const several = !!choosing && speakers.length > 1;
          const chipInk = ticked && several ? colors.onAccent : ink;
          return (
            <Pressable
              key={d.id}
              onPress={press(() => (choosing ? onPick(d) : void sendMusicToDevice(d.id, roomName(d.id))))}
              onLongPress={() => onHold(d)}
              accessibilityLabel={d.presence.name}
              accessibilityState={choosing ? { checked: ticked } : undefined}
              style={[styles.roomChip, lit && styles.roomChipLit, ticked && several && styles.roomChipOn]}
            >
              {several ? (
                ticked ? <Check size={14} color={chipInk} strokeWidth={3} /> : <Plus size={14} color={chipInk} />
              ) : /\b(?:tv|cast|chromecast|fernseher)\b/i.test(name) ? (
                <Tv size={14} color={chipInk} />
              ) : (
                <Speaker size={14} color={chipInk} />
              )}
              <Text numberOfLines={1} style={[styles.roomChipText, { color: chipInk }]}>
                {off ? `${name} · ${T("Off")}` : name}
              </Text>
            </Pressable>
          );
        })}
      </View>
    );

  let body: ReactNode;
  if (there?.presence.track) {
    const wire = there.presence.track;
    const song = followed && shownSong ? shownSong : byId.get(wire.id);
    const playing = followed ? !!remote?.playing : there.presence.playing;
    const { toggle, next, previous } = usePlayer.getState();
    const line = [there.presence.context, there.presence.room?.by === "voice" ? T("by voice") : ""].filter(Boolean).join(" · ");
    body = (
      <>
        <View style={styles.roomSong}>
          <Cover uri={song?.thumb} size={44} radius={6} />
          <View style={styles.cardText}>
            <Text numberOfLines={1} style={[styles.cardName, { color: ink }]}>
              {wire.title}
            </Text>
            <Text numberOfLines={1} style={[styles.cardLine, { color: dim }]}>
              {line || wire.artist}
            </Text>
          </View>
        </View>
        <View style={styles.cardControls}>
          <Pressable onPress={press(followed ? previous : () => tellDevice(there.id, { action: "previous" }))} accessibilityLabel={T("Previous")} hitSlop={8} style={styles.cardButton}>
            <SkipBack size={22} color={ink} fill={ink} />
          </Pressable>
          <Pressable onPress={press(followed ? toggle : () => tellDevice(there.id, { action: playing ? "pause" : "play" }))} accessibilityLabel={playing ? T("Pause") : T("Play")} hitSlop={8} style={[styles.cardPlay, { backgroundColor: ink }]}>
            {playing ? <Pause size={20} color={lit ? colors.accent : colors.base} fill={lit ? colors.accent : colors.base} /> : <Play size={20} color={lit ? colors.accent : colors.base} fill={lit ? colors.accent : colors.base} />}
          </Pressable>
          <Pressable onPress={press(followed ? next : () => tellDevice(there.id, { action: "next" }))} accessibilityLabel={T("Next")} hitSlop={8} style={styles.cardButton}>
            <SkipForward size={22} color={ink} fill={ink} />
          </Pressable>
        </View>
      </>
    );
  }
  const card = (
    <>
      {head}
      {body}
      {missing && <Text style={[styles.cardLine, { color: dim }]}>{T("This song isn't on your server: silent here")}</Text>}
      {along.map((d) => {
        const own = d.id === remote?.id;
        const volume = own ? remoteVolume : (d.presence.volume ?? null);
        return (
          <View key={d.id} style={styles.memberRow}>
            <Volume2 size={16} color={ink} />
            {speakers.length > 1 && (
              <Text numberOfLines={1} style={[styles.memberName, { color: ink }]}>
                {speakerName(d)}
              </Text>
            )}
            {volume === null ? (
              <Text style={[styles.noVolume, { color: dim }]}>{T("Volume on the device itself")}</Text>
            ) : own ? (
              <VolumeBar value={volume} ink={ink} onChange={usePlayer.getState().setRemoteVolume} />
            ) : (
              <RoomVolume id={d.id} value={volume} ink={ink} />
            )}
            {/* Choosing, the tick says it. */}
            {oneOfSeveral &&
              (choosing ? (
                <View style={styles.small} />
              ) : (
                <SmallButton label={T("{name} stops playing along", { name: roomName(d.id) })} onPress={press(() => onLeave(d))} color={ink}>
                  <X size={18} color={ink} />
                </SmallButton>
              ))}
          </View>
        );
      })}
      {chips(choosing && speakers.length > 1 ? speakers : others)}
      {!on && (
        <Pressable onPress={press(onMusic)} accessibilityRole="button" style={[styles.roomButton, !!choosing && styles.roomButtonOff]}>
          <Play size={14} color={colors.base} fill={colors.base} />
          <Text style={styles.roomButtonText}>{T("Choose music")}</Text>
        </Pressable>
      )}
    </>
  );
  const ticked = !!choosing && speakers.some((d) => choosing.has(d.id));
  return (
    <Pressable
      onPress={choosing ? press(() => onPick(speakers[0])) : undefined}
      onLongPress={() => {
        feel("press");
        onHold(speakers[0]);
      }}
      accessibilityState={choosing ? { checked: ticked } : undefined}
      style={[styles.card, lit ? styles.cardMain : styles.roomIdle, ticked && styles.cardPicked, { width }]}
    >
      {/* Choosing: a tap anywhere on the card ticks it. With several speakers in the room, each has its own. */}
      <View pointerEvents={choosing && speakers.length === 1 ? "none" : "auto"}>{card}</View>
    </Pressable>
  );
}

/** What a device, or several, should play: without leaving this page. */
function MusicSheet({ choice, onClose, onPicked, onBrowse }: { choice: DeviceChoice; onClose: () => void; onPicked: () => void; onBrowse: () => void }) {
  const insets = useSafeAreaInsets();
  const data = useLibrary((s) => s.data);
  const shownTracks = useLibrary((s) => s.tracks);
  const byId = useLibrary((s) => s.byId);
  const albums = useLibrary((s) => s.albums);
  const playlists = usePlaylists((s) => s.playlists);
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const [query, setQuery] = useState("");
  const rows = useMemo(() => {
    const wanted = (name: string): boolean => !query.trim() || name.toLowerCase().includes(query.trim().toLowerCase());
    const out: { key: string; title: string; line: string; tracks: Track[]; art: ReactNode }[] = [];
    if (queue.length && !query.trim()) {
      out.push({ key: "queue", title: T("What's playing now"), line: T("The same list, from this song on"), tracks: queue.slice(index), art: <View style={styles.sheetIcon}><ListMusic size={22} color={colors.accent} /></View> });
    }
    const liked = likedSongIds(data.favorites, byId).map((id) => byId.get(id)).filter((t): t is Track => !!t);
    if (liked.length && wanted(T("Liked Songs"))) out.push({ key: "liked", title: T("Liked Songs"), line: plural(liked.length, T("song"), T("songs")), tracks: liked, art: <View style={styles.sheetIcon}><Heart size={22} color={colors.accent} fill={colors.accent} /></View> });
    for (const p of playlists) {
      const tracks = playlistTracks(p).filter((t) => !t.missing);
      if (tracks.length && wanted(p.name)) out.push({ key: p.id, title: p.name, line: T("Playlist · {count}", { count: plural(tracks.length, T("song"), T("songs")) }), tracks, art: <CoverGrid tracks={tracks} size={48} cover={p.cover} /> });
    }
    for (const a of albums) if (wanted(a.title) || wanted(a.artist)) out.push({ key: a.key, title: a.title, line: T("Album · {artist}", { artist: a.artist }), tracks: a.tracks, art: <Cover uri={a.thumb} size={48} /> });
    // Songs by name, once somebody is looking for one.
    if (query.trim()) for (const t of shownTracks) if (matchesQuery(t, query)) out.push({ key: t.id, title: t.title, line: T("Song · {artist}", { artist: t.artist }), tracks: [t], art: <Cover uri={t.thumb} size={48} /> });
    return out;
  }, [query, queue, index, data, shownTracks, byId, albums, playlists]);
  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={[styles.musicSheet, { paddingTop: insets.top + 6 }]}>
        <View style={styles.musicHead}>
          <Pressable onPress={onClose} accessibilityLabel={T("Close")} hitSlop={8} style={styles.headerButton}>
            <X size={24} color={colors.ink} />
          </Pressable>
          <Text numberOfLines={2} style={styles.musicTitle}>{T("Music for {label}", { label: namesOf(choice, T("this phone")) })}
          </Text>
        </View>
        <SearchField value={query} onChange={setQuery} placeholder={T("Albums, playlists, songs")} style={styles.musicSearch} />
        <FlatList
          data={rows}
          keyExtractor={(r) => r.key}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
          ListHeaderComponent={
            <Pressable onPress={onBrowse} style={styles.musicRow}>
              <View style={styles.sheetIcon}>
                <Search size={22} color={colors.ink} />
              </View>
              <View style={styles.musicText}>
                <Text style={styles.musicRowTitle}>{T("Look through the whole library")}</Text>
                <Text style={styles.musicRowLine}>{T("Whatever you start next plays there")}</Text>
              </View>
            </Pressable>
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() => {
                onPicked();
                startOn(choice, { tracks: item.tracks, context: item.key === "queue" ? "" : item.title });
              }}
              style={styles.musicRow}
            >
              {item.art}
              <View style={styles.musicText}>
                <Text numberOfLines={1} style={styles.musicRowTitle}>
                  {item.title}
                </Text>
                <Text numberOfLines={1} style={styles.musicRowLine}>
                  {item.line}
                </Text>
              </View>
            </Pressable>
          )}
        />
      </View>
    </Modal>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.grid}>{children}</View>
    </View>
  );
}

function outputLine(output: SoundOutput): string {
  if (output.kind === "phone") return T("Speaker");
  return output.name || (output.kind === "bluetooth" ? T("Bluetooth") : output.kind === "wired" ? T("Headphones") : "TV");
}

/** Where a device is plugged in: which receiver, already chosen when there's only one, then which of its inputs. */
function PlugSheet({ device, receivers, onPair, onClose }: { device: FoundDevice | null; receivers: FoundDevice[]; onPair: (d: FoundDevice) => void; onClose: () => void }) {
  const names = useZones((s) => s.names);
  const link = useSettings((s) => s.deviceLinks).find((l) => l.device === device?.id);
  const paired = useSettings((s) => s.pairedTvs).includes(device?.id ?? "");
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => setPicked(null), [device]);
  const receiverId = picked ?? link?.receiver ?? receivers[0]?.id;
  const receiver = receivers.find((r) => r.id === receiverId);
  const chosen = link && link.receiver === receiverId ? inputCode(link.input) : null;
  const rows: SheetRow[] = [];
  if (device && receiver) {
    rows.push({ label: T("The input it's on right now"), Icon: Crosshair, run: () => void plugIntoWhereItIs(device, receiver) });
    for (const i of RECEIVER_INPUTS) rows.push({ label: i.name, active: chosen === i.code, run: () => plugInto(device, receiver, i.code) });
    if (chosen && !RECEIVER_INPUTS.some((i) => i.code === chosen)) rows.push({ label: inputName(chosen), active: true, run: () => plugInto(device, receiver, chosen) });
    if (looksLikeATv(device)) rows.push({ label: paired ? T("Pair again") : T("Pair {device} to switch it off", { device: deviceName(device, names) }), Icon: Power, run: () => onPair(device) });
    if (link) rows.push({ label: T("Not plugged in there"), Icon: CircleStop, danger: true, run: () => unplug(device.id) });
  }
  return (
    <SheetFrame visible={!!device} onClose={onClose}>
      <SheetHead title={device ? T("Where is {device} plugged in?", { device: deviceName(device, names) }) : ""} />
      <Text style={styles.plugLabel}>{T("Receiver")}</Text>
      <View style={styles.plugChips}>
        {receivers.map((r) => (
          <Pressable key={r.id} onPress={() => setPicked(r.id)} accessibilityState={{ selected: r.id === receiverId }} style={[styles.plugChip, r.id === receiverId && styles.plugChipOn]}>
            {r.id === receiverId && <Check size={15} color={colors.base} strokeWidth={3} />}
            <Text style={[styles.plugChipText, r.id === receiverId && styles.plugChipTextOn]}>{deviceName(r, names)}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.plugLabel}>{T("Input")}</Text>
      <SheetRows rows={rows} onClose={onClose} />
    </SheetFrame>
  );
}

function playAheadText(ms: number): string {
  if (!ms) return T("On time");
  return ms > 0 ? T("{ms} ms earlier", { ms }) : T("{ms} ms later", { ms: -ms });
}

/** How far ahead a speaker or a room plays when several play together, set by hand: both ways, in steps. */
function TimingSheet({ name, ms, max, step, note, onSet, onClose }: { name: string | null; ms: number; max: number; step: number; note: string; onSet: (ms: number) => void; onClose: () => void }) {
  const to = (value: number): void => {
    feel("tick");
    onSet(Math.max(-max, Math.min(max, value)));
  };
  return (
    <SheetFrame visible={name !== null} onClose={onClose}>
      <SheetHead title={name !== null ? T("Timing of {device}", { device: name }) : ""} />
      <Text style={styles.timingText}>{T("When several devices play together and {device} sounds behind the others, play it earlier. If it's ahead, play it later.", { device: name ?? "" })}</Text>
      <View style={styles.timingRow}>
        <Pressable accessibilityRole="button" accessibilityLabel={T("Later")} disabled={ms <= -max} onPress={() => to(ms - step)} style={styles.timingStep}>
          <Minus size={24} color={colors.ink} />
        </Pressable>
        <Text style={styles.timingValue} accessibilityLiveRegion="polite">
          {playAheadText(ms)}
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel={T("Earlier")} disabled={ms >= max} onPress={() => to(ms + step)} style={styles.timingStep}>
          <Plus size={24} color={colors.ink} />
        </Pressable>
      </View>
      <View style={styles.timingEnds} importantForAccessibility="no-hide-descendants">
        <Text style={styles.timingEnd}>{T("Later")}</Text>
        <Text style={styles.timingEnd}>{T("Earlier")}</Text>
      </View>
      <Text style={styles.timingNote}>{note}</Text>
      {/* Always there: the sheet doesn't grow under the finger after the first step. */}
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: ms === 0 }} disabled={ms === 0} onPress={() => to(0)} style={[styles.timingReset, ms === 0 && styles.timingResetOff]}>
        <Text style={styles.timingResetText}>{T("Back to on time")}</Text>
      </Pressable>
    </SheetFrame>
  );
}

export function DevicesScreen() {
  const nav = useNavigation<any>();
  useOverBottomBar();
  const insets = useSafeAreaInsets();
  const { width } = useSafeAreaFrame();
  const found = useZones((s) => s.found);
  const scanning = useZones((s) => s.scanning);
  const noWifi = useZones((s) => s.noWifi);
  const busy = useZones((s) => s.connecting);
  const names = useZones((s) => s.names);
  const zones = useZones((s) => s.zones);
  const deviceLinks = useSettings((s) => s.deviceLinks);
  const pairedTvs = useSettings((s) => s.pairedTvs);
  const [plugging, setPlugging] = useState<FoundDevice | null>(null);
  const [timing, setTiming] = useState<FoundDevice | null>(null);
  /** a room's timing, as set here until the room says it itself */
  const [roomTiming, setRoomTiming] = useState<{ id: string; ms: number } | null>(null);
  const playAhead = useSettings((s) => s.playAhead);
  const setPlayAhead = (id: string, ms: number): void => {
    const { [id]: _, ...rest } = useSettings.getState().playAhead;
    useSettings.getState().change({ playAhead: ms ? { ...rest, [id]: ms } : rest });
  };
  const timingRow = (d: FoundDevice): SheetRow => ({ label: playAhead[d.id] ? T("Timing: {value}", { value: playAheadText(playAhead[d.id]) }) : T("Fine-tune timing"), Icon: Timer, run: () => setTiming(d) });
  const others = useDevices((s) => s.others);
  const remote = usePlayer((s) => s.remote);
  const device = usePlayer((s) => s.device);
  const secondStream = usePlayer((s) => s.secondStream);
  const playing = usePlayer((s) => s.playWhenReady);
  const track = usePlayer((s) => s.queue[s.index]);
  const [output, setOutput] = useState<SoundOutput>({ kind: "phone", name: "" });
  const [menu, setMenu] = useState<{ title: string; rows: SheetRow[] } | null>(null);
  const [asking, setAsking] = useState<{ title: string; message?: string; hint: string; value: string; save: string; address?: boolean; onCancel?(): void; run(value: string): void } | null>(null);
  /** choosing several at once; a tap on a tile then only marks it */
  const [choosing, setChoosing] = useState<Set<string> | null>(null);
  const [musicFor, setMusicFor] = useState<DeviceChoice | null>(null);
  /** rooms told to come along or leave, until it's done */
  const [moving, setMoving] = useState<readonly string[]>([]);

  useEffect(() => {
    void scanDevices();
    void Player.getOutput().then(setOutput).catch(() => undefined);
    const sub = Player.addListener("onOutput", setOutput);
    return () => sub.remove();
  }, []);

  // Two tiles a row inside a room's card.
  const tileWidth = (width - SIDE * 2 - ROOM_PAD * 2 - GAP) / 2;
  const main = zones.find((z) => z.main);
  const taken = new Set(zones.flatMap((z) => z.members.map((m) => m.id)));
  const speakers = found.filter(canPlay);
  const free = speakers.filter((d) => !taken.has(d.id));
  const pairOnly = found.filter((d) => !canPlay(d));
  // Home Assistant's speakers, as rooms (sync-server/ha.mjs); the other devices are the ones running Songsta.
  const rooms = others.filter((d) => isAround(d) && d.presence.kind === "room");
  const around = others.filter((d) => isAround(d) && d.presence.kind !== "room");
  const roomAreas = new Map<string, RemoteDevice[]>();
  for (const d of rooms) {
    const area = d.presence.room?.area || d.presence.name;
    roomAreas.set(area, [...(roomAreas.get(area) ?? []), d]);
  }
  const remoteRoom = !!remote && rooms.some((d) => d.id === remote.id);
  // The rooms with the music that this phone plays, or shows.
  const withMusic = roomsOn(others, remote?.id);
  const phoneInGroup = taken.has(THIS_PHONE.id);
  const hereActive = (!remote && !device) || phoneInGroup;
  /** What's ticked. The music is with this phone and speakers it plays to, or with one other Songsta device; rooms go with any of them. */
  const kindOf = (id: string): "room" | "other" | "own" => (rooms.some((d) => d.id === id) ? "room" : around.some((d) => d.id === id) ? "other" : "own");
  const withTick = (picked: ReadonlySet<string>, id: string): Set<string> => {
    const kind = kindOf(id);
    const next = new Set([...picked].filter((x) => kind === "room" || kindOf(x) === "room" || (kind === "own" && kindOf(x) === "own")));
    return next.add(id);
  };
  const toggleChosen = (id: string): void => {
    if (!choosing) return;
    if (!choosing.has(id)) return setChoosing(withTick(choosing, id));
    const next = new Set(choosing);
    next.delete(id);
    setChoosing(next);
  };
  /** Choosing starts with where the music plays now. */
  const startChoosing = (also?: string): void => {
    const now = playingOn();
    const picked = new Set([...now.devices.map((d) => d.id), ...(now.other ? [now.other] : []), ...now.rooms]);
    setChoosing(also ? withTick(picked, also) : picked.size ? picked : new Set([THIS_PHONE.id]));
  };
  const chosen = (): DeviceChoice => ({
    devices: [...speakers, THIS_PHONE].filter((d) => choosing?.has(d.id)),
    other: around.find((d) => choosing?.has(d.id))?.id ?? null,
    rooms: rooms.filter((d) => choosing?.has(d.id)).map((d) => d.id),
  });
  const only = (devices: FoundDevice[], inRooms: string[] = []): DeviceChoice => ({ devices, other: null, rooms: inRooms });
  /** Something that takes a moment, with the rooms it's about turning meanwhile. */
  const whileMoving = async (ids: readonly string[], what: Promise<void>): Promise<void> => {
    setMoving((now) => [...now, ...ids]);
    await what.finally(() => setMoving((now) => now.filter((id) => !ids.includes(id))));
  };
  /** Back to the library with the banner on: what's started next plays there. */
  const browseFor = (choice: DeviceChoice): void => {
    setMusicFor(null);
    pickMusicOn(choice);
    nav.goBack();
  };

  const renameRow = (d: FoundDevice): SheetRow => ({
    label: T("Rename"),
    Icon: Pencil,
    run: () => setAsking({ title: T("Rename this device"), hint: d.name, value: deviceName(d, names), save: T("Save"), run: (value) => renameDevice(d, value) }),
  });

  const receivers = found.filter((d) => canSwitchOff(d.model));
  /** "On Den Receiver · Media Player", for what's plugged into one. */
  const plugLine = (id: string): string | null => {
    const link = deviceLinks.find((l) => l.device === id);
    if (!link) return null;
    const receiver = found.find((d) => d.id === link.receiver);
    return T("On {name} · {input}", { name: receiver ? deviceName(receiver, names) : T("the receiver"), input: inputName(link.input) });
  };
  /** This app's code on the TV's screen, typed in: from then on it can be switched off from here. */
  const askForCode = (d: FoundDevice, again = false): void =>
    setAsking({
      title: T("The code on {name}", { name: deviceName(d, names) }),
      message: again ? T("That code doesn't fit, try again") : T("{name} shows a code now. Type it in here, and Songsta can switch it off from then on.", { name: deviceName(d, names) }),
      hint: "A1B2C3",
      value: "",
      save: T("Pair"),
      onCancel: cancelPairing,
      run: (code) => {
        void finishPairing(code).then((again) => {
          if (again) askForCode(d, true);
        });
      },
    });
  const pair = async (d: FoundDevice): Promise<void> => {
    if (await startPairing(d)) askForCode(d);
  };

  const deviceMenu = (d: FoundDevice): void => {
    const rows: SheetRow[] = [];
    if (canPlay(d)) {
      rows.push({ label: T("Choose music for this device"), Icon: ListMusic, run: () => setMusicFor(only([d])) });
      for (const z of zones) {
        if (!z.members.some((m) => m.id === d.id)) rows.push({ label: T("Play along with {join}", { join: z.members.map((m) => m.name).join(" + ") }), Icon: Link2, run: () => void playAlong(z.id, d) });
      }
      rows.push({ label: T("Choose several devices"), Icon: ListChecks, run: () => startChoosing(d.id) });
      rows.push(timingRow(d));
    }
    if (canSwitchOff(d.model) || pairedTvs.includes(d.id)) rows.push({ label: T("Switch off"), Icon: Power, run: () => void switchDeviceOff(d) });
    if (!canSwitchOff(d.model) && canPlay(d) && receivers.length) rows.push({ label: plugLine(d.id) ?? T("Plugged into a receiver"), Icon: Cable, run: () => setPlugging(d) });
    if (looksLikeATv(d) && !pairedTvs.includes(d.id)) rows.push({ label: T("Pair to switch it off"), Icon: Power, run: () => void pair(d) });
    rows.push(renameRow(d));
    if (d.byHand) rows.push({ label: T("Remove from this list"), Icon: Trash2, danger: true, run: () => forgetDevice(d.id) });
    setMenu({ title: deviceName(d, names), rows });
  };

  /** This phone's own menu: a second stream next to what plays elsewhere, and back to one. */
  const hereMenu = (): void => {
    const rows: SheetRow[] = [];
    if (remote) {
      rows.push({
        label: T("Start a second stream"),
        Icon: Split,
        run: () => {
          const name = startSecondStream();
          if (name) toast(T("Second stream: what you start now plays here. {name} goes on by itself.", { name }), true);
        },
      });
    }
    if (secondStream) rows.push({ label: T("End the second stream"), Icon: CircleStop, run: endSecondStream });
    rows.push({ label: T("Choose several devices"), Icon: ListChecks, run: () => startChoosing(THIS_PHONE.id) });
    rows.push(timingRow(THIS_PHONE));
    setMenu({ title: T("This phone"), rows });
  };

  const roomMenu = (area: string, list: RemoteDevice[]): void => {
    const one = list.length === 1;
    const rows: SheetRow[] = [];
    for (const d of list) {
      const name = d.presence.room?.player || d.presence.name;
      if (!withMusic.includes(d.id)) {
        if (track) rows.push({ label: one ? T("Play along") : T("{deviceName} plays along", { deviceName: name }), Icon: Link2, run: () => void whileMoving([d.id], joinRoom(d.id)) });
      } else if (withMusic.length > 1 || remote?.kind !== "room") {
        rows.push({ label: one ? T("Stop playing here") : T("{name} stops playing along", { name }), Icon: X, run: () => void whileMoving([d.id], leaveRoom(d.id)) });
      }
    }
    rows.push({ label: T("Choose music for this device"), Icon: ListMusic, run: () => setMusicFor(only([], [list[0].id])) });
    rows.push({ label: T("Choose several devices"), Icon: ListChecks, run: () => startChoosing(list[0].id) });
    for (const d of list) {
      const device = d.presence.room?.player || d.presence.name;
      const ms = d.presence.room?.aheadMs ?? 0;
      const label = one ? (ms ? T("Timing: {value}", { value: playAheadText(ms) }) : T("Fine-tune timing")) : ms ? T("Timing of {device}: {value}", { device, value: playAheadText(ms) }) : T("Timing of {device}", { device });
      rows.push({ label, Icon: Timer, run: () => setRoomTiming({ id: d.id, ms }) });
    }
    setMenu({ title: area, rows });
  };

  const zoneMenu = (z: ZoneView): void => {
    const first = found.find((d) => d.id === z.members[0]?.id);
    const rows: SheetRow[] = [];
    if (first) {
      rows.push({ label: z.main ? T("Choose other music for this device") : T("Choose other music"), Icon: ListMusic, run: () => setMusicFor(only([first])) });
      if (canSwitchOff(first.model)) rows.push({ label: T("Switch off"), Icon: Power, run: () => void switchDeviceOff(first) });
      rows.push(renameRow(first));
    }
    // While they play together their tiles are gone: the timing of each is here, where the group is heard.
    if (z.members.length > 1) {
      for (const m of z.members) {
        const d = m.id === THIS_PHONE.id ? THIS_PHONE : found.find((f) => f.id === m.id);
        if (!d) continue;
        const name = deviceName(d, names);
        const set = playAhead[d.id];
        rows.push({ label: set ? T("Timing of {device}: {value}", { device: name, value: playAheadText(set) }) : T("Timing of {device}", { device: name }), Icon: Timer, run: () => setTiming(d) });
      }
    }
    rows.push({ label: z.main ? T("Back to this phone") : T("Stop the music here"), Icon: z.main ? Smartphone : CircleStop, run: () => void zoneStop(z.id) });
    setMenu({ title: z.members.map((m) => m.name).join(" + "), rows });
  };

  const explainPairing = (d: FoundDevice): void => {
    showDialog(
      deviceName(d, names),
      d.kind === "echo" ? T("Amazon lets no app send music to an Echo directly, but it works as a Bluetooth speaker. Say \"Alexa, connect\", pair it in Android's Bluetooth settings once, and from then on pick it under Bluetooth & more.") : T("A Fire TV can't be sent music directly. It can pair as a Bluetooth speaker, or run Songsta for Android TV one day."),
      [{ text: T("Close"), style: "cancel" }, { text: T("Bluetooth & more"), onPress: () => void Player.chooseOutput() }],
      { cancelable: true }
    );
  };

  // One tap: the music is there, and nowhere else.
  const toHere = (): void => {
    if (remote) return usePlayer.getState().takeHere();
    leaveAllRooms();
    if (device) moveMusicHere();
  };
  const toSpeaker = (d: FoundDevice): void => {
    leaveAllRooms();
    void moveMusicTo(d);
  };

  const otherLine = (d: RemoteDevice): string => {
    const song = d.presence.track;
    return song ? `${d.presence.separate ? T("Second stream · ") : ""}${d.presence.playing ? "" : T("Paused · ")}${song.title}` : T("Ready");
  };

  return (
<PullDownToClose onClose={() => nav.goBack()}>
    <View style={[styles.screen, { paddingTop: insets.top + 4 }]}>
      <View style={styles.header}>
        <Pressable onPress={() => nav.goBack()} accessibilityLabel={T("Close")} hitSlop={8} style={styles.headerButton}>
          <ChevronDown size={28} color={colors.ink} />
        </Pressable>
        <Text style={styles.title}>{T("Devices")}</Text>
        <Pressable onPress={() => void scanDevices()} accessibilityLabel={T("Look again")} hitSlop={8} style={styles.headerButton}>
          {scanning ? <ActivityIndicator size="small" color={colors.ink} /> : <RefreshCw size={21} color={colors.ink} />}
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + (choosing ? 150 : 28) }} showsVerticalScrollIndicator={false}>
        <SwitchingOff />
        {/* Playing on this phone alone: what and where, as a card on top (the zone cards say it otherwise). */}
        {!zones.length && !remote && hereActive && !!track && (
          <LinearGradient colors={["#173F3A", "#151518"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.nowCard}>
            <Cover uri={track.thumb} size={48} radius={6} />
            <View style={styles.nowText}>
              <Text numberOfLines={1} style={styles.nowTitle}>
                {track.title}
              </Text>
              <Text numberOfLines={2} style={styles.nowLine}>
                {`${T("Playing on this phone")}${output.kind === "phone" ? "" : ` · ${outputLine(output)}`}${withMusic.map((id) => ` + ${roomName(id)}`).join("")}`}
              </Text>
            </View>
            {playing && <Volume2 size={18} color="#5EEAD4" />}
          </LinearGradient>
        )}
        {(zones.length > 0 || (!!remote && !remoteRoom)) && (
          <View style={styles.cards}>
            {!remoteRoom && <FollowedCard />}
            {zones.map((z) => (
              <ZoneCard key={z.id} zone={z} onMenu={() => zoneMenu(z)} />
            ))}
          </View>
        )}

        {roomAreas.size > 0 && (
          <Section title={T("Rooms")}>
            {[...roomAreas].map(([area, list]) => (
              <RoomCard
                key={area}
                area={area}
                speakers={list}
                width={width - SIDE * 2 - ROOM_PAD * 2}
                withMusic={withMusic}
                busy={list.some((d) => moving.includes(d.id))}
                choosing={choosing}
                onPick={(d) => toggleChosen(d.id)}
                onHold={(d) => (choosing ? toggleChosen(d.id) : startChoosing(d.id))}
                onMusic={() => setMusicFor(only([], [list[0].id]))}
                onJoin={() => (list.length > 1 ? roomMenu(area, list) : void whileMoving([list[0].id], joinRoom(list[0].id)))}
                onLeave={(d) => void whileMoving([d.id], leaveRoom(d.id))}
                onMenu={() => roomMenu(area, list)}
              />
            ))}
          </Section>
        )}

        <Section title={T("This phone")}>
          <Tile
            width={tileWidth}
            Icon={output.kind === "bluetooth" ? Bluetooth : output.kind === "wired" ? Headphones : output.kind === "tv" ? Tv : Smartphone}
            name={T("This phone")}
            line={secondStream ? (playing ? T("Second stream · playing") : T("Second stream")) : hereActive && playing && track ? T("Playing · {outputLine}", { outputLine: outputLine(output) }) : outputLine(output)}
            active={hereActive && !choosing}
            picked={choosing ? choosing.has(THIS_PHONE.id) : undefined}
            onPress={() => (choosing ? toggleChosen(THIS_PHONE.id) : toHere())}
            onLongPress={hereMenu}
            corner={
              <>
                {main && !phoneInGroup && (
                  <SmallButton label={T("This phone plays along")} onPress={() => void playAlong(main.id, THIS_PHONE)}>
                    <Plus size={18} color={colors.ink} />
                  </SmallButton>
                )}
                <SmallButton label={T("More about this phone")} onPress={hereMenu} color={hereActive ? colors.onAccent : undefined}>
                  <MoreHorizontal size={18} color={hereActive ? colors.onAccent : colors.ink} />
                </SmallButton>
              </>
            }
          />
          <Tile
            width={tileWidth}
            Icon={Bluetooth}
            name={T("Bluetooth & more")}
            line={T("Android's list of outputs")}
            picked={choosing ? null : undefined}
            onPress={() => {
              if (!choosing) void Player.chooseOutput();
            }}
          />
        </Section>

        {around.length > 0 && (
          <Section title={T("Your other devices")}>
            {around.map((d) => (
              <Tile
                key={d.id}
                width={tileWidth}
                Icon={d.presence.kind === "computer" ? Laptop : Smartphone}
                name={d.presence.name}
                line={otherLine(d)}
                active={remote?.id === d.id && !choosing}
                picked={choosing ? choosing.has(d.id) : undefined}
                onPress={() => {
                  if (choosing) toggleChosen(d.id);
                  else if (remote?.id !== d.id) {
                    leaveAllRooms();
                    void sendMusicToDevice(d.id, d.presence.name);
                  }
                }}
                onLongPress={() => (choosing ? toggleChosen(d.id) : startChoosing(d.id))}
              />
            ))}
          </Section>
        )}

        <Section title={T("Speakers, receivers and TVs")}>
          {free.length === 0 && !(choosing && speakers.length) && (
            <Text style={styles.empty}>
              {noWifi ? T("Connect to your Wi-Fi to see them.") : scanning ? T("Looking on your network…") : zones.length ? T("All of them are playing.") : T("Nothing found on your network.")}
            </Text>
          )}
          {/* Choosing, the ones playing already are here too, to be left out: behind the others, so nothing moves. */}
          {[...free, ...(choosing ? speakers.filter((d) => taken.has(d.id)) : [])].map((d) => (
            <Tile
              key={d.id}
              width={tileWidth}
              Icon={iconOf(d)}
              name={deviceName(d, names)}
              line={plugLine(d.id) ?? (d.model || T("Ready"))}
              busy={busy === d.id}
              picked={choosing ? choosing.has(d.id) : undefined}
              onPress={() => (choosing ? toggleChosen(d.id) : toSpeaker(d))}
              onLongPress={() => (choosing ? toggleChosen(d.id) : startChoosing(d.id))}
              corner={
                <>
                  {main && (
                    <SmallButton label={T("{deviceName} plays along", { deviceName: deviceName(d, names) })} onPress={() => void playAlong(main.id, d)}>
                      <Plus size={18} color={colors.ink} />
                    </SmallButton>
                  )}
                  <SmallButton label={T("More about {deviceName}", { deviceName: deviceName(d, names) })} onPress={() => deviceMenu(d)}>
                    <MoreHorizontal size={18} color={colors.ink} />
                  </SmallButton>
                </>
              }
            />
          ))}
        </Section>

        {pairOnly.length > 0 && (
          <Section title={T("Over Bluetooth")}>
            {pairOnly.map((d) => (
              <Tile
                key={d.id}
                width={tileWidth}
                Icon={iconOf(d)}
                name={deviceName(d, names)}
                line={d.kind === "echo" ? T("Pair it as a speaker") : T("Can't be sent music")}
                dim
                picked={choosing ? null : undefined}
                onPress={() => {
                  if (!choosing) explainPairing(d);
                }}
                onLongPress={() => deviceMenu(d)}
                corner={
                  <SmallButton label={T("More about {deviceName}", { deviceName: deviceName(d, names) })} onPress={() => deviceMenu(d)}>
                    <MoreHorizontal size={18} color={colors.ink} />
                  </SmallButton>
                }
              />
            ))}
          </Section>
        )}

        <Pressable
          onPress={() =>
            setAsking({
              title: T("Add a device by its address"),
              hint: "192.168.1.20",
              address: true,
              value: "",
              save: T("Add"),
              run: (value) => {
                if (!value.trim()) return;
                void addDeviceByAddress(value).then((name) => toast(name ? T("Found {name}", { name }) : T("Nothing playable answers there")));
              },
            })
          }
          style={styles.addRow}
        >
          <Plus size={18} color={colors.dim} />
          <Text style={styles.addText}>{T("Add a device by its address")}</Text>
        </Pressable>

        {/* Several at once, in plain sight: the same choosing a long press starts, this phone already in it. */}
        {!choosing && free.length + rooms.length > 0 && (
          <Pressable onPress={() => startChoosing()} style={styles.together}>
            <ListChecks size={18} color={colors.onAccent} />
            <Text style={styles.togetherText}>{T("Play on several together")}</Text>
          </Pressable>
        )}
      </ScrollView>

      {choosing && (
        <View style={[styles.chooseBar, { paddingBottom: insets.bottom + 12 }]}>
          <View style={styles.chooseHead}>
            <Text style={styles.chooseCount}>{T("{count} chosen", { count: plural(choosing.size, T("device"), T("devices")) })}</Text>
            <Pressable onPress={() => setChoosing(null)} hitSlop={8} accessibilityLabel={T("Stop choosing")}>
              <Text style={styles.chooseCancel}>{T("Cancel")}</Text>
            </Pressable>
          </View>
          <View style={styles.chooseButtons}>
            <Pressable
              disabled={!choosing.size}
              onPress={() => {
                const choice = chosen();
                setChoosing(null);
                void whileMoving(choice.rooms.filter((id) => !withMusic.includes(id)), playTogether(choice));
              }}
              style={[styles.chooseMain, !choosing.size && styles.chooseOff]}
            >
              <Text style={styles.chooseMainText}>{T("Play here together")}</Text>
            </Pressable>
            <Pressable
              disabled={!choosing.size}
              onPress={() => {
                setMusicFor(chosen());
              }}
              style={[styles.chooseOther, !choosing.size && styles.chooseOff]}
            >
              <Text style={styles.chooseOtherText}>{T("Other music")}</Text>
            </Pressable>
          </View>
        </View>
      )}

      {!!musicFor && (
        <MusicSheet
          choice={musicFor}
          // Closed without music, the ticks are still there.
          onClose={() => setMusicFor(null)}
          onPicked={() => {
            setMusicFor(null);
            setChoosing(null);
          }}
          onBrowse={() => browseFor(musicFor)}
        />
      )}

      <TimingSheet
        name={timing && deviceName(timing, names)}
        ms={(timing && playAhead[timing.id]) ?? 0}
        max={PLAY_AHEAD_MAX_MS}
        step={PLAY_AHEAD_STEP_MS}
        note={T("Once one device is set, Songsta keeps the group closer together, with a short gap on a device now and then.")}
        onSet={(ms) => timing && setPlayAhead(timing.id, ms)}
        onClose={() => setTiming(null)}
      />
      <TimingSheet
        name={roomTiming && roomName(roomTiming.id)}
        ms={roomTiming?.ms ?? 0}
        max={ROOM_AHEAD_MAX_MS}
        step={ROOM_AHEAD_STEP_MS}
        note={T("After a change, the speaker starts the song again at the right spot.")}
        onSet={(ms) => {
          if (!roomTiming) return;
          setRoomTiming({ ...roomTiming, ms });
          tellDevice(roomTiming.id, { action: "timing", aheadMs: ms });
        }}
        onClose={() => setRoomTiming(null)}
      />
      <PlugSheet device={plugging} receivers={receivers} onPair={(d) => void pair(d)} onClose={() => setPlugging(null)} />
      <MenuSheet visible={!!menu} title={menu?.title} rows={menu?.rows ?? []} onClose={() => setMenu(null)} />

      <NameDialog
        visible={!!asking}
        title={asking?.title ?? ""}
        message={asking?.message}
        placeholder={asking?.hint ?? ""}
        initial={asking?.value ?? ""}
        action={asking?.save ?? ""}
        address={asking?.address}
        allowEmpty
        onCancel={() => {
          asking?.onCancel?.();
          setAsking(null);
        }}
        onDone={(value) => {
          asking?.run(value);
          setAsking(null);
        }}
      />
    </View>
    </PullDownToClose>
  );
}

const styles = StyleSheet.create({
  plugLabel: { color: colors.dim, fontSize: 12, fontWeight: "700", letterSpacing: 0.8, textTransform: "uppercase", paddingHorizontal: 20, marginTop: 10, marginBottom: 8 },
  plugChips: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 20, marginBottom: 6 },
  plugChip: { flexDirection: "row", alignItems: "center", gap: 6, height: 40, paddingHorizontal: 16, borderRadius: 20, backgroundColor: colors.chip },
  plugChipOn: { backgroundColor: colors.ink },
  plugChipText: { color: colors.ink, fontSize: 14, fontWeight: "600" },
  plugChipTextOn: { color: colors.base },
  timingText: { color: colors.soft, fontSize: 14, lineHeight: 20, paddingHorizontal: 20, marginTop: 4 },
  timingRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, marginTop: 22 },
  timingStep: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", backgroundColor: colors.chip },
  timingValue: { flex: 1, textAlign: "center", color: colors.ink, fontSize: 19, fontWeight: "700", fontVariant: ["tabular-nums"] },
  timingEnds: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 24, marginTop: 8 },
  timingEnd: { color: colors.dim, fontSize: 11, fontWeight: "700", letterSpacing: 0.8, textTransform: "uppercase" },
  timingNote: { color: colors.dim, fontSize: 13, lineHeight: 18, paddingHorizontal: 20, marginTop: 18 },
  timingReset: { marginHorizontal: 20, marginTop: 14, marginBottom: 12, height: 46, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: colors.chip },
  timingResetOff: { opacity: 0.35 },
  timingResetText: { color: colors.ink, fontSize: 15, fontWeight: "600" },
  screen: { flex: 1, backgroundColor: colors.base },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, height: 48 },
  headerButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, textAlign: "center", color: colors.ink, fontSize: 16, fontWeight: "700" },
  cards: { paddingHorizontal: SIDE, gap: GAP, marginTop: 6 },
  switchingOff: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.panel, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, marginHorizontal: 16, marginTop: 8 },
  switchingOffText: { flex: 1, color: colors.ink, fontSize: 14 },
  switchingOffKeep: { color: colors.accent, fontSize: 14, fontWeight: "700" },
  card: { borderRadius: 18, padding: 14 },
  cardMain: { backgroundColor: colors.accent },
  cardPicked: { borderWidth: 2, borderColor: colors.accent, padding: 12 },
  cardOwn: { backgroundColor: colors.panel, borderWidth: 1.5, borderColor: colors.accent },
  cardHead: { flexDirection: "row", alignItems: "flex-start" },
  cardText: { flex: 1, minWidth: 0, marginRight: 6 },
  cardName: { fontSize: 16, fontWeight: "700" },
  cardLine: { fontSize: 13, marginTop: 2 },
  cardControls: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 26, marginTop: 10 },
  cardButton: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  cardPlay: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  memberRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8, minHeight: 34 },
  // As high as its buttons, with or without them.
  roomHead: { flexDirection: "row", alignItems: "center", minHeight: 28 },
  roomName: { flexShrink: 0, maxWidth: "50%", fontSize: 17, fontWeight: "800" },
  roomPlayer: { flex: 1, fontSize: 12, fontWeight: "700", marginLeft: 8, marginTop: 3 },
  roomCorner: { flexDirection: "row", marginLeft: "auto", marginVertical: -4, marginRight: -6 },
  roomSong: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 8 },
  roomIdle: { backgroundColor: "#222225" },
  roomChips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
  roomChip: { flexDirection: "row", alignItems: "center", gap: 6, height: 30, paddingHorizontal: 10, borderRadius: 15, backgroundColor: colors.chip, maxWidth: "100%" },
  roomChipLit: { backgroundColor: "rgba(18,11,36,0.14)" },
  roomChipOn: { backgroundColor: colors.accent },
  roomChipText: { fontSize: 12.5, fontWeight: "600", flexShrink: 1 },
  roomButton: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 6, height: 34, paddingHorizontal: 14, borderRadius: 17, backgroundColor: colors.ink, marginTop: 10 },
  roomButtonOff: { opacity: 0.35 },
  roomButtonText: { color: colors.base, fontSize: 13.5, fontWeight: "700" },
  memberName: { width: 82, fontSize: 13 },
  noVolume: { flex: 1, fontSize: 12 },
  section: { marginTop: 14, marginHorizontal: SIDE, padding: ROOM_PAD, paddingTop: 12, borderRadius: 20, backgroundColor: "#141416" },
  sectionTitle: { color: colors.dim, fontSize: 12, fontWeight: "800", letterSpacing: 1.2, textTransform: "uppercase", marginLeft: 4, marginBottom: 10 },
  nowCard: { flexDirection: "row", alignItems: "center", gap: 12, marginHorizontal: SIDE, marginTop: 6, padding: 12, borderRadius: 18 },
  nowText: { flex: 1, minWidth: 0 },
  nowTitle: { color: colors.ink, fontSize: 15, fontWeight: "700" },
  nowLine: { color: "#5EEAD4", fontSize: 12.5, lineHeight: 17, fontWeight: "700", marginTop: 2 },
  together: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, height: 48, marginHorizontal: SIDE, marginTop: 14, borderRadius: 24, backgroundColor: "#5EEAD4" },
  togetherText: { color: "#042F2E", fontSize: 15, fontWeight: "800" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: GAP },
  empty: { color: colors.dim, fontSize: 14, paddingVertical: 6 },
  tile: { minHeight: 112, borderRadius: 16, backgroundColor: "#222225", padding: 12, justifyContent: "space-between" },
  tileActive: { backgroundColor: colors.accent },
  tilePressed: { backgroundColor: colors.button },
  tilePicked: { borderWidth: 2, borderColor: colors.accent, padding: 10 },
  tick: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: colors.dim, alignItems: "center", justifyContent: "center" },
  tickOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chooseBar: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: colors.sheet, borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingHorizontal: 16, paddingTop: 14 },
  chooseHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  chooseCount: { color: colors.ink, fontSize: 15, fontWeight: "700" },
  chooseCancel: { color: colors.soft, fontSize: 14 },
  chooseButtons: { flexDirection: "row", gap: 10 },
  chooseMain: { flex: 1.2, height: 46, borderRadius: 23, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  chooseMainText: { color: colors.onAccent, fontSize: 14.5, fontWeight: "700" },
  chooseOther: { flex: 1, height: 46, borderRadius: 23, backgroundColor: colors.button, alignItems: "center", justifyContent: "center" },
  chooseOtherText: { color: colors.ink, fontSize: 14.5, fontWeight: "600" },
  chooseOff: { opacity: 0.45 },
  musicSheet: { flex: 1, backgroundColor: colors.base },
  musicHead: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, height: 48 },
  musicTitle: { flex: 1, color: colors.ink, fontSize: 16, lineHeight: 20, fontWeight: "700", marginLeft: 4 },
  musicSearch: { marginHorizontal: 16, marginVertical: 8 },
  musicRow: { flexDirection: "row", alignItems: "center", gap: 12, height: 64, paddingHorizontal: 16 },
  musicText: { flex: 1, minWidth: 0 },
  musicRowTitle: { color: colors.ink, fontSize: 15, fontWeight: "600" },
  musicRowLine: { color: colors.dim, fontSize: 13, marginTop: 2 },
  sheetIcon: { width: 48, height: 48, borderRadius: 4, backgroundColor: colors.panel, alignItems: "center", justifyContent: "center" },
  tileTop: { flexDirection: "row", alignItems: "flex-start", marginBottom: 10 },
  tileIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.tile, alignItems: "center", justifyContent: "center" },
  tileIconActive: { backgroundColor: "rgba(18,11,36,0.12)" },
  tileCorner: { flex: 1, flexDirection: "row", justifyContent: "flex-end", marginRight: -4, marginTop: -4 },
  tileName: { fontSize: 15, fontWeight: "700" },
  tileLine: { fontSize: 12.5, marginTop: 2 },
  small: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  addRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 22, paddingHorizontal: SIDE, height: 40 },
  addText: { color: colors.dim, fontSize: 14 },
  back: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" },
  sheet: { backgroundColor: colors.sheet, borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingTop: 16 },
});
