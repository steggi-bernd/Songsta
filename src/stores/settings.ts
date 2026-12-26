/** User settings (persisted). Dark theme only — no theme switching. */
import type { DeviceLink } from "../lib/devicePower";
import { FLAT_PEQ, type ParametricEq } from "../lib/peq";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { storage } from "../lib/persist";
import { savedState } from "../lib/savedState";
import { DEFAULT_EXPLORE_SORTS, type ExploreSort, type ExploreTab } from "../lib/exploreRows";
import { DEFAULT_COLUMNS, type ColumnChoice, type ListSort } from "../lib/trackColumns";
import { NO_VERSION_MEMORY, type NewVersionMemory } from "../lib/newVersion";
export type { ExploreSort, ExploreTab };

export type LibraryOrder = "played" | "added" | "alpha" | "artist";

interface SettingsState {
  /* Playback */
  crossfadeSeconds: number;
  smartFade: boolean;
  skipSilence: boolean;
  autoplay: boolean;
  /** going to another song ends repeat-one: the whole list repeats from there */
  skipEndsRepeatOne: boolean;
  /** the song lists' columns: which, and how wide (lib/trackColumns.ts) */
  trackColumns: ColumnChoice;
  /** each song list's order when it isn't its own, by list ("liked", a playlist's or album's id) */
  listSorts: Record<string, ListSort>;
  /** 0.5..2 — persisted playback speed (pitch-preserving) */
  playbackSpeed: number;
  /** Audio output device (setSinkId). "" follows the system default. */
  audioSinkId: string;
  /** 10-band graphic EQ; gains in dB (−12..+12), one per EQ_BANDS entry */
  eqEnabled: boolean;
  eqGains: number[];
  /** which EQ runs while enabled: the 10-band sliders or the parametric/AutoEQ profile */
  eqMode: "graphic" | "parametric";
  peq: ParametricEq;
  /** ReplayGain leveling for library songs (tags, Jellyfin/Navidrome gains) */
  replayGainMode: "off" | "track" | "album";
  /** loudness the leveling aims for, LUFS (ReplayGain itself is referenced to −18) */
  replayGainTarget: number;

  /* Appearance */
  /** Left library panel folded down to an icon rail */
  sidebarCollapsed: boolean;
  /** the library panel's order: everything by when it last played (the pinned
      rows aside), or the albums by when added, title or artist */
  libraryOrder: LibraryOrder;
  /** Rescan imported folders automatically when files change */
  watchFolders: boolean;
  reduceAnimation: boolean;
  reduceDynamicBlur: boolean;
  liquidGlass: boolean;
  fullBleedArtwork: boolean;
  legacyMeshGradient: boolean;
  animatedCanvas: boolean;
  syncedLyrics: boolean;
  blurUnfocusedLyrics: boolean;

  /* Local music */
  localMusicFolder: string | null;
  filterNonMusicAudio: boolean;

  /* Miscellaneous */
  dontRepeatSuggestions: boolean;
  hideVolumeBar: boolean;
  /** a short note and a dot when a newer version is out (lib/newVersion.ts) */
  checkNewVersion: boolean;
  newVersion: NewVersionMemory;
  /** the first start's pages were gone through, or weren't needed */
  setupDone: boolean;
  /** lists downloaded as a whole: they stay whole (lib/keptLists.ts) */
  keptLists: string[];
  /** Liked Songs' own picture, chosen by hand (a localart:// file on this computer); null: the heart */
  likedCover: string | null;
  /** which device hangs on which input of a receiver (lib/devicePower.ts) */
  deviceLinks: DeviceLink[];
  /** TVs that took this app's code: they can be switched off from here (lib/tvRemote.ts) */
  pairedTvs: string[];
  /** how far ahead a device plays in a group, in ms, set by hand; below zero behind (lib/groupSync.ts) */
  playAhead: Record<string, number>;
  /** TVs whose music left them unpaired: told once that pairing switches them off (lib/deviceSwitchOff.ts) */
  pairHinted: string[];
  /** a receiver goes off half a minute after the music has left it (lib/devicePower.ts) */
  switchOffDevices: boolean;
  /** where the app can replace itself: fetches a new version unasked, to install when it closes */
  autoUpdate: boolean;
  /** the version that ran last, for the note after an update */
  lastVersion: string;
  /** the song playing now as the Discord status (lib/discordPresence.ts) */
  discordPresence: boolean;
  /** the ID of an application of the user's own, for another name than Songsta's; empty uses Songsta's */
  discordOwnAppId: string;
  /** a button to Songsta's page under the Discord status */
  discordButton: boolean;
  /** Liked Songs ↔ the Jellyfin/Navidrome favorites, both ways (lib/serverSync.ts) */
  serverSync: boolean;
  /** playlists and where playback stopped through the sync service (lib/homeSync.ts) */
  syncPlaylists: boolean;
  /** count plays on the servers too */
  serverPlays: boolean;
  /** shop links next to the songs a Spotify import misses */
  storeLinks: boolean;
  /** Cyrillic lyrics get a Latin line under each line */
  lyricsLatin: boolean;
  /** with crossfade off, the next song starts the moment this one ends */
  gapless: boolean;
  /** songs that run on (live albums, DJ mixes, pairs that meet sounding) never crossfade or pause (lib/continuity.ts) */
  seamlessAlbums: boolean;
  /** tempo, key and energy of every song measured in the background (electron/sound-library.ts, lib/serverSound.ts); off pauses it */
  soundAnalysis: boolean;
  /** the media analysis was started by hand once: until then nothing is measured */
  soundAnalysisStarted: boolean;
  /** albums' genres also from MusicBrainz and Wikidata, weighed against the tags (lib/albumGenres.ts) */
  albumGenresOnline: boolean;
  /** internet services switched off (lib/netServices.ts ids); none: all on (Settings → Network & privacy) */
  netOff: string[];
  /** only your own servers and devices: every internet service off at once */
  netOwnOnly: boolean;
  /** plays are kept: the listening history, Replay, play counts */
  recordListening: boolean;
  /** searches are kept for the search page's recents */
  recordSearches: boolean;
  /** songs skipped early are kept, so mixes play them less */
  recordSkips: boolean;
  /** the listening history goes to your sync service and comes from your other devices */
  shareListens: boolean;
  /** the library's order, groups and album edits go through your sync service */
  shareLibrary: boolean;
  /** Explore: the open tab, list or tiles, and each tab's column order */
  exploreTab: ExploreTab;
  exploreLayout: "list" | "grid";
  exploreSort: Record<ExploreTab, ExploreSort>;
  /** the right panel's width, px (dragged at its left edge) */
  rightRailWidth: number;
  /** corner style of every rounded surface: half the old radius by default */
  corners: Corners;
  /** the shell's one colour: what plays, what's on, likes and the main buttons */
  accent: Accent;
  /** the app's own icon (window, taskbar, shortcuts): as it comes, or the logo or the tile behind it in the accent */
  appIcon: AppIconLook;
  /** full-screen Now Playing: rays dancing round the cover in the song's tempo, or the classic cover beside the lyrics */
  nowPlayingLook: "visualizer" | "classic";
  /** the classic look: lyrics or the queue beside the cover; off: both put away, title and artist beside the cover */
  nowPlayingSide: boolean;
  /** Home holds what the Your Library page had (2026-11-21); off: the earlier Home and the Your Library page */
  homeWithLibrary: boolean;
  /** with the earlier layout: the Your Library field at the top of the side panel, the way to the Your Library page; off for a panel as Spotify's */
  libraryField: boolean;

  setTrackColumns(v: ColumnChoice): void;
  /** `null`: the list's own order again */
  setListSort(list: string, sort: ListSort | null): void;
  setCrossfadeSeconds(v: number): void;
  setSmartFade(v: boolean): void;
  setSkipSilence(v: boolean): void;
  setAutoplay(v: boolean): void;
  setSkipEndsRepeatOne(v: boolean): void;
  setPlaybackSpeed(v: number): void;
  setAudioSinkId(sinkId: string): void;
  setEqEnabled(v: boolean): void;
  setEqGains(gains: number[]): void;
  setEqMode(mode: "graphic" | "parametric"): void;
  setPeq(peq: ParametricEq): void;
  setReplayGainMode(mode: "off" | "track" | "album"): void;
  setReplayGainTarget(lufs: number): void;
  setSidebarCollapsed(v: boolean): void;
  setLibraryOrder(v: LibraryOrder): void;
  setWatchFolders(v: boolean): void;
  setReduceAnimation(v: boolean): void;
  setReduceDynamicBlur(v: boolean): void;
  setLiquidGlass(v: boolean): void;
  setFullBleedArtwork(v: boolean): void;
  setLegacyMeshGradient(v: boolean): void;
  setAnimatedCanvas(v: boolean): void;
  setSyncedLyrics(v: boolean): void;
  setBlurUnfocusedLyrics(v: boolean): void;
  setLocalMusicFolder(v: string | null): void;
  setFilterNonMusicAudio(v: boolean): void;
  setDontRepeatSuggestions(v: boolean): void;
  setHideVolumeBar(v: boolean): void;
  setCheckNewVersion(v: boolean): void;
  setNewVersion(v: NewVersionMemory): void;
  setSetupDone(v: boolean): void;
  setKeptLists(v: string[]): void;
  setLikedCover(v: string | null): void;
  setDeviceLinks(v: DeviceLink[]): void;
  setPairedTvs(v: string[]): void;
  setPlayAhead(id: string, ms: number): void;
  setPairHinted(v: string[]): void;
  setSwitchOffDevices(v: boolean): void;
  setAutoUpdate(v: boolean): void;
  setLastVersion(v: string): void;
  setDiscordPresence(v: boolean): void;
  setDiscordOwnAppId(id: string): void;
  setDiscordButton(v: boolean): void;
  setServerSync(v: boolean): void;
  setSyncPlaylists(v: boolean): void;
  setServerPlays(v: boolean): void;
  setStoreLinks(v: boolean): void;
  setLyricsLatin(v: boolean): void;
  setGapless(v: boolean): void;
  setSeamlessAlbums(v: boolean): void;
  setSoundAnalysis(v: boolean): void;
  /** the first, hand-started run of the media analysis */
  startSoundAnalysis(): void;
  setAlbumGenresOnline(v: boolean): void;
  /** one internet service on or off */
  setServiceOn(id: string, on: boolean): void;
  /** several at once (the lyrics' main switch) */
  setServicesOn(ids: string[], on: boolean): void;
  setNetOwnOnly(v: boolean): void;
  setRecordListening(v: boolean): void;
  setRecordSearches(v: boolean): void;
  setRecordSkips(v: boolean): void;
  setShareListens(v: boolean): void;
  setShareLibrary(v: boolean): void;
  setExploreTab(v: ExploreTab): void;
  setExploreLayout(v: "list" | "grid"): void;
  setExploreSort(tab: ExploreTab, sort: ExploreSort): void;
  setRightRailWidth(px: number): void;
  setCorners(v: Corners): void;
  setAccent(v: Accent): void;
  setAppIcon(v: AppIconLook): void;
  setNowPlayingLook(v: "visualizer" | "classic"): void;
  setNowPlayingSide(v: boolean): void;
  setHomeWithLibrary(v: boolean): void;
  setLibraryField(v: boolean): void;
}

export type Corners = "round" | "soft" | "square";
export type Accent = "violet" | "blue" | "teal" | "green" | "amber" | "coral" | "pink" | "white";
export type AppIconLook = "standard" | "logo" | "tile";

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      crossfadeSeconds: 0,
      smartFade: false,
      skipSilence: false,
      autoplay: false,
      skipEndsRepeatOne: true,
      trackColumns: DEFAULT_COLUMNS,
      listSorts: {},
      playbackSpeed: 1,
      audioSinkId: "",
      eqEnabled: false,
      eqMode: "graphic",
      peq: FLAT_PEQ,
      replayGainMode: "track",
      replayGainTarget: -14,
      eqGains: Array(10).fill(0),

      sidebarCollapsed: false,
      libraryOrder: "played",
      watchFolders: true,
      reduceAnimation: false,
      reduceDynamicBlur: false,
      liquidGlass: true,
      fullBleedArtwork: false,
      legacyMeshGradient: false,
      animatedCanvas: false,
      syncedLyrics: true,
      blurUnfocusedLyrics: true,

      localMusicFolder: null,
      filterNonMusicAudio: true,

      dontRepeatSuggestions: false,
      hideVolumeBar: false,
      checkNewVersion: true,
      newVersion: NO_VERSION_MEMORY,
      setupDone: false,
      keptLists: [],
      likedCover: null,
      deviceLinks: [],
      pairedTvs: [],
      playAhead: {},
      pairHinted: [],
      switchOffDevices: true,
      autoUpdate: true,
      lastVersion: "",
      discordPresence: false,
      discordOwnAppId: "",
      discordButton: false,
      serverSync: true,
      syncPlaylists: true,
      serverPlays: true,
      storeLinks: false,
      lyricsLatin: true,
      gapless: true,
      seamlessAlbums: true,
      soundAnalysis: true,
      soundAnalysisStarted: false,
      albumGenresOnline: true,
      netOff: [],
      netOwnOnly: false,
      recordListening: true,
      recordSearches: true,
      recordSkips: true,
      shareListens: true,
      shareLibrary: true,
      exploreTab: "albums",
      exploreLayout: "list",
      exploreSort: DEFAULT_EXPLORE_SORTS,
      rightRailWidth: 328,
      corners: "soft",
      accent: "violet",
      appIcon: "standard",
      nowPlayingLook: "visualizer",
      nowPlayingSide: true,
      homeWithLibrary: true,
      libraryField: true,

      setTrackColumns: (trackColumns) => set({ trackColumns }),
      setListSort: (list, sort) =>
        set((st) => {
          const listSorts = { ...st.listSorts };
          if (sort) listSorts[list] = sort;
          else delete listSorts[list];
          return { listSorts };
        }),
      setCrossfadeSeconds: (crossfadeSeconds) => set({ crossfadeSeconds }),
      setSmartFade: (smartFade) => set({ smartFade }),
      setSkipSilence: (skipSilence) => set({ skipSilence }),
      setAutoplay: (autoplay) => set({ autoplay }),
      setSkipEndsRepeatOne: (skipEndsRepeatOne) => set({ skipEndsRepeatOne }),
      setPlaybackSpeed: (playbackSpeed) => set({ playbackSpeed: Math.min(2, Math.max(0.5, playbackSpeed)) }),
      setAudioSinkId: (audioSinkId) => set({ audioSinkId }),
      setEqEnabled: (eqEnabled) => set({ eqEnabled }),
      setEqGains: (eqGains) => set({ eqGains: eqGains.map((g) => Math.min(12, Math.max(-12, g))) }),
      setEqMode: (eqMode) => set({ eqMode }),
      setPeq: (peq) => set({ peq }),
      setReplayGainMode: (replayGainMode) => set({ replayGainMode }),
      setReplayGainTarget: (replayGainTarget) => set({ replayGainTarget }),
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      setLibraryOrder: (libraryOrder) => set({ libraryOrder }),
      setWatchFolders: (watchFolders) => set({ watchFolders }),
      setReduceAnimation: (reduceAnimation) => set({ reduceAnimation }),
      setReduceDynamicBlur: (reduceDynamicBlur) => set({ reduceDynamicBlur }),
      setLiquidGlass: (liquidGlass) => set({ liquidGlass }),
      setFullBleedArtwork: (fullBleedArtwork) => set({ fullBleedArtwork }),
      setLegacyMeshGradient: (legacyMeshGradient) => set({ legacyMeshGradient }),
      setAnimatedCanvas: (animatedCanvas) => set({ animatedCanvas }),
      setSyncedLyrics: (syncedLyrics) => set({ syncedLyrics }),
      setBlurUnfocusedLyrics: (blurUnfocusedLyrics) => set({ blurUnfocusedLyrics }),
      setLocalMusicFolder: (localMusicFolder) => set({ localMusicFolder }),
      setFilterNonMusicAudio: (filterNonMusicAudio) => set({ filterNonMusicAudio }),
      setDontRepeatSuggestions: (dontRepeatSuggestions) => set({ dontRepeatSuggestions }),
      setHideVolumeBar: (hideVolumeBar) => set({ hideVolumeBar }),
      setCheckNewVersion: (checkNewVersion) => set({ checkNewVersion }),
      setNewVersion: (newVersion) => set({ newVersion }),
      setSetupDone: (setupDone) => set({ setupDone }),
      setKeptLists: (keptLists) => set({ keptLists }),
      setLikedCover: (likedCover) => set({ likedCover }),
      setDeviceLinks: (deviceLinks) => set({ deviceLinks }),
      setPairedTvs: (pairedTvs) => set({ pairedTvs }),
      setPairHinted: (pairHinted) => set({ pairHinted }),
      setPlayAhead: (id, ms) =>
        set((s) => {
          const playAhead = { ...s.playAhead };
          if (ms) playAhead[id] = ms;
          else delete playAhead[id];
          return { playAhead };
        }),
      setSwitchOffDevices: (switchOffDevices) => set({ switchOffDevices }),
      setAutoUpdate: (autoUpdate) => set({ autoUpdate }),
      setLastVersion: (lastVersion) => set({ lastVersion }),
      setDiscordPresence: (discordPresence) => set({ discordPresence }),
      // Only the digits survive a paste ("ID: 1234…", spaces, a trailing newline).
      setDiscordOwnAppId: (id) => set({ discordOwnAppId: id.replace(/\D/g, "").slice(0, 22) }),
      setDiscordButton: (discordButton) => set({ discordButton }),
      setServerSync: (serverSync) => set({ serverSync }),
      setSyncPlaylists: (syncPlaylists) => set({ syncPlaylists }),
      setServerPlays: (serverPlays) => set({ serverPlays }),
      setStoreLinks: (storeLinks) => set({ storeLinks }),
      setLyricsLatin: (lyricsLatin) => set({ lyricsLatin }),
      setGapless: (gapless) => set({ gapless }),
      setSeamlessAlbums: (seamlessAlbums) => set({ seamlessAlbums }),
      setSoundAnalysis: (soundAnalysis) => set({ soundAnalysis }),
      startSoundAnalysis: () => set({ soundAnalysisStarted: true, soundAnalysis: true }),
      setAlbumGenresOnline: (albumGenresOnline) => set({ albumGenresOnline }),
      setServiceOn: (id, on) => set((st) => ({ netOff: on ? st.netOff.filter((x) => x !== id) : [...new Set([...st.netOff, id])] })),
      setServicesOn: (ids, on) => set((st) => ({ netOff: on ? st.netOff.filter((x) => !ids.includes(x)) : [...new Set([...st.netOff, ...ids])] })),
      setNetOwnOnly: (netOwnOnly) => set({ netOwnOnly }),
      setRecordListening: (recordListening) => set({ recordListening }),
      setRecordSearches: (recordSearches) => set({ recordSearches }),
      setRecordSkips: (recordSkips) => set({ recordSkips }),
      setShareListens: (shareListens) => set({ shareListens }),
      setShareLibrary: (shareLibrary) => set({ shareLibrary }),
      setExploreTab: (exploreTab) => set({ exploreTab }),
      setExploreLayout: (exploreLayout) => set({ exploreLayout }),
      setExploreSort: (tab, sort) => set((st) => ({ exploreSort: { ...st.exploreSort, [tab]: sort } })),
      setRightRailWidth: (px) => set({ rightRailWidth: Math.round(px) }),
      setCorners: (corners) => set({ corners }),
      setAccent: (accent) => set({ accent }),
      setAppIcon: (appIcon) => set({ appIcon }),
      setNowPlayingLook: (nowPlayingLook) => set({ nowPlayingLook }),
      setNowPlayingSide: (nowPlayingSide) => set({ nowPlayingSide }),
      setHomeWithLibrary: (homeWithLibrary) => set({ homeWithLibrary }),
      setLibraryField: (libraryField) => set({ libraryField }),
    }),
    {
      name: "settings",
      storage: createJSONStorage(() => storage),
      // The panel used to sort only its albums ("librarySort"): a title or
      // artist order chosen there stays; the old default gives way to
      // Recently played.
      // An Application ID saved before Songsta had its own Discord application
      // ("discordClientId") was one the user had to make, named ByTune as the
      // app said then: Discord would go on showing that name, so it is let go.
      // Explore's orders saved before a tab was there (Playlists, 2026-12-05)
      // take that tab's own default.
      merge: (persisted, current) => {
        const saved: Partial<SettingsState> & { librarySort?: string; discordClientId?: unknown } = savedState(persisted, current);
        delete saved.discordClientId;
        const libraryOrder: LibraryOrder =
          saved.libraryOrder ?? (saved.librarySort === "alpha" || saved.librarySort === "artist" ? saved.librarySort : "played");
        const exploreSort = { ...DEFAULT_EXPLORE_SORTS, ...(saved.exploreSort ?? {}) };
        return { ...current, ...saved, libraryOrder, exploreSort };
      },
    }
  )
);