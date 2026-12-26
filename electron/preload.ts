/** Preload — exposes a minimal, typed API to the renderer via contextBridge. */
import type { UpdateState } from "../src/lib/newVersion";
import type { HomeLinkStatus } from "./home-link";
import type { HaClient, HomeSyncInfo } from "./home-sync";
import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { Track } from "../src/types";
import type { DiscordStatus } from "./discord";
import type { StartupState } from "./startup";
import type { JellyfinStatus, JellyfinTrack, JellyfinUser } from "./jellyfin";
import type { SubsonicTrack } from "./subsonic";
import type { ArchiveImport } from "./archive-import";
import type { M3uEntry } from "./m3u";
import type { CastStatus, FoundDevice } from "./cast";
import type { ArtistImages, SongInfo } from "./song-info";
import type { ArtistPicture } from "./wikimedia";
import type { Listen, MomentScore } from "./listens";
import type { LyricMatch } from "./lyrics-index";
import type { SoundFacts } from "./sound-analysis";
import type { SoundStatus } from "./sound-library";
import type { PassageMode } from "./passage-analysis";
import type { AcousticGenre } from "./acoustic-genre";
import type { PassageResults, PassageSource, PassageStatus } from "./passage-worker";
import type { StreamSettings } from "./stream-library";
import type { StreamQuality } from "./stream-quality";
import type { PluginNote, PluginNow, PluginSong } from "./plugin-host";
import type { PluginOffer } from "./plugin-store";
import type { PluginShown, PluginsShown } from "./plugins";

// The PiP window loads this same preload but its scope requests are rejected
// by design (main-window-only handler) — an eager invoke there would leave an
// unhandled rejection on every PiP open. The scope is captured lazily on the
// first read/write instead, and reads resolve to null if it can't be had.
let documentScopePromise: Promise<string> | null = null;
const documentScope = (): Promise<string> => {
  if (documentScopePromise === null) {
    documentScopePromise = ipcRenderer.invoke("data:scope") as Promise<string>;
    documentScopePromise.catch(() => {
      // Leave the cached promise rejected-free: retry on the next call (a
      // transient failure shouldn't poison the scope for the page lifetime).
      documentScopePromise = null;
    });
  }
  return documentScopePromise;
};

const api = {
  platform: process.platform,
  versions: {
    app: "2.1.0",
    electron: process.versions.electron ?? "",
    chrome: process.versions.chrome ?? "",
    node: process.versions.node ?? "",
  },

  getLyrics: (track: { id: string; title: string; artist: string; album?: string; duration?: number }) =>
    ipcRenderer.invoke("music:lyrics", track),
  playbackEvent: (event: { type: string; track?: unknown; positionSec: number; playedSec: number; deltaMs: number }) =>
    ipcRenderer.send("playback:event", event),
  statsSummary: (period: string) => ipcRenderer.invoke("stats:summary", period),
  statsRolling: (period: string, back: number) => ipcRenderer.invoke("stats:rolling", period, back) as Promise<import("../src/lib/replayWindow").RollingSummary>,
  replayRead: (server: string, name: string, owner?: string) => ipcRenderer.invoke("stats:replay-read", server, name, owner) as Promise<import("../src/lib/replayStats").ReplaySnapshot>,
  replayTake: (server: string, doc: unknown, ownId: string) => ipcRenderer.invoke("stats:replay-take", server, doc, ownId) as Promise<boolean>,
  replayKeepHere: (server: string) => ipcRenderer.invoke("stats:replay-keep", server) as Promise<void>,
  /** all-time plays + last played per track id */
  statsPlayCounts: () =>
    ipcRenderer.invoke("stats:playcounts") as Promise<Record<string, { plays: number; lastAt: number }>>,
  localLibrary: () => ipcRenderer.invoke("library:get"),
  scanLibrary: (filterNonMusic = true) => ipcRenderer.invoke("library:scan", filterNonMusic),
  /** Folder watching on/off (new, changed and deleted files appear without a rescan). */
  setFolderWatch: (enabled: boolean) => ipcRenderer.invoke("library:watch", enabled),
  setLibraryFolders: (folders: string[]) => ipcRenderer.invoke("library:setFolders", folders),
  /** Import folders: a parent expands into itself + its music-bearing subfolders. */
  addLibraryFolders: (paths: string[]) => ipcRenderer.invoke("library:addFolders", paths),
  renameLibraryFolder: (folderPath: string, displayName: string) =>
    ipcRenderer.invoke("library:renameFolder", folderPath, displayName),
  removeLibraryFolder: (folderPath: string) => ipcRenderer.invoke("library:removeFolder", folderPath),
  libraryFolderStatuses: () => ipcRenderer.invoke("library:folderStatuses"),
  /** What can play right now: each imported folder's existence, and whether the servers answer (null = none connected). */
  libraryAvailability: () =>
    ipcRenderer.invoke("library:availability") as Promise<{
      folders: { path: string; exists: boolean }[];
      jellyfin: boolean | null;
      subsonic: boolean | null;
    }>,
  /** True when songs were read with an older scan schema — one rescan fills the new fields. */
  libraryNeedsRescan: () => ipcRenderer.invoke("library:needsRescan") as Promise<boolean>,
  localTrackUrl: (id: string) => ipcRenderer.invoke("library:trackurl", id),
  /** Why localTrackUrl answered null: "missing" | "ffmpeg-missing" | "transcode-failed". */
  localTrackError: (id: string) => ipcRenderer.invoke("library:trackerror", id) as Promise<string | null>,
  /** The player couldn't read the song's file: the address of a copy written anew, or null (electron/repaired.ts). */
  repairTrack: (id: string, seconds: number) => ipcRenderer.invoke("library:repair", id, seconds) as Promise<string | null>,
  /** A passage preview may start soon (Song DNA's open card): the passage scan gives way on the server's line for a moment (server-line.ts). */
  holdServerLine: () => ipcRenderer.send("server-line:hold"),
  /** Songs from the server: their quality, and how much of what was heard stays on the disk (electron/stream-library.ts). */
  streamSettings: () => ipcRenderer.invoke("stream:settings") as Promise<StreamSettings>,
  setStreamSettings: (next: { quality?: StreamQuality; gb?: number }) => ipcRenderer.invoke("stream:set", next) as Promise<StreamSettings>,
  clearStreamCache: () => ipcRenderer.invoke("stream:clear") as Promise<StreamSettings>,
  /** Another folder for those songs, asked for in a dialog; `usual`: back to Songsta's own. Null: nothing chosen. */
  pickStreamFolder: (usual = false) => ipcRenderer.invoke("stream:folder", usual) as Promise<StreamSettings | null>,
  /** Server songs that play without the server. */
  cachedSongs: () => ipcRenderer.invoke("stream:songs") as Promise<string[]>,
  /** The queue's next songs, loaded while the one before plays. */
  prepareSongs: (ids: string[]) => ipcRenderer.send("stream:prepare", ids),
  onStreamCacheChanged: (fn: () => void) => {
    const on = (): void => fn();
    ipcRenderer.on("stream:changed", on);
    return () => void ipcRenderer.removeListener("stream:changed", on);
  },
  /** FFmpeg (needed for AIFF, ALAC, WMA, WavPack, APE, DSD): where it is and which version. */
  ffmpegStatus: (recheck = false) =>
    ipcRenderer.invoke("ffmpeg:status", recheck) as Promise<{ path: string | null; version: string | null }>,
  localArtBytes: (thumb: string) => ipcRenderer.invoke("library:artbytes", thumb),
  /** Background cover/album fills for the local library land here, batch by batch. */
  /** the mouse's back/forward buttons, where the system reports them as app commands (Windows) */
  onNavCommand: (cb: (dir: "back" | "forward") => void): (() => void) => {
    const listener = (_e: unknown, dir: "back" | "forward"): void => cb(dir);
    ipcRenderer.on("nav:command", listener as never);
    return () => ipcRenderer.removeListener("nav:command", listener as never);
  },
  onLibraryEnriched: (cb: (lib: unknown) => void): (() => void) => {
    const listener = (_e: unknown, lib: unknown): void => cb(lib);
    ipcRenderer.on("library:enriched", listener as never);
    return () => ipcRenderer.removeListener("library:enriched", listener as never);
  },
  getCanvas: (q: { title: string; artist: string; album?: string }) =>
    ipcRenderer.invoke("canvas:get", q),
  /** The app's icon drawn in the accent colour (PNG data URLs by size), or null for the standard one. */
  setAppIcon: (icon: { key: string; pictures: { size: number; data: string }[] } | null): Promise<boolean> =>
    ipcRenderer.invoke("app-icon:set", icon),

  // Discord status (optional): the song playing now on the user's Discord profile
  discordConfigure: (enabled: boolean, clientId: string) =>
    ipcRenderer.invoke("discord:configure", enabled, clientId) as Promise<DiscordStatus>,
  discordStatus: () => ipcRenderer.invoke("discord:status") as Promise<DiscordStatus>,
  /** null clears it (paused, nothing playing); the main process spaces updates out */
  discordActivity: (
    activity: { title: string; artist: string; album: string; albumArtist: string; startedAt: number; endsAt: number; button: boolean } | null
  ) => ipcRenderer.send("discord:activity", activity),

  // Songsta at sign-in (Windows)
  startupState: () => ipcRenderer.invoke("startup:state") as Promise<StartupState>,
  setOpenAtLogin: (on: boolean) => ipcRenderer.invoke("startup:setOpenAtLogin", on) as Promise<StartupState>,

  // Open metadata (MusicBrainz · Cover Art Archive · iTunes · Wikidata/Wikipedia)
  metaArtist: (name: string) => ipcRenderer.invoke("meta:artist", name),
  /** The listening history, kept on this computer (electron/listens.ts): newest first, a page at a time; or all of it as CSV */
  /** songs by a line of their lyrics, from the lyrics already on this computer */
  searchLyrics: (query: string) => ipcRenderer.invoke("lyrics:search", query) as Promise<LyricMatch[]>,
  /** the sound analysis: its progress, its results by song id, the Settings switch, and word when more are measured */
  soundStatus: () => ipcRenderer.invoke("sound:status") as Promise<SoundStatus>,
  passageStatus: (source: PassageSource = "local") => ipcRenderer.invoke("passages:status", source) as Promise<PassageStatus>,
  /** the passage scan as it goes: its status while it runs, null once it has ended */
  onPassageProgress: (listener: (source: PassageSource, status: PassageStatus | null) => void): (() => void) => {
    const handler = (_e: Electron.IpcRendererEvent, source: PassageSource, status: PassageStatus | null): void => listener(source, status);
    ipcRenderer.on("passages:progress", handler);
    return () => ipcRenderer.removeListener("passages:progress", handler);
  },
  /** the passage scan under way, if any, and how far it got */
  runningPassageScan: () => ipcRenderer.invoke("passages:running") as Promise<{ source: PassageSource; status: PassageStatus } | null>,
  songDna: (id: string) => ipcRenderer.invoke("passages:dna", id) as Promise<import("./song-dna").DnaResult>,
  acousticGenre: (id: string) => ipcRenderer.invoke("passages:genre", id) as Promise<AcousticGenre | null>,
  scanPassages: (source: PassageSource = "local") => ipcRenderer.invoke("passages:scan", source) as Promise<PassageStatus>,
  stopPassages: (source: PassageSource = "local") => ipcRenderer.invoke("passages:stop", source) as Promise<void>,
  similarPassages: (id: string, seconds: number, mode: PassageMode) => ipcRenderer.invoke("passages:similar", id, seconds, mode) as Promise<PassageResults>,
  soundFacts: () => ipcRenderer.invoke("sound:facts") as Promise<Record<string, SoundFacts>>,
  /** a short low-rate stretch of a server song (from startSeconds on), for measuring it here */
  soundExcerpt: (id: string, startSeconds: number) => ipcRenderer.invoke("sound:excerpt", id, startSeconds) as Promise<Uint8Array | number | null>,
  /** what was measured of a server song, kept with the rest */
  soundKeep: (id: string, facts: SoundFacts) => ipcRenderer.invoke("sound:keep", id, facts) as Promise<boolean>,
  /** a server song whose stretch was empty, too short or refused: left for a month */
  soundSkip: (id: string, reason: "unreadable" | "refused" | "short") => ipcRenderer.invoke("sound:skip", id, reason) as Promise<boolean>,
  /** the songs that can't be measured and why, counted as looked at */
  soundSkipped: () => ipcRenderer.invoke("sound:skipped") as Promise<{ id: string; reason: "unreadable" | "refused" | "short" }[]>,
  /** "Try again": every song that couldn't be measured, once more */
  soundRetry: () => ipcRenderer.invoke("sound:retry") as Promise<number>,
  /** what another device measured, taken in through the sync service: how many */
  soundAdopt: (entries: { id: string; facts: SoundFacts }[]) => ipcRenderer.invoke("sound:adopt", entries) as Promise<number>,
  /** the server songs measured already */
  soundMeasured: () => ipcRenderer.invoke("sound:measured") as Promise<string[]>,
  setSoundAnalysis: (on: boolean) => ipcRenderer.invoke("sound:enabled", on),
  onSoundUpdated: (cb: () => void): (() => void) => {
    const listener = (): void => cb();
    ipcRenderer.on("sound:updated", listener);
    return () => ipcRenderer.removeListener("sound:updated", listener);
  },
  /** how much each song belongs to this moment of the day and week, from the listening history */
  listensMoment: () => ipcRenderer.invoke("listens:moment") as Promise<MomentScore[]>,
  /** the shared listening history (src/lib/listenSync.ts): this computer's own plays from a place on, in the order they counted, and how many there are */
  listensPending: (from: number, max: number) => ipcRenderer.invoke("listens:pending", from, max) as Promise<{ listens: import("../src/lib/listenSync").WireListen[]; total: number }>,
  /** the other devices' plays, into the history and Replay's counts; how many were new here */
  listensTake: (listens: unknown[], devices: Record<string, unknown>) => ipcRenderer.invoke("listens:take", listens, devices) as Promise<{ added: number }>,
  /** album genres from MusicBrainz and Wikidata: what's known so far (electron/album-genres.ts) */
  albumGenresKnown: () => ipcRenderer.invoke("genres:known") as Promise<Record<string, import("./album-genres").AlbumGenreEntry>>,
  /** albums to ask about in the background; how many were new */
  albumGenresAsk: (albums: { key: string; title: string; artist: string }[]) => ipcRenderer.invoke("genres:ask", albums) as Promise<number>,
  /** the setting went off: nothing more is asked */
  albumGenresStop: () => ipcRenderer.invoke("genres:stop") as Promise<void>,
  /** answers came in */
  onAlbumGenres: (listener: () => void) => {
    const handler = (): void => listener();
    ipcRenderer.on("genres:updated", handler);
    return () => ipcRenderer.removeListener("genres:updated", handler);
  },
  /** the songs played around a song (its copies' ids), from the listening history */
  listensTogether: (ids: string[], limit = 40) => ipcRenderer.invoke("listens:together", ids, limit) as Promise<{ id: string; score: number }[]>,
  /** Settings → Network & privacy: what may go out and what's kept (electron/net-gate.ts) */
  setPrivacy: (policy: { ownOnly: boolean; off: string[]; recordListening: boolean }) => ipcRenderer.invoke("net:privacy", policy) as Promise<boolean>,
  /** the connection log: this run's requests to the internet, by service */
  netActivity: () => ipcRenderer.invoke("net:activity") as Promise<import("./net-gate").NetActivity>,
  /** where the data lives (electron/data-location.ts) */
  dataPlace: () => ipcRenderer.invoke("data:place") as Promise<import("./data-location").DataPlace>,
  dataUsage: () => ipcRenderer.invoke("data:usage") as Promise<{ listening: number; searches: number; skips: number; analysis: number; caches: number; total: number }>,
  /** a move of the data folder, done at the next start; Songsta starts again for it */
  dataMove: (target: string) => ipcRenderer.invoke("data:move", target) as Promise<{ ok: boolean; reason?: string }>,
  dataCancelMove: () => ipcRenderer.invoke("data:cancelMove") as Promise<void>,
  /** the old place's data goes */
  dataForgetLeftover: () => ipcRenderer.invoke("data:forgetLeftover") as Promise<boolean>,
  /** the network caches go at the next start; Songsta starts again for it */
  dataClearCaches: () => ipcRenderer.invoke("data:clearCaches") as Promise<boolean>,
  /** every play kept on this computer goes: the listening history and Replay's counts */
  dataClearListening: () => ipcRenderer.invoke("data:clearListening") as Promise<boolean>,
  dataPickFolder: () => ipcRenderer.invoke("data:pickFolder") as Promise<string | null>,
  dataOpen: () => ipcRenderer.invoke("data:open") as Promise<string>,
  listensPage: (before?: number, limit = 100) =>
    ipcRenderer.invoke("listens:page", before, limit) as Promise<{ listens: Listen[]; more: boolean; total: number }>,
  listensExport: () => ipcRenderer.invoke("listens:export") as Promise<{ path: string; count: number } | null>,
  /** About a song — its story and credits — and an artist's photo and banner (Genius, electron/song-info.ts) */
  metaSong: (title: string, artist: string) => ipcRenderer.invoke("meta:song", title, artist) as Promise<SongInfo | null>,
  metaArtistImages: (name: string) => ipcRenderer.invoke("meta:artistImages", name) as Promise<ArtistImages | null>,
  /** an artist's Wikimedia picture at banner size, with its size (electron/wikimedia.ts) */
  metaArtistPicture: (name: string) => ipcRenderer.invoke("meta:artistPicture", name) as Promise<ArtistPicture | null>,

  // Jellyfin server (token stays in the main process)
  jellyfinStatus: () => ipcRenderer.invoke("jellyfin:status"),
  /** the server's address away from home (a tunnel or proxy); empty takes it back */
  jellyfinSetAway: (address: string) => ipcRenderer.invoke("jellyfin:setAway", address) as Promise<JellyfinStatus>,
  /** home or away changed: the server's other address answers now */
  onJellyfinReach: (listener: (s: JellyfinStatus) => void): (() => void) => {
    const handler = (_e: Electron.IpcRendererEvent, s: JellyfinStatus): void => listener(s);
    ipcRenderer.on("jellyfin:reach", handler);
    return () => ipcRenderer.removeListener("jellyfin:reach", handler);
  },
  jellyfinConnect: (input: { server: string; username?: string; password?: string; apiKey?: string }) =>
    ipcRenderer.invoke("jellyfin:connect", input),
  jellyfinDisconnect: () => ipcRenderer.invoke("jellyfin:disconnect"),
  jellyfinLibrary: () => ipcRenderer.invoke("jellyfin:library"),
  jellyfinRefresh: () => ipcRenderer.invoke("jellyfin:refresh"),
  /** the server's songs listed again (the relist at start): whether anything changed; null when they couldn't be listed */
  jellyfinRelist: () => ipcRenderer.invoke("jellyfin:relist") as Promise<boolean | null>,

  // AutoEQ headphone profiles (index cached for a week in the main process)
  autoEqSearch: (q: string) =>
    ipcRenderer.invoke("autoeq:search", q) as Promise<{ name: string; source: string; rig?: string; path: string }[]>,
  autoEqFetch: (p: string) => ipcRenderer.invoke("autoeq:fetch", p),

  // Navidrome / Subsonic server (only a hashed token is kept, in the main process)
  subsonicStatus: () => ipcRenderer.invoke("subsonic:status"),
  subsonicConnect: (input: { server: string; username: string; password: string }) =>
    ipcRenderer.invoke("subsonic:connect", input),
  subsonicDisconnect: () => ipcRenderer.invoke("subsonic:disconnect"),
  subsonicLibrary: () => ipcRenderer.invoke("subsonic:library"),
  subsonicRefresh: () => ipcRenderer.invoke("subsonic:refresh"),
  subsonicRelist: () => ipcRenderer.invoke("subsonic:relist") as Promise<boolean | null>,

  // The sync service: playlists and where playback stopped (lib/homeSync.ts); the login stays in the main process
  homeSyncInfo: () => ipcRenderer.invoke("homeSync:info") as Promise<HomeSyncInfo>,
  /** a song only a linked phone has: where the player gets it, through the stream proxy; null for any other address */
  peerTrackUrl: (address: string) => ipcRenderer.invoke("library:peerurl", address) as Promise<string | null>,
  homeSyncSetAddress: (address: string) => ipcRenderer.invoke("homeSync:setAddress", address) as Promise<HomeSyncInfo>,
  homeSyncRequest: (method: "GET" | "PUT" | "POST" | "DELETE", path: string, body?: unknown, timeoutMs?: number) =>
    ipcRenderer.invoke("homeSync:request", method, path, body, timeoutMs) as Promise<{ status: number; body: any }>,
  /** Home Assistant's Songsta integration: a code it links with ({ code, until }), and unlinking */
  homeSyncHaPair: () => ipcRenderer.invoke("homeSync:haPair") as Promise<{ status: number; body: any }>,
  homeSyncHaUnlink: () => ipcRenderer.invoke("homeSync:haUnlink") as Promise<{ status: number; body: any }>,
  /** keys for other systems (Settings → Extensions → Home Assistant → Other systems); a new one comes back this once */
  homeSyncHaClients: () => ipcRenderer.invoke("homeSync:haClients") as Promise<HaClient[]>,
  homeSyncHaMakeClient: (name: string, control: boolean) => ipcRenderer.invoke("homeSync:haMakeClient", name, control) as Promise<{ id: string; key: string }>,
  homeSyncHaDropClient: (id: string) => ipcRenderer.invoke("homeSync:haDropClient", id) as Promise<HaClient[]>,
  // Phones at home without a sync service: this computer runs one for them (home-link.ts)
  homeLinkStatus: () => ipcRenderer.invoke("homeLink:status") as Promise<HomeLinkStatus>,
  homeLinkSetEnabled: (on: boolean) => ipcRenderer.invoke("homeLink:setEnabled", on) as Promise<HomeLinkStatus>,
  homeLinkOpenPairing: (offer?: { suggest: "same" | "new"; name?: string }) => ipcRenderer.invoke("homeLink:openPairing", offer) as Promise<HomeLinkStatus>,
  homeLinkClosePairing: () => ipcRenderer.invoke("homeLink:closePairing") as Promise<HomeLinkStatus>,
  homeLinkRemove: (id: string) => ipcRenderer.invoke("homeLink:remove", id) as Promise<HomeLinkStatus>,
  /** a phone paired, the code ran out, or it started or stopped */
  onHomeLinkChanged: (listener: () => void): (() => void) => {
    const handler = (): void => listener();
    ipcRenderer.on("homeLink:changed", handler);
    return () => ipcRenderer.removeListener("homeLink:changed", handler);
  },
  // Server sync: favorites ↔ Liked Songs, plays reported (what to change is decided in the renderer)
  jellyfinUsers: () => ipcRenderer.invoke("jellyfin:users") as Promise<JellyfinUser[]>,
  jellyfinSetSyncUser: (id: string | null) => ipcRenderer.invoke("jellyfin:setSyncUser", id) as Promise<JellyfinStatus>,
  serverFavorites: () =>
    ipcRenderer.invoke("server:favorites") as Promise<{
      jellyfin: { ok: boolean; tracks: JellyfinTrack[]; error?: string } | null;
      subsonic: { ok: boolean; tracks: SubsonicTrack[]; error?: string } | null;
    }>,
  serverSetFavorite: (id: string, favorite: boolean) => ipcRenderer.invoke("server:setFavorite", id, favorite) as Promise<void>,
  serverPlayed: (id: string, at: number) => ipcRenderer.invoke("server:played", id, at) as Promise<void>,
  serverNowPlaying: (id: string) => ipcRenderer.invoke("server:nowPlaying", id) as Promise<void>,

  // Window controls (frameless window — chrome drawn by the renderer)
  windowMinimize: () => ipcRenderer.send("window:minimize"),
  windowMaximizeToggle: () => ipcRenderer.send("window:maximizeToggle"),
  windowClose: () => ipcRenderer.send("window:close"),
  isMaximized: () => ipcRenderer.invoke("window:isMaximized"),
  setOverlayChrome: (visible: boolean) => ipcRenderer.invoke("window:setOverlayChrome", visible),
  setFullScreen: (fs: boolean) => ipcRenderer.invoke("window:setFullScreen", fs),
  onMaximizeChange: (cb: (maximized: boolean) => void): (() => void) => {
    const listener = (_e: unknown, maximized: boolean): void => cb(maximized);
    ipcRenderer.on("window:maximized", listener as never);
    return () => ipcRenderer.removeListener("window:maximized", listener as never);
  },
  onFullScreenChange: (cb: (fullscreen: boolean) => void): (() => void) => {
    const listener = (_e: unknown, fullscreen: boolean): void => cb(fullscreen);
    ipcRenderer.on("window:fullscreen", listener as never);
    return () => ipcRenderer.removeListener("window:fullscreen", listener as never);
  },

  // Native miniplayer (PiP) window — a separate always-on-top BrowserWindow.
  // The main window broadcasts playback snapshots and executes transport
  // commands; the PiP window renders them. Closing the PiP never touches
  // playback.
  pipToggle: () => ipcRenderer.invoke("pip:toggle"),
  pipIsOpen: () => ipcRenderer.invoke("pip:isOpen"),
  pipClose: () => ipcRenderer.send("pip:close"),
  // Real native minimize (the window stays alive and restorable from the
  // Windows taskbar) — playback and the main window are untouched.
  pipMinimize: () => ipcRenderer.send("pip:minimize"),
  pipShowMain: () => ipcRenderer.send("pip:show-main"),
  pipSendState: (snapshot: unknown) => ipcRenderer.send("pip:state", snapshot),
  pipSendCommand: (command: unknown) => ipcRenderer.send("pip:command", command),
  onPipState: (cb: (snapshot: unknown) => void): (() => void) => {
    const listener = (_e: unknown, snapshot: unknown): void => cb(snapshot);
    ipcRenderer.on("pip:state", listener as never);
    return () => ipcRenderer.removeListener("pip:state", listener as never);
  },
  onPipCommand: (cb: (command: unknown) => void): (() => void) => {
    const listener = (_e: unknown, command: unknown): void => cb(command);
    ipcRenderer.on("pip:command", listener as never);
    return () => ipcRenderer.removeListener("pip:command", listener as never);
  },
  onPipOpenChange: (cb: (open: boolean) => void): (() => void) => {
    const listener = (_e: unknown, open: boolean): void => cb(open);
    ipcRenderer.on("pip:open-changed", listener as never);
    return () => ipcRenderer.removeListener("pip:open-changed", listener as never);
  },
  onPipNeedState: (cb: () => void): (() => void) => {
    const listener = (): void => cb();
    ipcRenderer.on("pip:need-state", listener as never);
    return () => ipcRenderer.removeListener("pip:need-state", listener as never);
  },
  // Native cursor watch: the main process polls the OS pointer against the
  // PiP bounds — the one reliable inside/outside signal, because renderer
  // pointer events stop over the window's app-region drag pad.
  onPipCursorInside: (cb: (inside: boolean) => void): (() => void) => {
    const listener = (_e: unknown, inside: boolean): void => cb(inside);
    ipcRenderer.on("pip:cursor-inside", listener as never);
    return () => ipcRenderer.removeListener("pip:cursor-inside", listener as never);
  },

  // Persistence (JSON files in userData)
  readData: async (name: string) => {
    try {
      return await ipcRenderer.invoke("data:read", name, await documentScope());
    } catch {
      return null;
    }
  },
  writeData: async (name: string, data: unknown) => {
    const scope = await documentScope();
    return ipcRenderer.invoke("data:write", name, data, scope);
  },
  resetData: () => ipcRenderer.invoke("app:resetData"),

  // Backup export / import (native save/open pickers in main)
  backupExport: () => ipcRenderer.invoke("backup:export"),
  backupImport: () => ipcRenderer.invoke("backup:import"),

  // macOS application menu: commands flow menu → renderer, playback state
  // flows renderer → menu (checkmarks). No-ops on other platforms.
  onMenuCommand: (cb: (command: string) => void): (() => void) => {
    const listener = (_e: unknown, command: string): void => cb(command);
    ipcRenderer.on("menu:command", listener as never);
    return () => ipcRenderer.removeListener("menu:command", listener as never);
  },
  menuPushState: (state: { playing: boolean; shuffle: boolean; repeat: "off" | "all" | "one" }) =>
    ipcRenderer.send("menu:push-state", state),

  /** The newest release's version number, asked of GitHub (lib/newVersion.ts); null without an answer. */
  latestVersion: () => ipcRenderer.invoke("app:latestVersion") as Promise<string | null>,
  updateState: () => ipcRenderer.invoke("update:state") as Promise<UpdateState>,
  startUpdate: () => ipcRenderer.invoke("update:start") as Promise<void>,
  installUpdate: () => ipcRenderer.invoke("update:install") as Promise<void>,

  /** Plugins (Settings → Extensions; electron/plugins.ts). */
  plugins: {
    list: () => ipcRenderer.invoke("plugins:list") as Promise<PluginsShown>,
    /** the same, once Songsta's list and newer versions were looked for */
    refresh: () => ipcRenderer.invoke("plugins:refresh") as Promise<PluginsShown>,
    look: (where: { listed: string } | { github: string }) => ipcRenderer.invoke("plugins:look", where) as Promise<PluginOffer>,
    pickFolder: () => ipcRenderer.invoke("plugins:pick") as Promise<PluginOffer | null>,
    install: (ticket: string) => ipcRenderer.invoke("plugins:install", ticket) as Promise<PluginShown>,
    update: (id: string) => ipcRenderer.invoke("plugins:update", id) as Promise<{ installed: PluginShown | null; offer: PluginOffer | null }>,
    remove: (id: string) => ipcRenderer.invoke("plugins:remove", id) as Promise<void>,
    setOn: (id: string, on: boolean) => ipcRenderer.invoke("plugins:on", id, on) as Promise<void>,
    setValue: (id: string, key: string, value: string | boolean) => ipcRenderer.invoke("plugins:value", id, key, value) as Promise<void>,
    press: (id: string, key: string) => ipcRenderer.invoke("plugins:button", id, key) as Promise<void>,
    notes: () => ipcRenderer.invoke("plugins:notes") as Promise<PluginNote[]>,
    clearNotes: () => ipcRenderer.invoke("plugins:clearNotes") as Promise<void>,
    menu: (id: string, key: string, song: PluginSong) => ipcRenderer.send("plugins:menu", id, key, song),
    playing: (now: PluginNow | null) => ipcRenderer.send("plugins:playing", now),
    language: (language: string) => ipcRenderer.send("plugins:language", language),
    onChanged: (callback: () => void) => {
      const listener = (): void => callback();
      ipcRenderer.on("plugins:changed", listener);
      return () => ipcRenderer.removeListener("plugins:changed", listener);
    },
    /** A plugin asks for something only the page knows or can do (src/lib/pluginBridge.ts); what comes back answers it. */
    onAsk: (answer: (what: string, args: unknown[]) => unknown) => {
      const listener = (_e: unknown, n: number, what: string, args: unknown[]): void => {
        void Promise.resolve()
          .then(() => answer(what, args))
          .then(
            (value) => ipcRenderer.send("plugins:answer", n, { value }),
            (err: unknown) => ipcRenderer.send("plugins:answer", n, { error: err instanceof Error ? err.message : String(err) })
          );
      };
      ipcRenderer.on("plugins:ask", listener as never);
      return () => ipcRenderer.removeListener("plugins:ask", listener as never);
    },
  },
  onUpdateState: (callback: (state: UpdateState) => void) => {
    const listener = (_e: unknown, state: UpdateState): void => callback(state);
    ipcRenderer.on("update:state", listener as never);
    return () => ipcRenderer.removeListener("update:state", listener as never);
  },

  // Filesystem helpers
  pickFolder: () => ipcRenderer.invoke("app:pickFolder"),
  /** Keeps a picture chosen for an album; resolves to its localart:// address. */
  saveArtwork: (bytes: Uint8Array) => ipcRenderer.invoke("art:save", bytes) as Promise<string | null>,
  /** Save text the app composed (e.g. a CSV list) where the user picks; resolves to the path, or null if cancelled. */
  saveTextFile: (suggestedName: string, content: string) =>
    ipcRenderer.invoke("file:saveText", suggestedName, content) as Promise<string | null>,
  revealPath: (p: string) => ipcRenderer.invoke("app:revealPath", p),
  openPath: (p: string) => ipcRenderer.invoke("app:openPath", p),
  /** Casting to a network player (electron/cast.ts): find, start, load a song, steer, stop. */
  castFind: () => ipcRenderer.invoke("cast:find") as Promise<FoundDevice[]>,
  castStart: (id: string, session?: string) => ipcRenderer.invoke("cast:start", id, session) as Promise<CastStatus>,
  castLoad: (song: { id: string; title: string; artist: string; album?: string; duration: number; art?: string }, position: number, play: boolean, session?: string) =>
    ipcRenderer.invoke("cast:load", song, position, play, session) as Promise<void>,
  castControl: (action: "play" | "pause" | "seek" | "volume" | "mute", value = 0, session?: string, device?: string) =>
    ipcRenderer.invoke("cast:control", action, value, session, device) as Promise<void>,
  castJoin: (session: string, device: string) => ipcRenderer.invoke("cast:join", session, device) as Promise<void>,
  /** how far ahead each device plays in a group, in ms, set by hand */
  castPlayAhead: (map: Record<string, number>) => ipcRenderer.invoke("cast:playAhead", map) as Promise<void>,
  castLeave: (session: string, device: string) => ipcRenderer.invoke("cast:leave", session, device) as Promise<boolean>,
  castAgain: () => ipcRenderer.invoke("cast:again") as Promise<void>,
  devicePower: (id: string) => ipcRenderer.invoke("device:power", id) as Promise<{ on: boolean; input: string } | null>,
  deviceSwitchOff: (id: string) => ipcRenderer.invoke("device:switchOff", id) as Promise<boolean>,
  deviceCommand: (id: string, word: string) => ipcRenderer.invoke("device:command", id, word) as Promise<boolean>,
  tvPairStart: (id: string) => ipcRenderer.invoke("tv:pairStart", id) as Promise<void>,
  tvPairFinish: (code: string) => ipcRenderer.invoke("tv:pairFinish", code) as Promise<"ok" | "mistyped" | "refused" | "failed">,
  tvPairCancel: () => ipcRenderer.invoke("tv:pairCancel") as Promise<void>,
  tvPower: (id: string) => ipcRenderer.invoke("tv:power", id) as Promise<{ on: boolean; input: string; tv?: boolean; busy?: boolean } | null>,
  tvOff: (id: string) => ipcRenderer.invoke("tv:off", id) as Promise<boolean>,
  firewallMatters: () => ipcRenderer.invoke("firewall:matters") as Promise<boolean>,
  firewallHasRule: () => ipcRenderer.invoke("firewall:hasRule") as Promise<boolean>,
  firewallAllow: () => ipcRenderer.invoke("firewall:allow") as Promise<boolean>,
  castStop: (session?: string) => ipcRenderer.invoke("cast:stop", session) as Promise<void>,
  onCastStatus: (listener: (s: CastStatus) => void): (() => void) => {
    const handler = (_e: Electron.IpcRendererEvent, s: CastStatus): void => listener(s);
    ipcRenderer.on("cast:status", handler);
    return () => ipcRenderer.removeListener("cast:status", handler);
  },
  /** M3U playlists (electron/m3u.ts): a picked file's entries, paths resolved; or a written one. */
  openM3u: () => ipcRenderer.invoke("playlist:openM3u") as Promise<{ name: string; entries: M3uEntry[] } | null>,
  saveM3u: (suggestedName: string, content: string) =>
    ipcRenderer.invoke("playlist:saveM3u", suggestedName, content) as Promise<string | null>,
  /** Bought music: a store's ZIP, unpacked into a library folder (electron/archive-import.ts). */
  pickArchive: () => ipcRenderer.invoke("library:pickArchive") as Promise<string | null>,
  importArchive: (zipPath: string, folder: string) =>
    ipcRenderer.invoke("library:importArchive", zipPath, folder) as Promise<ArchiveImport>,
  /** A Spotify export inside a ZIP: the text of its playlist and Liked Songs files; `music` when it is a store's album instead. */
  readExportArchive: (zipPath: string) =>
    ipcRenderer.invoke("library:readExportArchive", zipPath) as Promise<{ files: { name: string; text: string }[]; music: boolean }>,
  /** A dropped file's path on disk ("" when it has none). */
  pathForFile: (file: File): string => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return "";
    }
  },

  // Downloads
  startDownload: (track: Track, dir?: string) => ipcRenderer.invoke("download:start", track, dir),
  cancelDownload: (id: string) => ipcRenderer.invoke("download:cancel", id),
  downloadQueue: () => ipcRenderer.invoke("download:queue"),
  /** of these offline copies, the ones gone from the disk (the check at start) */
  downloadsMissing: (paths: string[]) => ipcRenderer.invoke("download:missing", paths) as Promise<string[]>,
  /** "Remove download": the offline copy goes to the recycle bin */
  removeOfflineCopy: (path: string) => ipcRenderer.invoke("download:remove", path) as Promise<boolean>,
  onDownloadEvent: (cb: (e: { type: string; id: string; downloaded?: number; total?: number; path?: string; reason?: string }) => void): (() => void) => {
    const listener = (_e: unknown, ev: { type: string; id: string }): void => cb(ev);
    ipcRenderer.on("download:event", listener as never);
    return () => ipcRenderer.removeListener("download:event", listener as never);
  },
};

contextBridge.exposeInMainWorld("bytune", api);

export type ByTuneApi = typeof api;
