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
import { useCatalog } from "./catalog";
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

/** The colours of a song's relatives, in their order: the same on the page and on the seek bar. */
export const DNA_COLORS = ["#fbbf24", "#60a5fa", "#4ade80", "#f472b6", "#a78bfa", "#2dd4bf", "#fb923c", "#f87171"];

const KEEP = 120;
const LIBRARY_ID = /^(?:local:[a-f0-9]{16}|jf:[a-f0-9-]{32,36}|ss:[\w.:-]{1,128})$/i;
let line: Promise<unknown> = Promise.resolve();
const asking = new Map<string, Promise<DnaEntry | null>>();

function factsOf(id: string): SongFacts | undefined {
  const t = useCatalog.getState().byId.get(id);
  return t ? { seconds: t.duration, album: t.albumId ?? (t.album ? `${t.artist}\u0000${t.album}` : undefined) } : undefined;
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
  if (!dnaKnows(id)) return Promise.resolve(null);
  const { entries, round } = useSongDna.getState();
  const kept = entries[id];
  if (kept && kept.round === round && !fresh) return Promise.resolve(kept);
  const running = asking.get(id);
  if (running) return running;
  const job = line
    .catch(() => undefined)
    .then(async (): Promise<DnaEntry | null> => {
      const api = window.bytune;
      if (!api?.songDna) return null;
      // A scan ending while this is asked makes the answer one of the round before.
      const asked = useSongDna.getState().round;
      const result = await api.songDna(id);
      const entry: DnaEntry = {
        indexed: result.indexed,
        compared: result.compared,
        relatives: relativesOf(result.matches, factsOf(id) ?? { seconds: 0 }, factsOf),
        round: asked,
      };
      useSongDna.setState((s) => {
        const entries = { ...s.entries, [id]: entry };
        const keys = Object.keys(entries);
        for (const k of keys.slice(0, Math.max(0, keys.length - KEEP))) delete entries[k];
        return { entries };
      });
      return entry;
    });
  line = job;
  asking.set(id, job);
  void job.catch(() => null).finally(() => asking.delete(id));
  return job;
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

/** The passage the playing song is in right now, with the song it's shared with. */
export function passageHere(entry: DnaEntry | undefined, position: number): { relative: DnaRelative; passage: DnaPassage; there: number; color: string } | null {
  if (!entry) return null;
  const hit = passageAt(entry.relatives, position);
  if (!hit) return null;
  const strong = entry.relatives.filter((r) => !r.weak);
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
