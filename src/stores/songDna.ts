/**
 * Song DNA's results, kept for the songs asked about: the page, the player's marks and the echo mix all ask
 * for the same ones. One analysis at a time (each opens the passage index in a worker); asked again, a song
 * answers from here. Also the two ways of moving along a shared passage: changing over into the other song
 * at the same spot, and the echo mix, which does that from song to song (the user's pick, 2026-11-27).
 */
import { create } from "zustand";
import { echoStep, nextLeg, passageAt, relativesOf, type DnaPassage, type DnaRelative, type SongFacts } from "../lib/songDna";
import { getPlaybackPosition } from "../lib/audio";
import { passageFinished } from "../lib/autoPassages";
import { DNA_COLORS } from "../lib/dnaShare";
import { otherVersionKind, type OtherVersionKind } from "../lib/otherVersions";
import { songKey, useCatalog } from "./catalog";
import { usePlayer } from "./player";
import type { Track } from "../types";

export interface DnaEntry {
  indexed: boolean;
  compared: number;
  relatives: DnaRelative[];
  /** the round of the passage index it was asked in (DnaState.round) */
  round: number;
}

/** One song of an echo mix: heard from `enter`, left at `leave` for the next one (the last plays out). */
export interface EchoLeg {
  id: string;
  enter: number;
  leave: number | null;
}

interface DnaState {
  entries: Record<string, DnaEntry>;
  /** goes up each time a scan of the passage index ends: entries asked before are asked again when next wanted */
  round: number;
  mix: { legs: EchoLeg[]; at: number } | null;
}

export const useSongDna = create<DnaState>(() => ({ entries: {}, round: 0, mix: null }));

// A scan that ended may have analysed songs asked about before, or songs they share passages with: what's
// kept stays on show and is asked again when next wanted (Codex's review, 2026-11-30: the player kept "not
// indexed" for a song analysed meanwhile, while the open page already showed its relatives).
if (typeof window !== "undefined") window.addEventListener(passageFinished, () => useSongDna.setState((s) => ({ round: s.round + 1 })));

/** The colours of a song's relatives, in their order (lib/dnaShare.ts: the phone draws them too). */
export { DNA_COLORS };

const KEEP = 120;
const LIBRARY_ID = /^(?:local:[a-f0-9]{16}|jf:[a-f0-9-]{32,36}|ss:[\w.:-]{1,128})$/i;
interface DnaJob {
  id: string;
  automatic: boolean;
  promise: Promise<DnaEntry | null>;
  resolve(value: DnaEntry | null): void;
  reject(error: unknown): void;
}
const asking = new Map<string, DnaJob>();
const queued: DnaJob[] = [];
let running: DnaJob | undefined;

function factsOf(id: string, catalogue: ReadonlyMap<string, Track> = useCatalog.getState().byId): SongFacts | undefined {
  const t = catalogue.get(id) ?? usePlayer.getState().queue.find(track => track.id === id);
  return t ? { seconds: t.duration, album: t.albumId ?? (t.album ? `${t.artist}\u0000${t.album}` : undefined) } : undefined;
}

/** Metadata may arrive after the restored playback queue; update labels without another worker. */
function refreshDnaFacts(before: ReadonlyMap<string, Track>, next: ReadonlyMap<string, Track>): void {
  const changed = new Map<string, boolean>();
  const differs = (id: string): boolean => {
    if (!changed.has(id)) { const a = factsOf(id, before), b = factsOf(id, next); changed.set(id, a?.seconds !== b?.seconds || a?.album !== b?.album); }
    return changed.get(id)!;
  };
  const updates: Record<string, DnaEntry> = {};
  for (const [id, entry] of Object.entries(useSongDna.getState().entries)) {
    if (!differs(id) && !entry.relatives.some(relative => differs(relative.id))) continue;
    const matches = entry.relatives.flatMap(relative => relative.passages.map(passage => ({ ...passage, id: relative.id })));
    updates[id] = { ...entry, relatives: relativesOf(matches, factsOf(id) ?? { seconds: 0 }, relative => factsOf(relative)) };
  }
  if (Object.keys(updates).length) useSongDna.setState(s => ({ entries: { ...s.entries, ...updates } }));
}

/** Whether the analysis can say anything about this song at all (songs of the library only). */
export function dnaKnows(id: string | undefined): id is string {
  return !!id && LIBRARY_ID.test(id);
}

/**
 * The song's relatives: from the analysis once, then from here while the passage index stays as it was.
 * `fresh` asks the analysis again.
 */
export function loadDna(id: string, fresh = false): Promise<DnaEntry | null> {
  return requestDna(id, fresh, false, false);
}

function requestDna(id: string, fresh: boolean, priority: boolean, automatic: boolean): Promise<DnaEntry | null> {
  if (!dnaKnows(id)) return Promise.resolve(null);
  const { entries, round } = useSongDna.getState();
  const kept = entries[id];
  if (kept && kept.round === round && !fresh) return Promise.resolve(kept);
  const pending = asking.get(id);
  if (pending) {
    pending.automatic &&= automatic;
    const index = queued.indexOf(pending);
    if (priority && index >= 0) { queued.splice(index, 1); queued.unshift(pending); }
    return pending.promise;
  }
  let resolve!: DnaJob["resolve"], reject!: DnaJob["reject"];
  const promise = new Promise<DnaEntry | null>((yes, no) => { resolve = yes; reject = no; });
  const job: DnaJob = { id, automatic, promise, resolve, reject };
  asking.set(id, job);
  if (priority) queued.unshift(job); else queued.push(job);
  void drainDna();
  return promise;
}

async function drainDna(): Promise<void> {
  if (running) return;
  const job = queued.shift();
  if (!job) return;
  running = job;
  try {
    const api = window.bytune;
    if (!api?.songDna) { job.resolve(null); return; }
    for (;;) {
      const id = job.id;
      const asked = useSongDna.getState().round;
      const result = await api.songDna(id);
      // The old answer may say "not indexed" while the scan has already made it available.
      if (asked !== useSongDna.getState().round) continue;
      const entry: DnaEntry = {
        indexed: result.indexed,
        compared: result.compared,
        relatives: relativesOf(result.matches, factsOf(id) ?? { seconds: 0 }, relative => factsOf(relative)),
        round: asked,
      };
      useSongDna.setState((s) => {
        const entries = { ...s.entries, [id]: entry };
        const keys = Object.keys(entries);
        for (const k of keys.slice(0, Math.max(0, keys.length - KEEP))) delete entries[k];
        return { entries };
      });
      job.resolve(entry);
      return;
    }
  } catch (error) { job.reject(error); }
  finally { asking.delete(job.id); running = undefined; void drainDna(); }
}

function dropAutomatic(except: ReadonlySet<string>): void {
  for (let i = queued.length - 1; i >= 0; i--) {
    const job = queued[i];
    if (!job.automatic || except.has(job.id)) continue;
    queued.splice(i, 1); asking.delete(job.id); job.resolve(null);
  }
}

/** Prepare DNA at selection time and for the next song; playback never waits for analysis. */
export function watchSongDna(): () => void {
  const prepare = (): void => {
    const { queue, index } = usePlayer.getState();
    const songs = queue.slice(index, index + 2).filter(t => dnaKnows(t.id));
    dropAutomatic(new Set(songs.map(t => t.id)));
    songs.forEach((song, i) => { void requestDna(song.id, false, i === 0, true).catch(() => undefined); });
  };
  const offPlayer = usePlayer.subscribe((s, before) => { if (s.queue !== before.queue || s.index !== before.index) prepare(); });
  const offIndex = useSongDna.subscribe((s, before) => { if (s.round !== before.round) prepare(); });
  const offCatalog = useCatalog.subscribe((s, before) => { if (s.byId !== before.byId) { refreshDnaFacts(before.byId, s.byId); prepare(); } });
  prepare();
  return () => { offPlayer(); offIndex(); offCatalog(); dropAutomatic(new Set()); };
}

/** Start `track` at `at` seconds: its own length counts from the start, before the engine has read it. */
function startAt(track: Track, at: number): void {
  const s = usePlayer.getState();
  if (track.duration > 0) usePlayer.setState({ duration: track.duration });
  s.seek(at);
}

/** Over into the other song at the same spot of the shared passage: the music goes on there. */
export function changeOver(other: Track, at: number): void {
  stopEchoMix();
  usePlayer.getState().playTrack(other);
  startAt(other, at);
}

/** The songs as the library shows them (album edits applied), by the id each is listed under; made once per library. */
let shownKept: { tracks: readonly Track[]; byId: Map<string, Track> } | null = null;
function shownSong(id: string): Track | undefined {
  const { tracks } = useCatalog.getState();
  if (!shownKept || shownKept.tracks !== tracks) shownKept = { tracks, byId: new Map(tracks.map((t) => [t.id, t])) };
  return shownKept.byId.get(songKey(id));
}

type Seed = Pick<Track, "id" | "title" | "artist">;

/**
 * What a relative is to the song when it's that song again (on another release, in another take, as a cover:
 * lib/otherVersions.ts), or null when it's a song of its own. By the names the library shows and by those the
 * files carry: an album edit can give a song the name it's known by, and then the page lists it under Other
 * takes. One answer for the page, the side panel and the player, so a song listed there is nowhere drawn as a
 * likeness too (the user, 2026-12-11: other takes coloured the whole line).
 */
export function versionKindOf(seed: Seed, relative: Pick<DnaRelative, "id" | "kinship">): OtherVersionKind | null {
  const { byId } = useCatalog.getState();
  const both = (id: string, given?: Seed): Seed[] => [shownSong(id), given, byId.get(id)].filter((t): t is Track => !!t);
  const others = both(relative.id);
  for (const mine of both(seed.id, seed)) {
    for (const other of others) {
      const kind = otherVersionKind(mine, other, relative.kinship);
      if (kind) return kind;
    }
  }
  return !others.length && relative.kinship === "version" ? "take" : null;
}

/**
 * The relatives that sound like the song: songs of the library that aren't the song itself found again, so
 * the page's line, its cards, the side panel and the player show the same ones in the same colours. Worked
 * out once per answer and library (the player asks on every tick).
 */
const likeKept = new WeakMap<readonly DnaRelative[], { seed: string; tracks: readonly Track[]; like: DnaRelative[] }>();
export function likeRelatives(seed: Seed | null | undefined, relatives: readonly DnaRelative[]): DnaRelative[] {
  if (!seed) return [];
  const { byId, tracks } = useCatalog.getState();
  const seedKey = `${seed.id}\u0000${seed.title}\u0000${seed.artist}`;
  const kept = likeKept.get(relatives);
  if (kept && kept.seed === seedKey && kept.tracks === tracks) return kept.like;
  const like = relatives.filter((r) => byId.has(r.id) && !versionKindOf(seed, r));
  likeKept.set(relatives, { seed: seedKey, tracks, like });
  return like;
}

/** The passage the playing song is in right now, with the song it's shared with (not the song again). */
export function passageHere(entry: DnaEntry | undefined, position: number, seed?: Seed | null): { relative: DnaRelative; passage: DnaPassage; there: number; color: string } | null {
  if (!entry) return null;
  const like = likeRelatives(seed, entry.relatives);
  const hit = passageAt(like, position);
  if (!hit) return null;
  const strong = like.filter((r) => !r.weak);
  return { ...hit, color: DNA_COLORS[strong.indexOf(hit.relative) % DNA_COLORS.length] };
}

/* ------------------------------------------------------------ the echo mix */

/** An echo mix from `startId`: song to song over their strongest shared passages, at most `max` songs. */
export async function buildEchoMix(startId: string, onStep?: (count: number) => void, max = 8): Promise<EchoLeg[]> {
  const legs: EchoLeg[] = [{ id: startId, enter: 0, leave: null }];
  const used = new Set([startId]);
  const byId = useCatalog.getState().byId;
  while (legs.length < max) {
    const here = legs[legs.length - 1];
    const entry = await loadDna(here.id).catch(() => null);
    // Another take of a song in the mix is that song again: never later on either.
    for (const r of entry?.relatives ?? []) if (r.kinship === "version") used.add(r.id);
    const step = entry && nextLeg(here.enter, entry.relatives.filter((r) => byId.has(r.id)), used);
    if (!step) break;
    here.leave = step.leave;
    legs.push({ id: step.id, enter: step.enterNext, leave: null });
    used.add(step.id);
    onStep?.(legs.length);
  }
  return legs;
}

let watching: (() => void) | null = null;
let closeIn: ReturnType<typeof setInterval> | null = null;

function stopCloseIn(): void {
  if (closeIn) clearInterval(closeIn);
  closeIn = null;
}

export function stopEchoMix(): void {
  watching?.();
  watching = null;
  stopCloseIn();
  if (useSongDna.getState().mix) useSongDna.setState({ mix: null });
}

/** Play the mix: each song from where it's entered, over into the next where their passage begins. */
export function playEchoMix(legs: EchoLeg[]): void {
  const byId = useCatalog.getState().byId;
  const kept = legs.filter((l) => byId.has(l.id));
  const tracks = kept.map((l) => byId.get(l.id) as Track);
  if (!tracks.length) return;
  stopEchoMix();
  const player = usePlayer.getState();
  // The mix has its own order.
  if (player.shuffle) player.toggleShuffle();
  usePlayer.getState().playQueue(tracks, 0);
  useSongDna.setState({ mix: { legs: kept, at: 0 } });
  watching = usePlayer.subscribe(follow);
}

function follow(): void {
  const mix = useSongDna.getState().mix;
  if (!mix) return;
  const s = usePlayer.getState();
  const cur = s.queue[s.index];
  const leg = mix.legs[mix.at];
  if (!cur || !leg) return stopEchoMix();
  if (cur.id !== leg.id) {
    const next = mix.legs[mix.at + 1];
    // On to the next one by itself or by Next: it starts at its passage too.
    if (next && cur.id === next.id) {
      useSongDna.setState({ mix: { ...mix, at: mix.at + 1 } });
      stopCloseIn();
      if (s.position < next.enter - 1) startAt(cur, next.enter);
      return;
    }
    // Something else plays now: the mix lets go.
    return stopEchoMix();
  }
  if (leg.leave === null || closeIn) return;
  // Paused: no change comes; the wait starts when the music goes on (this runs on every player change).
  if (!s.playing) return;
  // Close to the change: the audio clock decides, not the store's few updates a second.
  if (leg.leave - s.position <= 2) {
    closeIn = setInterval(() => {
      const now = usePlayer.getState();
      const m = useSongDna.getState().mix;
      if (!m || now.queue[now.index]?.id !== leg.id || !now.playing) return stopCloseIn();
      const next = m.legs[m.at + 1];
      const track = useCatalog.getState().byId.get(next?.id ?? "");
      const step = echoStep({ playing: now.playing, position: getPlaybackPosition(), leave: leg.leave as number, nextLeg: track ? next?.id : undefined, nextInQueue: now.queue[now.index + 1]?.id });
      if (step === "wait") return;
      stopCloseIn();
      if (step === "letGo" || !next || !track) return stopEchoMix();
      useSongDna.setState({ mix: { ...m, at: m.at + 1 } });
      now.jumpTo(now.index + 1);
      startAt(track, next.enter);
    }, 25);
  }
}
