import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, useMemo } from "react";
import { useLibraryIndex } from "../lib/catalogIndex";
import { Chevron, Divider, ROW_INSET, SettingsGroup, SettingsRow, Switch, TEXT_INSET } from "../components/SettingsChrome";
import {
  Activity,
  AppWindow,
  Blocks,
  AudioLines,
  Tags,
  BarChart3,
  Check,
  Circle,
  CircleAlert,
  CircleCheck,
  Disc3,
  Download,
  Droplets,
  ExternalLink,
  FileAudio,
  FileDown,
  FileUp,
  FolderOpen,
  FolderSync,
  Gauge,
  Heart,
  Image,
  Infinity as InfinityIcon,
  Languages,
  Link2,
  ListChecks,
  ListMusic,
  Maximize2,
  Music4,
  Palette,
  Power,
  RefreshCw,
  Repeat,
  Server,
  ShoppingBag,
  SlidersVertical,
  Sparkles,
  Speaker,
  Squircle,
  Trash2,
  UserRound,
  Volume2,
  VolumeX,
  CirclePlay,
  MicVocal,
  Library,
  MonitorSmartphone,
  Rocket,
  Database,
  Info,
  Search,
  ShieldCheck,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  useSettings,
  type Accent,
  type AppIconLook,
  type Corners,
} from "../stores/settings";
import { iconUrlFor } from "../lib/appIcon";
import { installUpdate, lookNow, openReleasePage, startUpdate, useAppUpdate, useNewerVersion } from "../lib/newVersionWatch";
import { isLinux, isMac, isWindows } from "../lib/platform";
import { ParametricEqEditor } from "../components/ParametricEqEditor";
import { useUI, type MenuItem } from "../stores/ui";
import { useAlbumGenres } from "../lib/albumGenres";
import { serviceOn } from "../lib/netPolicy";
import { SETTINGS_JUMP, type SettingsJump } from "../lib/settingsJump";
import { MediaAnalysis } from "../components/MediaAnalysis";
import { PrivacyBlock } from "./PrivacySettings";
import { HomeLinkGroup } from "./HomeLinkSettings";
import { HomeProfilesGroup } from "./HomeProfilesSettings";
import { ExtensionsBlock } from "./ExtensionsView";
import { EQ_BANDS, listOutputDevices, reloadSong } from "../lib/audio";
import { fmtBytes, plural } from "../lib/format";
import { useAvailability } from "../stores/availability";
import type { StreamSettings } from "../../electron/stream-library";
import type { StreamQuality } from "../../electron/stream-quality";
import type { OutputDeviceChoice } from "../lib/audio-output";
import type { StartupState } from "../../electron/startup";
import type { JellyfinStatus } from "../../electron/jellyfin";
import type { SubsonicStatus } from "../../electron/subsonic";
import { refreshHomeSync, searchSyncAgain, useHomeSync } from "../lib/homeSync";
import { syncFavorites } from "../lib/serverSync";
import type { SyncStatus } from "../lib/syncEngine";
import { SYNC_UPDATE_COMMAND } from "../lib/syncService";
import { countText } from "../lib/counts";
import { errorWords } from "../lib/errorWords";
import { LANGUAGES, storedLanguageChoice, storeLanguageChoice, T, textLocale, type LanguageChoice } from "../lib/i18n";
import { replayWordLength } from "../lib/replayCopy";

/** How this system installs FFmpeg, for the hint when it's missing. */
const FFMPEG_INSTALL = isLinux ? "sudo apt install ffmpeg" : isMac ? "brew install ffmpeg" : "winget install ffmpeg";

/**
 * FFmpeg status: AIFF, ALAC, WMA, WavPack, APE and DSD play through an FFmpeg
 * conversion (electron/transcode.ts). Clicking re-checks, so installing
 * FFmpeg while ByTune runs is picked up without a restart.
 */
function FfmpegRow() {
  const [status, setStatus] = useState<{ path: string | null; version: string | null } | null>(null);
  const check = (recheck: boolean): void => {
    void window.bytune?.ffmpegStatus(recheck).then(setStatus).catch(() => undefined);
  };
  useEffect(() => check(false), []);
  return (
    <SettingsRow
      icon={FileAudio}
      title={T("FFmpeg")}
      subtitle={
        !status ? T("Checking…") : status.path ? T("AIFF, ALAC, WMA, WavPack, APE and DSD play through it (converted once, lossless)") : T("Not found — needed for AIFF, ALAC, WMA, WavPack, APE and DSD. Install it (e.g. “{FFMPEG_INSTALL}”), then click to check again.", { FFMPEG_INSTALL })
      }
      value={status?.path ? `v${status.version}` : status ? T("Missing") : undefined}
      onClick={() => check(true)}
    />
  );
}

/** Album genres from MusicBrainz and Wikidata (lib/albumGenres.ts): its switch and how many albums they knew. */
function AlbumGenresRow() {
  const on = useSettings((s) => s.albumGenresOnline);
  const setOn = useSettings((s) => s.setAlbumGenresOnline);
  const voted = useAlbumGenres((s) => s.voted.size);
  // MusicBrainz switched off in Network & privacy: nobody is asked, and the row says why.
  const musicBrainz = useSettings((s) => serviceOn("musicbrainz", s));
  return (
    <SettingsRow
      icon={Tags}
      title={T("Smarter album genres")}
      subtitle={
        !musicBrainz
          ? T("Needs MusicBrainz, which is switched off in Network & privacy")
          : on && voted
            ? T("Genres from the tags, MusicBrainz and Wikidata, weighed together — {count} albums so far", { count: voted.toLocaleString(textLocale()) })
            : T("Genres from the tags, MusicBrainz and Wikidata, weighed together. Sends album names and artists to those open databases.")
      }
      trailing={<Switch checked={on && musicBrainz} disabled={!musicBrainz} onChange={setOn} />}
      onClick={musicBrainz ? () => setOn(!on) : undefined}
    />
  );
}

/**
 * Windows: Songsta at sign-in (electron/startup.ts), read from Windows' own list of startup apps each
 * time. Only an installed Songsta offers it.
 */
function StartupGroup() {
  const [startup, setStartup] = useState<StartupState | null>(null);
  useEffect(() => {
    let alive = true;
    void window.bytune?.startupState?.().then((state) => alive && setStartup(state)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  if (!isWindows || !startup?.supported) return null;
  const atSignIn = startup.openAtLogin && !startup.turnedOffByWindows;
  const setAtSignIn = (on: boolean): void => {
    void window.bytune?.setOpenAtLogin?.(on).then(setStartup).catch(() => undefined);
  };
  return (
    <SettingsGroup header={T("Startup")}>
      <SettingsRow
        icon={Power}
        title={T("Open Songsta when you sign in")}
        subtitle={
          startup.turnedOffByWindows
            ? T("Switched off in Windows' startup apps. Switch it on here to allow it again.")
            : T("Songsta starts with Windows and opens its window")
        }
        trailing={<Switch checked={atSignIn} onChange={setAtSignIn} />}
        onClick={() => setAtSignIn(!atSignIn)}
      />
    </SettingsGroup>
  );
}

const SYNC_LINE: Record<SyncStatus, string> = {
  off: T("The same playlists on all your devices, and pick up where you stopped"),
  connecting: T("Looking for the sync service…"),
  connected: T("Connected: playlists and where you stopped stay the same on all your devices"),
  unreachable: T("The sync service isn't answering. Is it running on your server?"),
  rejected: T("The sync service refused this login"),
};

/** Server sync — Liked Songs ↔ the servers' favorites, plays counted there
    too (lib/serverSync.ts). Shown with a server connected. An API-key login
    to Jellyfin belongs to no user, so it picks whose favorites and plays
    these are; until then Jellyfin sits out. */
function ServerSyncGroup() {
  const sync = useSettings((st) => st.serverSync);
  const plays = useSettings((st) => st.serverPlays);
  const setSync = useSettings((st) => st.setServerSync);
  const setPlays = useSettings((st) => st.setServerPlays);
  const syncPlaylists = useSettings((st) => st.syncPlaylists);
  const setSyncPlaylists = useSettings((st) => st.setSyncPlaylists);
  const syncStatus = useHomeSync((st) => st.status);
  const syncAddress = useHomeSync((st) => st.address);
  const customAddress = useHomeSync((st) => st.customAddress);
  const syncNeedsUser = useHomeSync((st) => st.needsUser);
  const syncVersion = useHomeSync((st) => st.service?.version);
  const syncTooOld = useHomeSync((st) => !!st.serviceProblem);
  // Never found for this server: it was looked for once, and "Search again" looks now.
  const syncNotFound = useHomeSync((st) => st.status === "unreachable" && !st.linked);
  const openDialog = useUI((st) => st.openDialog);
  const toast = useUI((st) => st.toast);
  const [jf, setJf] = useState<JellyfinStatus | null>(null);
  const [navidrome, setNavidrome] = useState<SubsonicStatus | null>(null);
  useEffect(() => {
    const bridge = window.bytune;
    if (!bridge) return;
    let alive = true;
    void Promise.all([bridge.jellyfinStatus(), bridge.subsonicStatus()])
      .then(([j, s]) => {
        if (!alive) return;
        setJf(j as JellyfinStatus);
        setNavidrome(s as SubsonicStatus);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  if (!jf?.connected && !navidrome?.connected) return null;

  const servers = [jf?.connected ? "Jellyfin" : null, navidrome?.connected ? "Navidrome" : null].filter(Boolean).join(" and ");
  const needsUser = !!jf?.connected && jf.apiKey && !jf.syncUserId;
  const pickUser = (e: React.MouseEvent): void => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ui = useUI.getState();
    const bridge = window.bytune;
    if (ui.contextMenu) {
      ui.closeContextMenu();
      return;
    }
    if (!bridge) return;
    void bridge
      .jellyfinUsers()
      .then((users) => {
        const items: MenuItem[] = users.map((u) => ({
          label: u.name,
          icon: Check,
          iconClassName: u.id === jf?.syncUserId ? "text-accent" : "opacity-0",
          action: () => {
            void bridge
              .jellyfinSetSyncUser(u.id)
              .then((status) => {
                refreshHomeSync();
                return status;
              })
              .then((s) => {
                setJf(s);
                void syncFavorites().catch(() => undefined);
              })
              .catch((err) => toast(errorWords(err, T("Couldn't save the user")), "error"));
          },
        }));
        ui.openContextMenu(rect.right, rect.bottom + 6, items, { alignRight: true });
      })
      .catch((err) => toast(errorWords(err, T("Couldn't list the Jellyfin users")), "error"));
  };

  const editSyncAddress = (): void => {
    openDialog({
      title: T("Sync service address"),
      body: T("Empty: on the same machine as your Jellyfin server, port 8196."),
      initialValue: customAddress,
      confirmLabel: T("Save"),
      onConfirm: (value) => {
        void window.bytune
          ?.homeSyncSetAddress(value)
          .then(() => refreshHomeSync())
          .catch((err) => toast(errorWords(err, T("That address doesn't work")), "error"));
      },
    });
  };

  return (
    <SettingsGroup
      header={T("Server sync")}
      footer={T("A like here becomes a favorite on {servers}, and a favorite set in another app (Finamp, Jellyfin Web, a Subsonic app) shows up in Liked Songs — taking one back works both ways too. A play counts there once you've heard half a song, at most 4 minutes.", { servers })}
    >
      <SettingsRow
        icon={Heart}
        title={T("Liked Songs ↔ favorites")}
        subtitle={!sync ? T("Keep Liked Songs and the {servers} favorites the same", { servers }) : needsUser ? T("Jellyfin waits for a user — choose one below") : T("Both ways with {servers}", { servers })}
        trailing={<Switch checked={sync} onChange={setSync} />}
        onClick={() => setSync(!sync)}
      />
      <Divider />
      <SettingsRow
        icon={BarChart3}
        title={T("Count plays on the server")}
        subtitle={T("Play counts and “last played” on {servers} include what you hear here", { servers })}
        trailing={<Switch checked={plays} onChange={setPlays} />}
        onClick={() => setPlays(!plays)}
      />
      {jf?.connected && (
        <>
          <Divider />
          <SettingsRow
            icon={ListMusic}
            title={T("Playlists and where you stopped")}
            subtitle={syncNeedsUser ? T("Waits for a user, chosen below") : !syncPlaylists ? SYNC_LINE.off : syncNotFound ? T("No sync service found on your Jellyfin server") : SYNC_LINE[syncStatus]}
            trailing={<Switch checked={syncPlaylists} onChange={setSyncPlaylists} />}
            onClick={() => setSyncPlaylists(!syncPlaylists)}
          />
          {syncPlaylists && (
            <>
              <Divider />
              <SettingsRow
                icon={Link2}
                title={T("Sync service address")}
                subtitle={[customAddress ? T("Entered by you") : T("On your Jellyfin server"), syncVersion ? T("version {version}", { version: syncVersion }) : ""].filter(Boolean).join(" · ")}
                value={syncAddress ?? "—"}
                onClick={editSyncAddress}
              />
              {syncNotFound && (
                <>
                  <Divider />
                  <SettingsRow
                    icon={RefreshCw}
                    title={T("Search again")}
                    subtitle={T("A sync service keeps playlists and your library the same on all your devices: a small Docker container next to Jellyfin, songsta-sync.zip on the Releases page. Without one, each device keeps its own.")}
                    onClick={searchSyncAgain}
                  />
                </>
              )}
              {/* Only with a linked service (lib/syncService.ts): without one, nothing is asked or said. */}
              {syncTooOld && syncStatus === "connected" && (
                <>
                  <Divider />
                  <SettingsRow
                    icon={CircleAlert}
                    title={T("The sync service needs an update")}
                    subtitle={T("Until then, library order, groups and album edits stay on this device. To update it, run this in its folder on the server: {command}", { command: SYNC_UPDATE_COMMAND })}
                    value={T("Copy the command")}
                    onClick={() => {
                      void navigator.clipboard
                        .writeText(SYNC_UPDATE_COMMAND)
                        .then(() => toast(T("Copied: {command}", { command: SYNC_UPDATE_COMMAND })))
                        .catch(() => toast(SYNC_UPDATE_COMMAND));
                    }}
                  />
                </>
              )}
            </>
          )}
        </>
      )}
      {jf?.connected && jf.apiKey && (
        <>
          <Divider />
          <SettingsRow
            icon={UserRound}
            title={T("Jellyfin user")}
            subtitle={T("Signed in with an API key, which belongs to no user: whose favorites and plays these are")}
            value={jf.syncUserName ?? T("Choose…")}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={pickUser}
          />
        </>
      )}
    </SettingsGroup>
  );
}

/** Thumb width of the .slider CSS — the fill is computed so it ends exactly
    at the thumb's centre (the native input insets the thumb by half its
    width at both ends of the range). */
const SLIDER_THUMB_PX = 13;

function SliderRow({
  icon: Icon,
  title,
  subtitle,
  value,
  min,
  max,
  step,
  current,
  onChange,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  subtitle?: string;
  value: string;
  min: number;
  max: number;
  step: number;
  current: number;
  onChange: (v: number) => void;
}) {
  const frac = max > min ? Math.min(1, Math.max(0, (current - min) / (max - min))) : 0;
  return (
    <div className={`${ROW_INSET} py-3`} data-search={`${title} ${subtitle ?? ""}`.toLowerCase()}>
      <div className="flex items-center">
        <Icon className="w-[22px] h-[22px] shrink-0 text-ink-hi" />
        <div className="flex-1 min-w-0 ml-[14px]">
          <div className="text-[14px] text-ink-hi">{title}</div>
          {subtitle && <div className="text-[12.5px] text-ink-dim mt-0.5">{subtitle}</div>}
        </div>
        <span className="text-[14px] text-ink-dim ml-3 shrink-0">{value}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={current}
        onChange={(e) => onChange(Number(e.target.value))}
        className="slider slider-dot w-full mt-3 ml-[36px]"
        style={
          {
            width: "calc(100% - 36px)",
            "--fill": `calc((100% - ${SLIDER_THUMB_PX}px) * ${frac} + ${SLIDER_THUMB_PX / 2}px)`,
          } as CSSProperties
        }
      />
    </div>
  );
}

const EQ_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  Bass: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  Treble: [0, 0, 0, 0, 0, 1, 2, 4, 5, 6],
  Vocal: [-2, -2, -1, 0, 2, 4, 4, 2, 0, -1],
  Loudness: [5, 4, 2, 0, -1, -1, 0, 2, 4, 5],
};

const bandLabel = (hz: number): string => (hz >= 1000 ? `${hz / 1000}k` : String(hz));

const REPLAYGAIN_LABEL = { off: T("Off"), track: T("Per song"), album: T("Per album") } as const;
const TARGET_LABEL = { "-18": "−18 LUFS (ReplayGain)", "-14": T("−14 LUFS (like Spotify)"), "-11": T("−11 LUFS (loud)") } as const;

/** 10-band graphic EQ: switch, presets, one vertical slider per band (±12 dB). */
function EqualizerRows() {
  const enabled = useSettings((st) => st.eqEnabled);
  const gains = useSettings((st) => st.eqGains);
  const mode = useSettings((st) => st.eqMode);
  const peqName = useSettings((st) => st.peq.name);
  const { setEqEnabled, setEqGains, setEqMode } = useSettings.getState();
  const preset = Object.keys(EQ_PRESETS).find((k) => EQ_PRESETS[k].every((g, i) => g === gains[i]));
  return (
    <>
      <SettingsRow
        icon={SlidersVertical}
        title={T("Equalizer")}
        subtitle={
          !enabled ? T("10-band EQ, or a parametric EQ with AutoEQ headphone corrections") : mode === "parametric" ? T("Parametric, {peqName}", { peqName }) : T("10-band, {value}", { value: preset ?? T("Custom") })
        }
        trailing={<Switch checked={enabled} onChange={setEqEnabled} />}
        onClick={() => setEqEnabled(!enabled)}
      />
      {enabled && (
        <div className={`${TEXT_INSET} pr-4 pt-1`}>
          <div className="flex gap-1.5 mb-3">
            {(
              [
                ["graphic", "10-band"],
                ["parametric", T("Parametric · AutoEQ")],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setEqMode(key)}
                className={`text-[12px] rounded-full px-3 py-1 transition-colors ${
                  mode === key ? "bg-primary text-on-primary" : "bg-ink-hi/[0.08] text-ink-hi hover:bg-ink-hi/[0.14]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
      {enabled && mode === "parametric" && (
        <div className={`${TEXT_INSET} pr-4 pb-4`}>
          <ParametricEqEditor />
        </div>
      )}
      {enabled && mode === "graphic" && (
        <div className={`${TEXT_INSET} pr-4 pb-4`}>
          <div className="flex flex-wrap gap-1.5 mb-3">
            {Object.keys(EQ_PRESETS).map((name) => (
              <button
                key={name}
                onClick={() => setEqGains(EQ_PRESETS[name])}
                className={`text-[12px] rounded-full px-3 py-1 transition-colors ${
                  name === preset ? "bg-primary text-on-primary" : "bg-ink-hi/[0.08] text-ink-hi hover:bg-ink-hi/[0.14]"
                }`}
              >
                {name}
              </button>
            ))}
          </div>
          <div className="flex justify-between gap-1 max-w-[520px]">
            {EQ_BANDS.map((hz, i) => (
              <label key={hz} className="flex flex-col items-center gap-1.5 min-w-0 flex-1">
                <span className="text-[11px] tabular-nums text-ink-dim">
                  {gains[i] > 0 ? `+${gains[i]}` : gains[i]}
                </span>
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={1}
                  value={gains[i] ?? 0}
                  aria-label={T("{bandLabel} Hz", { bandLabel: bandLabel(hz) })}
                  onChange={(e) => setEqGains(gains.map((g, j) => (j === i ? Number(e.target.value) : g)))}
                  onDoubleClick={() => setEqGains(gains.map((g, j) => (j === i ? 0 : g)))}
                  className="h-[120px] w-5 accent-[rgb(var(--primary))] cursor-pointer"
                  style={{ writingMode: "vertical-lr", direction: "rtl" }}
                />
                <span className="text-[11px] text-ink-dim">{bandLabel(hz)}</span>
              </label>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

/* ============================================================ view */

/** Builds the option list for the quality dropdowns. Every row carries the
    check glyph — filled on the current value, invisible on the rest so the
    labels keep their alignment — and picking one commits it immediately. */
const CORNERS_LABEL: Record<Corners, string> = { round: T("Round"), soft: T("Soft"), square: T("Square") };
const ACCENT_LABEL: Record<Accent, string> = {
  violet: T("Violet"),
  blue: T("Blue"),
  teal: T("Teal"),
  green: T("Green"),
  amber: T("Amber"),
  coral: T("Coral"),
  pink: T("Pink"),
  white: T("White"),
};
/** Each accent drawn in its own colour on its menu row (whole class names, so Tailwind keeps them). */
const ACCENT_SWATCH: Record<Accent, string> = {
  violet: "fill-[#a78bfa] text-[#a78bfa]",
  blue: "fill-[#60a5fa] text-[#60a5fa]",
  teal: "fill-[#2dd4bf] text-[#2dd4bf]",
  green: "fill-[#4ade80] text-[#4ade80]",
  amber: "fill-[#fbbf24] text-[#fbbf24]",
  coral: "fill-[#fb7185] text-[#fb7185]",
  pink: "fill-[#f472b6] text-[#f472b6]",
  white: "fill-white text-white",
};
const ACCENT_PICKED: Record<Accent, string> = {
  violet: "fill-[#a78bfa]/25 text-[#a78bfa]",
  blue: "fill-[#60a5fa]/25 text-[#60a5fa]",
  teal: "fill-[#2dd4bf]/25 text-[#2dd4bf]",
  green: "fill-[#4ade80]/25 text-[#4ade80]",
  amber: "fill-[#fbbf24]/25 text-[#fbbf24]",
  coral: "fill-[#fb7185]/25 text-[#fb7185]",
  pink: "fill-[#f472b6]/25 text-[#f472b6]",
  white: "fill-white/25 text-white",
};

const APP_ICON_LABEL: Record<AppIconLook, string> = {
  standard: T("Standard"),
  logo: T("Logo in the accent colour"),
  tile: T("Background in the accent colour"),
};

/** The app icon's looks, the current one checked. */
function appIconMenu(current: AppIconLook, onPick: (look: AppIconLook) => void): MenuItem[] {
  return (Object.keys(APP_ICON_LABEL) as AppIconLook[]).map((look) => ({
    label: APP_ICON_LABEL[look],
    icon: Check,
    iconClassName: look === current ? "text-accent" : "opacity-0",
    action: () => onPick(look),
  }));
}

/** The accent presets, each a dot of its colour; the current one is checked. */
function accentMenu(current: Accent, onPick: (a: Accent) => void): MenuItem[] {
  return (Object.keys(ACCENT_LABEL) as Accent[]).map((a) => ({
    label: ACCENT_LABEL[a],
    icon: a === current ? CircleCheck : Circle,
    iconClassName: a === current ? ACCENT_PICKED[a] : ACCENT_SWATCH[a],
    action: () => onPick(a),
  }));
}

function qualityMenu<T extends string>(
  order: T[],
  labels: Record<T, string>,
  current: T,
  onPick: (q: T) => void,
): MenuItem[] {
  return order.map((q) => ({
    label: labels[q],
    icon: Check,
    iconClassName: q === current ? "text-accent" : "opacity-0",
    action: () => onPick(q),
  }));
}

/** Opens the row's dropdown, right-aligned under the row's value — and
    toggles it closed when one is already open. Same contract as the playbar
    "+": the row's pointerdown keeps an open menu alive until this click (see
    SettingsRow's onPointerDown), so the click itself can close it. */
function toggleDropdownAt(e: React.MouseEvent, items: MenuItem[]): void {
  e.stopPropagation();
  const ui = useUI.getState();
  if (ui.contextMenu) {
    ui.closeContextMenu();
    return;
  }
  const rect = e.currentTarget.getBoundingClientRect();
  ui.openContextMenu(rect.right, rect.bottom + 6, items, { alignRight: true });
}

const QUALITY_LABEL: Record<StreamQuality, string> = {
  auto: T("Automatic"),
  original: T("Original"),
  high: T("High · 320 kbps"),
  normal: T("Normal · 192 kbps"),
  low: T("Data saver · 128 kbps"),
};
const QUALITY_LINE: Record<StreamQuality, string> = {
  auto: T("The file itself, or a smaller copy when the connection is too slow for it"),
  original: T("The files themselves, about 10 MB a minute for FLAC and more for Hi-Res"),
  high: T("Your server makes MP3s, about 2.4 MB a minute"),
  normal: T("Your server makes MP3s, about 1.4 MB a minute"),
  low: T("Your server makes MP3s, about 1 MB a minute"),
};

/** Songs from Jellyfin or Navidrome: how good they come, and how much of what was heard stays here (electron/stream-library.ts). */
function ServerSongsGroup() {
  const connected = useAvailability((a) => a.jellyfinConnected || a.subsonicConnected);
  const [at, setAt] = useState<StreamSettings | null>(null);
  const openDialog = useUI((u) => u.openDialog);
  useEffect(() => {
    let alive = true;
    const read = (): void => void window.bytune?.streamSettings().then((s) => alive && setAt(s), () => undefined);
    read();
    const off = window.bytune?.onStreamCacheChanged(read);
    return () => {
      alive = false;
      off?.();
    };
  }, []);
  if (!connected || !at) return null;
  const size = (gb: number): string => (gb ? fmtBytes(gb * 1024 ** 3) : T("Off"));
  const set = (next: { quality?: StreamQuality; gb?: number }): void => {
    void window.bytune?.setStreamSettings(next).then((s) => {
      setAt(s);
      if (next.quality && next.quality !== at.quality) reloadSong();
    });
  };
  const pickFolder = (usual: boolean): void => {
    void window.bytune?.pickStreamFolder(usual).then(
      (s) => s && setAt(s),
      () => useUI.getState().toast(T("Songsta can't write to that folder"), "error")
    );
  };
  return (
    <SettingsGroup
      header={T("From your server")}
      footer={at.gb ? T("What you heard longest ago goes first when the space is used up. Downloads don't count and always stay.") : undefined}
    >
      <SettingsRow
        icon={AudioLines}
        title={T("Streaming quality")}
        subtitle={QUALITY_LINE[at.quality]}
        value={QUALITY_LABEL[at.quality]}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => toggleDropdownAt(e, qualityMenu(["auto", "original", "high", "normal", "low"], QUALITY_LABEL, at.quality, (quality) => set({ quality })))}
      />
      <Divider />
      <SettingsRow
        icon={Database}
        title={T("Keep what you've heard")}
        subtitle={T("Songs from the server stay on this computer: the next time they play at once, also while the server is away")}
        value={size(at.gb)}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => toggleDropdownAt(e, at.sizes.map((gb) => ({ label: size(gb), icon: Check, iconClassName: gb === at.gb ? "text-accent" : "opacity-0", action: () => set({ gb }) })))}
      />
      {(at.gb > 0 || at.songs > 0) && (
        <>
          <Divider />
          <SettingsRow
            icon={FolderOpen}
            title={T("Folder for these songs")}
            subtitle={at.away ? T("Your folder's drive isn't there right now, so Songsta uses its own meanwhile") : at.folder}
            value={at.chosen || at.away ? T("Your folder") : T("Songsta's folder")}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) =>
              toggleDropdownAt(e, [
                { label: T("Choose a folder…"), icon: FolderOpen, action: () => pickFolder(false) },
                ...(at.chosen || at.away ? [{ label: T("Back to Songsta's folder"), icon: RefreshCw, action: () => pickFolder(true) }] : []),
              ])
            }
          />
          <Divider />
          <SettingsRow
            icon={Trash2}
            title={T("Empty this storage")}
            subtitle={at.songs ? T("{size} used by {count}", { size: fmtBytes(at.bytes), count: plural(at.songs, T("song"), T("songs")) }) : T("Nothing in it yet")}
            onClick={
              at.songs || at.bytes
                ? () =>
                    openDialog({
                      title: T("Empty this storage?"),
                      body: T("{count} go from this computer. They stay on your server and come back as you hear them.", { count: plural(at.songs, T("song"), T("songs")) }),
                      confirmLabel: T("Empty this storage"),
                      onConfirm: () => void window.bytune?.clearStreamCache().then(setAt),
                    })
                : undefined
            }
          />
        </>
      )}
    </SettingsGroup>
  );
}

/** Output device — routes playback to a specific speaker/headset via
    setSinkId. Chromium hides device labels until the page has held capture
    permission once, so the first menu open asks for it on explicit intent;
    failure degrades to generic "Speaker N" names. */
function OutputDeviceGroup() {
  const sinkId = useSettings((st) => st.audioSinkId);
  const [devices, setDevices] = useState<OutputDeviceChoice[] | null>(null);
  useEffect(() => {
    let alive = true;
    const refresh = (): void => {
      void listOutputDevices().then((list) => {
        if (alive) setDevices(list);
      });
    };
    refresh();
    // Plugging or unplugging a device must update the row and the menu live.
    const md = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    md?.addEventListener?.("devicechange", refresh);
    return () => {
      alive = false;
      md?.removeEventListener?.("devicechange", refresh);
    };
  }, []);
  const current = devices?.find((d) => d.deviceId === sinkId);
  // Where sound is going RIGHT NOW: the pinned device, or — when following
  // the system default — whichever physical endpoint the OS currently routes
  // "default" to. Resolving this is what makes the row move when Windows
  // hands the default to a newly connected headset.
  const active = devices?.find((d) => d.deviceId !== "" && d.activeDefault);
  const value = sinkId ? (current?.label ?? T("System default")) : active ? active.label : T("System default");
  const itemsFor = (list: OutputDeviceChoice[]): MenuItem[] =>
    list.map((d) => ({
      label: d.deviceId === "" && active ? T("System default — {label}", { label: active.label }) : d.label,
      icon: Check,
      iconClassName: d.deviceId === sinkId ? "text-accent" : "opacity-0",
      action: () => useSettings.getState().setAudioSinkId(d.deviceId),
    }));
  return (
    <SettingsGroup
      header={T("Audio output")}
      footer={T("Playback follows the device you pick. If it disappears (headset unplugged, Bluetooth dropped), playback pauses and the setting falls back to the system default.")}
    >
      <SettingsRow
        icon={Speaker}
        title={T("Output device")}
        subtitle={sinkId ? T("Pinned to this device") : T("Following the system default")}
        value={devices ? value : T("System default")}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          // Same toggle contract as the quality rows: a click on the row
          // closes the open menu; otherwise the list resolves (async) and the
          // menu opens anchored to the row. The rect is captured
          // synchronously — React nulls currentTarget after the handler.
          const rect = e.currentTarget.getBoundingClientRect();
          const ui = useUI.getState();
          if (ui.contextMenu) {
            ui.closeContextMenu();
            return;
          }
          void listOutputDevices().then((list) => {
            setDevices(list);
            ui.openContextMenu(rect.right, rect.bottom + 6, itemsFor(list), { alignRight: true });
          });
        }}
      />
    </SettingsGroup>
  );
}

/** The interface's language: it follows the system unless chosen here. A change reloads the window. */
function LanguageRow() {
  const choice = storedLanguageChoice();
  const pick = (next: LanguageChoice): void => {
    if (next === choice) return;
    storeLanguageChoice(next);
    window.location.reload();
  };
  return (
    <SettingsRow
      icon={Languages}
      title={T("Language")}
      subtitle={choice === "auto" ? T("Follow the system") : undefined}
      trailing={
        <select
          aria-label={T("Language")}
          value={choice}
          onChange={(e) => pick(e.target.value as LanguageChoice)}
          className="language-select h-9 rounded-lg bg-ink-hi/[0.08] px-3 text-[13px] font-semibold text-ink-hi outline-none"
        >
          <option value="auto">{T("Automatic")}</option>
          {LANGUAGES.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      }
    />
  );
}

/** A small button at the end of a row, looking like the language picker. */
function RowButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onPress();
      }}
      className="h-9 rounded-lg bg-ink-hi/[0.08] hover:bg-ink-hi/[0.14] px-3 text-[13px] font-semibold text-ink-hi whitespace-nowrap transition-colors"
    >
      {label}
    </button>
  );
}

/** The top of Settings while a new version is around: what there is to do about it, depending on how far it's come. */
function UpdateGroup() {
  const update = useAppUpdate();
  const newer = useNewerVersion();
  const version = update.version || newer;
  const current = window.bytune?.versions.app ?? "";
  if (!version) return null;
  if (update.phase === "ready") {
    return (
      <SettingsGroup>
        <SettingsRow
          icon={Download}
          title={T("Songsta {version} is ready", { version })}
          subtitle={T("It installs when you close Songsta.")}
          trailing={<RowButton label={T("Restart now")} onPress={installUpdate} />}
        />
      </SettingsGroup>
    );
  }
  if (update.phase === "downloading") {
    return (
      <SettingsGroup>
        <SettingsRow
          icon={Download}
          title={T("Downloading Songsta {version}", { version })}
          subtitle={T("{percent}% downloaded", { percent: update.percent })}
          trailing={
            <div className="w-24 h-1 rounded-full bg-ink-hi/[0.12] overflow-hidden" role="progressbar" aria-valuenow={update.percent} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full bg-accent transition-[width] duration-300" style={{ width: `${update.percent}%` }} />
            </div>
          }
        />
      </SettingsGroup>
    );
  }
  if (update.phase === "failed") {
    return (
      <SettingsGroup>
        <SettingsRow
          icon={Download}
          title={T("Couldn't update to Songsta {version}", { version })}
          subtitle={T("Try again, or get it from the download page.")}
          trailing={
            <div className="flex items-center gap-2">
              <RowButton label={T("Download page")} onPress={openReleasePage} />
              <RowButton label={T("Try again")} onPress={startUpdate} />
            </div>
          }
        />
      </SettingsGroup>
    );
  }
  if (update.canInstall) {
    return (
      <SettingsGroup>
        <SettingsRow
          icon={Download}
          title={T("Songsta {version} is out", { version })}
          subtitle={T("You have {version}.", { version: current })}
          trailing={<RowButton label={T("Update")} onPress={startUpdate} />}
        />
      </SettingsGroup>
    );
  }
  return (
    <SettingsGroup>
      <SettingsRow
        icon={Download}
        title={T("Songsta {version} is out", { version })}
        subtitle={T("You have {version}. This opens the download page.", { version: current })}
        trailing={<ExternalLink className="w-4 h-4 text-ink-dim" />}
        onClick={openReleasePage}
      />
    </SettingsGroup>
  );
}

/* ============================================================ the page's layout */

type SettingsCategory = "playback" | "sound" | "lyrics" | "display" | "library" | "connections" | "extensions" | "privacy" | "startup" | "data" | "about";

const CATEGORIES: { key: SettingsCategory; label: string; blurb: string; icon: LucideIcon }[] = [
  { key: "playback", label: T("Playback"), blurb: T("How songs follow each other, and what plays when the list ends"), icon: CirclePlay },
  { key: "sound", label: T("Sound"), blurb: T("Where it plays, how loud, and how it's shaped"), icon: AudioLines },
  { key: "lyrics", label: T("Lyrics"), blurb: T("Lines that follow the song"), icon: MicVocal },
  { key: "display", label: T("Display"), blurb: T("Language, colours, and how the app moves"), icon: Palette },
  { key: "library", label: T("Library"), blurb: T("Your folders, your servers, and what fills the gaps"), icon: Library },
  { key: "connections", label: T("Sync & devices"), blurb: T("Your other devices, receivers and TVs"), icon: MonitorSmartphone },
  { key: "extensions", label: T("Extensions"), blurb: T("Home Assistant, Discord, and plugins by others"), icon: Blocks },
  { key: "privacy", label: T("Network & privacy"), blurb: T("What may go out to the internet, what's kept here, and where"), icon: ShieldCheck },
  { key: "startup", label: T("Startup & updates"), blurb: T("When Songsta opens, and how it stays up to date"), icon: Rocket },
  { key: "data", label: T("Your data"), blurb: T("Your listening, backups, and a fresh start"), icon: Database },
  { key: "about", label: T("About"), blurb: T("The version, and where Songsta comes from"), icon: Info },
];
/** Each category's icon has a colour of its own in the list. */
const CATEGORY_TINTS = ["#a78bfa", "#5eead4", "#f0abfc", "#fbbf24", "#7dd3fc", "#4ade80", "#fdba74", "#60a5fa", "#fb7185", "#d4d4d8", "#a1a1aa"];

/** Behind a category's name: a narrow, darkened strip of the library's own covers. Nothing without enough of them. */
function CoverStrip() {
  const { albums } = useLibraryIndex();
  const covers = useMemo(() => [...new Set(albums.map((a) => a.thumb).filter(Boolean))], [albums]);
  if (covers.length < 6) return <div aria-hidden className="absolute inset-0 bg-ink-hi/[0.04]" />;
  return (
    <>
      <div aria-hidden className="absolute -left-5 -right-5 -top-10 grid grid-cols-12 gap-[5px]" style={{ transform: "rotate(-3deg) scale(1.1)" }}>
        {Array.from({ length: 36 }, (_, i) => (
          <img key={i} src={covers[(i * 5 + Math.floor(i / 12) * 3) % covers.length]} alt="" loading="lazy" className="w-full aspect-square object-cover rounded-md block" />
        ))}
      </div>
      <div aria-hidden className="absolute inset-0" style={{ background: "linear-gradient(90deg, rgb(var(--page-bg) / 0.95) 0%, rgb(var(--page-bg) / 0.78) 55%, rgb(var(--accent) / 0.28) 100%), linear-gradient(180deg, transparent 30%, rgb(var(--page-bg) / 0.9) 100%)" }} />
    </>
  );
}

const isCategory = (v: unknown): v is SettingsCategory => CATEGORIES.some((c) => c.key === v);
/** The category open last: Settings opens on it again. */
let lastCategory: SettingsCategory = "playback";

/**
 * Settings, a category at a time: the list and a search on the left, the category on the right.
 * A search looks through every category's rows (their titles and lines) and shows what fits,
 * under its category. Narrow, the categories line up above the page instead.
 */
function SettingsLayout({ blocks }: { blocks: Record<SettingsCategory, ReactNode> }) {
  const param = useUI((st) => (st.view.name === "settings" ? st.view.param : undefined));
  const [active, setActive] = useState<SettingsCategory>(() => (isCategory(param) ? param : lastCategory));
  const [query, setQuery] = useState("");
  const [nothing, setNothing] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isCategory(param)) setActive(param);
  }, [param]);
  useEffect(() => {
    lastCategory = active;
  }, [active]);
  // A row elsewhere in Settings leads here (lib/settingsJump.ts): the category, then its group in view, marked a moment.
  useEffect(() => {
    const onJump = (e: Event): void => {
      const { category, group } = (e as CustomEvent<SettingsJump>).detail ?? { category: "" };
      if (!isCategory(category)) return;
      setQuery("");
      setActive(category);
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const target = group ? [...(content.current?.querySelectorAll<HTMLElement>("[data-settings-group]") ?? [])].find((g) => g.dataset.settingsGroup === group) : null;
          if (!target) {
            document.getElementById("view-scroll")?.scrollTo({ top: 0 });
            return;
          }
          target.scrollIntoView({ block: "start", behavior: useSettings.getState().reduceAnimation ? "auto" : "smooth" });
          target.classList.remove("settings-flash");
          void target.offsetWidth;
          target.classList.add("settings-flash");
          window.setTimeout(() => target.classList.remove("settings-flash"), 1800);
        })
      );
    };
    window.addEventListener(SETTINGS_JUMP, onJump);
    return () => window.removeEventListener(SETTINGS_JUMP, onJump);
  }, []);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const look = (): void => setNarrow(el.clientWidth < 760);
    look();
    const seen = new ResizeObserver(look);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  // What a search leaves: rows whose words fit, groups with such rows, categories with such groups.
  // A category or group whose own name fits shows whole. Runs after every render, so rows that
  // appear later (shown by another switch) are sorted too.
  useLayoutEffect(() => {
    const box = content.current;
    if (!box) return;
    const q = query.trim().toLowerCase();
    box.classList.toggle("settings-searching", !!q);
    let any = false;
    for (const cat of box.querySelectorAll<HTMLElement>("[data-settings-category]")) {
      const catHit = !!q && (cat.dataset.settingsCategory ?? "").toLowerCase().includes(q);
      let catAny = false;
      for (const group of cat.querySelectorAll<HTMLElement>("[data-settings-group]")) {
        const groupHit = catHit || (!!q && (group.dataset.settingsGroup ?? "").toLowerCase().includes(q));
        let groupAny = false;
        for (const row of group.querySelectorAll<HTMLElement>("[data-search]")) {
          const hit = !q || groupHit || (row.dataset.search ?? "").includes(q);
          row.style.display = hit ? "" : "none";
          groupAny ||= hit;
        }
        const shown = !q || groupHit || groupAny;
        group.style.display = shown ? "" : "none";
        catAny ||= shown;
      }
      cat.style.display = !q || catAny ? "" : "none";
      any ||= !q || catAny;
    }
    if (nothing !== (!!q && !any)) setNothing(!!q && !any);
  });

  const category = CATEGORIES.find((c) => c.key === active) ?? CATEGORIES[0];
  const pick = (key: SettingsCategory): void => {
    setQuery("");
    setActive(key);
    document.getElementById("view-scroll")?.scrollTo({ top: 0 });
  };
  const searching = query.trim() !== "";

  const searchField = (
    <div className="relative">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-dim pointer-events-none" />
      <input
        type="text"
        value={query}
        maxLength={60}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setQuery("");
        }}
        placeholder={T("Search settings")}
        aria-label={T("Search settings")}
        className={`w-full h-10 pl-9 ${searching ? "pr-9" : "pr-3"} text-ellipsis rounded-full bg-panel border border-transparent text-[14px] text-ink-hi placeholder:text-ink-dim outline-none focus:border-ink-hi/25 transition-colors`}
      />
      {searching && (
        <button
          onClick={() => setQuery("")}
          title={T("Clear search")}
          aria-label={T("Clear search")}
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-ink-dim hover:text-ink-hi hover:bg-ink-hi/[0.08] transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );

  const nav = CATEGORIES.map((c, i) => {
    const on = !searching && c.key === active;
    return (
      <button
        key={c.key}
        onClick={() => pick(c.key)}
        aria-current={on ? "page" : undefined}
        className={
          narrow
            ? `shrink-0 flex items-center gap-2 h-9 px-3.5 rounded-full text-[13px] font-medium transition-colors ${on ? "bg-ink-hi text-black" : "bg-ink-hi/[0.07] text-ink-hi hover:bg-ink-hi/[0.12]"}`
            : `w-full flex items-center gap-3 h-10 px-3 rounded-lg text-left text-[14px] transition-colors ${on ? "bg-accent/[0.16] text-ink-hi font-bold" : "font-medium"} ${on ? "" : "text-ink-hi/75 hover:text-ink-hi hover:bg-ink-hi/[0.05]"}`
        }
      >
        <c.icon className={narrow ? "w-4 h-4" : "w-[18px] h-[18px] shrink-0"} style={narrow && on ? undefined : { color: CATEGORY_TINTS[i % CATEGORY_TINTS.length] }} />
        {c.label}
      </button>
    );
  });

  return (
    <div ref={root} className={`pb-14 ${narrow ? "" : "flex gap-8"}`}>
      <aside className={narrow ? "" : "w-[220px] shrink-0 self-start sticky top-0 pt-2"}>
        <h1 className="font-display text-[34px] font-extrabold tracking-[-0.03em] text-ink-hi px-1 pt-2 pb-3.5">{T("Settings")}</h1>
        {searchField}
        <nav aria-label={T("Settings")} className={narrow ? "flex gap-2 overflow-x-auto pt-3 pb-1 -mx-1 px-1" : "pt-4 space-y-0.5"}>
          {nav}
        </nav>
      </aside>
      <div ref={content} className="flex-1 min-w-0 max-w-2xl">
        <UpdateGroup />
        {searching ? (
          <>
            {CATEGORIES.map((c) => (
              <section key={c.key} data-settings-category={c.label}>
                <h2 className="font-display text-[20px] font-bold text-ink-hi px-1 pt-8 -mb-3">{c.label}</h2>
                {blocks[c.key]}
              </section>
            ))}
            {nothing && <p className="px-1 pt-10 text-[14px] text-ink-dim">{T("No setting fits “{query}”", { query: query.trim() })}</p>}
          </>
        ) : (
          <section key={category.key} data-settings-category={category.label}>
            <div className={`relative overflow-hidden rounded-2xl ${narrow ? "mt-4" : "mt-3"}`}>
              <CoverStrip />
              <div className="relative px-5 pt-[70px] pb-4" style={{ containerType: "inline-size" }}>
                {/* As large as its longest word lets it be: "Erweiterungen" in a narrow window. */}
                <h2 className="font-display leading-none font-black tracking-[-0.04em] text-ink-hi" style={{ fontSize: `min(40px, calc(100cqw / ${(replayWordLength(category.label) * 0.58).toFixed(2)}))` }}>
                  {category.label}
                </h2>
                <p className="text-[13.5px] text-ink-dim mt-1.5">{category.blurb}</p>
              </div>
            </div>
            {blocks[category.key]}
          </section>
        )}
      </div>
    </div>
  );
}

function LookForUpdatesRow() {
  const [looking, setLooking] = useState(false);
  return (
    <SettingsRow
      icon={RefreshCw}
      title={T("Look for updates")}
      subtitle={looking ? T("Looking…") : T("You have Songsta {version}", { version: window.bytune?.versions.app ?? "" })}
      disabled={looking}
      onClick={() => {
        setLooking(true);
        void lookNow().finally(() => setLooking(false));
      }}
    />
  );
}

export function SettingsView() {
  const s = useSettings();
  const toast = useUI((st) => st.toast);
  const openDialog = useUI((st) => st.openDialog);
  const versions = window.bytune?.versions;
  const canSelfUpdate = useAppUpdate((u) => u.canInstall);
  const [folderSummary, setFolderSummary] = useState<string | null>(null);

  const refreshFolderSummary = async (): Promise<void> => {
    const lib = await window.bytune?.localLibrary();
    const n = lib?.folders?.length ?? 0;
    setFolderSummary(n === 0 ? T("No folders imported yet") : T("{folders} imported", { folders: countText(n, "folder") }));
  };

  useEffect(() => {
    void refreshFolderSummary();
  }, []);

  const chooseMusicFolder = async (): Promise<void> => {
    if (!window.bytune) return;
    try {
      const dir = await window.bytune.pickFolder();
      if (!dir) return;
      toast(T("Importing folder…"), "info");
      const res = await window.bytune.addLibraryFolders([dir]);
      if (res.added.length === 0) {
        setFolderSummary(T("{folders} imported", { folders: countText(res.lib.folders.length, "folder") }));
        toast(T("That folder is already in your library"), "info");
        return;
      }
      s.setLocalMusicFolder(dir);
      await window.bytune.scanLibrary(s.filterNonMusicAudio);
      setFolderSummary(T("{folders} imported", { folders: countText(res.lib.folders.length, "folder") }));
      toast(T("Local library scanned"), "success");
    } catch {
      toast(T("Couldn't import that folder"), "error");
    }
  };

  const rescanMusic = async (): Promise<void> => {
    if (!window.bytune) return;
    const lib = await window.bytune.localLibrary();
    if (!lib?.folders?.length) {
      toast(T("Import a local folder first"), "info");
      return;
    }
    toast(T("Rescanning local library…"), "info");
    try {
      await window.bytune.scanLibrary(s.filterNonMusicAudio);
      toast(T("Local library updated"), "success");
    } catch {
      toast(T("Rescan failed"), "error");
    }
  };

  const exportData = async (): Promise<void> => {
    if (!window.bytune) return;
    try {
      const res = await window.bytune.backupExport();
      if (res?.path) toast(T("Backup saved"), "success");
    } catch (err) {
      toast(errorWords(err, T("Export failed")), "error");
    }
  };

  const importData = async (): Promise<void> => {
    if (!window.bytune) return;
    try {
      const res = await window.bytune.backupImport();
      if (res?.restored) {
        toast(
          T("Backup restored{value}. Reloading…", { value: typeof res.months === "number" && res.months > 0 ? T(" ({months} months of history)", { months: res.months }) : "" }),
          "success"
        );
        window.setTimeout(() => window.location.reload(), 900);
      }
    } catch (err) {
      toast(errorWords(err, T("Import failed")), "error");
    }
  };

  const resetAppData = async (): Promise<void> => {
    if (!window.bytune) return;
    try {
      // Main-process wipe: every store, history buckets and derived caches.
      // Downloaded audio files are the user's files and stay on disk.
      await window.bytune.resetData();
      window.location.reload();
    } catch {
      toast(T("Couldn't reset app data"), "error");
    }
  };

  // The page's groups, by category (the categories' list is CATEGORIES above).
  const blocks: Record<SettingsCategory, ReactNode> = {
    playback: (
      <>
        <SettingsGroup header={T("What plays")}>
        {!s.smartFade && (
          <>
            <SliderRow
              icon={Activity}
              title={T("Crossfade")}
              subtitle={T("Blend the end of one track into the next")}
              value={s.crossfadeSeconds === 0 ? T("Off") : `${s.crossfadeSeconds}s`}
              min={0}
              max={12}
              step={1}
              current={s.crossfadeSeconds}
              onChange={s.setCrossfadeSeconds}
            />
            <Divider />
            {s.crossfadeSeconds === 0 && (
              <>
                <SettingsRow
                  icon={AudioLines}
                  title={T("Gapless playback")}
                  subtitle={
                    s.skipSilence ? T("Off while Skip silence trims the song ends") : T("The next song starts the moment this one ends — live albums and soundtracks run on")
                  }
                  trailing={<Switch checked={s.gapless} onChange={s.setGapless} />}
                  onClick={() => s.setGapless(!s.gapless)}
                />
                <Divider />
              </>
            )}
          </>
        )}
        <SettingsRow
          icon={Sparkles}
          title={T("Automix")}
          subtitle={s.smartFade ? T("Enabled: transitions decided per track pair") : T("Disabled: uses the crossfade above")}
          trailing={<Switch checked={s.smartFade} onChange={s.setSmartFade} />}
          onClick={() => s.setSmartFade(!s.smartFade)}
        />
        <Divider />
        <SettingsRow
          icon={InfinityIcon}
          title={T("Seamless albums")}
          subtitle={T("Live albums, DJ mixes and songs that run into each other play on without a gap or a crossfade")}
          trailing={<Switch checked={s.seamlessAlbums} onChange={s.setSeamlessAlbums} />}
          onClick={() => s.setSeamlessAlbums(!s.seamlessAlbums)}
        />
        <Divider />
        <SettingsRow
          icon={VolumeX}
          title={T("Skip silence")}
          subtitle={T("Jump over silent intros and gaps")}
          trailing={<Switch checked={s.skipSilence} onChange={s.setSkipSilence} />}
          onClick={() => s.setSkipSilence(!s.skipSilence)}
        />
        <Divider />
        <SettingsRow
          icon={InfinityIcon}
          title={T("Autoplay")}
          subtitle={T("Keep the music going when the queue ends")}
          trailing={<Switch checked={s.autoplay} onChange={s.setAutoplay} />}
          onClick={() => s.setAutoplay(!s.autoplay)}
        />
        <Divider />
        <SettingsRow
          icon={Repeat}
          title={T("Skipping ends repeat one")}
          subtitle={T("Go to another song while one is on repeat, and the whole list repeats from there")}
          trailing={<Switch checked={s.skipEndsRepeatOne} onChange={s.setSkipEndsRepeatOne} />}
          onClick={() => s.setSkipEndsRepeatOne(!s.skipEndsRepeatOne)}
        />
        <Divider />
        <SliderRow
          icon={Gauge}
          title={T("Playback speed")}
          subtitle={T("Pitch-preserving tempo for everything you play")}
          value={`${s.playbackSpeed.toFixed(2).replace(/\.00$/, "").replace(/(\.\d)0$/, "$1")}x`}
          min={0.5}
          max={2}
          step={0.05}
          current={s.playbackSpeed}
          onChange={s.setPlaybackSpeed}
        />
          <Divider />
        <SettingsRow
          icon={ListMusic}
          title={T("Don't repeat suggestions")}
          subtitle={T("Keep recently played tracks out of autoplay")}
          trailing={<Switch checked={s.dontRepeatSuggestions} onChange={s.setDontRepeatSuggestions} />}
          onClick={() => s.setDontRepeatSuggestions(!s.dontRepeatSuggestions)}
        />
        </SettingsGroup>
        <ServerSongsGroup />
      </>
    ),
    sound: (
      <>
        <OutputDeviceGroup />
        <SettingsGroup header={T("Loudness and sound")}>
        <SettingsRow
          icon={Gauge}
          title={T("Volume leveling")}
          subtitle={T("ReplayGain — songs play at the same loudness, their dynamics untouched")}
          value={REPLAYGAIN_LABEL[s.replayGainMode]}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) =>
            toggleDropdownAt(e, qualityMenu(["off", "track", "album"], REPLAYGAIN_LABEL, s.replayGainMode, s.setReplayGainMode))
          }
        />
        {s.replayGainMode !== "off" && (
          <>
            <Divider />
            <SettingsRow
              icon={Volume2}
              title={T("Leveling target")}
              subtitle={T("Loud songs are turned down to it; quieter ones are never boosted, so nothing clips")}
              value={TARGET_LABEL[String(s.replayGainTarget) as keyof typeof TARGET_LABEL] ?? `${s.replayGainTarget} LUFS`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) =>
                toggleDropdownAt(
                  e,
                  qualityMenu(["-18", "-14", "-11"] as const, TARGET_LABEL, String(s.replayGainTarget) as "-18" | "-14" | "-11", (v) =>
                    s.setReplayGainTarget(Number(v))
                  )
                )
              }
            />
          </>
        )}
        <Divider />
        <EqualizerRows />
        </SettingsGroup>
      </>
    ),
    lyrics: (
      <SettingsGroup header={T("Lyrics")}>
        <SettingsRow
          icon={ListMusic}
          title={T("Synced lyrics")}
          subtitle={T("Highlight the current line and auto-scroll")}
          trailing={<Switch checked={s.syncedLyrics} onChange={s.setSyncedLyrics} />}
          onClick={() => s.setSyncedLyrics(!s.syncedLyrics)}
        />
        {s.syncedLyrics && (
          <>
            <Divider />
            <SettingsRow
              icon={Droplets}
              title={T("Blur unfocused lyrics")}
              subtitle={T("Keep the spotlight on the current line")}
              trailing={<Switch checked={s.blurUnfocusedLyrics} onChange={s.setBlurUnfocusedLyrics} />}
              onClick={() => s.setBlurUnfocusedLyrics(!s.blurUnfocusedLyrics)}
            />
          </>
        )}
        <Divider />
        <SettingsRow
          icon={Languages}
          title={T("Cyrillic in Latin letters")}
          subtitle={T("A Latin line under each line of Russian, Ukrainian or other Cyrillic lyrics")}
          trailing={<Switch checked={s.lyricsLatin} onChange={s.setLyricsLatin} />}
          onClick={() => s.setLyricsLatin(!s.lyricsLatin)}
        />
      </SettingsGroup>
    ),
    display: (
      <SettingsGroup header={T("Look and language")}>
        <LanguageRow />
        <Divider />
        <SettingsRow
          icon={Squircle}
          title={T("Corners")}
          subtitle={T("How round panels, cards and menus are")}
          value={CORNERS_LABEL[s.corners]}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => toggleDropdownAt(e, qualityMenu(["round", "soft", "square"], CORNERS_LABEL, s.corners, s.setCorners))}
        />
        <Divider />
        <SettingsRow
          icon={Palette}
          title={T("Accent")}
          subtitle={T("The colour of what's playing, what's on, likes and the main buttons")}
          value={ACCENT_LABEL[s.accent]}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => toggleDropdownAt(e, accentMenu(s.accent, s.setAccent))}
        />
        <Divider />
        <SettingsRow
          icon={AppWindow}
          title={T("App icon")}
          subtitle={T("The logo or its background in the accent colour, so Songsta stands out in the taskbar")}
          trailing={
            <>
              <span className="text-[14px] text-ink-dim">{APP_ICON_LABEL[s.appIcon]}</span>
              <img src={iconUrlFor(s.appIcon, s.accent)} alt="" className="w-7 h-7 shrink-0 ml-1.5" />
              <Chevron />
            </>
          }
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => toggleDropdownAt(e, appIconMenu(s.appIcon, s.setAppIcon))}
        />
        <Divider />
        <SettingsRow
          icon={Library}
          title={T("Home with your library")}
          subtitle={T("Home holds what the Your Library page had. Off: the earlier Home, and the Your Library page with its field in the side panel")}
          trailing={<Switch checked={s.homeWithLibrary} onChange={s.setHomeWithLibrary} />}
          onClick={() => s.setHomeWithLibrary(!s.homeWithLibrary)}
        />
        <Divider />
        {!s.homeWithLibrary && (
          <>
            <SettingsRow
              icon={Library}
              title={T("“Your Library” in the side panel")}
              subtitle={T("The field that opens the Your Library page. Off, the panel is as Spotify's")}
              trailing={<Switch checked={s.libraryField} onChange={s.setLibraryField} />}
              onClick={() => s.setLibraryField(!s.libraryField)}
            />
            <Divider />
          </>
        )}
        <SettingsRow
          icon={AppWindow}
          title={T("Reduce animation")}
          subtitle={T("Cut crossfades and motion through the app")}
          trailing={<Switch checked={s.reduceAnimation} onChange={s.setReduceAnimation} />}
          onClick={() => s.setReduceAnimation(!s.reduceAnimation)}
        />
        <Divider />
        <SettingsRow
          icon={Droplets}
          title={T("Reduce dynamic blur")}
          subtitle={T("Fill glass surfaces solid instead of blurring")}
          trailing={<Switch checked={s.reduceDynamicBlur} onChange={s.setReduceDynamicBlur} />}
          onClick={() => s.setReduceDynamicBlur(!s.reduceDynamicBlur)}
        />
        <Divider />
        <SettingsRow
          icon={Sparkles}
          title={T("Liquid glass")}
          subtitle={T("Refractive glass on the floating chrome")}
          trailing={<Switch checked={s.liquidGlass} onChange={s.setLiquidGlass} disabled={s.reduceDynamicBlur} />}
          onClick={() => s.setLiquidGlass(!s.liquidGlass)}
        />
        <Divider />
        <SettingsRow
          icon={Maximize2}
          title={T("Bright cover backdrop")}
          subtitle={T("In the full-screen player the cover glows stronger behind everything, its colours brighter")}
          trailing={<Switch checked={s.fullBleedArtwork} onChange={s.setFullBleedArtwork} />}
          onClick={() => s.setFullBleedArtwork(!s.fullBleedArtwork)}
        />
        <Divider />
        <SettingsRow
          icon={Image}
          title={T("Legacy mesh gradient")}
          subtitle={T("Use the older drifting-blob player backdrop")}
          trailing={<Switch checked={s.legacyMeshGradient} onChange={s.setLegacyMeshGradient} />}
          onClick={() => s.setLegacyMeshGradient(!s.legacyMeshGradient)}
        />
        <Divider />
        <SettingsRow
          icon={Music4}
          title={T("Animated cover art")}
          subtitle={T("Play canvas clips in place of the still cover")}
          trailing={<Switch checked={s.animatedCanvas} onChange={s.setAnimatedCanvas} />}
          onClick={() => s.setAnimatedCanvas(!s.animatedCanvas)}
        />
        <Divider />
        <SettingsRow
          icon={VolumeX}
          title={T("Hide volume bar")}
          subtitle={T("Keep the player bar free of the volume slider")}
          trailing={<Switch checked={s.hideVolumeBar} onChange={s.setHideVolumeBar} />}
          onClick={() => s.setHideVolumeBar(!s.hideVolumeBar)}
        />
      </SettingsGroup>
    ),
    library: (
      <>
      <SettingsGroup
        header={T("Library sources")}
        footer={T("Covers your files lack, album names and artist bios come from open databases: MusicBrainz, Cover Art Archive, iTunes Search and Wikipedia/Wikidata. Answers are cached on this device.")}
      >
        <SettingsRow
          icon={FolderOpen}
          title={T("Local Music")}
          subtitle={T("Folders on this device")}
          onClick={() => useUI.getState().navigate({ name: "local" })}
        />
        <Divider />
        <SettingsRow
          icon={Server}
          title={T("Jellyfin")}
          subtitle={T("Your own media server")}
          onClick={() => useUI.getState().navigate({ name: "jellyfin" })}
        />
        <Divider />
        <SettingsRow
          icon={Disc3}
          title={T("Navidrome")}
          subtitle={T("Navidrome or any Subsonic server")}
          onClick={() => useUI.getState().navigate({ name: "subsonic" })}
        />
        <Divider />
        <SettingsRow
          icon={FileUp}
          title={T("Import from Spotify")}
          subtitle={T("Your Liked Songs: which you have, which to buy")}
          onClick={() => useUI.getState().navigate({ name: "spotify" })}
        />
        <Divider />
        <SettingsRow
          icon={ShoppingBag}
          title={T("Shop links for missing songs")}
          subtitle={T("In the Spotify import's “to buy” list: searches on Qobuz, Bandcamp, 7digital and Amazon")}
          trailing={<Switch checked={s.storeLinks} onChange={s.setStoreLinks} />}
          onClick={() => s.setStoreLinks(!s.storeLinks)}
        />
        <Divider />
        <SettingsRow
          icon={FolderSync}
          title={T("Watch folders")}
          subtitle={T("New, changed and deleted files show up without rescanning")}
          trailing={<Switch checked={s.watchFolders} onChange={s.setWatchFolders} />}
          onClick={() => s.setWatchFolders(!s.watchFolders)}
        />
        <Divider />
        <FfmpegRow />
        <Divider />
        <AlbumGenresRow />
        <Divider />
        <SettingsRow
          icon={ListChecks}
          title={T("Library check")}
          subtitle={T("Artists written different ways, albums in parts, songs you have twice, missing covers")}
          onClick={() => useUI.getState().navigate({ name: "check" })}
        />
      </SettingsGroup>

      {/* Started by hand the first time: the whole library is measured once (components/MediaAnalysis.tsx). */}
      <SettingsGroup header={T("Media analysis")}>
        <MediaAnalysis bare />
      </SettingsGroup>

      <SettingsGroup header={T("Local music")}>
        <SettingsRow
          icon={FolderOpen}
          title={T("Local music folders")}
          subtitle={folderSummary ?? T("Your imported collections")}
          onClick={() => useUI.getState().navigate({ name: "local" })}
        />
        <Divider />
        <SettingsRow
          icon={ListMusic}
          title={T("Add a folder")}
          subtitle={T("Import music folders — a parent folder brings its music subfolders along")}
          onClick={() => void chooseMusicFolder()}
        />
        <Divider />
        <SettingsRow
          icon={RefreshCw}
          title={T("Rescan library")}
          subtitle={T("Re-read tags and artwork from every imported folder")}
          onClick={() => void rescanMusic()}
        />
        <Divider />
        <SettingsRow
          icon={Music4}
          title={T("Filter non-music audio")}
          subtitle={T("Hide clips, recordings and voice notes (applies on rescan)")}
          trailing={<Switch checked={s.filterNonMusicAudio} onChange={(v) => { s.setFilterNonMusicAudio(v); void rescanMusic(); }} />}
          onClick={() => { s.setFilterNonMusicAudio(!s.filterNonMusicAudio); void rescanMusic(); }}
        />
      </SettingsGroup>

      </>
    ),
    connections: (
      <>
        <ServerSyncGroup />
        <HomeLinkGroup />
        <HomeProfilesGroup />
        <SettingsGroup header={T("Receivers and TVs")}>
        <SettingsRow
          icon={Power}
          title={T("Switch receivers off afterwards")}
          subtitle={T("Denon and Marantz go off 30 seconds after the music has left them, unless you stop it or they're doing something else")}
          trailing={<Switch checked={s.switchOffDevices} onChange={s.setSwitchOffDevices} />}
          onClick={() => s.setSwitchOffDevices(!s.switchOffDevices)}
        />
        </SettingsGroup>
      </>
    ),
    extensions: <ExtensionsBlock />,
    privacy: <PrivacyBlock />,
    startup: (
      <>
        <StartupGroup />
      <SettingsGroup header={T("Updates")} footer={T("Asking GitHub once a day which version is the newest is all that goes out for this. With both off, not even that.")}>
        <LookForUpdatesRow />
        {canSelfUpdate && (
          <>
            <Divider />
            <SettingsRow
              icon={Download}
              title={T("Automatic updates")}
              subtitle={T("Fetches new versions in the background. They install when you close Songsta.")}
              trailing={<Switch checked={s.autoUpdate} onChange={s.setAutoUpdate} />}
              onClick={() => s.setAutoUpdate(!s.autoUpdate)}
            />
          </>
        )}
        <Divider />
        <SettingsRow
          icon={Sparkles}
          title={T("Tell me about new versions")}
          subtitle={T("A short note and a dot on the settings button when one is out")}
          trailing={<Switch checked={s.checkNewVersion} onChange={s.setCheckNewVersion} />}
          onClick={() => s.setCheckNewVersion(!s.checkNewVersion)}
        />
      </SettingsGroup>

      </>
    ),
    data: (
      <>
      <SettingsGroup header={T("Your data")}>
        <SettingsRow
          icon={BarChart3}
          title={T("Replay")}
          subtitle={T("Your listening over time, and every listen — kept on this computer")}
          onClick={() => useUI.getState().navigate({ name: "replay" })}
        />
        <Divider />
        <SettingsRow
          icon={FileUp}
          title={T("Export data")}
          subtitle={T("Library, history, settings, your edits, corrected keys and skipped songs")}
          onClick={() => void exportData()}
        />
        <Divider />
        <SettingsRow
          icon={FileDown}
          title={T("Import data")}
          subtitle={T("Restore a backup, replacing what's here")}
          onClick={() =>
            openDialog({
              title: T("Import a backup?"),
              body: T("Your current library, playlists and history will be replaced by the backup's."),
              confirmLabel: T("Choose file"),
              danger: true,
              onConfirm: () => void importData(),
            })
          }
        />
      </SettingsGroup>

      <SettingsGroup header={T("Danger zone")}>
        <SettingsRow
          icon={Trash2}
          title={T("Reset app data")}
          subtitle={T("Erase library, playlists, history and settings on this device")}
          onClick={() =>
            openDialog({
              title: T("Reset app data?"),
              body: T("Your library, playlists, history and settings on this device will be erased. This can't be undone. Your music files aren't touched."),
              confirmLabel: T("Reset app data"),
              danger: true,
              onConfirm: () => void resetAppData(),
            })
          }
        />
      </SettingsGroup>

      </>
    ),
    about: (
      <SettingsGroup header={T("Songsta")}>
        <SettingsRow
          icon={Info}
          title={T("Songsta {value}", { value: versions?.app ?? "1.0.0" })}
          subtitle={T("Your music from your folders and your own servers. Free software under the GPL-3.0, based on ByTune by rishiteja21.")}
        />
        <Divider />
        <SettingsRow
          icon={ExternalLink}
          title={T("Songsta on GitHub")}
          subtitle={T("Releases, the source code and a place to report problems")}
          onClick={() => void window.open("https://github.com/steggi-bernd/Songsta", "_blank", "noopener,noreferrer")}
        />
        <Divider />
        {/* Only here, only on a click: the page opens in the browser, the app itself asks Ko-fi nothing. */}
        <SettingsRow
          icon={Heart}
          title={T("Support Songsta")}
          subtitle={T("Songsta is free and stays free. If you like it, you can buy me a coffee on Ko-fi.")}
          onClick={() => void window.open("https://ko-fi.com/besteck", "_blank", "noopener,noreferrer")}
        />
      </SettingsGroup>
    ),
  };

  return <SettingsLayout blocks={blocks} />;
}
