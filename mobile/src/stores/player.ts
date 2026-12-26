/**
 * The queue and what the native player is doing. This store owns the queue's
 * order and tells the player every change; shuffling reorders what comes
 * next, so the list on screen is what actually plays.
 *
 * Where playback stopped is kept on the phone and restored paused at the next
 * start, and the sync service carries the same note between devices: a phone
 * that isn't playing continues from where another device stopped.
 *
 * There is one stream: a device that isn't playing shows the one that is, and
 * whatever is asked of it goes there, a new song and the volume too. "This phone"
 * in Devices brings the music here and stops it there. Only a second stream,
 * asked for there as well, lets both go their own way.
 */
import { Platform } from "react-native";
import { create } from "zustand";
import Player, { type PlaybackState, type QueueItem, type RepeatMode } from "../../modules/media3-player";
import { streamUrl, type Session } from "../jellyfin";
import { withoutServer } from "../addresses";
import { chooseStream, levelGain, ORIGINAL, sameChoice, stepDown, withHeard, type Leveling, type QualityMode, type StreamChoice } from "../quality";
import { applyEdits, createEntryBook, editsBetween, editsFromList, randomId, readOps, shuffleAfter, type EditPlayer, type QueueOp } from "../shared";
import { AHEAD, drawAtRandom, drawFromRun, drawnFrom, drawnSince, goesOn, putAhead, readRun, runsLow, SENT_AHEAD, shuffleList, takeAhead, type LibraryRun } from "../shared";
import { branchesHere, flowOrder, jumpTarget, keptFrom, lineInList, listAround, placeOf, playCreditSeconds, rules, toWireTrack, withoutSongs, type DeviceCommand, type DevicePresence, type KeepAfter, type PlaybackNote, type QueueBranch, type QueueDoc, type RemoteDevice, type Track, type WireTrack } from "../shared";
import { sleepDue, sleepMinutes } from "../sleepTimer";
import { readJson, writeJson } from "../storage";
import { useConnection } from "./connection";
import { isAround, useDevices } from "./devices";
import { fileOfSong } from "./localMusic";
import { downloadsLine, useDownloads } from "./downloads";
import { heardCopy, heardMark } from "./heard";
import { useLibrary } from "./library";
import { flushReplay, useReplay } from "./replay";
import { findSong as findOwnSong } from "./playlists";
import { handedOutAddress, handOutToComputer, songFromComputer, toHandOut } from "../homeLink";
import { setServing } from "../serving";
import { toast } from "./popups";
import { here, useSession } from "./session";
import { useSettings } from "./settings";
import { sharedSoundOf } from "./soundShare";
import { T } from "../shared";
import { after } from "../after";

const FILE = "player.json";
/** The queue itself, written when it changes; where it stands goes to FILE, every few seconds while it plays. */
const QUEUE_FILE = "player-queue.json";
const QUALITY_FILE = "quality.json";
const SAVE_EVERY_MS = 5000;

/** Where this phone stands (FILE). An app from before QUEUE_FILE kept the queue in here too: it's read from here then. */
interface Saved extends Partial<SavedQueue> {
  index: number;
  positionMs: number;
  repeat: RepeatMode;
  /** when this was last worth continuing from */
  at?: number;
  queueId?: string;
}

/** The queue (QUEUE_FILE). */
interface SavedQueue {
  queueId?: string;
  context: string;
  ids: string[];
  /** where the songs asked for by hand end */
  line?: number;
  branches?: QueueBranch[];
  home?: string | null;
  /** the songs that came by themselves, and the run through the library (src/lib/queueAhead.ts) */
  drawn?: string[];
  run?: LibraryRun | null;
  /** shuffled, and the list's own order for when that goes off */
  shuffle?: boolean;
  own?: string[];
  /** the queue's entries, one id for each of `ids`, and the list they belong to (lib/queueEntries.ts) */
  entries?: string[];
  session?: string;
}

/** What the queue asks of whatever plays it: this phone's own player, or a device on the network (stores/zones.ts). */
export type PlayerOutput = Pick<
  typeof Player,
  "setQueue" | "replaceUpcoming" | "replaceCurrent" | "addItems" | "insertItems" | "removeItem" | "removeFront" | "moveItem" | "play" | "pause" | "seekTo" | "skipTo" | "next" | "previous" | "setRepeat" | "setGain"
>;

/** The device on the network that plays the queue instead of this phone. */
export interface OutputDevice {
  id: string;
  name: string;
  tv: boolean;
}

let output: PlayerOutput = Player;

/** Where the songs asked for by hand end in the queue: the next one goes here. */
const lineAt = (queue: Track[], index: number): number => Math.min(queue.length, Math.max(index + 1, usePlayer.getState().lineEnd));
/** What a branch changed, by the list it came from, while it can still be taken back. */
const branchUndo = new Map<string, { before: Track[]; unshuffled: Track[] | null }>();

/** "Playing from": the list of the branch that's on, and back to what was playing when its songs are through. */
function namesNow(branches: QueueBranch[], { context, homeContext }: Pick<PlayerState, "context" | "homeContext">): Pick<PlayerState, "context" | "homeContext"> {
  const running = branches.filter((b) => b.started).pop();
  if (running) return { context: running.name, homeContext: homeContext ?? context };
  return homeContext === null ? { context, homeContext } : { context: homeContext, homeContext: null };
}

/**
 * What the player says it plays from. A run through the whole library has a name in every app's own words:
 * the computer sends none along with it, and another phone the one of its language.
 */
export const listName = ({ context, homeContext, run }: Pick<PlayerState, "context" | "homeContext" | "run">): string => (run && homeContext === null ? T("Your whole library") : context);

/** What takes a removal from the queue back; `undos`: the branches' own undo as it stood before. */
function removalUndo(before: PlayerState, undos: typeof branchUndo): () => void {
  const after = usePlayer.getState();
  return () => {
    const now = usePlayer.getState();
    // The queue on screen is another device's by now, or not any more.
    if ((now.remote?.id ?? null) !== (after.remote?.id ?? null)) return;
    const back = rules.undoRemoval(now, before, after);
    if (!back) return;
    for (const b of back.branches) {
      const undo = undos.get(b.name);
      if (undo && !branchUndo.has(b.name)) branchUndo.set(b.name, undo);
    }
    // Its branches back as they were: the names it plays from as well.
    const names = back.branches === before.branches ? { context: before.context, homeContext: before.homeContext } : {};
    usePlayer.setState({ ...back, ...names });
    if (now.remote) {
      sendUpcoming();
      return;
    }
    void output.replaceUpcoming(back.queue.slice(back.index + 1).map(toItem));
    queueChanged();
    save(true);
  };
}

/** Shuffled with variety (src/lib/variety.ts), the first one by somebody else than the song before it. */
const mixed: rules.Mix<Track> = (songs, before) => shuffleAfter(before, songs);

/** The queue with a branch taken back: what it took out of what was coming goes back to where it was, unless it was heard meanwhile. */
function withoutBranch(branch: QueueBranch): Partial<PlayerState> {
  const state = usePlayer.getState();
  const undo = branchUndo.get(branch.name);
  branchUndo.delete(branch.name);
  const next = rules.takeBack(state, branch, undo);
  return {
    ...next,
    ...namesNow(next.branches, state),
  };
}

/** While somebody chooses music for another device, what's asked for goes there. Answers whether it took it. */
let playHook: ((tracks: Track[], start: number, shuffle: boolean, context?: string, source?: string | null) => boolean) | null = null;
export function setPlayHook(hook: typeof playHook): void {
  playHook = hook;
}

/** Another device whose music this one shows and steers, itself silent. */
export interface FollowedDevice {
  id: string;
  name: string;
  kind: DevicePresence["kind"];
  playing: boolean;
  positionMs: number;
  durationMs: number;
  /** when that position was heard (this phone's clock) */
  heardAt: number;
}

interface PlayerState {
  /** the device this one is showing; null while it plays or rests by itself */
  remote: FollowedDevice | null;
  /** the device on the network that plays the queue; null for this phone */
  device: OutputDevice | null;
  queue: Track[];
  index: number;
  /** what the queue plays from now: an album's name, a playlist's, a branch's */
  context: string;
  /** the list that comes after the branch playing now; null while none is */
  homeContext: string | null;
  /** what was started as a whole, as Your Library names it: "album:…", "artist:…", "playlist:…", "mix:…"; null for songs from anywhere else (stores/played.ts) */
  source: string | null;
  isPlaying: boolean;
  playWhenReady: boolean;
  isBuffering: boolean;
  positionMs: number;
  durationMs: number;
  repeat: RepeatMode;
  shuffle: boolean;
  /** the order to go back to when shuffle is turned off */
  unshuffled: Track[] | null;
  /** where the songs asked for by hand end in the queue, branches included: the next one goes here */
  lineEnd: number;
  branches: QueueBranch[];
  /** the songs put in by themselves once the list was through, by id: Autoplay's, or the run's (src/lib/queueAhead.ts) */
  drawn: string[];
  /** the whole library, shuffled, without an end: where it stands; null while something else was asked for */
  run: LibraryRun | null;
  /** this phone plays its own music next to another device's, by request */
  secondStream: boolean;
  /** the volume of the device being followed */
  remoteVolume: number | null;
  /** Sets it from here. */
  setRemoteVolume(level: number): void;
  /** when the sleep timer pauses the music */
  sleepAt: number | null;
  error: string | null;
  quality: QualityMode;
  /** the copy the playing song comes from */
  stream: StreamChoice;
  /** what the sound goes through: decoder, output, speed */
  audio: string;
  /** 24-bit files keep their resolution up to the system's mixer */
  keep24Bit: boolean;
  setKeep24Bit(on: boolean): void;
  leveling: Leveling;
  setLeveling(leveling: Leveling): void;
  setQuality(mode: QualityMode): void;
  /**
   * A song asked for, with its list after it. Muted ones in the list stay out; the asked-for one plays anyway.
   * `source`: the list as Your Library names it, when a whole album, artist, playlist or mix was started (stores/played.ts).
   */
  playTracks(tracks: Track[], start: number, context: string, shuffle?: boolean, source?: string | null): void;
  /** A whole list from its Play or Shuffle button: nothing in it is asked for by name, so nothing muted plays. Play goes by the shuffle that's on, as on the computer. */
  playAll(tracks: Track[], context: string, shuffle?: boolean, source?: string | null): void;
  /** The whole library, shuffled and without an end: every song once before any comes again (src/lib/queueAhead.ts). */
  shuffleEverything(): void;
  /** The music of the device being followed comes here and plays on. */
  takeHere(): void;
  /** This device's music goes to another one and plays on there. */
  sendTo(deviceId: string): Promise<boolean>;
  /** A list to play on another device (a Home Assistant room): it plays there, and this phone shows it from then on. */
  playOn(deviceId: string, tracks: Track[], start: number): boolean;
  toggle(): void;
  next(): void;
  previous(): void;
  seek(ms: number): void;
  skipTo(index: number): void;
  /** To the song a swipe brought in, -1 or 1 along the queue and round its ends. */
  skipBy(delta: number): void;
  cycleRepeat(): void;
  toggleShuffle(): void;
  /**
   * What comes after the line asked for by hand, in an order that flows (src/lib/flowOrder.ts: close in
   * key and tempo, the energy rising and easing off), by what the computer measured. Shuffle goes off.
   * Answers whether it could: false with nothing measured, or while a device is followed.
   */
  flowUpcoming(): boolean;
  /** Right after the playing song and everything asked for before it: first come, first played. Answers how many are in that line now. */
  addToQueue(tracks: Track[]): number;
  /** A whole album or playlist goes there, from its menu: what's muted stays out, and what can't play without the server. */
  addAllToQueue(tracks: Track[], title: string): void;
  /**
   * A song of a list and the rest of that list behind what was asked for before, what was coming behind them. Answers
   * how many songs that is. Shuffled, the rest of the list comes mixed. `at`: dropped at a place on another device;
   * `asSent`: in this order, as the device it was asked on shows it.
   */
  branchOff(list: Track[], from: number, name: string, at?: number, asSent?: Track[]): number;
  /** A branch mixed, or in its list's own order, while the rest stays shuffled: its button in the queue. */
  mixBranch(name: string, on: boolean): void;
  /** The branch into this list that starts from this song, if there is one. */
  branchFrom(trackId: string, name: string): QueueBranch | undefined;
  /** The branch into this list goes, and what it took out of what was coming comes back. Without a name, the newest one. */
  cancelBranch(name?: string): void;
  /** Only what was asked for by hand goes. Answers what takes that back (the note's "Undo"), as the two below. */
  clearLine(): () => void;
  removeAt(index: number): () => void;
  moveItem(from: number, to: number): void;
  clearUpcoming(): () => void;
  /** The music pauses in so many minutes, or (null) no more; answers when. */
  setSleep(minutes: number | null): number | null;
  restore(): Promise<void>;
  stop(): void;
  clearError(): void;
}

/** Songs only the linked computer has, by id: where this phone fetches them from it (homeLink.ts). */
const fromComputer = new Map<string, string>();

/**
 * A song another device sent: this phone's own copy; linked to a computer at home, one only the computer
 * has comes from there (phase 2), so a list handed over or followed keeps all its songs.
 */
function findSong(wire: WireTrack): Track | undefined {
  const own = findOwnSong(wire);
  if (own) return own;
  const url = songFromComputer(wire.id);
  if (!url) return undefined;
  fromComputer.set(wire.id, url);
  return { thumb: "", ...wire } as Track;
}

/** A song as it travels to another device: with where the linked computer fetches it, when it's one only this phone has. */
function wireOf(t: Track): WireTrack {
  const wire = toWireTrack(t);
  const src = handedOutAddress(t.id);
  return src ? { ...wire, src } : wire;
}

/** The songs from the playing one on that the linked computer may soon fetch from here, handed out ahead. */
const HAND_OUT_AHEAD = 400;

/**
 * What this phone tells another device goes out in the order it was said: a list that waits for this
 * phone's songs to be handed out to the linked computer doesn't let a later word overtake it (Codex,
 * 2026-11-21: a play chosen first went out after the one chosen next). With nothing waiting, a word goes
 * at once, so what's asked shows and goes in the same moment; the sync keeps the order on the way.
 */
let waiting = 0;
let lastOut: Promise<void> = Promise.resolve();
function inTurn<T>(task: () => Promise<T> | T, first?: () => Promise<void>): Promise<T> {
  const say = (): Promise<T> => {
    try {
      return Promise.resolve(task());
    } catch (err) {
      return Promise.reject(err);
    }
  };
  if (!waiting && !first) return say();
  waiting += 1;
  let out!: () => void;
  const mine = new Promise<void>((resolve) => (out = resolve));
  const before = lastOut;
  lastOut = mine;
  return (async () => {
    await before;
    if (first) await first().catch(() => undefined);
    waiting -= 1;
    out();
    return say();
  })();
}

/**
 * Which link a word was said on: one still waiting when the link went or changed goes nowhere (Codex,
 * 2026-11-21: it went out over the new link, to the device of the old one).
 */
let linkTurn = 0;
const onLinkOf = (said: number): DeviceLink | null => (linkTurn === said ? rawLink : null);

/** In turn: this phone's own songs among them handed out to the linked computer first, then sent. */
function afterHandingOut(tracks: Track[], send: (link: DeviceLink) => Promise<unknown> | void): void {
  const said = linkTurn;
  void inTurn(
    () => {
      const link = onLinkOf(said);
      return link ? send(link) : undefined;
    },
    toHandOut(tracks) ? () => handOutToComputer(tracks) : undefined
  );
}

/** What this phone can play without its server: its own files, kept songs, and the linked computer's. */
const playsWithoutServer = (t: Track, kept: Record<string, unknown>): boolean => !!kept[t.id] || !!fileOfSong(t) || fromComputer.has(t.id) || !!heardCopy(t);

/** Whether a song can play from here right now; for a whole list, asked once. */
export function canPlayNow(): (t: Track) => boolean {
  if (useConnection.getState().reach !== "offline") return () => true;
  const { kept } = useDownloads.getState();
  return (t) => playsWithoutServer(t, kept);
}

function urlOf(s: Session | null, t: Track, choice: StreamChoice): string {
  // In a folder on this phone: nothing beats that.
  const file = fileOfSong(t);
  if (file) return file;
  const kept = useDownloads.getState().kept[t.id];
  if (kept) return `file://${kept.file}`;
  // Only the computer has it: from there, the file itself.
  const computer = fromComputer.get(t.id);
  if (computer) return computer;
  // The mark tells a kept copy of this file from one of an older file (SongCache.kt).
  return s ? `${streamUrl(s, t, choice)}&tag=${heardMark(t)}` : "";
}

/** A song as this phone's own player takes it; also for when it plays along with other devices. */
export function toItem(t: Track): QueueItem {
  const s = useSession.getState().session;
  const choice = choiceFor(t);
  chosen.set(t.id, choice);
  return {
    id: t.id,
    url: urlOf(s, t, choice),
    title: t.title,
    artist: t.artist,
    album: t.album ?? "",
    artworkUrl: t.thumb ? useDownloads.getState().covers[withoutServer(t.thumb)] ?? here(t.thumb) : undefined,
    gainDb: levelGain(t.rg?.trackGain, usePlayer.getState().leveling),
  };
}

export function shuffled<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export const usePlayer = create<PlayerState>((set, get) => ({
  remote: null,
  device: null,
  queue: [],
  index: 0,
  context: "",
  source: null,
  homeContext: null,
  isPlaying: false,
  playWhenReady: false,
  isBuffering: false,
  positionMs: 0,
  durationMs: 0,
  repeat: "off",
  shuffle: false,
  unshuffled: null,
  lineEnd: 0,
  branches: [],
  drawn: [],
  run: null,
  secondStream: false,
  remoteVolume: null,
  sleepAt: null,
  error: null,
  quality: "auto",
  stream: ORIGINAL,
  audio: "",
  keep24Bit: false,
  leveling: "normal",

  setQuality(mode) {
    capKbps = null;
    jumpedAt = Date.now();
    set({ quality: mode });
    writeJson(QUALITY_FILE, { mode, keep24Bit: get().keep24Bit, leveling: get().leveling });
    refreshStreams(true);
  },

  setKeep24Bit(keep24Bit) {
    set({ keep24Bit });
    writeJson(QUALITY_FILE, { mode: get().quality, keep24Bit, leveling: get().leveling });
    jumpedAt = Date.now();
    void Player.setKeep24Bit(keep24Bit, true);
  },

  setLeveling(leveling) {
    set({ leveling });
    writeJson(QUALITY_FILE, { mode: get().quality, keep24Bit: get().keep24Bit, leveling });
    const { queue, index } = get();
    const current = queue[index];
    if (!current) return;
    void output.setGain(levelGain(current.rg?.trackGain, leveling) ?? 0);
    void output.replaceUpcoming(queue.slice(index + 1).map(toItem));
  },

  playTracks(all, start, context, shuffle = get().shuffle, source = null) {
    if (playHook?.(all, start, shuffle, context, source)) return;
    // Without a way to the server only what's on the phone can play.
    const { kept } = useDownloads.getState();
    const offline = useConnection.getState().reach === "offline";
    const { muted } = useLibrary.getState();
    const asked = all[Math.max(0, Math.min(start, all.length - 1))];
    const tracks = all.filter((t) => (!offline || playsWithoutServer(t, kept)) && (t === asked || !muted.has(t.id)));
    if (!tracks.length) {
      if (offline && all.length) toast(T("Your server is out of reach, and this isn't downloaded"));
      return;
    }
    const askedAt = Math.max(0, tracks.indexOf(asked));
    const { remote } = get();
    if (remote) {
      // One stream: the device playing plays it, and this phone shows it from that device's next word.
      const from = Math.max(0, askedAt - LIST_BEHIND);
      const list = tracks.slice(from, from + LONGEST_LIST);
      // This phone's own songs go out first, so the computer has them from here.
      afterHandingOut(list.slice(askedAt - from, askedAt - from + HAND_OUT_AHEAD), (link) => link.sendList(remote.id, list.map(wireOf), context, { action: "playList", start: askedAt - from, context, shuffle }));
      queueId = "";
      // Its entries come with that device's next word too: till then an edit goes the old way.
      remoteSession = null;
      steeringTo = { id: asked.id, until: Date.now() + STEER_PATIENCE_MS };
      set({ queue: [asked], index: 0, context, source, homeContext: null, shuffle, unshuffled: null, lineEnd: 0, branches: [], drawn: [], run: null, durationMs: asked.duration * 1000, error: null });
      hold(0, true);
      return;
    }
    let queue = tracks;
    let index = askedAt;
    // Shuffled, each entry one of a kind: shuffle going off finds the very one that plays (lib/queueCore.ts).
    const own = shuffle ? rules.oneOfAKind(tracks, index) : tracks;
    if (shuffle) {
      // Shuffled with variety: artists spread over the list, an artist's albums taking turns (src/lib/variety.ts).
      queue = [own[index], ...shuffleAfter(own[index], own.filter((_, i) => i !== index))];
      index = 0;
    }
    book.seed(queue.map((track) => track.id), index, []);
    load(queue, index, context, { shuffle, unshuffled: shuffle ? own : null }, source);
  },

  playAll(all, context, shuffle = get().shuffle, source = null) {
    const { muted } = useLibrary.getState();
    const open = all.filter((t) => !muted.has(t.id));
    if (!open.length) {
      if (all.length) toast(T("Everything here is muted"));
      return;
    }
    get().playTracks(open, shuffle ? Math.floor(Math.random() * open.length) : 0, context, shuffle, source);
  },

  shuffleEverything() {
    const pool = playsByItself();
    if (!pool.length) {
      const offline = useConnection.getState().reach === "offline";
      toast(offline ? T("Your server is out of reach, and this isn't downloaded") : T("Everything here is muted"));
      return;
    }
    const { remote, shuffle } = get();
    // Another device goes on with the run itself; one that knows no runs has this many songs to play.
    const { songs, run } = drawFromRun(pool, { seed: randomId(), after: -1 }, { queue: [], index: -1 }, remote || playHook ? SENT_AHEAD : AHEAD + 1);
    const context = T("Your whole library");
    if (playHook?.(songs, 0, false, context)) return;
    if (remote) {
      afterHandingOut(songs, (link) => link.sendList(remote.id, songs.map(wireOf), context, { action: "playList", start: 0, context, keepOrder: true, run }));
      queueId = "";
      remoteSession = null;
      steeringTo = { id: songs[0].id, until: Date.now() + STEER_PATIENCE_MS };
      set({ queue: [songs[0]], index: 0, context, source: null, homeContext: null, unshuffled: null, lineEnd: 0, branches: [], drawn: [songs[0].id], run, durationMs: songs[0].duration * 1000, error: null });
      hold(0, true);
      return;
    }
    book.seed(songs.map((t) => t.id), 0, []);
    load(songs, 0, context, { shuffle, unshuffled: null }, null, run);
  },

  takeHere() {
    const { remote } = get();
    if (!remote) return;
    // The pause is for a device that doesn't know the second word yet.
    void deviceLink?.send(remote.id, { action: "pause" });
    void deviceLink?.send(remote.id, { action: "yield", to: deviceLink.self });
    stopFollowing(true);
  },

  async sendTo(deviceId) {
    if (!rawLink) return false;
    const { queue, index } = get();
    const ahead = queue.slice(index, index + HAND_OUT_AHEAD);
    const said = linkTurn;
    const sent = await inTurn(
      () => onLinkOf(said)?.handOver(deviceId) ?? false,
      toHandOut(ahead) ? () => handOutToComputer(ahead) : undefined
    );
    if (!sent) return false;
    followNext = deviceId;
    set({ secondStream: false });
    void output.pause();
    return true;
  },

  playOn(deviceId, tracks, start) {
    if (!rawLink || !tracks.length) return false;
    sendSongs(deviceId, tracks, { action: "playList", start: Math.max(0, start), keepOrder: true });
    // One stream: it's there now, and this phone shows it once it plays.
    followNext = deviceId;
    set({ secondStream: false });
    if (!get().remote) void output.pause();
    return true;
  },

  toggle() {
    const { remote } = get();
    if (remote) {
      void deviceLink?.send(remote.id, { action: remote.playing ? "pause" : "play" });
      hold(remote.positionMs + (remote.playing ? Date.now() - remote.heardAt : 0), !remote.playing);
      return;
    }
    if (get().playWhenReady) void output.pause();
    else if (get().queue.length) void output.play();
  },
  next() {
    const { remote } = get();
    if (remote) {
      if (get().queue[get().index + 1]) steerTo(get().index + 1);
      // From the entry playing there, so a word that comes twice doesn't go on twice.
      else void deviceLink?.send(remote.id, { action: "next", ...(remoteSession && book.ids()[get().index] ? { from: book.ids()[get().index] } : {}) });
      return;
    }
    jumpedAt = Date.now();
    const { queue, index, repeat } = get();
    // On repeat-one the player itself doesn't go anywhere from the last song.
    if (index >= queue.length - 1 && (repeat !== "all" || get().run)) {
      if (repeat === "one") leaveRepeatOne();
      // Nothing after it: what the queue's end does, or round to its start, as on the computer.
      if (goesOnNow()) keepGoing();
      else if (get().repeat === "all") void output.next();
      else void output.skipTo(0, true);
    } else {
      void output.next();
    }
    activity();
  },
  previous() {
    const { remote } = get();
    if (remote) {
      // Well into a song Previous starts it over, as on the player itself.
      const { index, positionMs } = get();
      if (index > 0 && positionMs <= RESTART_AFTER_MS) steerTo(index - 1);
      else get().seek(0);
      return;
    }
    jumpedAt = Date.now();
    void output.previous();
    activity();
  },
  seek(ms) {
    const { remote } = get();
    if (remote) {
      void deviceLink?.send(remote.id, { action: "seek", positionMs: ms });
      hold(ms, remote.playing);
      return;
    }
    jumpedAt = Date.now();
    lastPosition = ms; // A seek is not time heard, even when it moves by less than one tick.
    set({ positionMs: ms });
    void output.seekTo(ms);
    activity();
  },
  skipTo(target) {
    const { remote, index, shuffle } = get();
    if (remote) {
      steerTo(target);
      return;
    }
    jumpedAt = Date.now();
    // Shuffled and further down: it comes next, what it jumped stays to come, and Previous finds the song that was on.
    if (shuffle && rules.comesUp(get(), target)) {
      get().moveItem(target, index + 1);
      void output.skipTo(index + 1, true);
    } else {
      void output.skipTo(target, true);
    }
    activity();
  },
  skipBy(delta) {
    const { queue, index, playWhenReady, remote, repeat } = get();
    if (!queue.length) return;
    const target = (index + delta + queue.length) % queue.length;
    if (remote) {
      if (target !== index) steerTo(target);
      else void deviceLink?.send(remote.id, { action: delta > 0 ? "next" : "previous" });
      return;
    }
    if (repeat === "one" && target !== index) leaveRepeatOne();
    skipTarget = target;
    skipUntil = Date.now() + SKIP_PATIENCE_MS;
    jumpedAt = Date.now();
    set({ index: target, positionMs: 0, durationMs: queue[target].duration * 1000, error: null });
    if (delta > 0 && target < index) startRound();
    void output.skipTo(target, playWhenReady);
    activity();
    save(true);
  },

  cycleRepeat() {
    const order: RepeatMode[] = ["off", "all", "one"];
    const repeat = order[(order.indexOf(get().repeat) + 1) % order.length];
    const { remote } = get();
    set({ repeat });
    if (remote) {
      void deviceLink?.send(remote.id, { action: "repeat", mode: repeat });
      return;
    }
    void output.setRepeat(repeat);
    deviceLink?.presence();
    tendAhead();
  },

  toggleShuffle() {
    const { shuffle, queue, index, remote } = get();
    if (remote) {
      void deviceLink?.send(remote.id, { action: "shuffle", on: !shuffle });
      set({ shuffle: !shuffle });
      return;
    }
    if (!queue[index]) {
      set({ shuffle: !shuffle });
      return;
    }
    // What was asked to come next stays next, and what comes by itself after the list stays after it; off, the
    // list's own order again from the song playing on.
    const { muted } = useLibrary.getState();
    set(shuffle ? { shuffle: false, ...rules.shuffleOff(get(), (id) => muted.has(id)) } : { shuffle: true, ...shuffleList(get(), get().drawn, mixed) });
    const now = get();
    void output.replaceUpcoming(now.queue.slice(now.index + 1).map(toItem));
    queueChanged();
    save(true);
  },

  flowUpcoming() {
    const { queue, index, remote } = get();
    const current = queue[index];
    if (remote || !current) return false;
    // What was asked to come next stays next; the rest flows, and what comes by itself after the list stays after it.
    const end = lineAt(queue, index);
    const line = queue.slice(index + 1, end);
    const drawnAt = drawnFrom(get(), get().drawn);
    const rest = queue.slice(end, drawnAt > end ? drawnAt : queue.length);
    const after = queue.slice(end + rest.length);
    if (rest.length < 3 || !rest.some((t) => sharedSoundOf(t))) return false;
    const flowing = flowOrder(
      rest.map((t) => ({ item: t, facts: sharedSoundOf(t), artist: t.artist })),
      { arc: true }
    );
    set({ shuffle: false, unshuffled: null, queue: [...queue.slice(0, index + 1), ...line, ...flowing, ...after] });
    void output.replaceUpcoming([...line, ...flowing, ...after].map(toItem));
    queueChanged();
    save(true);
    return true;
  },

  addToQueue(tracks) {
    const { queue, index, remote } = get();
    if (!queue[index]) {
      if (remote) sendSongs(remote.id, tracks, { action: "enqueue", next: true });
      else get().playTracks(tracks, 0, "Queue");
      return 0;
    }
    // While a device is followed it goes there, and shows here at once.
    if (remote) sendSongs(remote.id, tracks, { action: "enqueue", next: true, ...named(remote.id, tracks) });
    // Behind the ones asked for before, first come, first played; in the line already, it stays where it is (lib/queueCore.ts).
    const { at, fresh, state } = rules.enqueue(get(), tracks);
    // Further down the list too: it comes up from there, it doesn't play twice.
    const asked = new Set(fresh.map((t) => t.id));
    if (!remote) for (let i = queue.length - 1; i >= at; i--) if (asked.has(queue[i].id)) void output.removeItem(i);
    set(state);
    if (!remote) {
      void output.insertItems(at, fresh.map(toItem));
      queueChanged();
      save(true);
    }
    return state.lineEnd - index - 1;
  },

  addAllToQueue(all, title) {
    const { muted } = useLibrary.getState();
    const { kept } = useDownloads.getState();
    const offline = useConnection.getState().reach === "offline";
    const open = all.filter((t) => !muted.has(t.id));
    const songs = open.filter((t) => !offline || playsWithoutServer(t, kept));
    if (!songs.length) {
      if (all.length) toast(open.length ? T("Your server is out of reach, and this isn't downloaded") : T("Everything here is muted"));
      return;
    }
    get().addToQueue(songs);
    toast(T("Added “{title}” to the queue", { title }));
  },

  branchOff(list, from, name, at, asSent) {
    // Without a way to the server only what's on the phone can play.
    const { kept } = useDownloads.getState();
    const offline = useConnection.getState().reach === "offline";
    const { muted } = useLibrary.getState();
    const rest = list.slice(from).filter((t, i) => (!offline || playsWithoutServer(t, kept)) && (i === 0 || !muted.has(t.id)));
    if (!rest.length) return 0;
    // Another song of the same list: the branch starts there instead.
    const same = get().branches.find((b) => b.name === name);
    if (same) set(withoutBranch(same));
    const { queue, index, remote, shuffle } = get();
    if (!queue[index]) {
      if (remote) sendSongs(remote.id, rest, { action: "branchOff", name });
      else get().playTracks(rest, 0, name, false);
      return rest.length;
    }
    // Shuffled, the branch as well, behind the song it was chosen by (the user, 2026-12-25).
    const its = new Set(rest);
    const sent = asSent?.filter((t) => its.has(t));
    const given = sent?.length === rest.length && sent[0] === rest[0] ? sent.slice(1) : null;
    const mix: rules.Mix<Track> | undefined = shuffle ? (given ? () => given : mixed) : undefined;
    // Behind everything asked for by hand, and part of it; from the very song playing, its list plays on behind it (lib/queueCore.ts).
    const { undo, startsHere, coming, state } = rules.branchOff(get(), rest, name, undefined, at, mix);
    // While a device is followed it goes there, as it's to come, and shows here at once.
    if (remote) {
      const songs = startsHere ? [rest[0], ...coming] : coming;
      const places = new Map(rest.map((t, i) => [t, i]));
      const order = mix && songs.length <= LONGEST_LIST ? { order: songs.map((t) => places.get(t) ?? 0) } : {};
      sendSongs(remote.id, songs, { action: "branchOff", name, ...order, ...named(remote.id, songs) });
    }
    branchUndo.set(name, undo);
    set({ ...state, ...namesNow(state.branches, get()) });
    if (!remote) {
      const now = get();
      void output.replaceUpcoming(now.queue.slice(now.index + 1).map(toItem));
      queueChanged();
      save(true);
    }
    return rest.length;
  },

  mixBranch(name, on) {
    const state = rules.mixBranch(get(), name, on ? mixed : null);
    if (!state) return;
    const { remote } = get();
    if (remote) {
      // Followed: that device mixes it, and its order comes with its next word; back in its own order it's the same
      // there and here. An older app gets the songs as they stand.
      if (remoteCan(remote.id, "branches")) {
        void deviceLink?.send(remote.id, { action: "mixBranch", name, on });
        set(on ? { branches: state.branches } : state);
        sentIds = book.ids();
        return;
      }
      set(state);
      sendUpcoming();
      return;
    }
    set(state);
    void output.replaceUpcoming(state.queue.slice(get().index + 1).map(toItem));
    queueChanged();
    save(true);
  },

  branchFrom(trackId, name) {
    return get().branches.find((b) => b.trackId === trackId && b.name === name);
  },

  cancelBranch(name) {
    const { branches, remote } = get();
    const branch = name === undefined ? branches[branches.length - 1] : branches.find((b) => b.name === name);
    if (!branch) return;
    if (remote) void deviceLink?.send(remote.id, { action: "cancelBranch", name: branch.name });
    set(withoutBranch(branch));
    if (remote) return;
    const { queue, index } = get();
    void output.replaceUpcoming(queue.slice(index + 1).map(toItem));
    queueChanged();
    save(true);
  },

  clearLine() {
    const before = get();
    const undos = new Map(branchUndo);
    const { remote } = before;
    for (const b of rules.branchesInLine(before)) set(withoutBranch(b));
    // What was asked for by hand goes from the list's own order too: shuffle going off doesn't bring it back.
    set(rules.clearHandMade(get()));
    if (remote) {
      sendUpcoming("line");
      return removalUndo(before, undos);
    }
    const { queue, index } = get();
    void output.replaceUpcoming(queue.slice(index + 1).map(toItem));
    queueChanged();
    save(true);
    return removalUndo(before, undos);
  },

  removeAt(index) {
    const before = get();
    const { queue, index: current, remote } = before;
    if (index === current || !queue[index]) return () => {};
    // It stays out, also when shuffle goes off or a branch is taken back. The entry ids follow it exactly.
    book.foresee({ remove: index });
    set(rules.removeEntry(get(), index));
    const undo = removalUndo(before, new Map(branchUndo));
    if (remote) {
      sendUpcoming();
      return undo;
    }
    void output.removeItem(index);
    queueChanged();
    save(true);
    return undo;
  },

  moveItem(from, to) {
    const { queue, index: current, remote } = get();
    if (from === to || from === current || from < 0 || from >= queue.length || to < 0 || to >= queue.length) return;
    // Moved out of the line or into it, the line grows or shrinks with it. The entry ids follow it exactly.
    book.foresee({ move: [from, to] });
    set(rules.moveEntry(get(), from, to));
    if (remote) {
      sendUpcoming();
      return;
    }
    void output.moveItem(from, to);
    queueChanged();
    save(true);
  },

  clearUpcoming() {
    const before = get();
    const undos = new Map(branchUndo);
    const { remote } = before;
    branchUndo.clear();
    // Out of the list's own order too: shuffle going off doesn't bring any of it back. What comes by itself
    // after it isn't asked for, so it stays.
    set({ ...rules.clearComing(get(), drawnFrom(get(), get().drawn)), ...namesNow([], get()) });
    if (remote) {
      sendUpcoming("all");
      return removalUndo(before, undos);
    }
    const now = get();
    void output.replaceUpcoming(now.queue.slice(now.index + 1).map(toItem));
    queueChanged();
    save(true);
    return removalUndo(before, undos);
  },

  setSleep(minutes) {
    const ms = minutes === null ? 0 : sleepMinutes(minutes) * 60_000;
    const sleepAt = ms ? Date.now() + ms : null;
    set({ sleepAt });
    // The phone's own player holds it too, whoever plays now: the music may come back to it.
    void Player.sleepIn(ms);
    return sleepAt;
  },

  setRemoteVolume(level) {
    const { remote } = get();
    if (!remote) return;
    volumeHeldUntil = Date.now() + VOLUME_HELD_MS;
    set({ remoteVolume: level });
    volumeWanted = { to: remote.id, level };
    if (volumeTimer) return;
    const send = (): void => {
      const wanted = volumeWanted;
      volumeWanted = null;
      if (wanted && usePlayer.getState().remote?.id === wanted.to) void deviceLink?.send(wanted.to, { action: "volume", level: wanted.level });
    };
    send();
    volumeTimer = setTimeout(() => {
      volumeTimer = null;
      send();
    }, VOLUME_EVERY_MS);
  },

  async restore() {
    const savedQuality = await readJson<{ mode?: QualityMode; keep24Bit?: boolean; leveling?: Leveling }>(QUALITY_FILE);
    if (savedQuality?.mode) set({ quality: savedQuality.mode });
    if (savedQuality?.leveling) set({ leveling: savedQuality.leveling });
    if (savedQuality?.keep24Bit) {
      set({ keep24Bit: true });
      await Player.setKeep24Bit(true, false);
    }
    const saved = await readJson<Saved>(FILE);
    // The queue from its own file; an app from before it kept the queue with where it stood.
    const kept = (await readJson<SavedQueue>(QUEUE_FILE)) ?? (Array.isArray(saved?.ids) ? (saved as SavedQueue) : null);
    activityAt = saved?.at ?? 0;
    queueId = saved?.queueId ?? kept?.queueId ?? "";
    const byId = useLibrary.getState().byId;
    const ids = Array.isArray(kept?.ids) ? kept.ids : [];
    const queue = ids.map((id) => byId.get(id)).filter((t): t is Track => !!t);
    // Its entries as they were: the devices following it go on knowing them.
    const known = kept?.entries?.length === ids.length ? ids.flatMap((id, i) => (byId.get(id) ? [kept.entries?.[i]] : [])) : null;
    const entriesBack = (): void => {
      if (!known || !kept?.session) return;
      const { queue: now, index: at } = get();
      book.seed(now.map((t) => t.id), at, known, kept.session);
      idSession = book.session();
    };
    const byItself = {
      drawn: Array.isArray(kept?.drawn) ? kept.drawn : [],
      run: readRun(kept?.run),
      // Shuffled it stays, and the list's own order comes back when that goes off: Android ends the app often.
      shuffle: kept?.shuffle === true,
      unshuffled: kept?.shuffle === true && Array.isArray(kept.own) ? kept.own.map((id) => byId.get(id)).filter((t): t is Track => !!t) : null,
    };
    const state = await Player.getState().catch(() => null);
    if (state && state.count > 0) {
      // The service played on while the app was away: the list is the saved one.
      if (queue.length === state.count) {
        set({ queue, index: state.index, context: kept?.context ?? "", lineEnd: kept?.line ?? 0, branches: kept?.branches ?? [], homeContext: kept?.home ?? null, ...byItself });
        entriesBack();
      }
      // Its sleep timer runs on in the player.
      if (state.sleepMs) set({ sleepAt: Date.now() + state.sleepMs });
      onState(state);
      return;
    }
    if (!kept || !queue.length) return;
    // Where it stood belongs to this queue, unless the app stopped between writing the two.
    const same = !saved?.queueId || !kept.queueId || saved.queueId === kept.queueId;
    // Songs gone from the library meanwhile: what stood behind them moved up.
    const placeNow = (at: number): number => ids.slice(0, at).filter((id) => byId.has(id)).length;
    const stood = saved?.index ?? 0;
    const index = same ? Math.min(placeNow(stood), queue.length - 1) : 0;
    const positionMs = same && byId.has(ids[stood]) ? saved?.positionMs ?? 0 : 0;
    const repeat = saved?.repeat ?? "off";
    lastIndex = index;
    set({ queue, index, context: kept.context ?? "", positionMs, repeat, lineEnd: placeNow(kept.line ?? 0), branches: kept.branches ?? [], homeContext: kept.home ?? null, ...byItself });
    entriesBack();
    await output.setQueue(queue.map(toItem), index, positionMs, false);
    showStream();
    await output.setRepeat(repeat);
  },

  stop() {
    followNext = null;
    void output.pause();
    void output.setQueue([], 0, 0, false);
    branchUndo.clear();
    if (get().sleepAt) get().setSleep(null);
    set({ queue: [], index: 0, context: "", source: null, homeContext: null, positionMs: 0, durationMs: 0, unshuffled: null, lineEnd: 0, branches: [], drawn: [], run: null });
    activityAt = 0;
    queueId = "";
    queueWritten = null;
    writeJson(FILE, null);
    writeJson(QUEUE_FILE, null);
  },

  clearError: () => set({ error: null }),
}));

/** Repeat-one is about the song it was turned on for: go to another one, and the whole list repeats from there (Settings). */
function leaveRepeatOne(): boolean {
  if (!useSettings.getState().skipEndsRepeatOne) return false;
  usePlayer.setState({ repeat: "all" });
  void output.setRepeat("all");
  deviceLink?.presence();
  return true;
}

/** A list from the top, whatever came before it. `run`: it's the start of a run through the whole library. */
function load(queue: Track[], index: number, context: string, order: { shuffle: boolean; unshuffled: Track[] | null }, source: string | null = null, run: LibraryRun | null = null): void {
  const before = usePlayer.getState();
  if (run && before.repeat === "one") {
    // It goes on and on: one song over and over isn't that.
    usePlayer.setState({ repeat: "off" });
    void output.setRepeat("off");
  }
  // Listening to another song. With nothing on, repeat-one may well be meant for this one.
  else if (before.repeat === "one" && before.playWhenReady && before.queue[before.index] && before.queue[before.index].id !== queue[index]?.id) leaveRepeatOne();
  branchUndo.clear();
  keptGoingAt = 0;
  usePlayer.setState({ queue, index, context, source, homeContext: null, ...order, lineEnd: 0, branches: [], drawn: run ? queue.map((t) => t.id) : [], run, positionMs: 0, error: null });
  void output.setQueue(queue.map(toItem), index, 0, true);
  showStream();
  queueChanged();
  save(true);
}

/**
 * The entries of the queue in the player here, by id (lib/queueEntries.ts): this phone's own queue, or its
 * copy of the one it follows. Edits from elsewhere name them, and so do edits made here.
 */
const book = createEntryBook();
book.follow([], 0);
usePlayer.subscribe((s, prev) => {
  if (s.queue !== prev.queue || s.index !== prev.index) book.follow(s.queue.map((t) => t.id), s.index);
});
/** the list (session) queueId was named in: another one (the app started afresh) gets another name, so the devices following look again */
let idSession = "";
/** the list the followed device's queue is, as it said it; null when it says none (an older app): edits go the old way */
let remoteSession: string | null = null;
/** the entries of the followed queue as last said to it: an edit made here goes out as what changed since */
let sentIds: readonly string[] = [];

/** A branch's first song came on: nothing is chosen any more, and "Playing from" says its list until its songs are through. */
usePlayer.subscribe((s, prev) => {
  if (!s.branches.length || (s.index === prev.index && s.queue === prev.queue)) return;
  const next = rules.tended(s);
  if (!next) return;
  for (const b of s.branches) if (!next.branches.some((kept) => kept.name === b.name)) branchUndo.delete(b.name);
  // Followed, the device playing says what it plays from.
  usePlayer.setState(s.remote ? next : { ...next, ...namesNow(next.branches, s) });
});

/* ------------------------------------------------------------- the native player's news */

let lastSave = 0;
/** The queue as last written: it goes out again only when it changed. */
let queueWritten: { queue: Track[]; unshuffled: Track[] | null; shuffle: boolean; lineEnd: number; branches: QueueBranch[]; context: string; home: string | null; queueId: string; session: string } | null = null;

function save(now = false): void {
  if (!now && Date.now() - lastSave < SAVE_EVERY_MS) return;
  lastSave = Date.now();
  const { queue, index, context, positionMs, repeat, shuffle, unshuffled, lineEnd, branches, homeContext, drawn, run } = usePlayer.getState();
  // The queue only when it changed: while a song plays it's where it stands that changes, and the whole
  // queue, its entries too, went out with it every few seconds (2026-11-21).
  const was = queueWritten;
  if (!was || was.queue !== queue || was.shuffle !== shuffle || was.unshuffled !== unshuffled || was.lineEnd !== lineEnd || was.branches !== branches || was.context !== context || was.home !== homeContext || was.queueId !== queueId || was.session !== book.session()) {
    const entries = book.ids();
    const kept: SavedQueue = { queueId, context, ids: queue.map((t) => t.id), line: lineEnd, branches, home: homeContext, ...(drawn.length ? { drawn } : {}), ...(run ? { run } : {}), ...(shuffle ? { shuffle, ...(unshuffled ? { own: unshuffled.map((t) => t.id) } : {}) } : {}), ...(entries.length === queue.length ? { entries: [...entries], session: book.session() } : {}) };
    writeJson(QUEUE_FILE, kept);
    queueWritten = { queue, unshuffled, shuffle, lineEnd, branches, context, home: homeContext, queueId, session: book.session() };
  }
  const saved: Saved = { index, positionMs, repeat, at: activityAt, queueId };
  writeJson(FILE, saved);
}

/** One play per listen, by the rule the desktop's statistics use: time heard, not where the scrubber went. */
let counted = false;
let heardMs = 0;
let keptCounted = false;
let keptHeardMs = 0;
let lastIndex = -1;
let lastTrackId: string | undefined;
let lastPosition = 0;
const LONGEST_TICK_MS = 2000;

/** A swipe moves the page at once: what the player said before it heard of the swipe must not move it back. */
let skipTarget: number | null = null;
let skipUntil = 0;
const SKIP_PATIENCE_MS = 1500;

/** Songs heard long ago just left the queue's front: what the player said before it heard of that names places the queue doesn't have any more. */
let cutAt = 0;
const CUT_PATIENCE_MS = 5000;

/** The sleep timer's moment. The phone's own player goes quiet and pauses by itself (PlaybackService.kt); any other is told. */
function noteSleep(wasPlaying: boolean): void {
  const { sleepAt, remote } = usePlayer.getState();
  const due = sleepDue({ sleepAt, now: Date.now(), wasPlaying, steering: !!remote });
  if (due === "wait") return;
  usePlayer.setState({ sleepAt: null });
  if (due !== "stop") return;
  if (remote) {
    void deviceLink?.send(remote.id, { action: "pause" });
    hold(remote.positionMs + (remote.playing ? Date.now() - remote.heardAt : 0), false);
  } else if (output !== Player) void output.pause();
}

/** Round again with repeat: what was asked for by hand is part of the list by now (src/lib/queueCore.ts). */
function startRound(): void {
  const again = rules.roundAgain(usePlayer.getState());
  if (!again) return;
  branchUndo.clear();
  usePlayer.setState({ ...again, ...namesNow([], usePlayer.getState()) });
  queueChanged();
}

function onState(s: PlaybackState): void {
  // While another device is followed this one has nothing to say, unless somebody starts it here all the same.
  if (usePlayer.getState().remote) {
    if (!s.isPlaying) return;
    stopFollowing(false, false);
  }
  if (s.index >= usePlayer.getState().queue.length && Date.now() - cutAt < CUT_PATIENCE_MS) return;
  if (skipTarget !== null) {
    if (s.index !== skipTarget && Date.now() < skipUntil) return;
    skipTarget = null;
  }
  const prev = usePlayer.getState();
  // On repeat-one the player stays on its song by itself: another song means somebody skipped, here, on the lock screen or on headphones.
  if (s.repeat === "one" && s.index !== prev.index && prev.queue[s.index]?.id !== prev.queue[prev.index]?.id && leaveRepeatOne()) s = { ...s, repeat: "all" };
  if (output === Player) {
    bandwidthBps = s.bandwidthBps ?? 0;
    watchStalls(s);
    watchRate(s);
  }
  if (prev.isPlaying !== s.isPlaying || (s.isPlaying && prev.index !== s.index)) activity();
  else if (s.isPlaying) routineActivity();
  if (s.isPlaying && !prev.isPlaying) claimStream();
  if (s.isPlaying) lookAtVolume();
  usePlayer.setState({
    index: s.index,
    isPlaying: s.isPlaying,
    // At the queue's end nothing plays on, whatever was asked for.
    playWhenReady: s.playWhenReady && !s.isEnded,
    isBuffering: s.isBuffering,
    positionMs: s.positionMs,
    durationMs: s.durationMs,
    repeat: s.repeat,
    audio: s.audio,
    ...(s.isPlaying ? { error: null } : {}),
  });
  if (s.isPlaying) failedInARow = 0;
  // From the last song to the first: round again. (Of two songs, Previous goes that way as well.)
  if (s.index === 0 && prev.queue.length > 2 && prev.index === prev.queue.length - 1) startRound();
  const step = s.positionMs - lastPosition;
  const track = prev.queue[s.index];
  const keeping = useSettings.getState().recordListening;
  // A new song, or this one over from its start (repeat, or scrubbed back there): a new listen.
  if (s.index !== lastIndex || track?.id !== lastTrackId || (step < 0 && s.positionMs < LONGEST_TICK_MS)) {
    counted = false;
    heardMs = 0;
    keptCounted = false;
    keptHeardMs = 0;
  } else if (prev.isPlaying && !s.isBuffering && step > 0 && step <= LONGEST_TICK_MS * useSettings.getState().speed) {
    const elapsed = step / Math.max(0.1, useSettings.getState().speed);
    heardMs += elapsed;
    if (keeping) keptHeardMs += elapsed;
    const heard = prev.queue[s.index];
    if (heard) useReplay.getState().record(heard, elapsed, 0);
  }
  if (s.index !== lastIndex) {
    showStream();
    // Long enough ago that the connection may have recovered: the next song tries again.
    if (capKbps !== null && Date.now() - capSetAt > CAP_LASTS_MS) capKbps = null;
    refreshStreams(false);
  }
  lastIndex = s.index;
  lastTrackId = track?.id;
  lastPosition = s.positionMs;
  if (track) {
    const threshold = playCreditSeconds(track.duration) * 1000;
    const serverCredit = !counted && heardMs >= threshold;
    const localCredit = keeping && !keptCounted && keptHeardMs >= threshold;
    if (serverCredit || localCredit) {
      if (serverCredit) counted = true;
      if (localCredit) { keptCounted = true; useReplay.getState().record(track, 0, 1); }
      useLibrary.getState().notePlayed(track, serverCredit && localCredit ? "all" : serverCredit ? "server" : "local");
    }
  }
  // With few songs left ahead more are drawn here: the player's news arrive with the screen off too, where timers
  // stand still. While a song still loads as well: skipped faster than that, the queue would be at its end.
  if (s.isEnded) keepGoing();
  else if (s.isPlaying || s.playWhenReady) tendAhead();
  if (!s.isPlaying || prev.index !== s.index) flushReplay(true);
  noteSleep(prev.playWhenReady);
  save(prev.isPlaying !== s.isPlaying || prev.index !== s.index);
}

/* ------------------------------------------------------------- when the queue runs out */

/** How long a song counts as just heard, for "don't repeat". */
const HEARD_LATELY_MS = 7 * 24 * 60 * 60_000;
let keptGoingAt = 0;

/** What may play by itself: nothing muted, and without a way to the server only what's on the phone. */
function playsByItself(): Track[] {
  const { tracks, muted } = useLibrary.getState();
  const { kept } = useDownloads.getState();
  const offline = useConnection.getState().reach === "offline";
  return tracks.filter((t) => !muted.has(t.id) && (!offline || playsWithoutServer(t, kept)));
}

/** Whether the music goes on by itself when the queue is through: Autoplay, or a run through the library (src/lib/queueAhead.ts). */
function goesOnNow(): boolean {
  const { run, repeat } = usePlayer.getState();
  const { autoplay, skipEndsRepeatOne } = useSettings.getState();
  return goesOn({ run, autoplay, repeat, skipEndsRepeatOne });
}

/** The next songs behind the queue as it stands, here and in the player; answers whether there were any. */
function drawAhead(): boolean {
  const s = usePlayer.getState();
  const pool = playsByItself();
  const count = Math.max(1, AHEAD - (s.queue.length - s.index - 1));
  const { dontRepeat } = useSettings.getState();
  const { counts } = useLibrary.getState().data;
  const now = Date.now();
  const drew = s.run ? drawFromRun(pool, s.run, s, count) : { songs: drawAtRandom(pool, s, count, (t) => dontRepeat && now - (counts[t.id]?.lastAt ?? 0) < HEARD_LATELY_MS), run: null };
  if (!drew.songs.length) return false;
  const { gone, state } = putAhead(s, drew.songs, s.drawn);
  // Songs heard long ago leave the front: it's the same song, further up, and no new listen.
  if (gone) {
    cutAt = now;
    lastIndex = state.index;
  }
  usePlayer.setState({ ...state, run: drew.run });
  if (gone) void output.removeFront(gone);
  void output.addItems(drew.songs.map(toItem));
  queueChanged();
  save(true);
  return true;
}

/**
 * Once the list is through, songs stand behind it before it ends, so there's always something to see in
 * the queue and something to put a song before (the user, 2026-12-11: after an album there was no queue).
 * Only while this phone plays: paused, a changed queue would tell the others that the music was here last.
 */
function tendAhead(): void {
  const s = usePlayer.getState();
  if (s.remote || !s.queue[s.index]) return;
  if (!goesOnNow()) {
    const left = takeAhead(s, s.drawn);
    if (!left) return;
    usePlayer.setState(left);
    void output.replaceUpcoming(left.queue.slice(s.index + 1).map(toItem));
    queueChanged();
    save(true);
    return;
  }
  if (s.playWhenReady && runsLow(s, s.drawn)) drawAhead();
}

/** The queue ended before anything was put behind it (the library had only just loaded): drawn now, and on to the first of them. */
function keepGoing(): void {
  // One end, one song: the player says it's at the end more than once.
  if (!goesOnNow() || usePlayer.getState().remote || Date.now() - keptGoingAt < 2000) return;
  if (!drawAhead()) return;
  keptGoingAt = Date.now();
  void output.skipTo(usePlayer.getState().index + 1, true);
}

/* ------------------------------------------------------------- which copy of a song plays */

/** Buffering this long with somebody waiting, or running dry again this soon: the connection doesn't carry what's playing. */
const STALL_MS = 6000;
const STALLS_AGAIN_WITHIN_MS = 45_000;
/** A jump to another place loads for a moment; that says nothing about the connection. */
const LOADING_AFTER_JUMP_MS = 3000;
const CAP_LASTS_MS = 5 * 60_000;

let bandwidthBps = 0;
/** what the connection recently failed to carry */
let capKbps: number | null = null;
let capSetAt = 0;
let transcodesWork = true;
/** the copy asked for, by song */
const chosen = new Map<string, StreamChoice>();
/** calls the look at a long wait off */
let stallTimer: (() => void) | null = null;
let waitingNow = false;
/** the music stands because the server can't be reached, and that has been said */
let saidAway = false;
let lastStallAt = 0;
let jumpedAt = 0;

function choiceFor(t: Track): StreamChoice {
  // A device fetches the file itself, whatever this phone's connection or downloads are like.
  if (output !== Player) return ORIGINAL;
  if (fileOfSong(t)) return { kind: "download", compact: false };
  const kept = useDownloads.getState().kept[t.id];
  if (kept) return { kind: "download", compact: kept.compact };
  const { metered, reach } = useConnection.getState();
  const { quality } = usePlayer.getState();
  const wanted = transcodesWork ? chooseStream(t, quality, bandwidthBps, capKbps, metered) : ORIGINAL;
  return withHeard(wanted, heardCopy(t), reach === "offline" || (metered && quality !== "original"));
}

function showStream(): void {
  const { queue, index } = usePlayer.getState();
  const current = queue[index];
  usePlayer.setState({ stream: (current && chosen.get(current.id)) || ORIGINAL });
}

/** Brings what's asked of the server in line with the mode and the connection. The playing song only when told. */
function refreshStreams(currentToo: boolean): void {
  const { queue, index, positionMs } = usePlayer.getState();
  const current = queue[index];
  if (!current) return;
  if (currentToo && !sameChoice(chosen.get(current.id), choiceFor(current))) {
    void output.replaceCurrent(toItem(current), positionMs);
    showStream();
  }
  const upcoming = queue.slice(index + 1);
  if (upcoming.some((t) => !sameChoice(chosen.get(t.id), choiceFor(t)))) void output.replaceUpcoming(upcoming.map(toItem));
}

function smallerCopy(): void {
  const { quality, queue, index } = usePlayer.getState();
  const current = queue[index];
  if (quality !== "auto" || !current || chosen.get(current.id)?.kind === "download") return;
  const cap = stepDown(current, chosen.get(current.id) ?? ORIGINAL);
  if (cap === null) return;
  capKbps = cap;
  capSetAt = Date.now();
  jumpedAt = capSetAt;
  lastStallAt = 0;
  refreshStreams(true);
}

/** Only when the server still answers where it did: moved or gone says nothing about how much the connection carries. */
function smallerCopyIfStillThere(): void {
  const before = useSession.getState().session?.server;
  void useConnection.getState().check().then((reach) => {
    if (reach === "offline") goOnHere();
    else if (useSession.getState().session?.server === before) smallerCopy();
  });
}

/**
 * The song ran dry and the server can't be reached: on with what's on the phone, this song from another copy or the
 * next one that's here. With nothing of that the player itself waits for the server (Patience in PlaybackService.kt).
 */
function goOnHere(): void {
  const { queue, index, repeat, remote } = usePlayer.getState();
  const song = queue[index];
  if (!waitingNow || !song || remote || output !== Player) return;
  refreshStreams(true);
  const { kept } = useDownloads.getState();
  if (playsWithoutServer(song, kept)) return;
  const here = (from: number, to: number): number => queue.findIndex((t, i) => i >= from && i < to && playsWithoutServer(t, kept));
  let next = repeat === "one" ? -1 : here(index + 1, queue.length);
  if (next < 0 && repeat === "all") next = here(0, index);
  const text = next < 0 ? T("Your server is out of reach. The music goes on when it's back.") : T("Your server is out of reach: on with what's on this phone.");
  if (!saidAway) toast(text);
  saidAway = true;
  if (next < 0) usePlayer.setState({ error: text });
  else usePlayer.getState().skipTo(next);
}

function watchStalls(s: PlaybackState): void {
  const waiting = s.isBuffering && s.playWhenReady;
  if (!waiting) {
    stallTimer?.();
    stallTimer = null;
    waitingNow = false;
    if (s.isPlaying && saidAway) {
      saidAway = false;
      // The server is back where it was: nothing else says so with the screen off.
      void useConnection.getState().check();
    }
    return;
  }
  if (!waitingNow) {
    waitingNow = true;
    const now = Date.now();
    // A song under way that ran dry. The first time can be a bump in the road; soon again it isn't.
    if (s.positionMs > 0 && now - jumpedAt > LOADING_AFTER_JUMP_MS) {
      if (now - lastStallAt < STALLS_AGAIN_WITHIN_MS) smallerCopyIfStillThere();
      else lastStallAt = now;
    }
  }
  // (Known to be away already, it isn't waited for that long.)
  stallTimer ??= after(useConnection.getState().reach === "offline" ? 0 : STALL_MS, () => {
    stallTimer = null;
    smallerCopyIfStillThere();
  });
}

/* ------------------------------------------------------------- how fast it really runs */

/** A stretch of plain playing against the clock: 1 is right. Goes out with the note, for when something sounds off. */
const RATE_STRETCH_MS = 10_000;
let rateFrom: { at: number; position: number; index: number } | null = null;
let rateOff = "";

function watchRate(s: PlaybackState): void {
  const now = Date.now();
  if (!s.isPlaying || s.isBuffering || now - jumpedAt < RATE_STRETCH_MS) {
    rateFrom = null;
    return;
  }
  if (!rateFrom || rateFrom.index !== s.index) {
    rateFrom = { at: now, position: s.positionMs, index: s.index };
    return;
  }
  if (now - rateFrom.at < RATE_STRETCH_MS) return;
  const rate = (s.positionMs - rateFrom.position) / (now - rateFrom.at) / useSettings.getState().speed;
  rateFrom = { at: now, position: s.positionMs, index: s.index };
  if (rate > 1.15 || rate < 0.85) rateOff = `ran at ${rate.toFixed(2)}x, ${new Date(now).toISOString()}`;
}

/* ------------------------------------------------------------- where it plays */

/** A zone's news, in the player's own words. */
export function zoneReport(s: PlaybackState): void {
  if (output !== Player) onState(s);
}

export function outputChanged(device: OutputDevice): void {
  const now = usePlayer.getState().device;
  if (now?.id !== device.id || now.name !== device.name || now.tv !== device.tv) usePlayer.setState({ device });
}

/**
 * The queue plays somewhere else from here on: a device on the network, or this
 * phone with null. It goes on from the place it had reached, playing if it was
 * unless told otherwise. What's followed is left behind, paused.
 */
export function switchOutput(next: { output: PlayerOutput; device: OutputDevice } | null, play?: boolean): void {
  const { queue, index, positionMs, playWhenReady, remote, repeat } = usePlayer.getState();
  const wanted = play ?? (remote ? remote.playing : playWhenReady);
  if (remote) {
    void deviceLink?.send(remote.id, { action: "pause" });
    stopFollowing(false, false);
  }
  const before = output;
  output = next?.output ?? Player;
  usePlayer.setState({ device: next?.device ?? null, error: null, stream: ORIGINAL });
  jumpedAt = Date.now();
  skipTarget = null;
  // Nothing may be left here that starts by itself, or shows in the notification.
  if (before === Player && output !== Player) void Player.setQueue([], 0, 0, false);
  if (!queue.length) {
    usePlayer.setState({ isPlaying: false, playWhenReady: false, isBuffering: false });
    return;
  }
  void output.setQueue(queue.map(toItem), index, positionMs, wanted);
  // Whatever plays it goes round the same way.
  void output.setRepeat(repeat);
  showStream();
  activity();
}

/* ------------------------------------------------------------- following another device */

/** A device that was only paused stays on screen for this long; then this phone is by itself again. */
const FOLLOW_PAUSED_MS = 5 * 60_000;
const FOLLOW_TICK_MS = 500;
/** Reports arrive when they arrive: less than this from the clock running here is no move, and the words on screen stay put. */
const FOLLOW_DRIFT_MS = 1500;

interface DeviceLink {
  /** this phone's id among the devices */
  self: string;
  send(deviceId: string, command: DeviceCommand): Promise<boolean>;
  /** A command with a list of songs of any length: they go ahead as the queue document. */
  sendList(deviceId: string, tracks: WireTrack[], context: string | undefined, command: DeviceCommand): Promise<boolean>;
  /** An edit of another device's queue, and what came of it there ("done", "partial", "stale"), when that can be told. */
  sendEdit?(deviceId: string, command: DeviceCommand): Promise<string | null>;
  handOver(deviceId: string): Promise<boolean>;
  /** Look at the position and queue documents again. */
  look(): void;
  /** Ask again who's around and what plays there. */
  lookAround?(): void;
  /** What this phone says about itself changed. */
  presence(): void;
  /** The same, said at once. */
  presenceNow?(): Promise<void>;
  /** Whether the service answers: without it the others hear nothing. */
  connected?(): boolean;
}

/** A list this long goes by the queue document rather than in a command. */
const SONGS_IN_A_COMMAND = 100;
const LONGEST_LIST = 5000;
const LIST_BEHIND = 200;
/** A volume dragged here: what the other device says for a moment is older than that. */
const VOLUME_HELD_MS = 1500;
const VOLUME_EVERY_MS = 150;
/** A song asked of the device being followed: what it says for this long may be from before it got there. */
const STEER_PATIENCE_MS = 5000;
/** A pause or a seek there: the same, for a moment. */
const STEER_HOLD_MS = 2000;
/** Well into a song Previous starts it over. */
const RESTART_AFTER_MS = 3000;
let steeringTo: { id: string; until: number } | null = null;
let steerHoldUntil = 0;
let volumeHeldUntil = 0;
/** a volume dragged here and not sent yet, and the device it's for */
let volumeWanted: { to: string; level: number } | null = null;
let volumeTimer: ReturnType<typeof setTimeout> | null = null;

/** A volume dragged for one device goes nowhere else: another device keeps its own until it's moved for that one. */
function dropVolume(): void {
  if (volumeTimer) clearTimeout(volumeTimer);
  volumeTimer = null;
  volumeWanted = null;
  volumeHeldUntil = 0;
}

/** Songs for another device: right in the command if they fit. */
function sendSongs(deviceId: string, tracks: Track[], command: DeviceCommand): void {
  const list = tracks.slice(0, LONGEST_LIST);
  afterHandingOut(list.slice(0, HAND_OUT_AHEAD), (link) => {
    const wire = list.map(wireOf);
    return wire.length <= SONGS_IN_A_COMMAND ? link.send(deviceId, { ...command, tracks: wire } as DeviceCommand) : link.sendList(deviceId, wire, undefined, command);
  });
}

/**
 * The last song of the followed device's queue known here, when it showed only a stretch of it
 * (QueueDoc.total): an edit made here keeps what comes after that song there.
 */
let remoteTail: KeepAfter | null = null;

/** Whether that device's app can take that (src/lib/syncEngine.ts DEVICE_ABILITIES). */
const remoteCan = (deviceId: string, ability: string): boolean => !!useDevices.getState().others.find((d) => d.id === deviceId)?.presence.abilities?.includes(ability);

/** Whether that device takes edits by entry, and its queue's entries are known here. */
const editable = (deviceId: string): boolean => !!remoteSession && remoteCan(deviceId, "edits");

/**
 * Songs for the followed queue, with the ids they're to have there and here alike: the copy here and the
 * queue there know them by the same ids, so an edit made right after finds them there.
 */
function named(deviceId: string, tracks: Track[]): { entries?: string[] } {
  if (!editable(deviceId) || !tracks.length || tracks.length > NAMED_UP_TO) return {};
  const entries = tracks.map(() => randomId());
  book.expect(tracks.map((t, i) => ({ key: t.id, id: entries[i] })));
  // The store puts them in here right after: that copy is what the device followed knows then.
  queueMicrotask(() => (sentIds = book.ids()));
  return { entries };
}

/** An edit for the followed device, by entry. Some of it found nothing to apply to there, or that list is gone: its queue again. */
function sendEdit(deviceId: string, ops: QueueOp[]): void {
  const session = remoteSession;
  if (!session || !deviceLink?.sendEdit) return;
  const { index } = usePlayer.getState();
  void deviceLink.sendEdit(deviceId, { action: "editQueue", session, ops, playing: book.ids()[index] }).then((result) => {
    if ((result === "partial" || result === "stale" || result === "unknown") && usePlayer.getState().remote?.id === deviceId) {
      queueId = "";
      deviceLink?.look();
    }
  });
}

/** Songs for another device go with the ids they're to have there, up to this many at once. */
const NAMED_UP_TO = 500;

/**
 * The queue was edited here while another device plays it. `how`: "all" when nothing comes after the
 * song playing any more, "line" when it was what was asked for by hand that went.
 */
function sendUpcoming(how?: "all" | "line"): void {
  const { remote, queue, index, lineEnd } = usePlayer.getState();
  if (!remote) return;
  // That device takes edits by entry: what changed here, applied where those entries stand there.
  if (editable(remote.id)) {
    const ops: QueueOp[] = how === "all" ? [{ op: "clear" }] : how === "line" ? [{ op: "clearLine" }] : editsBetween(sentIds, book.ids(), (j) => (queue[j] ? wireOf(queue[j]) : undefined));
    sentIds = book.ids();
    if (!ops.length) return;
    const songs = ops.reduce((n, op) => n + (op.op === "insert" ? op.tracks.length : 0), 0);
    if (songs <= SONGS_IN_A_COMMAND) {
      sendEdit(remote.id, ops);
      return;
    }
  }
  // An older app there, or more songs than a word holds: what comes after the playing song, as a whole.
  const all = how === "all";
  // Cleared: nothing comes after these there either, also what this phone never saw.
  if (all) remoteTail = null;
  const upcoming = queue.slice(index + 1);
  sendSongs(remote.id, upcoming, { action: "setUpcoming", line: Math.max(0, lineEnd - index - 1), ...(remoteTail ? { keepAfter: remoteTail } : {}) });
  // That queue runs on now: the song playing, these, then what came after the last song known here.
  if (remoteTail) {
    const last = upcoming[upcoming.length - 1] ?? queue[index];
    remoteTail = last ? { track: toWireTrack(last), ahead: upcoming.length } : null;
  }
}

/** Started here, not following anybody: there's one stream, and it's here now. */
/** started while the service was away: the others hear of it when it's back */
let claimWhenBack = false;
const playingHereNow = (): boolean => {
  const { isPlaying, playWhenReady, remote } = usePlayer.getState();
  return (isPlaying || playWhenReady) && !remote;
};

function claimStream(): void {
  followNext = null;
  if (usePlayer.getState().secondStream || !deviceLink) return;
  // With the service away nobody hears of it: it's said when it's back.
  claimWhenBack = deviceLink.connected?.() === false;
  for (const d of useDevices.getState().others.filter(isAround)) {
    if (d.presence.playing && !d.presence.separate) void deviceLink.send(d.id, { action: "yield", to: deviceLink.self });
  }
}

/** This phone's volume, for those who steer it. Android tells nobody when the keys change it. */
let phoneVolume: number | null = null;
let volumeAskedAt = 0;
const VOLUME_LOOK_EVERY_MS = 2000;
function lookAtVolume(): void {
  if (output !== Player || Date.now() - volumeAskedAt < VOLUME_LOOK_EVERY_MS) return;
  volumeAskedAt = Date.now();
  void Player.getMediaVolume()
    .then((level) => {
      if (level === phoneVolume) return;
      phoneVolume = level;
      deviceLink?.presence();
    })
    .catch(() => undefined);
}

/** This phone plays its own music from here on; the device being followed goes on with its own. */
export function startSecondStream(): string | null {
  const { remote } = usePlayer.getState();
  if (!remote) return null;
  usePlayer.setState({ secondStream: true });
  followNext = null;
  stopFollowing(false);
  deviceLink?.presence();
  return remote.name;
}

/** Back to one stream: the music here stops, and this phone shows what plays elsewhere. */
export function endSecondStream(): void {
  void output.pause();
  usePlayer.setState({ secondStream: false, isPlaying: false, playWhenReady: false });
  const { others } = useDevices.getState();
  followNext = others.filter(isAround).find((d) => d.presence.playing && d.presence.track)?.id ?? null;
  hearDevices(others);
  deviceLink?.presence();
}

let deviceLink: DeviceLink | null = null;
/** the device this phone just handed its music to: followed at once */
let followNext: string | null = null;
let followTick: ReturnType<typeof setInterval> | null = null;
let followPausedSince = 0;
let idleLook: ReturnType<typeof setTimeout> | null = null;

/** The link as the sync made it; inside a turn its own calls are used, so nothing waits for itself. */
let rawLink: DeviceLink | null = null;

/** A word for another device, from its own buttons on the Devices page (a room playing that this phone doesn't show). */
export function tellDevice(id: string, command: DeviceCommand): void {
  void deviceLink?.send(id, command);
}
/** The same, and what came of it there ("done", "declined"…): null when that can't be told, "unsent" when it couldn't be left. */
export const askDevice = (id: string, command: DeviceCommand): Promise<string | null> => deviceLink?.sendEdit?.(id, command) ?? Promise.resolve("unsent");
/** This phone, as the other devices and the service know it. */
export const ownDeviceId = (): string => deviceLink?.self ?? "";
export const sayWhereThisPhoneIs = (): Promise<void> => deviceLink?.presenceNow?.() ?? Promise.resolve();
/** The music shown here is about to go on at that device: shown there as soon as it does. */
export function showNext(id: string): void {
  followNext = id;
}

export function linkDevices(link: DeviceLink | null): void {
  rawLink = link;
  linkTurn += 1;
  const turn = linkTurn;
  // Every word to another device in turn, in the order it was said, and only over the link it was said on.
  deviceLink = link && {
    ...link,
    send: (id, command) => inTurn(() => onLinkOf(turn)?.send(id, command) ?? false),
    sendList: (id, tracks, context, command) => inTurn(() => onLinkOf(turn)?.sendList(id, tracks, context, command) ?? false),
    sendEdit: (id, command) =>
      inTurn(async () => {
        const now = onLinkOf(turn);
        if (!now) return null;
        if (now.sendEdit) return now.sendEdit(id, command);
        await now.send(id, command);
        return null;
      }),
    handOver: (id) => inTurn(() => onLinkOf(turn)?.handOver(id) ?? false),
  };
  if (!link) {
    dropVolume();
    // The last presence ages only while sync runs. After unlinking it must not
    // remain an available device or a frozen remote player indefinitely.
    hearDevices([]);
    followNext = null;
  }
}

/** Paused this long on the computer, it isn't waiting for this phone's songs any more. */
const SERVE_PAUSED_MS = 10 * 60_000;
let servingCheck: ReturnType<typeof setTimeout> | null = null;

/** Following the computer, with songs only this phone has from its song on: this phone stays awake for it. */
function tellServing(): void {
  if (servingCheck) clearTimeout(servingCheck);
  servingCheck = null;
  const { remote, queue, index } = usePlayer.getState();
  const ours = !!remote && queue.slice(index, index + HAND_OUT_AHEAD).some((t) => !!handedOutAddress(t.id));
  const paused = followPausedSince > 0 ? Date.now() - followPausedSince : 0;
  if (!remote || !ours || paused > SERVE_PAUSED_MS) {
    setServing(null);
    return;
  }
  setServing({ name: remote.name, title: queue[index]?.title ?? "Songsta", playing: !followPausedSince });
  if (followPausedSince) servingCheck = setTimeout(tellServing, SERVE_PAUSED_MS - paused + 1000);
}

function tickFollow(): void {
  noteSleep(!!usePlayer.getState().remote?.playing);
  const { remote } = usePlayer.getState();
  if (!remote?.playing) return;
  const running = remote.positionMs + (Date.now() - remote.heardAt);
  usePlayer.setState({ positionMs: remote.durationMs > 0 ? Math.min(remote.durationMs, running) : running });
}

/** What the screen shows right after a command, until the device's own word comes. */
function hold(positionMs: number, playing: boolean): void {
  const { remote } = usePlayer.getState();
  if (!remote) return;
  steerHoldUntil = Date.now() + STEER_HOLD_MS;
  usePlayer.setState({ remote: { ...remote, positionMs, playing, heardAt: Date.now() }, positionMs, playWhenReady: playing, isPlaying: playing });
}

/** A song asked of the device being followed: on screen at once, and what that device says before it got there doesn't move it back. */
function steerTo(target: number): void {
  const { remote, queue, index } = usePlayer.getState();
  const song = queue[target];
  if (!remote || !song) return;
  steeringTo = { id: song.id, until: Date.now() + STEER_PATIENCE_MS };
  const durationMs = song.duration * 1000;
  usePlayer.setState({ index: target, positionMs: 0, durationMs, playWhenReady: true, isPlaying: true, error: null, remote: { ...remote, playing: true, positionMs: 0, durationMs, heardAt: Date.now() } });
  void deviceLink?.send(remote.id, { action: "jump", trackId: song.id, by: target - index, track: toWireTrack(song) });
}

/** This phone is by itself again: the queue goes to its own player, from the place the other device had reached. */
function stopFollowing(play: boolean, loadHere = true): void {
  const { queue, index, positionMs, repeat } = usePlayer.getState();
  if (followTick) clearInterval(followTick);
  followTick = null;
  followNext = null;
  steeringTo = null;
  steerHoldUntil = 0;
  remoteSession = null;
  dropVolume();
  usePlayer.setState({ remote: null, playWhenReady: play, isPlaying: play, remoteVolume: null });
  tellServing();
  if (loadHere && queue.length) {
    jumpedAt = Date.now();
    void output.setQueue(queue.map(toItem), index, positionMs, play);
    // It goes on the way it did there, not the way this phone's own player was left.
    void output.setRepeat(repeat);
    showStream();
  }
  activity();
}

function follow(device: RemoteDevice): void {
  const p = device.presence;
  if (!p.track) return;
  const before = usePlayer.getState();
  if (before.remote && before.remote.id !== device.id) dropVolume();
  if (!before.remote) {
    // Nothing of its own may start under the other device's music.
    void output.setQueue([], 0, 0, false);
    followTick = setInterval(tickFollow, FOLLOW_TICK_MS);
    followPausedSince = 0;
  }
  if (p.playing) followPausedSince = 0;
  else if (!followPausedSince) followPausedSince = Date.now();
  const song = findSong(p.track) ?? ({ thumb: "", ...p.track } as Track);
  const { queue, index } = before;
  // What it says from before it got to what was asked of it doesn't move the screen back.
  const waiting = !!steeringTo && Date.now() < steeringTo.until && song.id !== steeringTo.id;
  if (!waiting) steeringTo = null;
  const held = before.remote && (waiting || Date.now() < steerHoldUntil) ? before.remote : null;
  const heardMs = p.positionMs + (p.playing ? device.ageMs : 0);
  // A song only just starting there doesn't know its length yet.
  const lengthMs = p.durationMs > 0 ? p.durationMs : song.duration * 1000;
  const runningMs = before.remote?.playing && p.playing && queue[index]?.id === song.id ? before.remote.positionMs + (Date.now() - before.remote.heardAt) : null;
  const close = before.remote && runningMs !== null && Math.abs(runningMs - heardMs) < FOLLOW_DRIFT_MS ? before.remote : null;
  const changes: Partial<PlayerState> = {
    remote: held
      ? { ...held, id: device.id, name: p.name, kind: p.kind }
      : close
        ? { ...close, id: device.id, name: p.name, kind: p.kind, durationMs: lengthMs }
        : { id: device.id, name: p.name, kind: p.kind, playing: p.playing, positionMs: heardMs, durationMs: lengthMs, heardAt: Date.now() },
    ...(held ? {} : { ...(close ? {} : { positionMs: heardMs }), durationMs: lengthMs, playWhenReady: p.playing, isPlaying: p.playing }),
    isBuffering: false,
    error: null,
    shuffle: p.shuffle ?? before.shuffle,
    repeat: p.repeat ?? before.repeat,
    context: p.context ?? before.context,
    ...(Date.now() > volumeHeldUntil ? { remoteVolume: p.volume ?? null } : {}),
  };
  if (!waiting && queue[index]?.id !== song.id) {
    const at = placeOf(queue, song.id, index);
    if (at >= 0 && p.queueId === queueId) changes.index = at;
    else {
      // The queue itself comes with the look below, its entries with it.
      remoteSession = null;
      changes.queue = [song];
      changes.index = 0;
      changes.unshuffled = null;
      changes.context = p.context ?? "";
      changes.homeContext = null;
      changes.lineEnd = 0;
      changes.branches = [];
      changes.drawn = [];
      changes.run = null;
      queueId = "";
      deviceLink?.look();
    }
  } else if (!waiting && p.queueId && p.queueId !== queueId) {
    // The same song, in a list that isn't the one here.
    deviceLink?.look();
  }
  usePlayer.setState(changes);
  // The computer on songs of this phone, or about to be: this phone stays within its reach.
  tellServing();
  // Not playing any more: the others shouldn't go by what it said before.
  if (!before.remote) deviceLink?.presence();
}

/** The other devices said something: who, if anybody, this phone shows. */
export function hearDevices(others: RemoteDevice[]): void {
  useDevices.setState({ others });
  if (claimWhenBack && others.length) {
    claimWhenBack = false;
    if (playingHereNow()) claimStream();
  }
  // Music on a device of the network is this phone's own, playing or not.
  if (output !== Player) return;
  // Its own stream, by request: whatever the others do.
  if (usePlayer.getState().secondStream) return;
  const { remote, isPlaying, playWhenReady } = usePlayer.getState();
  if (!remote && (isPlaying || playWhenReady)) return;
  const around = others.filter(isAround);
  const followed = remote ? around.find((d) => d.id === remote.id && d.presence.track) : undefined;
  const handedTo = followNext ? around.find((d) => d.id === followNext && d.presence.playing && d.presence.track) : undefined;
  if (handedTo) followNext = null;
  const playing = around.find((d) => d.presence.playing && d.presence.track && !d.presence.separate);
  const stillWanted = followed && (followed.presence.playing || !followPausedSince || Date.now() - followPausedSince < FOLLOW_PAUSED_MS);
  // A pause a moment ago is a person between songs: their own queue stays until then.
  const idleHere = Date.now() - ownActivityAt > IDLE_BEFORE_TAKING_OVER_MS;
  const target = handedTo ?? (stillWanted ? followed : undefined) ?? (idleHere ? playing : undefined);
  // Somebody plays, and this phone was in use a moment ago: looked at again when that moment is over, not at the next news.
  if (idleLook) clearTimeout(idleLook);
  idleLook = null;
  if (!target && playing && !idleHere) {
    idleLook = setTimeout(() => {
      idleLook = null;
      deviceLink?.lookAround?.();
    }, Math.max(500, ownActivityAt + IDLE_BEFORE_TAKING_OVER_MS + 250 - Date.now()));
  }
  if (target) follow(target);
  else if (remote) {
    stopFollowing(false);
    // Nobody heard at all: the service is away, not the music. Back, it's shown there again at once, unless something started here.
    if (!others.length) followNext = remote.id;
  }
}

/** Songs into this phone's queue at a place: an edit from another device (lib/queueEntries.ts). */
function insertAt(songs: Track[], at: number): void {
  const { queue, index, remote } = usePlayer.getState();
  if (remote || !queue[index] || !songs.length) return;
  const { at: pos, state } = rules.insertAt(usePlayer.getState(), songs, at);
  usePlayer.setState(state);
  void output.insertItems(pos, songs.map(toItem));
  queueChanged();
  save(true);
}

/** This phone's queue, for edits made on another device. */
const editPlayer: EditPlayer<Track> = {
  index: () => usePlayer.getState().index,
  lineEnd: () => lineAt(usePlayer.getState().queue, usePlayer.getState().index),
  songs: (tracks) => tracks.map(findSong),
  key: (t) => t.id,
  remove: (at) => usePlayer.getState().removeAt(at),
  move: (from, to) => usePlayer.getState().moveItem(from, to),
  insert: insertAt,
  clear: () => usePlayer.getState().clearUpcoming(),
  clearLine: () => usePlayer.getState().clearLine(),
};

/** Songs sent with the ids they're to have here: the device that sent them knows them by those. */
function nameSongs(wires: WireTrack[] | undefined, entries: unknown): void {
  if (!Array.isArray(entries) || !wires) return;
  book.expect(
    wires.flatMap((wire, i) => {
      const song = findSong(wire);
      const id = entries[i];
      return song && typeof id === "string" ? [{ key: song.id, id }] : [];
    })
  );
}

/** An edit of this phone's queue made on another device, by entry: applied where those entries stand now. */
function editHere(command: Extract<DeviceCommand, { action: "editQueue" }>): string {
  // Not this phone's music any more, or not that list: the device that edited looks again.
  if (usePlayer.getState().remote || command.session !== book.session()) {
    // The app started afresh since it last said its queue: said now, with its entries.
    if (!usePlayer.getState().remote && idSession !== book.session()) tellSync?.(false);
    return "stale";
  }
  return applyEdits(book, readOps(command.ops), editPlayer, typeof command.playing === "string" ? command.playing : undefined);
}

/** What another device asks of this one; what came of it, when that's more than "done". */
export function runCommand(command: DeviceCommand): void | string {
  if (command.action === "editQueue") return editHere(command);
  const player = usePlayer.getState();
  const songsOf = (wire: WireTrack[] | undefined): Track[] => (wire ?? []).map(findSong).filter((t): t is Track => !!t);
  if (command.action === "yield") {
    // The music started on another device: there is one stream, and it's there now.
    if (player.secondStream) return;
    followNext = command.to;
    if (player.playWhenReady && !player.remote) void output.pause();
    return;
  }
  if (player.remote && command.action !== "syncLikes" && command.action !== "enqueue") {
    // Anything else is for a device that plays, and this one doesn't any more: it's from before the music moved on.
    if (command.action !== "takeOver" && command.action !== "playList") return;
    // Asked to play here: whatever this phone was showing, it's this phone's music now.
    stopFollowing(false);
  }
  switch (command.action) {
    case "play":
      if (!usePlayer.getState().playWhenReady) usePlayer.getState().toggle();
      break;
    case "pause":
      if (usePlayer.getState().playWhenReady) usePlayer.getState().toggle();
      break;
    case "next":
      // From an entry this phone is past already: done before, not again.
      if (typeof command.from === "string" && book.ids()[usePlayer.getState().index] !== command.from) break;
      usePlayer.getState().next();
      break;
    case "previous":
      if (typeof command.from === "string" && book.ids()[usePlayer.getState().index] !== command.from) break;
      usePlayer.getState().previous();
      break;
    case "seek":
      usePlayer.getState().seek(command.positionMs);
      break;
    case "jump": {
      const { queue, index } = usePlayer.getState();
      // By the song, whichever copy of it that device has in its list.
      const id = (command.track && findSong(command.track)?.id) ?? command.trackId;
      const at = jumpTarget(queue, id, index, command.by);
      if (at >= 0) usePlayer.getState().skipTo(at);
      break;
    }
    case "enqueue": {
      const songs = songsOf(command.tracks);
      nameSongs(command.tracks, command.entries);
      if (songs.length) usePlayer.getState().addToQueue(songs);
      break;
    }
    case "takeOver":
      usePlayer.setState({ secondStream: false });
      void output.play();
      break;
    case "playList": {
      // The very entry asked for (a list can have a song twice), or the next one this phone has.
      const found = (command.tracks ?? []).map(findSong);
      const songs = found.filter((t): t is Track => !!t);
      if (!songs.length) break;
      const start = Math.min(songs.length - 1, found.slice(0, Math.max(0, command.start)).filter((t) => !!t).length);
      // A list started from another device is a new list here, whatever songs it shares with the last one.
      if (command.keepOrder) {
        book.seed(songs.map((t) => t.id), start, []);
        load(songs, start, command.context ?? usePlayer.getState().context, { shuffle: usePlayer.getState().shuffle, unshuffled: null }, null, readRun(command.run));
      }
      else usePlayer.getState().playTracks(songs, start, command.context ?? "", command.shuffle ?? usePlayer.getState().shuffle);
      break;
    }
    case "setUpcoming": {
      const { queue, index } = usePlayer.getState();
      // Edited where only a stretch of this queue was known: what comes after the last song known there stays.
      const sent = songsOf(command.tracks);
      // From an app that sends the whole list: lined up with the queue as it stood when that app saw it,
      // what it changed and nothing else, so another device's edit meanwhile stays (lib/queueEntries.ts).
      const seenTo = command.keepAfter ?? shownUpTo;
      const last = seenTo ? findSong(seenTo.track) : undefined;
      const reach = { ahead: seenTo?.ahead ?? QUEUE_NOTE_AHEAD - 1, ...(last ? { anchor: last.id } : {}) };
      const edits = editsFromList(book, sent.map((t) => t.id), reach, (j) => (sent[j] ? toWireTrack(sent[j]) : undefined));
      if (edits) {
        applyEdits(book, edits, editPlayer);
        break;
      }
      let cut: number | undefined;
      // An older app doesn't say how much it knew: what it was shown, then.
      const keepAfter = command.keepAfter ?? shownUpTo;
      if (keepAfter) {
        const anchor = findSong(keepAfter.track);
        cut = keptFrom(queue, index, keepAfter, (t) => !!anchor && t.id === anchor.id, sent, (t) => t.id);
      }
      // What was taken out there stays out, also when shuffle goes off; cleared there, as if cleared here (lib/queueCore.ts).
      const before = usePlayer.getState();
      const { cleared, state } = rules.replaceComing(before, sent, command.line ?? 0, cut);
      if (cleared) branchUndo.clear();
      usePlayer.setState(cleared ? { ...rules.clearComing(before, drawnFrom(before, before.drawn)), ...namesNow([], before) } : state);
      const now = usePlayer.getState();
      void output.replaceUpcoming(now.queue.slice(now.index + 1).map(toItem));
      queueChanged();
      save(true);
      break;
    }
    case "branchOff": {
      nameSongs(command.tracks, command.entries);
      const sent = (command.tracks ?? []).map(findSong);
      const here = (t: Track | undefined): t is Track => !!t;
      const at = typeof command.ahead === "number" ? usePlayer.getState().index + Math.max(1, Math.round(command.ahead)) : undefined;
      usePlayer.getState().branchOff(rules.inOwnOrder(sent, command.order).filter(here), 0, command.name, at, command.order ? sent.filter(here) : undefined);
      break;
    }
    case "cancelBranch":
      usePlayer.getState().cancelBranch(command.name);
      break;
    case "mixBranch":
      usePlayer.getState().mixBranch(command.name, command.on === true);
      break;
    case "shuffle":
      if (usePlayer.getState().shuffle !== command.on) usePlayer.getState().toggleShuffle();
      break;
    case "repeat":
      usePlayer.setState({ repeat: command.mode });
      void output.setRepeat(command.mode);
      deviceLink?.presence();
      break;
    case "volume":
      if (output === Player) {
        phoneVolume = command.level;
        void Player.setMediaVolume(command.level).catch(() => undefined);
      }
      break;
    default:
      break;
  }
}

/** This phone as the other devices see it. */
export function phonePresence(): DevicePresence {
  const { queue, index, positionMs, durationMs, isPlaying, playWhenReady, context, remote, device, shuffle, repeat, secondStream } = usePlayer.getState();
  const track = queue[index];
  const model = String((Platform.constants as { Model?: string }).Model ?? "Phone");
  const name = device ? `${model} · ${device.name}` : model;
  const separate = secondStream || undefined;
  if (remote || !track) return { name, kind: "phone", separate, playing: false, positionMs: 0, durationMs: 0, track: null };
  return {
    name,
    kind: "phone",
    separate,
    playing: isPlaying || playWhenReady,
    positionMs,
    durationMs,
    track: toWireTrack(track),
    queueId,
    context,
    shuffle,
    repeat,
    volume: output === Player ? phoneVolume ?? undefined : undefined,
  };
}

/* ------------------------------------------------------------- what other devices get to know */

/** A pause a moment ago is a person between songs, not somebody done here. */
const IDLE_BEFORE_TAKING_OVER_MS = 60_000;
/** While the other device plays on in the same song, this one looks up only now and then. */
const FOLLOW_EVERY_MS = 120_000;
const QUEUE_NOTE_BEHIND = 200;
const QUEUE_NOTE_AHEAD = 800;
/** Enough to show a branch's songs together on another device. */
const BRANCH_IDS_SENT = 500;

/** the note this phone stands on: its own or one it took over */
let activityAt = 0;
/** when somebody last did something here */
let ownActivityAt = 0;
let adoptedAt = 0;
let queueId = "";
let tellSync: ((routine: boolean) => void) | null = null;

/** The sync's ear: `routine` is the tick while a song plays. */
export function onPlaybackActivity(listener: ((routine: boolean) => void) | null): void {
  tellSync = listener;
}

/** Later than the note this phone stands on, whatever the two devices' clocks say: it's what makes it the news. */
const newNote = (): number => Math.max(Date.now(), activityAt + 1);

function activity(): void {
  activityAt = newNote();
  ownActivityAt = Date.now();
  tellSync?.(false);
}
function routineActivity(): void {
  activityAt = newNote();
  ownActivityAt = Date.now();
  tellSync?.(true);
}
function queueChanged(): void {
  queueId = String(Date.now());
  idSession = book.session();
  activity();
}

/**
 * The last song of this queue shown to the others when they saw only a stretch of it: an edit from an
 * older app, which says nothing about how much it knew, keeps what comes after it (Codex, 2026-11-21:
 * with 8f47c10 editing, 799 of 1,199 songs were left). A newer app says so itself (keepAfter).
 */
let shownUpTo: KeepAfter | null = null;

/** Where this phone stands, for the others. Nothing until it has done something itself. */
export function playbackNote(device: PlaybackNote["device"]): { note: PlaybackNote; queue: () => QueueDoc } | null {
  const { queue, index, positionMs, isPlaying, context, remote, lineEnd, branches, homeContext, shuffle, repeat, unshuffled, drawn, run } = usePlayer.getState();
  const track = queue[index];
  // What another device plays is that device's to tell; and where the music just went, that it's paused here is no news that should overwrite its word.
  if (!track || !activityAt || remote || followNext) return null;
  // Its entries started over since the queue got its name (the app started afresh): a new name, so the
  // devices following look again and learn them.
  if (idSession !== book.session()) {
    const next = String(Date.now());
    queueId = next === queueId ? `${next}b` : next;
    idSession = book.session();
  }
  if (!queueId) queueId = String(activityAt);
  const id = queueId;
  return {
    note: { device, at: activityAt, playing: isPlaying, positionMs, track: wireOf(track), queueId: id, place: index, context, shuffle, repeat, audio: [usePlayer.getState().audio, rateOff, downloadsLine()].filter(Boolean).join(" · ") },
    queue: () => {
      const from = Math.max(0, index - QUEUE_NOTE_BEHIND);
      const end = Math.min(queue.length, index + QUEUE_NOTE_AHEAD);
      const drawnAt = drawnSince(queue, drawn);
      book.follow(queue.map((t) => t.id), index);
      shownUpTo = end < queue.length && end > index + 1 ? { track: toWireTrack(queue[end - 1]), ahead: end - 1 - index } : null;
      // Linked to a computer: what's coming of this phone's own goes out to it, for the next note.
      void handOutToComputer(queue.slice(index, index + HAND_OUT_AHEAD));
      return {
        id,
        from,
        context,
        home: homeContext ?? undefined,
        tracks: queue.slice(from, index + QUEUE_NOTE_AHEAD).map(wireOf),
        total: queue.length,
        lineEnd: lineInList(lineEnd, from),
        branches: branches.map((b) => ({ ...b, ids: b.ids.slice(0, BRANCH_IDS_SENT) })),
        unshuffled: unshuffled ? listAround(unshuffled, track.id, QUEUE_NOTE_BEHIND, QUEUE_NOTE_AHEAD).map(toWireTrack) : undefined,
        entries: book.ids().slice(from, index + QUEUE_NOTE_AHEAD),
        session: book.session(),
        ...(drawnAt < queue.length ? { drawnFrom: Math.max(0, drawnAt - from) } : {}),
        ...(run ? { run } : {}),
      };
    },
  };
}

export function wantsPlayback(note: PlaybackNote): boolean {
  const { playWhenReady, isPlaying, remote, secondStream } = usePlayer.getState();
  if (output !== Player) return false;
  // The device being followed: every new song or queue of it, and nothing else of anybody.
  if (remote) return remote.id === note.device.id && note.queueId !== queueId;
  if (playWhenReady || isPlaying || secondStream || !useLibrary.getState().loaded) return false;
  if (note.playing && inSameSong(note) && Date.now() - adoptedAt < FOLLOW_EVERY_MS) return false;
  return note.at > activityAt && Date.now() - ownActivityAt > IDLE_BEFORE_TAKING_OVER_MS;
}

function inSameSong(note: PlaybackNote): boolean {
  const { queue, index } = usePlayer.getState();
  return note.queueId === queueId && !!queue[index] && findSong(note.track)?.id === queue[index].id;
}

/** Continues from another device: its queue, its song, its position, paused until somebody presses play. */
export function adoptPlayback(given: PlaybackNote, queue: QueueDoc | null, handedOver = false): boolean {
  let note = given;
  let current = findSong(note.track);
  if (!current) {
    if (!handedOver) return true;
    // Sent here, and not here: the next song of its list that is, from its start.
    const after = note.place !== undefined && queue?.from !== undefined ? note.place - queue.from + 1 : 0;
    current = (queue?.tracks ?? []).slice(Math.max(0, after)).map(findSong).find((t): t is Track => !!t);
    const { title } = note.track;
    toast(current ? T("“{title}” isn't on this phone, so the next song plays", { title }) : T("“{title}” isn't on this phone", { title }));
    if (!current) return false;
    note = { ...note, track: toWireTrack(current), positionMs: 0, place: undefined };
  }
  adoptedAt = Date.now();
  const repeatThere = note.repeat;
  // The same song a little further on: no need to load it again.
  if (inSameSong(note)) {
    activityAt = note.at;
    usePlayer.setState({ positionMs: note.positionMs, ...(note.shuffle === undefined ? {} : { shuffle: note.shuffle }), ...(repeatThere ? { repeat: repeatThere } : {}) });
    void output.seekTo(note.positionMs);
    if (repeatThere && !usePlayer.getState().remote) void output.setRepeat(repeatThere);
    save(true);
    return true;
  }
  const { muted } = useLibrary.getState();
  const plays = (t: Track | undefined): t is Track => !!t && (t.id === current.id || !muted.has(t.id));
  const songs = (queue?.tracks ?? []).map(findSong);
  const found = songs.filter(plays);
  const whole = found.some((t) => t.id === current.id);
  const list = whole ? found : [current];
  // On its way to another song, asked for here: that's where the screen stays.
  const { positionMs, durationMs, index: indexHere } = usePlayer.getState();
  const going = steeringTo && Date.now() < steeringTo.until ? placeOf(list, steeringTo.id, indexHere) : -1;
  // In its list twice: where that device says it stands.
  const said = note.place !== undefined && queue?.from !== undefined ? note.place - queue.from : -1;
  const playingAt = songs[said]?.id === current.id ? songs.slice(0, said).filter(plays).length : list.findIndex((t) => t.id === current.id);
  const index = going >= 0 ? going : playingAt;
  // Following a device that showed only a stretch of its queue: the last song of it known here anchors the edits made here.
  const wires = queue?.tracks ?? [];
  const end = (queue?.from ?? 0) + wires.length;
  const more = queue?.total !== undefined ? queue.total > end : said >= 0 && wires.length - said - 1 >= QUEUE_NOTE_AHEAD - 1;
  remoteTail = usePlayer.getState().remote && whole && more && note.place !== undefined && wires.length ? { track: wires[wires.length - 1], ahead: end - 1 - note.place } : null;
  activityAt = note.at;
  queueId = note.queueId;
  branchUndo.clear();
  usePlayer.setState({
    queue: list,
    index,
    context: queue?.context ?? note.context ?? "",
    homeContext: whole ? queue?.home ?? null : null,
    lineEnd: whole ? songs.slice(0, queue?.lineEnd ?? 0).filter(plays).length : 0,
    branches: whole ? branchesHere(queue?.branches, wires, songs) : [],
    // What came by itself there, and the run through the library: the music coming here goes on with it.
    drawn: whole && queue?.drawnFrom !== undefined ? songs.slice(queue.drawnFrom).filter(plays).map((t) => t.id) : [],
    run: whole ? readRun(queue?.run) : null,
    positionMs: going >= 0 ? positionMs : note.positionMs,
    durationMs: going >= 0 ? durationMs : current.duration * 1000,
    // It goes on the way it did there; an older device doesn't say. Then, followed, what it shows counts, and picked up, the list is in the order it was.
    shuffle: note.shuffle ?? (usePlayer.getState().remote ? usePlayer.getState().shuffle : false),
    ...(repeatThere ? { repeat: repeatThere } : {}),
    // Shuffled there: back to the list's own order when shuffle goes off here.
    unshuffled: whole && note.shuffle && queue?.unshuffled ? queue.unshuffled.map(findSong).filter((t): t is Track => !!t) : null,
    error: null,
  });
  // The entries of that queue as that device said them, for the songs of it here: edits made here name
  // them, and this phone goes on with them when the music comes here.
  const entries = Array.isArray(queue?.entries) && queue.entries.length === wires.length ? queue.entries : null;
  if (entries) {
    const mine = whole ? songs.flatMap((t, i) => (plays(t) ? [entries[i]] : [])) : [said >= 0 ? entries[said] : undefined];
    book.seed(list.map((t) => t.id), index, mine, queue?.session);
  }
  remoteSession = usePlayer.getState().remote && entries && queue?.session ? queue.session : null;
  sentIds = book.ids();
  idSession = book.session();
  // A device being followed keeps the sound: this phone only needs to know the list.
  if (!usePlayer.getState().remote) {
    void output.setQueue(list.map(toItem), index, note.positionMs, false);
    if (repeatThere) void output.setRepeat(repeatThere);
    showStream();
  } else tellServing();
  save(true);
  return true;
}

/** A dropped connection: the server may answer at its other address, then the song goes on from there. */
const RETRY_AFTER_MS = 8000;
let lastRetryAt = 0;
/** So many songs that can't be played are passed over in a row, as on the computer. */
const MAX_SKIPS = 5;
let failedInARow = 0;

/** The music stops here, and the button says so: one press of play tries again. */
function standStill(message: string): void {
  usePlayer.setState({ error: message, playWhenReady: false });
  void output.pause();
}

/** This song can't be played at all: on to the next one, rather than silence in somebody's pocket. */
function songFailed(message: string): void {
  const { queue, index, repeat, playWhenReady } = usePlayer.getState();
  const more = index < queue.length - 1 || repeat === "all" || goesOnNow();
  if (!playWhenReady) usePlayer.setState({ error: message });
  else if (!more || failedInARow >= MAX_SKIPS) standStill(message);
  else {
    failedInARow += 1;
    toast(T('Couldn\'t play "{title}" — skipping', { title: queue[index].title }));
    usePlayer.getState().next();
  }
}

function afterDroppedConnection(message: string): void {
  void useConnection.getState().check().then((reach) => {
    if (reach === "offline") {
      standStill(T("Can't reach your server. Only downloaded music plays."));
      return;
    }
    if (Date.now() - lastRetryAt < RETRY_AFTER_MS) {
      songFailed(message);
      return;
    }
    lastRetryAt = Date.now();
    // Paused it stays paused: the next press of play loads it from where the server answers now.
    if (usePlayer.getState().playWhenReady) void output.play();
  });
}

/** Listens for the app's lifetime. */
export function watchPlayer(): void {
  Player.addListener("onState", (s) => {
    if (output === Player) onState(s);
  });
  // A song that just arrived on the phone, or one taken off it, changes what's coming up.
  useDownloads.subscribe((s, prev) => {
    if (s.kept === prev.kept) return;
    const { queue, index } = usePlayer.getState();
    const current = queue[index]?.id;
    // The file under the playing song is gone, and the next seek would miss it: on from the server, where one answers.
    const fileGone = !!current && !!prev.kept[current] && !s.kept[current] && useConnection.getState().reach !== "offline";
    refreshStreams(fileGone);
  });
  useConnection.subscribe((s, prev) => {
    if (s.metered !== prev.metered) refreshStreams(false);
  });
  // Autoplay turned off: what came by itself goes; on again, it comes with the player's next word.
  useSettings.subscribe((s, prev) => {
    if (s.autoplay !== prev.autoplay || s.skipEndsRepeatOne !== prev.skipEndsRepeatOne) tendAhead();
  });
  // Muted just now, here or on another device: it's not coming up any more, and if it's on, it goes.
  useLibrary.subscribe((s, prev) => {
    if (s.muted === prev.muted) return;
    const newly = new Set([...s.muted].filter((id) => !prev.muted.has(id)));
    if (!newly.size) return;
    const { queue, index, remote } = usePlayer.getState();
    if (remote) return;
    const upcoming = queue.slice(index + 1);
    const left = upcoming.filter((t) => !newly.has(t.id));
    if (left.length !== upcoming.length) {
      const end = lineAt(queue, index);
      usePlayer.setState({
        queue: [...queue.slice(0, index + 1), ...left],
        lineEnd: end - upcoming.slice(0, end - index - 1).filter((t) => newly.has(t.id)).length,
        branches: withoutSongs(usePlayer.getState().branches, newly),
      });
      void output.replaceUpcoming(left.map(toItem));
      queueChanged();
      save(true);
    }
    if (queue[index] && newly.has(queue[index].id)) {
      if (left.length) usePlayer.getState().next();
      else void output.pause();
    }
  });
  Player.addListener("onError", ({ message, code }) => {
    if (output !== Player) return;
    // A server that can't make the smaller copy: the file itself, for as long as the app runs.
    // A connection that dropped says nothing about the server.
    const { queue, index, positionMs } = usePlayer.getState();
    const current = queue[index];
    if (/NETWORK|TIMEOUT/.test(code ?? "")) {
      afterDroppedConnection(message);
      return;
    }
    if (current && chosen.get(current.id)?.kind === "transcode") {
      transcodesWork = false;
      void output.replaceCurrent(toItem(current), positionMs);
      // Paused it stays paused: a list only just taken over, or a phone in somebody's pocket.
      if (usePlayer.getState().playWhenReady) void output.play();
      refreshStreams(false);
      showStream();
      return;
    }
    songFailed(message);
  });
}
