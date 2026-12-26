/**
 * Settings → Extensions → Home Assistant (mockup d-ha-b2, built in round 2, 2026-12-06): Songsta in Home
 * Assistant's rooms through the sync service (sync-server/playback.mjs, ha.mjs) and Songsta's own integration
 * there (custom_components/songsta).
 *
 * Linked: how the link stands (mockup A's line), the rooms as cards (playing, ready, or no speaker yet), what you
 * can say, what Home Assistant started lately, and the speakers Songsta may play on with their volumes.
 * Not linked, or "Connection": the steps and a code for the integration. The Jellyfin key the service streams
 * with is made in the main process (electron/home-sync.ts haPair); neither it nor the integration's key ever
 * reaches this page.
 */
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  ChevronRight,
  CodeXml,
  ExternalLink,
  Heart,
  House,
  LayoutDashboard,
  Library,
  ListMusic,
  Mic,
  Music4,
  Play,
  RefreshCw,
  Search,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Speaker,
  Tv,
  Volume2,
  Workflow,
} from "lucide-react";
import { PauseGlyph, PlayGlyph } from "../components/PlayGlyph";
import { Pills } from "../components/primitives";
import { Switch } from "../components/SettingsChrome";
import { Slider } from "../components/Slider";
import { haSentences } from "../lib/haSentences";
import { isAround, otherDevices, useHomeSync } from "../lib/homeSync";
import { offeredMixes } from "../lib/mixShare";
import type { WireTrack } from "../lib/playlistSync";
import { errorWords } from "../lib/errorWords";
import { T, textLocale } from "../lib/i18n";
import { useCatalog } from "../stores/catalog";
import { useLibrary } from "../stores/library";
import { setPlayHook, usePlayer } from "../stores/player";
import { useUI, type MenuItem, type View } from "../stores/ui";
import type { Track } from "../types";
import { OtherSystemsPage } from "./HaOtherSystems";

/* ============================================================ what the service says (GET /v1/ha) */

type ViaKind = "voice" | "automation" | "script" | "dashboard" | "other";

interface HaVia {
  kind: ViaKind;
  /** the automation's or script's name, or the voice's pipeline */
  name?: string;
  /** what was said, for a voice */
  said?: string;
}

/** What a room played last: a list's name or the song's title, when, and how it was started. */
interface HaLast {
  what: string;
  at: number;
  /** "app", or the kind of Home Assistant's start */
  by?: string;
  via?: HaVia;
}

interface HaPlayer {
  entity: string;
  /** its device id among the others ("ha.media_player.…") */
  device: string;
  name: string;
  area: string;
  /** given to Songsta: it may play there */
  on: boolean;
  startVolume: number;
  /** it starts as loud as the speaker is set itself; a service up to 2.1.0 knows no such thing */
  ownVolume?: boolean;
  maxVolume: number;
  format: "original" | "mp3";
  /** Home Assistant's word: playing, paused, idle, off, unavailable… */
  state: string;
  playing: boolean;
  track: WireTrack | null;
  /** 0 to 1 of its maximum */
  volumeLevel: number | null;
  /** playing something that isn't Songsta's */
  foreign: boolean;
  /** why it didn't play its last song, until the next one plays */
  error?: string;
  last?: HaLast;
}

interface HaRecent {
  at: number;
  entity: string;
  room: string;
  what: string;
  via: HaVia;
}

interface HaStatus {
  linked: boolean;
  /** this person linked it */
  mine: boolean;
  /** a Jellyfin administrator: may link, unlink and give speakers */
  admin: boolean;
  pairedAt?: number;
  /** heard from in the last minute and a half */
  connected?: boolean;
  /** the integration's version, and Home Assistant's */
  version?: string;
  haVersion?: string;
  /** speakers can fetch songs from the address Home Assistant gave for the service */
  reachable?: boolean;
  areas?: string[];
  /** the service's address on the home network, as Home Assistant reaches it */
  base?: string | null;
  recent?: HaRecent[];
  /** a code of this person's is waiting */
  pairing?: { until: number };
  players: HaPlayer[];
}

export type HaLoad =
  | { state: "loading" }
  | { state: "ok"; status: HaStatus }
  /** a service without Home Assistant (older, or this computer's own for phones at home) */
  | { state: "missing" }
  | { state: "no-login" }
  | { state: "error"; message: string };

const errorText = (err: unknown): string => errorWords(err, T("That didn't work"));

export async function readStatus(): Promise<HaLoad> {
  const bridge = window.bytune;
  if (!bridge?.homeSyncRequest) return { state: "no-login" };
  try {
    const res = await bridge.homeSyncRequest("GET", "/v1/ha", undefined, 8000);
    if (res.status === 200 && res.body && typeof res.body === "object") {
      const status = res.body as HaStatus;
      return { state: "ok", status: { ...status, players: Array.isArray(status.players) ? status.players : [] } };
    }
    if (res.status === 404) return { state: "missing" };
    if (res.status === 401 || res.status === 403) return { state: "no-login" };
    return { state: "error", message: typeof res.body?.error === "string" ? res.body.error : T("The sync service said no ({status})", { status: res.status }) };
  } catch (err) {
    const message = errorText(err);
    return /No login to sync with/.test(message) ? { state: "no-login" } : { state: "error", message };
  }
}

/** Every few seconds while the page is open (less often while the window is hidden). */
const POLL_MS = 2500;
const HIDDEN_POLL_MS = 15_000;

function useHaStatus(): { load: HaLoad; reload: () => void; setPlayers: (players: HaPlayer[]) => void } {
  const [load, setLoad] = useState<HaLoad>({ state: "loading" });
  const address = useHomeSync((s) => s.address);
  const home = useHomeSync((s) => s.home);
  const needsUser = useHomeSync((s) => s.needsUser);
  const scope = JSON.stringify([address, home, needsUser]);
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const again = useRef<() => void>(() => undefined);
  useEffect(() => {
    setLoad({ state: "loading" });
    let alive = true;
    let timer = 0;
    let asking = false;
    const read = async (): Promise<void> => {
      if (asking) return;
      asking = true;
      window.clearTimeout(timer);
      const next = await readStatus();
      asking = false;
      if (!alive) return;
      // A request that didn't get through keeps what was shown: the next one may.
      setLoad((before) => (next.state === "error" && before.state === "ok" ? before : next));
      timer = window.setTimeout(() => void read(), document.hidden ? HIDDEN_POLL_MS : POLL_MS);
    };
    again.current = () => void read();
    void read();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [scope]);
  return {
    load,
    reload: () => again.current(),
    setPlayers: (players) => { if (currentScope.current === scope) setLoad((before) => (before.state === "ok" ? { state: "ok", status: { ...before.status, players } } : before)); },
  };
}

/* ============================================================ small parts */

const navigate = (view: View): void => useUI.getState().navigate(view);
const toast = (message: string, kind?: "info" | "success" | "error" | "warning"): void => useUI.getState().toast(message, kind);
const percent = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 100);
/** "2026.9.1" → "2026.9" */
const shortVersion = (v: string): string => v.split(".").slice(0, 2).join(".");
const isTv = (name: string): boolean => /\b(?:tv|cast|chromecast|fernseher|streamer|shield)\b/i.test(name);

const pill = "inline-flex items-center gap-1.5 h-9 px-4 rounded-full text-[13px] font-semibold transition-colors disabled:opacity-50";
const pillQuiet = `${pill} bg-ink-hi/[0.08] hover:bg-ink-hi/[0.14] text-ink-hi`;
const pillMain = `${pill} bg-primary text-on-primary hover:opacity-90`;

/** What can be changed about a speaker; no starting volume means its own. */
interface SpeakerChange {
  on?: boolean;
  startVolume?: number | null;
  maxVolume?: number;
  format?: HaPlayer["format"];
}

function Crumbs({ connect }: { connect?: boolean }) {
  const trail: { label: string; to: View }[] = [
    { label: T("Settings"), to: { name: "settings" } },
    { label: T("Extensions"), to: { name: "settings", param: "extensions" } },
    ...(connect ? [{ label: "Home Assistant", to: { name: "homeassistant" } as View }] : []),
  ];
  return (
    <nav aria-label={T("Where you are")} className="flex flex-wrap items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-dim">
      {trail.map((c, i) => (
        <Fragment key={c.label}>
          {i > 0 && <ChevronRight className="h-3 w-3 opacity-70" />}
          <button onClick={() => navigate(c.to)} className="uppercase hover:text-ink-hi">
            {c.label}
          </button>
        </Fragment>
      ))}
    </nav>
  );
}

function SectionHead({ children }: { children: ReactNode }) {
  return <h2 className="px-1 pb-2 pt-7 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-dim">{children}</h2>;
}

/** A card for a page that can't show Home Assistant yet: why, and what to do. */
function Notice({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="mt-6 rounded-2xl bg-panel p-5 animate-slide-up">
      <div className="text-[15px] font-bold text-ink-hi">{title}</div>
      <p className="mt-1 max-w-[620px] text-[13px] leading-relaxed text-ink-dim">{text}</p>
      {children && <div className="mt-3.5 flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

/** "at 7:02", "yesterday at 22:30", "on 3 Dec": when something was started. */
function when(at: number): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString(textLocale(), { hour: "numeric", minute: "2-digit" });
  const today = new Date();
  const days = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000);
  if (days <= 0) return T("at {time}", { time });
  if (days === 1) return T("yesterday at {time}", { time });
  return T("on {date}", { date: d.toLocaleDateString(textLocale(), { day: "numeric", month: "short" }) });
}

/** The time column of "Recently from Home Assistant": "7:02", "yesterday", "3 Dec". */
export function shortWhen(at: number): string {
  const d = new Date(at);
  const days = Math.round((new Date(new Date().toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000);
  if (days <= 0) return d.toLocaleTimeString(textLocale(), { hour: "numeric", minute: "2-digit" });
  if (days === 1) return T("yesterday");
  return d.toLocaleDateString(textLocale(), { day: "numeric", month: "short" });
}

/** How it was started, with when: "by voice at 7:02", "automation “Good night” yesterday at 22:30". */
function started(last: HaLast): string {
  const at = when(last.at);
  const via = last.via;
  if (!via) return T("from Songsta {when}", { when: at });
  if (via.kind === "voice") return T("by voice {when}", { when: at });
  if (via.kind === "automation") return via.name ? T("automation “{name}” {when}", { name: via.name, when: at }) : T("by an automation {when}", { when: at });
  if (via.kind === "script") return via.name ? T("script “{name}” {when}", { name: via.name, when: at }) : T("by a script {when}", { when: at });
  return T("from Home Assistant {when}", { when: at });
}

const VIA_ICONS: Record<ViaKind, typeof Mic> = { voice: Mic, automation: Workflow, script: CodeXml, dashboard: LayoutDashboard, other: House };

/* ============================================================ "Choose music" for a room */

/** "Something else from the library": the next thing started here plays there; forgotten after a while. */
let armed: ((tracks: Track[], start: number) => boolean) | null = null;
const ARMED_MS = 2 * 60_000;

async function playOnRoom(player: HaPlayer, room: string, tracks: Track[], start = 0, name?: string): Promise<void> {
  if (!tracks[start]) return;
  const sent = await otherDevices.playOn(player.device, tracks, start, name);
  toast(sent ? T("Playing in {room}", { room }) : T("{name} can't be reached right now", { name: room }), sent ? "info" : "error");
}

function armLibrary(player: HaPlayer, room: string): void {
  const hook = (tracks: Track[], start: number): boolean => {
    armed = null;
    setPlayHook(null);
    void playOnRoom(player, room, tracks, start);
    return true;
  };
  armed = hook;
  setPlayHook(hook);
  useUI.getState().toast(T("Now start something: it plays in {room}", { room }), "info", 12_000, {
    label: T("Cancel"),
    run: () => {
      if (armed !== hook) return;
      armed = null;
      setPlayHook(null);
    },
  });
  window.setTimeout(() => {
    if (armed !== hook) return;
    armed = null;
    setPlayHook(null);
  }, ARMED_MS);
}

/** What the service calls the liked songs is one name for every language; here it reads as everywhere else. */
const listNamed = (what: string): string => (what === "Liked Songs" ? T("Liked Songs") : what);

/** The music menu for one speaker: what plays here, mixes, Liked Songs, playlists, or anything from the library. */
function musicItems(player: HaPlayer, room: string): MenuItem[] {
  const queue = usePlayer.getState().queue;
  const { liked, playlists } = useLibrary.getState();
  const mixes = [...offeredMixes()].sort((a, b) => Number(b.id === "moment") - Number(a.id === "moment")).slice(0, 4);
  const lists = [...playlists].filter((p) => p.tracks.length).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.createdAt - a.createdAt).slice(0, 5);
  return [
    ...(queue.length && !useHomeSync.getState().followed
      ? [{
          label: T("What plays here now"),
          icon: ListMusic,
          action: () =>
            void otherDevices.sendTo(player.device).then((sent) => toast(sent ? T("Playing in {room}", { room }) : T("{name} can't be reached right now", { name: room }), sent ? "info" : "error")),
        }]
      : []),
    ...mixes.map((m, i) => ({ label: m.title, icon: Sparkles, separatorBefore: i === 0 && queue.length > 0, action: () => void playOnRoom(player, room, m.tracks, 0, m.title) })),
    ...(liked.length ? [{ label: T("Liked Songs"), icon: Heart, action: () => void playOnRoom(player, room, liked, 0, T("Liked Songs")) }] : []),
    ...lists.map((p) => ({ label: p.name, icon: ListMusic, action: () => void playOnRoom(player, room, p.tracks, 0, p.name) })),
    { label: T("Something else from the library…"), icon: Library, separatorBefore: true, action: () => armLibrary(player, room) },
  ];
}

function chooseMusic(e: React.MouseEvent, speakers: HaPlayer[], room: string): void {
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
  const ready = speakers.filter((p) => p.state !== "unavailable");
  const items: MenuItem[] =
    ready.length > 1
      ? [{ header: true, label: T("Music for {room}", { room }) }, ...ready.map((p) => ({ label: T("On {name}", { name: p.name }), icon: isTv(p.name) ? Tv : Speaker, children: musicItems(p, room) }))]
      : [{ header: true, label: T("Music for {room}", { room }) }, ...musicItems(ready[0] ?? speakers[0], room)];
  useUI.getState().openContextMenu(rect.left, rect.bottom + 6, items);
}

/* ============================================================ the rooms */

const roomOf = (p: HaPlayer): string => p.area || p.name;

/** Speakers of a room that didn't take a song (unplugged, or the file is nothing for them), with the reason. */
function Refused({ speakers }: { speakers: HaPlayer[] }) {
  const said = speakers.filter((p) => p.error && !p.playing);
  if (!said.length) return null;
  return (
    <div className="mt-2.5 space-y-1 text-[12.5px] leading-snug text-amber-300">
      {said.map((p) => (
        <div key={p.entity} className="[overflow-wrap:anywhere]">{T("{name} didn't play it: {reason}", { name: p.name, reason: p.error ?? "" })}</div>
      ))}
    </div>
  );
}

/** A room where something of Songsta's plays or waits: the cover, what it is, the buttons and the volume. */
function PlayingRoom({ room, speakers, current }: { room: string; speakers: HaPlayer[]; current: HaPlayer }) {
  const byId = useCatalog((s) => s.byId);
  // What the room says now, from the devices' own channel: quicker than the page's look every few seconds.
  const presence = useHomeSync((s) => s.others.find((d) => d.id === current.device && isAround(d))?.presence);
  const track = presence?.track ?? current.track;
  const playing = presence ? presence.playing : current.playing;
  const [volume, setVolume] = useState<number | null>(null);
  const held = useRef(0);
  const shown = volume !== null && Date.now() < held.current ? volume : (current.volumeLevel ?? volume ?? 0);
  const thumb = track ? byId.get(track.id)?.thumb : undefined;
  const send = (command: Parameters<typeof otherDevices.send>[1]): void => {
    void otherDevices.send(current.device, command).then((ok) => {
      if (!ok) toast(T("{name} can't be reached right now", { name: room }), "error");
    });
  };
  const list = current.last && track && current.last.what !== track.title ? listNamed(current.last.what) : "";
  return (
    <div className="flex min-w-0 flex-col rounded-2xl bg-[linear-gradient(135deg,rgb(var(--accent)/0.24),rgb(var(--accent)/0.07))] p-4 ring-1 ring-inset ring-accent/30">
      <div className="flex items-center gap-2">
        <House className="h-[18px] w-[18px] shrink-0 text-ink-hi" />
        <span className="min-w-0 flex-1 truncate font-display text-[18px] font-bold text-ink-hi">{room}</span>
        <span className="inline-flex max-w-[50%] items-center gap-1.5 rounded-full bg-accent/20 px-2.5 py-1 text-[12px] font-semibold text-ink-hi" title={current.name}>
          {isTv(current.name) ? <Tv className="h-3.5 w-3.5 shrink-0" /> : <Speaker className="h-3.5 w-3.5 shrink-0" />}
          <span className="truncate">{current.name}</span>
        </span>
      </div>
      <div className="mt-3 flex min-w-0 items-center gap-3">
        {thumb ? (
          <img src={thumb} alt="" className="h-14 w-14 shrink-0 rounded-lg object-cover shadow-art" />
        ) : (
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-lg bg-ink-hi/[0.08] text-ink-dim">
            <Music4 className="h-6 w-6" />
          </span>
        )}
        <div className="min-w-0">
          <div className="truncate text-[15px] font-bold text-ink-hi">{track?.title ?? "—"}</div>
          <div className="truncate text-[12.5px] text-ink-hi/70">
            {[list, current.last ? started(current.last) : track?.artist].filter(Boolean).join(" · ")}
          </div>
        </div>
      </div>
      <Refused speakers={speakers} />
      <div className="mt-auto flex items-center gap-1 pt-3">
        <button title={T("Previous")} aria-label={T("Previous")} onClick={() => send({ action: "previous" })} className="grid h-9 w-9 place-items-center rounded-full text-ink-hi hover:bg-ink-hi/10">
          <SkipBack className="h-[18px] w-[18px] fill-current" />
        </button>
        <button
          title={playing ? T("Pause there") : T("Play there")}
          aria-label={playing ? T("Pause there") : T("Play there")}
          onClick={() => send({ action: playing ? "pause" : "play" })}
          className="grid h-10 w-10 place-items-center rounded-full bg-primary text-on-primary hover:opacity-90"
        >
          {playing ? <PauseGlyph className="h-5 w-5" /> : <PlayGlyph className="h-5 w-5" />}
        </button>
        <button title={T("Next")} aria-label={T("Next")} onClick={() => send({ action: "next" })} className="grid h-9 w-9 place-items-center rounded-full text-ink-hi hover:bg-ink-hi/10">
          <SkipForward className="h-[18px] w-[18px] fill-current" />
        </button>
        <div className="ml-auto flex min-w-[110px] max-w-[160px] flex-1 items-center gap-2">
          <Volume2 className="h-4 w-4 shrink-0 text-ink-hi/70" />
          <Slider
            value={shown}
            label={T("Volume in {room}", { room })}
            valueText={T("{n}%", { n: percent(shown) })}
            size="mini"
            onChange={(v) => {
              held.current = Date.now() + 2500;
              setVolume(v);
            }}
            onCommit={(v) => {
              held.current = Date.now() + 2500;
              setVolume(v);
              send({ action: "volume", level: v });
            }}
            className="flex-1"
          />
        </div>
      </div>
      {speakers.length > 1 && (
        <div className="mt-2 truncate text-[12px] text-ink-hi/60">
          {T("Also here: {names}", { names: speakers.filter((p) => p !== current).map((p) => p.name).join(", ") })}
        </div>
      )}
    </div>
  );
}

/** A room given to Songsta with nothing playing: its speakers, what played last, and music to choose. */
function ReadyRoom({ room, speakers }: { room: string; speakers: HaPlayer[] }) {
  const last = speakers.map((p) => p.last).filter((l): l is HaLast => !!l).sort((a, b) => b.at - a.at)[0];
  return (
    <div className="flex min-w-0 flex-col rounded-2xl bg-panel p-4">
      <div className="flex items-center gap-2">
        <House className="h-[18px] w-[18px] shrink-0 text-ink-hi" />
        <span className="min-w-0 flex-1 truncate font-display text-[18px] font-bold text-ink-hi">{room}</span>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {speakers.map((p) => {
          const off = p.state === "off" || p.state === "unavailable";
          return (
            <span key={p.entity} className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-ink-hi/[0.07] px-2.5 py-1 text-[12.5px] font-semibold text-ink-hi">
              {isTv(p.name) ? <Tv className="h-3.5 w-3.5 shrink-0" /> : <Speaker className="h-3.5 w-3.5 shrink-0" />}
              <span className="truncate">{off ? T("{name} · off", { name: p.name }) : p.foreign ? T("{name} · playing something else", { name: p.name }) : p.name}</span>
            </span>
          );
        })}
      </div>
      {last && <div className="mt-2.5 truncate text-[12.5px] text-ink-dim">{T("Last: {what}, {when}", { what: listNamed(last.what), when: when(last.at) })}</div>}
      <Refused speakers={speakers} />
      <div className="mt-auto flex flex-wrap gap-2 pt-3.5">
        <button onClick={(e) => chooseMusic(e, speakers, room)} className={pillMain}>
          <Play className="h-3.5 w-3.5 fill-current" />
          {T("Choose music")}
        </button>
      </div>
    </div>
  );
}

/** A room whose speakers aren't Songsta's (yet), or rooms with none at all. */
function EmptyRoom({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col rounded-2xl border border-dashed border-ink-hi/15 p-4">
      <div className="flex items-center gap-2 text-ink-dim">
        <House className="h-[18px] w-[18px] shrink-0" />
        <span className="min-w-0 flex-1 truncate font-display text-[18px] font-bold">{title}</span>
      </div>
      <p className="mt-2.5 text-[12.5px] leading-relaxed text-ink-dim">{text}</p>
      {action && <div className="mt-auto pt-3">{action}</div>}
    </div>
  );
}

/* ============================================================ the speakers Songsta may play on */

function SpeakerRow({ player, canChange, onChange }: { player: HaPlayer; canChange: boolean; onChange: (entity: string, change: SpeakerChange) => void }) {
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState(player.startVolume);
  const [max, setMax] = useState(player.maxVolume);
  useEffect(() => setStart(player.startVolume), [player.startVolume]);
  useEffect(() => setMax(player.maxVolume), [player.maxVolume]);
  const off = player.state === "off" || player.state === "unavailable";
  const stateWord = player.playing ? T("Playing") : player.foreign ? T("Playing something else") : off ? T("Off") : T("Ready");
  const line = player.on
    ? [stateWord, player.ownVolume ? T("starts as loud as it's set") : T("starts at {n}%", { n: percent(player.startVolume) }), T("at most {n}%", { n: percent(player.maxVolume) }), ...(player.format === "mp3" ? [T("as MP3")] : [])].join(" · ")
    : player.area
      ? T("Not given to Songsta")
      : T("No area: give it one in Home Assistant, so rooms and voice find it");
  const Icon = isTv(player.name) ? Tv : Speaker;
  return (
    <div className="border-t border-ink-hi/[0.06] first:border-t-0">
      <div
        className={`flex min-h-[60px] items-center gap-3.5 px-4 py-3 ${player.on ? "cursor-pointer hover:bg-ink-hi/[0.04]" : ""}`}
        onClick={player.on ? () => setOpen((o) => !o) : undefined}
      >
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${player.on ? "bg-accent/20 text-accent" : "bg-ink-hi/[0.07] text-ink-dim"}`}>
          <Icon className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold text-ink-hi [overflow-wrap:anywhere]">{player.area ? `${player.area} · ${player.name}` : player.name}</div>
          <div className="mt-0.5 text-[12.5px] leading-snug text-ink-dim">{line}</div>
        </div>
        {player.on && canChange && <SlidersHorizontal className={`h-4 w-4 shrink-0 transition-opacity ${open ? "text-ink-hi" : "text-ink-dim opacity-70"}`} />}
        <span onClick={(e) => e.stopPropagation()}>
          <Switch checked={player.on} disabled={!canChange} label={T("Songsta may play on {name}", { name: player.name })} onChange={(on) => onChange(player.entity, { on })} />
        </span>
      </div>
      {player.on && open && canChange && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-x-6 gap-y-3 px-4 pb-4 pl-[66px]">
          {player.ownVolume !== undefined && (
            <div className="min-w-0 col-span-full">
              <span className="text-[12px] font-semibold text-ink-dim">{T("How loud it starts")}</span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {[true, false].map((own) => (
                  <button
                    key={String(own)}
                    onClick={() => player.ownVolume !== own && onChange(player.entity, { startVolume: own ? null : Math.min(start, max) })}
                    className={`min-h-8 rounded-full px-3.5 py-1 text-left text-[12.5px] font-semibold transition-colors ${player.ownVolume === own ? "bg-primary text-on-primary" : "bg-ink-hi/[0.07] text-ink-hi hover:bg-ink-hi/[0.12]"}`}
                  >
                    {own ? T("As loud as the speaker is set") : T("Always the same")}
                  </button>
                ))}
              </div>
            </div>
          )}
          {!player.ownVolume && (
            <label className="block min-w-0">
              <span className="text-[12px] font-semibold text-ink-dim">{T("Starts at {n}%", { n: percent(start) })}</span>
              <Slider
                value={start}
                label={T("Starting volume")}
                valueText={T("{n}%", { n: percent(start) })}
                size="mini"
                onChange={(v) => setStart(Math.min(v, max))}
                onCommit={(v) => onChange(player.entity, { startVolume: Math.min(v, max) })}
                className="mt-2"
              />
            </label>
          )}
          <label className="block min-w-0">
            <span className="text-[12px] font-semibold text-ink-dim">{T("At most {n}%", { n: percent(max) })}</span>
            <Slider
              value={max}
              label={T("Highest volume")}
              valueText={T("{n}%", { n: percent(max) })}
              size="mini"
              onChange={(v) => {
                setMax(v);
                if (start > v) setStart(v);
              }}
              onCommit={(v) => onChange(player.entity, { maxVolume: v, ...(start > v && !player.ownVolume ? { startVolume: v } : {}) })}
              className="mt-2"
            />
          </label>
          <div className="min-w-0 col-span-full">
            <span className="text-[12px] font-semibold text-ink-dim">{T("What it gets")}</span>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {(["original", "mp3"] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => onChange(player.entity, { format: f })}
                  className={`min-h-8 rounded-full px-3.5 py-1 text-left text-[12.5px] font-semibold transition-colors ${player.format === f ? "bg-primary text-on-primary" : "bg-ink-hi/[0.07] text-ink-hi hover:bg-ink-hi/[0.12]"}`}
                >
                  {f === "original" ? T("The original file") : T("MP3, for speakers that can't play it")}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================ the page, linked */

function LinkedPage({ status, reload, setPlayers, twoColumns }: { status: HaStatus; reload: () => void; setPlayers: (players: HaPlayer[]) => void; twoColumns: boolean }) {
  const canManage = status.mine || status.admin;
  const speakersRef = useRef<HTMLDivElement>(null);
  const players = status.players;
  const songTitle = usePlayer((s) => s.queue[s.index]?.title);
  const liked = useLibrary((s) => s.liked);

  // Rooms: the speakers given to Songsta, by Home Assistant's area (one without an area is a room of its own).
  const { rooms, notGiven, empty } = useMemo(() => {
    const given = new Map<string, HaPlayer[]>();
    for (const p of players.filter((p) => p.on)) given.set(roomOf(p), [...(given.get(roomOf(p)) ?? []), p]);
    const held = new Map<string, HaPlayer[]>();
    for (const p of players.filter((p) => !p.on && p.area && !given.has(p.area))) held.set(p.area, [...(held.get(p.area) ?? []), p]);
    const order = [...(status.areas ?? [])];
    const place = (name: string): number => (order.includes(name) ? order.indexOf(name) : order.length);
    const rooms = [...given.entries()].sort((a, b) => Number(b[1].some((p) => p.track)) - Number(a[1].some((p) => p.track)) || place(a[0]) - place(b[0]));
    const notGiven = [...held.entries()].sort((a, b) => place(a[0]) - place(b[0]));
    const withSpeakers = new Set(players.map((p) => p.area).filter(Boolean));
    const empty = order.filter((a) => !withSpeakers.has(a));
    return { rooms, notGiven, empty };
  }, [players, status.areas]);

  const roomAreas = rooms.map(([name, speakers]) => (speakers[0].area ? name : "")).filter(Boolean);
  const sentences = haSentences({ area: roomAreas[0], otherArea: roomAreas[1], song: songTitle ?? liked[0]?.title });

  const change = (entity: string, patch: SpeakerChange): void => {
    const { startVolume, ...rest } = patch;
    // Shown at once; a service that doesn't know a speaker's own volume isn't given the word for it.
    const starts = (p: HaPlayer): Partial<HaPlayer> => (startVolume === undefined ? {} : startVolume === null ? { ownVolume: true } : { startVolume, ...(p.ownVolume !== undefined ? { ownVolume: false } : {}) });
    setPlayers(players.map((p) => (p.entity === entity ? { ...p, ...rest, ...starts(p) } : p)));
    void window.bytune
      ?.homeSyncRequest("PUT", `/v1/ha/players/${entity}`, patch, 15_000)
      .then((res) => {
        if (res.status === 200 && Array.isArray(res.body?.players)) setPlayers(res.body.players as HaPlayer[]);
        else {
          toast(typeof res.body?.error === "string" ? res.body.error : T("That didn't work"), "error");
          reload();
        }
      })
      .catch((err) => {
        toast(errorText(err), "error");
        reload();
      });
  };

  const disconnect = (): void => {
    useUI.getState().openDialog({
      title: T("Disconnect Home Assistant?"),
      body: T("Its Songsta players stop, and the integration there asks for a new code. The speakers keep their settings here."),
      confirmLabel: T("Disconnect"),
      danger: true,
      onConfirm: () => {
        void window.bytune
          ?.homeSyncHaUnlink()
          .then((res) => {
            if (res.status === 200) toast(T("Home Assistant is disconnected"));
            else toast(typeof res.body?.error === "string" ? res.body.error : T("That didn't work"), "error");
            reload();
          })
          .catch((err) => toast(errorText(err), "error"));
      },
    });
  };

  const away = !status.connected;
  const unreachable = !away && status.reachable === false;
  const title = away ? T("Home Assistant isn't answering") : unreachable ? T("Speakers can't reach the sync service") : T("Connected through the sync service");
  const line = away
    ? T("Linked on {date}. Its rooms come back by themselves when it answers again.", { date: new Date(status.pairedAt ?? Date.now()).toLocaleDateString(textLocale()) })
    : unreachable
      ? T("Home Assistant gave no home-network address for it. Reload the Songsta integration in Home Assistant.")
      : status.haVersion
        ? T("Songsta integration in Home Assistant {version} · home network only", { version: shortVersion(status.haVersion) })
        : T("Songsta integration · home network only");
  const good = !away && !unreachable;

  const recent = status.recent ?? [];
  const cards: ReactNode[] = [
    ...rooms.map(([name, speakers]) => {
      const current = speakers.find((p) => p.playing) ?? speakers.find((p) => p.track);
      return current ? <PlayingRoom key={name} room={name} speakers={speakers} current={current} /> : <ReadyRoom key={name} room={name} speakers={speakers} />;
    }),
    ...notGiven.map(([name, speakers]) => (
      <EmptyRoom
        key={`held-${name}`}
        title={name}
        text={speakers.length === 1 ? T("{name} is in Home Assistant, but not given to Songsta yet.", { name: speakers[0].name }) : T("{count} speakers in Home Assistant, none given to Songsta yet.", { count: speakers.length })}
        action={
          // Only an administrator gives speakers to Songsta (sync-server/playback.mjs).
          status.admin ? (
            <button onClick={() => speakersRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })} className={pillQuiet}>
              {T("Give one to Songsta")}
            </button>
          ) : undefined
        }
      />
    )),
    ...(empty.length
      ? [
          <EmptyRoom
            key="empty"
            title={empty.length === 1 ? empty[0] : T("{count} more rooms", { count: empty.length })}
            text={
              empty.length === 1
                ? T("No speaker yet. Give a player the room {area} in Home Assistant, and it shows here and under Devices.", { area: empty[0] })
                : T("{areas}: no speaker yet. Give a player one of these rooms in Home Assistant, and it shows here and under Devices.", { areas: empty.join(", ") })
            }
          />,
        ]
      : []),
  ];

  return (
    <>
      <div
        className={`mt-6 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border px-4 py-3.5 animate-slide-up ${
          good ? "border-[#2dd4bf]/35 bg-[#2dd4bf]/[0.07]" : "border-amber-400/35 bg-amber-400/[0.07]"
        }`}
      >
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${good ? "bg-[#2dd4bf] shadow-[0_0_0_4px_rgba(45,212,191,0.18)]" : "bg-amber-400 shadow-[0_0_0_4px_rgba(251,191,36,0.18)]"}`} />
        <div className="min-w-[220px] flex-1">
          <div className="text-[14.5px] font-bold text-ink-hi">{title}</div>
          <div className={`mt-0.5 text-[12.5px] ${good ? "text-[#5eead4]" : "text-amber-300"}`}>{line}</div>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <button onClick={() => navigate({ name: "homeassistant", param: "connect" })} className={pillQuiet}>
              {T("Connection")}
            </button>
            {/* Unlinking is an administrator's, as linking is. */}
            {status.admin && (
              <button onClick={disconnect} className={pillQuiet}>
                {T("Disconnect")}
              </button>
            )}
          </div>
        )}
      </div>

      {!canManage ? (
        <Notice title={T("Another person linked Home Assistant")} text={T("Its rooms and speakers are theirs and the Jellyfin administrators'. They show under Devices for them.")} />
      ) : (
        <>
          <div className={`mt-5 grid gap-4 ${twoColumns ? "grid-cols-2" : "grid-cols-1"}`}>
            {cards}
            {/* After an even number of rooms it would stand alone in its row: across both columns then. */}
            <div className={`min-w-0 rounded-2xl bg-panel p-4 ${twoColumns && cards.length % 2 === 0 ? "col-span-2" : ""}`}>
              <div className="flex items-center gap-2">
                <Mic className="h-[18px] w-[18px] shrink-0 text-ink-hi" />
                <span className="font-display text-[18px] font-bold text-ink-hi">{T("What you can say")}</span>
              </div>
              <div className="mt-3 space-y-2">
                {sentences.map((s) => (
                  <div key={s.said} className="rounded-xl bg-ink-hi/[0.06] px-3 py-2">
                    <div className="text-[13.5px] font-semibold text-ink-hi [overflow-wrap:anywhere]">{s.said}</div>
                    {s.note && <div className="mt-0.5 text-[12px] leading-snug text-ink-dim">{s.note}</div>}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <SectionHead>{T("Recently from Home Assistant")}</SectionHead>
          <div className="overflow-hidden rounded-2xl bg-panel">
            {recent.length === 0 ? (
              <p className="px-4 py-4 text-[13px] text-ink-dim">{T("Nothing yet. What a voice or an automation starts through Home Assistant shows here.")}</p>
            ) : (
              recent.map((r) => {
                const Icon = VIA_ICONS[r.via.kind] ?? House;
                const said = r.via.kind === "voice" && r.via.said;
                const how =
                  r.via.kind === "voice"
                    ? [T("by voice"), r.via.name].filter(Boolean).join(", ")
                    : r.via.kind === "automation"
                      ? r.via.name ? T("Automation “{name}”", { name: r.via.name }) : T("An automation")
                      : r.via.kind === "script"
                        ? r.via.name ? T("Script “{name}”", { name: r.via.name }) : T("A script")
                        : r.via.kind === "dashboard"
                          ? T("From a dashboard")
                          : T("From Home Assistant");
                return (
                  <div key={`${r.at}-${r.entity}`} className="flex items-center gap-3 border-t border-ink-hi/[0.06] px-4 py-3 first:border-t-0">
                    <span className="w-[68px] shrink-0 text-[12.5px] font-semibold tabular-nums text-ink-dim">{shortWhen(r.at)}</span>
                    <Icon className="h-4 w-4 shrink-0 text-ink-dim" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-semibold text-ink-hi">{said ? T("“{text}”", { text: said }) : `${listNamed(r.what)} · ${r.room}`}</div>
                      <div className="truncate text-[12px] text-ink-dim">{said ? `${r.room} · ${how} · ${listNamed(r.what)}` : how}</div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div ref={speakersRef} className="scroll-mt-4">
            <SectionHead>{T("Speakers Songsta may play on")}</SectionHead>
          </div>
          <div className="overflow-hidden rounded-2xl bg-panel">
            {players.length === 0 ? (
              <p className="px-4 py-4 text-[13px] text-ink-dim">{T("Home Assistant hasn't named any speaker that plays songs from an address.")}</p>
            ) : (
              [...players]
                .sort((a, b) => Number(b.on) - Number(a.on) || (a.area || "~").localeCompare(b.area || "~") || a.name.localeCompare(b.name))
                .map((p) => <SpeakerRow key={p.entity} player={p} canChange={status.admin} onChange={change} />)
            )}
          </div>
          <p className="px-1 pt-2 text-[12.5px] leading-relaxed text-ink-dim">
            {T("Only speakers given here play Songsta, never louder than their highest volume. Home Assistant makes a Songsta player for each, in the same room, for voice and automations.")}
          </p>

          {status.mine && status.admin && (
            <button
              onClick={() => navigate({ name: "homeassistant", param: "other" })}
              className="mt-5 flex w-full items-center gap-3.5 rounded-2xl bg-panel px-4 py-3.5 text-left transition-colors hover:bg-ink-hi/[0.07]"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-ink-hi/[0.07] text-ink-dim">
                <CodeXml className="h-[18px] w-[18px]" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold text-ink-hi">{T("Other systems")}</span>
                <span className="mt-0.5 block text-[12.5px] leading-snug text-ink-dim">{T("Node-RED, n8n, ioBroker and scripts, each with a key of its own")}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-ink-dim" />
            </button>
          )}
        </>
      )}
    </>
  );
}

/* ============================================================ linking: the steps and a code */

/** "482913" → "482 913": easier to type in from across the room. */
const spaced = (code: string): string => `${code.slice(0, 3)} ${code.slice(3)}`;
/** For Home Assistant's Marketplace (built in since 2026.11, hacs.json says what it finds there). */
const REPOSITORY = "steggi-bernd/Songsta";
/** The integration's folder for older versions, made with each release (.github/workflows/sync-image.yml). */
const INTEGRATION_ZIP = `https://github.com/${REPOSITORY}/releases/latest/download/songsta-home-assistant.zip`;
/** How long a code lasts (sync-server/playback.mjs PAIR_MS). */
const CODE_MS = 10 * 60_000;

function Step({ n, done, title, children }: { n: number; done?: boolean; title: string; children: ReactNode }) {
  return (
    <div className="flex gap-3.5 rounded-2xl bg-panel p-4">
      <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-[13px] font-bold ${done ? "bg-[#2dd4bf] text-black" : "bg-ink-hi/[0.1] text-ink-hi"}`}>{n}</span>
      <div className="min-w-0 flex-1">
        <div className="text-[14.5px] font-bold text-ink-hi">{title}</div>
        <div className="mt-1 text-[12.5px] leading-relaxed text-ink-dim">{children}</div>
      </div>
    </div>
  );
}

/** The two ways in: Songsta's integration in Home Assistant, and a key for anything else. */
function ConnectTabs({ other }: { other?: boolean }) {
  return (
    <div className="mt-4">
      <Pills
        size="sm"
        value={other ? "other" : "connect"}
        onChange={(param) => navigate({ name: "homeassistant", param })}
        options={[
          { key: "connect", label: T("Songsta integration") },
          { key: "other", label: T("Other systems") },
        ]}
      />
    </div>
  );
}

function ConnectPage({ status, twoColumns }: { status: HaStatus; twoColumns: boolean }) {
  const [code, setCode] = useState<{ code: string; until: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  // The link's time when the code was asked for: a link made with the code has a new one (sync-server/playback.mjs).
  const pairedBefore = useRef<number | null>(null);

  const ask = async (): Promise<void> => {
    const bridge = window.bytune;
    if (!bridge?.homeSyncHaPair || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await bridge.homeSyncHaPair();
      if (res.status === 200 && typeof res.body?.code === "string" && res.body.code) {
        pairedBefore.current = status.linked ? (status.pairedAt ?? 0) : 0;
        // The end is the server's clock: counted down here from what it leaves, at most the ten minutes a code lasts.
        const left = Number(res.body.until) - Date.now();
        setCode({ code: res.body.code, until: Date.now() + (left > 0 && left <= CODE_MS ? left : CODE_MS) });
        setNow(Date.now());
      } else setError(typeof res.body?.error === "string" ? res.body.error : T("That didn't work"));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  // Not linked yet: a code at once.
  useEffect(() => {
    if (!status.linked && status.admin) void ask();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!code) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [code]);

  // The integration took the code: Home Assistant is linked anew. Told by the link's own time, not by the code's
  // end, which is the server's clock and may run apart from this computer's.
  useEffect(() => {
    if (code && pairedBefore.current !== null && status.linked && (status.pairedAt ?? 0) !== pairedBefore.current) {
      pairedBefore.current = null;
      toast(T("Home Assistant is linked"), "success");
      navigate({ name: "homeassistant" });
    }
  }, [status, code]);

  const live = code && code.until > now ? code : null;
  const minutes = live ? Math.max(1, Math.ceil((live.until - now) / 60_000)) : 0;

  return (
    <>
      <h1 className="mt-1 font-display text-[34px] font-black leading-tight tracking-[-0.03em] text-ink-hi">{T("Connect to Home Assistant")}</h1>
      <ConnectTabs />
      {status.linked && (
        <p className="mt-2 max-w-[640px] text-[13px] leading-relaxed text-ink-dim">
          {T("Home Assistant is linked. A new code links it again, for instance after reinstalling Home Assistant; the link so far ends when the code is used.")}
        </p>
      )}
      <div className="mt-5 space-y-3">
        <Step n={1} title={T("Install the integration")}>
          {T("Home Assistant 2026.11 or newer: Settings → Marketplace → Add from link. Enter this there and install Songsta; Home Assistant asks for a GitHub sign-in.")}
          <div className="mb-3 mt-2 flex flex-wrap items-center gap-2">
            <span className="select-text rounded-lg bg-ink-hi/[0.07] px-2.5 py-1.5 text-[13px] font-semibold text-ink-hi [overflow-wrap:anywhere]">{REPOSITORY}</span>
            <button
              onClick={() =>
                void navigator.clipboard
                  .writeText(REPOSITORY)
                  .then(() => toast(T("Copied: {command}", { command: REPOSITORY })))
                  .catch(() => toast(REPOSITORY))
              }
              className={pillQuiet}
            >
              {T("Copy")}
            </button>
          </div>
          {T("Older versions: unpack the ZIP into Home Assistant's configuration folder and restart Home Assistant once.")}{" "}
          <a href={INTEGRATION_ZIP} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-ink-hi hover:underline">
            {T("Download the ZIP")}
            <ExternalLink className="h-3 w-3" />
          </a>
        </Step>
        <Step n={2} title={T("Add it in Home Assistant")}>
          {T("Settings → Devices & services → Add integration → Songsta. It finds the sync service on your home network by itself.")}
        </Step>
        <Step n={3} title={T("Enter this code there")}>
          {!status.admin ? (
            T("Only a Jellyfin administrator can link Home Assistant.")
          ) : (
            <>
              {live
                ? T("Valid for {minutes} more minutes, and only once. Songsta never needs a Home Assistant token.", { minutes })
                : code
                  ? T("The code ran out. A new one is valid for ten minutes.")
                  : T("A code is valid for ten minutes, and only once. Songsta never needs a Home Assistant token.")}
              <div className="mt-3 flex flex-wrap items-center gap-2.5">
                {live && (
                  <span className="rounded-xl bg-ink-hi/[0.07] px-5 py-2.5 font-display text-[34px] font-black tabular-nums tracking-[0.12em] text-ink-hi">
                    {spaced(live.code)}
                  </span>
                )}
                <button onClick={() => void ask()} disabled={busy} className={pillQuiet}>
                  <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
                  {live ? T("New code") : status.linked && !code ? T("Show a code") : T("New code")}
                </button>
              </div>
              {error && <div className="mt-2 text-[12.5px] text-red-300">{error}</div>}
            </>
          )}
        </Step>
      </div>

      <div className={`mt-4 grid gap-4 ${twoColumns ? "grid-cols-2" : "grid-cols-1"}`}>
        <div className="rounded-2xl bg-panel p-4">
          <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-dim">{T("What the integration sets up")}</div>
          <ul className="mt-3 space-y-2.5 text-[13px] leading-snug text-ink-hi">
            {[
              [Volume2, T("A Songsta player for each speaker you give to Songsta, in its room")],
              [Search, T("Search for voice: songs, albums, artists, playlists and mixes")],
              [SlidersHorizontal, T("Actions for automations: “Songsta: Play”, “Songsta: Start a mix”")],
              [Activity, T("A sensor with what's playing")],
            ].map(([Icon, text]) => {
              const I = Icon as typeof Mic;
              return (
                <li key={text as string} className="flex gap-2.5">
                  <I className="mt-0.5 h-4 w-4 shrink-0 text-ink-dim" />
                  <span>{text as string}</span>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="rounded-2xl bg-panel p-4">
          <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-dim">{T("What stays at home")}</div>
          <p className="mt-3 text-[13px] leading-relaxed text-ink-hi">
            {T("Home Assistant and the sync service talk only on your home network, never through the internet. The integration's key works only for this, and Disconnect ends it.")}
          </p>
        </div>
      </div>
    </>
  );
}

/* ============================================================ the page */

export function HomeAssistantView({ param }: { param?: string }) {
  const { load, reload, setPlayers } = useHaStatus();
  const home = useHomeSync((s) => s.home);
  const service = useHomeSync((s) => s.service);
  const root = useRef<HTMLDivElement>(null);
  const [twoColumns, setTwoColumns] = useState(true);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const look = (): void => setTwoColumns(el.clientWidth >= 620);
    look();
    const seen = new ResizeObserver(look);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  const other = param === "other";
  const connect = param === "connect" || other;
  const tooOld = load.state === "missing" || (load.state !== "ok" && !!service && !service.features?.includes("ha"));
  const linked = load.state === "ok" && load.status.linked;

  let body: ReactNode;
  if (home) {
    body = <Notice title={T("Home Assistant needs a sync service")} text={T("Songsta plays in Home Assistant's rooms through the sync service next to your Jellyfin server, also while this computer is off. Phones linked to this computer at home can't do that.")} />;
  } else if (load.state === "no-login") {
    body = (
      <Notice title={T("Sign in to your Jellyfin server first")} text={T("Songsta plays in Home Assistant's rooms through the sync service next to your Jellyfin server.")}>
        <button onClick={() => navigate({ name: "jellyfin" })} className={pillQuiet}>
          Jellyfin
        </button>
      </Notice>
    );
  } else if (tooOld) {
    body = (
      <Notice
        title={T("Your sync service doesn't know Home Assistant yet")}
        text={T("A newer sync service brings it. One that updates itself gets it with its next update.") + (service?.version ? ` ${T("Yours is {version}.", { version: service.version })}` : "")}
      >
        <button onClick={reload} className={pillQuiet}>
          <RefreshCw className="h-3.5 w-3.5" />
          {T("Look again")}
        </button>
      </Notice>
    );
  } else if (load.state === "error") {
    body = (
      <Notice title={T("The sync service doesn't answer")} text={load.message}>
        <button onClick={reload} className={pillQuiet}>
          <RefreshCw className="h-3.5 w-3.5" />
          {T("Try again")}
        </button>
      </Notice>
    );
  } else if (load.state === "loading") {
    body = <p className="mt-6 px-1 text-[13px] text-ink-dim">{T("Asking the sync service…")}</p>;
  } else if (other) {
    const status = load.status;
    const given = status.players.filter((p) => p.on);
    body = (
      <>
        <h1 className="mt-1 font-display text-[34px] font-black leading-tight tracking-[-0.03em] text-ink-hi">{T("Other systems")}</h1>
        <ConnectTabs other />
        <OtherSystemsPage linked={status.linked} canManage={status.mine && status.admin} base={status.base} rooms={given.map((p) => p.area || p.name)} />
      </>
    );
  } else if (connect || !linked) {
    body = <ConnectPage status={load.status} twoColumns={twoColumns} />;
  } else {
    body = <LinkedPage status={load.status} reload={reload} setPlayers={setPlayers} twoColumns={twoColumns} />;
  }

  const showConnect = (connect || !linked) && load.state === "ok" && !home && !tooOld;
  return (
    <div ref={root} className="mx-auto max-w-[820px] pb-14">
      <Crumbs connect={showConnect && connect} />
      {!showConnect && (
        <div className="mt-2 flex items-center gap-3.5">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#2dd4bf]/[0.16] text-[#5eead4]">
            <House className="h-[22px] w-[22px]" />
          </span>
          <h1 className="min-w-0 flex-1 truncate font-display text-[34px] font-black tracking-[-0.03em] text-ink-hi">Home Assistant</h1>
          <span className="shrink-0 rounded-[6px] bg-ink-hi/[0.12] px-2 py-1 text-[10.5px] font-bold uppercase tracking-wide text-ink-hi/90">{T("Built in")}</span>
        </div>
      )}
      {body}
    </div>
  );
}
