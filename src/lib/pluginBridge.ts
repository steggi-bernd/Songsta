/**
 * What the plugins get from this page (Settings → Extensions): what plays, while one of them wants to know,
 * and the few things they ask for that only the page knows or can do. Their rights were looked at before a
 * question gets here (electron/plugin-host.ts); a song goes to them as its names and length, never as an
 * address or a file.
 */
import { Blocks } from "lucide-react";
import type { PluginNow, PluginSong } from "../../electron/plugin-host";
import type { Track } from "../types";
import { useCatalog } from "../stores/catalog";
import { useLibrary } from "../stores/library";
import { usePlayer } from "../stores/player";
import { usePlugins } from "../stores/plugins";
import { useSettings } from "../stores/settings";
import { useUI, type MenuItem } from "../stores/ui";
import { currentLanguage, T } from "./i18n";
import { pluginWords } from "./plugins";

/** A jump in the song by more than this is told; the seconds going by aren't. */
const DRIFT_MS = 2000;
/** At most this many songs in one question. */
const SONGS_AT_ONCE = 5000;

export const pluginSong = (t: Track): PluginSong => ({
  id: t.id,
  title: t.title,
  artist: t.artist,
  album: t.album ?? "",
  albumArtist: t.albumArtist ?? "",
  duration: t.duration || 0,
  ...(t.year ? { year: t.year } : {}),
  ...(t.genre ? { genre: t.genre } : {}),
});

function songsOf(ids: unknown): Track[] {
  if (!Array.isArray(ids)) throw new Error("It needs a list of song ids");
  const { byId, tracks } = useCatalog.getState();
  const own = new Map<string, Track>();
  const find = (id: string): Track | undefined => {
    if (byId.has(id)) return byId.get(id);
    if (!own.size) for (const t of tracks) own.set(t.id, t);
    return own.get(id);
  };
  const songs = ids.slice(0, SONGS_AT_ONCE).flatMap((id) => (typeof id === "string" ? (find(id) ?? []) : []));
  if (!songs.length) throw new Error("None of these songs is in the library");
  return songs;
}

/** The player's buttons, as a person would press them: they also steer the device this computer follows. */
function act(what: unknown, value: unknown): void {
  const player = usePlayer.getState();
  const number = Number(value);
  switch (what) {
    case "play":
    case "pause":
      if (player.queue.length && player.playing !== (what === "play")) player.toggle();
      return;
    case "next":
      return player.next(true);
    case "previous":
      return player.prev();
    case "seek":
      if (!Number.isFinite(number) || number < 0) throw new Error("It needs a place in seconds");
      return player.seek(number);
    case "volume":
      if (!Number.isFinite(number)) throw new Error("It needs a volume from 0 to 1");
      return player.setVolume(Math.min(1, Math.max(0, number)));
    case "playSongs":
      return player.playQueue(songsOf(value), 0);
    case "queueSongs":
      player.addToQueue(songsOf(value));
      return;
    default:
      throw new Error("No such command");
  }
}

function answer(what: string, args: unknown[]): unknown {
  const library = useLibrary.getState();
  switch (what) {
    case "toast":
      useUI.getState().toast(`${String(args[0])}: ${String(args[1])}`);
      return null;
    case "do":
      act(args[0], args[1]);
      return null;
    case "songs":
      return useCatalog.getState().tracks.map(pluginSong);
    case "liked":
      return library.liked.map(pluginSong);
    case "playlists":
      return library.playlists.map((p) => ({ id: p.id, name: p.name, songs: p.tracks.map((t) => t.id) }));
    case "createPlaylist": {
      const name = String(args[0] ?? "").trim() || T("New playlist");
      const songs = Array.isArray(args[1]) && args[1].length ? songsOf(args[1]) : [];
      const made = library.createPlaylist(name);
      if (songs.length) useLibrary.getState().addAllToPlaylist(made.id, songs);
      return made.id;
    }
    case "addToPlaylist":
      if (!library.getPlaylist(String(args[0]))) throw new Error("There's no such playlist");
      return library.addAllToPlaylist(String(args[0]), songsOf(args[1]));
    case "like": {
      const [song] = songsOf([args[0]]);
      if (library.isLiked(song.id) !== (args[1] === true)) library.toggleLike(song);
      return null;
    }
    default:
      throw new Error("No such question");
  }
}

/** The entries running plugins add to a song's menu, named after them so none passes for Songsta's own. */
export function pluginMenuItems(track: Track): MenuItem[] {
  return usePlugins.getState().installed.flatMap((p) => {
    const m = p.on && p.state.state === "running" ? p.manifest : null;
    const words = pluginWords(m?.texts ?? {}, currentLanguage());
    return (m?.menu ?? []).map((entry) => ({
      label: `${m?.name}: ${words(entry.label)}`,
      icon: Blocks,
      action: () => window.bytune?.plugins.menu(p.id, entry.key, pluginSong(track)),
    }));
  });
}

/** Mount once (App). */
export function watchPlugins(): () => void {
  const bridge = window.bytune?.plugins;
  if (!bridge) return () => undefined;
  void usePlugins.getState().load();
  const offChanged = bridge.onChanged(() => void usePlugins.getState().load());
  const offAsk = bridge.onAsk(answer);
  // Another language loads this page again (Settings → Display), so once is enough.
  bridge.language(currentLanguage());

  /** What was told last, and when its song would have begun: null = nothing told yet. */
  let told: { key: string; start: number } | null = null;
  const tell = (): void => {
    if (!usePlugins.getState().listening) {
      told = null;
      return;
    }
    const p = usePlayer.getState();
    const track = p.queue[p.index];
    const quiet = !useSettings.getState().recordListening;
    const key = track ? `${track.id}|${p.playing}|${quiet}` : "";
    const start = Date.now() - p.position * 1000;
    if (told && told.key === key && (!track || !p.playing || Math.abs(start - told.start) < DRIFT_MS)) return;
    told = { key, start };
    const now: PluginNow | null = track ? { song: pluginSong(track), playing: p.playing, position: p.position, at: Date.now(), ...(quiet ? { private: true as const } : {}) } : null;
    bridge.playing(now);
  };
  const offPlayer = usePlayer.subscribe((s, prev) => {
    if (s.playing !== prev.playing || s.index !== prev.index || s.queue !== prev.queue || s.position !== prev.position) tell();
  });
  const offPlugins = usePlugins.subscribe((s, prev) => {
    if (s.listening !== prev.listening) tell();
  });
  const offSettings = useSettings.subscribe((s, prev) => {
    if (s.recordListening !== prev.recordListening) tell();
  });
  tell();
  return () => {
    offChanged();
    offAsk();
    offPlayer();
    offPlugins();
    offSettings();
  };
}
