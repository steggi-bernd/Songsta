/**
 * Server songs join the same full-song worker scan as DNA. Opening "Klingt wie"
 * before a full result exists may request a short server excerpt for a quick,
 * provisional result, unless that song is already being analysed in full.
 * A later full result replaces it; excerpts never replace complete results.
 *
 * Nothing until the media analysis was started by hand once (Settings → Library); then while it isn't
 * paused. Legacy bridges without a shared scan retain the excerpt queue. It goes
 * two at a time on a big first pass, with extra pauses during playback. The songs looked at first
 * are the ones nearest: the queue, Liked Songs, what played lately, the playlists; then the rest, newest
 * first. A song the server doesn't answer for is left for this session; when several fail in a row (the
 * server away), the work rests for a while. One whose stretch came but can't be measured is left for a
 * month and counted as looked at, so the progress gets to its end.
 */
import { analyseSamples } from "../../electron/sound-analysis";
import { SOUND_ANALYSIS_VERSION } from "../../electron/key-analysis";
import { useCatalog, versionsOf } from "../stores/catalog";
import { useLibrary } from "../stores/library";
import { usePlayer } from "../stores/player";
import { useSettings } from "../stores/settings";
import { useSound, type SkipReason } from "../stores/sound";
import type { Track } from "../types";
import { runPassageScan } from "./autoPassages";

/** The analysis' rate, as in the main process. */
const RATE = 11025;
const PAUSE_MS = 1500;
/** While a server song plays, the stretches wait longer between: playback goes first. */
const PAUSE_PLAYING_MS = 8000;
const REST_MS = 5 * 60_000;
const FAILS_BEFORE_REST = 4;

export const isServerSong = (id: string): boolean => id.startsWith("jf:") || id.startsWith("ss:");
const breathe = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

const failed = new Set<string>();
/** When the server last made a stretch: a refusal soon after is about the song, not the server. */
let workedAt = 0;
const WORKED_LATELY_MS = 10 * 60_000;
/** The server's refusals that are about the song (a file it can't read or turn into MP3), not about the server or the login. */
const SONG_REFUSAL = new Set([400, 404, 415, 422, 500]);
/** Songs refused while the server didn't seem to work: decided once a stretch comes. */
const refusedEarly = new Set<string>();
let session = 0;
/** A song asked for now (Klingt wie opened on it): measured next. */
let first: string | null = null;
/** The waits going on now (both workers may be waiting): each ends at once when woken. */
const waiting = new Set<() => void>();
/** Every wait ends now: a song asked for, or "Try again". */
function wakeAll(): void {
  for (const done of [...waiting]) done();
}

/** A wait that a song asked for now (measureSoon) or "Try again" cuts short. */
function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done(): void {
      clearTimeout(timer);
      waiting.delete(done);
      resolve();
    }
    waiting.add(done);
  });
}

/** Klingt wie opened on a server song that isn't measured yet: it's the next one, now, even if it couldn't be measured before. */
export function measureSoon(t: Track): void {
  if (!isServerSong(t.id)) return;
  failed.delete(t.id);
  if (useSound.getState().skipped.has(t.id)) {
    useSound.setState((st) => ({ skipped: new Set([...st.skipped].filter((id) => id !== t.id)) }));
  }
  first = t.id;
  wakeAll();
}

/** A stretch of MP3, decoded and mixed down to mono samples at the analysis' rate; or why not: shorter than `minSeconds`, or it can't be read. */
async function decode(bytes: Uint8Array, minSeconds: number): Promise<Float32Array | "short" | "unreadable"> {
  try {
    const ctx = new OfflineAudioContext(1, RATE, RATE);
    const audio = await ctx.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    const out = new Float32Array(audio.length);
    for (let c = 0; c < audio.numberOfChannels; c++) {
      const data = audio.getChannelData(c);
      for (let i = 0; i < out.length; i++) out[i] += data[i] / audio.numberOfChannels;
    }
    return out.length >= RATE * minSeconds ? out : "short";
  } catch {
    return "unreadable";
  }
}

/** Where the stretch starts: past the intro, but early enough that a short song still has ninety seconds left. */
const startOf = (t: Track): number => (t.duration > 150 ? 30 : t.duration > 100 ? 10 : 0);

/**
 * How much of the stretch there must be: ten seconds, or most of what a short song has (an intro of
 * six seconds is measured from its six; it once counted as failed and kept the progress from its end).
 */
export const shortestStretch = (t: Pick<Track, "duration">): number => Math.max(2, Math.min(10, Math.round((t.duration - startOf(t as Track)) * 8) / 10));

/** A song whose stretch came but can't be measured: left for a month (electron/sound-library.ts), counted as looked at. */
function skip(id: string, reason: SkipReason): void {
  failed.add(id);
  void window.bytune?.soundSkip(id, reason).catch(() => false);
  useSound.setState((st) => ({ skipped: new Set([...st.skipped, id]), skipReasons: { ...st.skipReasons, [id]: reason } }));
}

/** "Try again" (Settings): every server song that couldn't be measured is tried once more, now. */
export function retryServerSongs(): void {
  failed.clear();
  refusedEarly.clear();
  useSound.setState({ skipped: new Set(), skipReasons: {} });
  wakeAll();
}

/**
 * Whether the server makes stretches now: it did lately, or it does of a song it made one of before.
 * Asked when it refuses a song and nothing else came lately; once only the songs it refuses are left
 * (the end of the first run), nothing else would ever come to tell.
 */
async function serverWorks(measured: ReadonlySet<string>, alive: () => boolean): Promise<boolean> {
  if (Date.now() - workedAt < WORKED_LATELY_MS) return true;
  const known = [...measured].find((id) => isServerSong(id));
  if (!known) return false;
  const got = await window.bytune?.soundExcerpt(known, 0).catch(() => null);
  if (!alive()) return false;
  if (!(got instanceof Uint8Array) || !got.length) return false;
  workedAt = Date.now();
  return true;
}

/** The server works: what it refused before was about those songs. */
function settleRefused(): void {
  for (const id of refusedEarly) skip(id, "refused");
  refusedEarly.clear();
}

/** Which server songs still wait: not measured (themselves or another copy), not failed or skipped, not being measured. */
function waitingTest(measured: Set<string>, busy: Set<string>): (t: Track | undefined) => t is Track {
  const { facts, skipped } = useSound.getState();
  const complete = (id: string): boolean => window.bytune?.scanPassages ? !!facts[id] && facts[id].analysisVersion === SOUND_ANALYSIS_VERSION && !facts[id].excerpt : measured.has(id) || !!facts[id];
  return (t: Track | undefined): t is Track =>
    !!t && isServerSong(t.id) && !busy.has(t.id) && !failed.has(t.id) && !skipped.has(t.id) && !complete(t.id) && !versionsOf(t).some(v => complete(v.id));
}

/** How many server songs still wait. */
function waitingCount(measured: Set<string>, busy: Set<string>): number {
  const wanted = waitingTest(measured, busy);
  let n = 0;
  for (const t of useCatalog.getState().tracks) if (wanted(t)) n += 1;
  return n;
}

/** The songs nearest: the next ones in the queue, Liked Songs, what played lately, the playlists (as the catalogue has them, where it does). */
function nearSongs(): Track[] {
  const byId = useCatalog.getState().byId;
  const { queue, index } = usePlayer.getState();
  const lib = useLibrary.getState();
  return [...queue.slice(index, index + 30), ...lib.liked, ...lib.history, ...lib.playlists.flatMap((p) => p.tracks)].map((t) => byId.get(t.id) ?? t);
}

/** The next server song to measure: nearest first. */
function nextSong(measured: Set<string>, busy: Set<string>): Track | null {
  const wanted = waitingTest(measured, busy);
  const byId = useCatalog.getState().byId;
  if (first) {
    const asked = byId.get(first);
    first = null;
    if (wanted(asked)) return asked;
  }
  for (const song of nearSongs()) if (wanted(song)) return song;
  let best: Track | null = null;
  for (const t of useCatalog.getState().tracks) {
    if (wanted(t) && (!best || (t.addedAt ?? 0) > (best.addedAt ?? 0))) best = t;
  }
  return best;
}

/** Many waiting (the first run): a second stretch is asked for alongside, with hardly a pause. */
const FAST_FROM = 20;
const PAUSE_FAST_MS = 250;
const PAUSE_FAST_PLAYING_MS = 3000;

async function run(generation: number): Promise<void> {
  const alive = (): boolean => generation === session;
  const measured = new Set(await window.bytune?.soundMeasured().catch(() => [] as string[]));
  if (!alive()) return;
  const busy = new Set<string>();
  let fails = 0;
  const worker = async (helper: boolean): Promise<void> => {
    while (alive()) {
      const s = useSettings.getState();
      // Nothing until it was started by hand once; paused, nothing either.
      if (!s.soundAnalysis || !s.soundAnalysisStarted || !useCatalog.getState().loaded) {
        await wait(10_000);
        continue;
      }
      const fast = waitingCount(measured, busy) > FAST_FROM;
      // The second one only helps with a big pile.
      if (helper && !fast) {
        await wait(30_000);
        continue;
      }
      const requested = first;
      const song = nextSong(measured, busy);
      if (!song) {
        // Everything measured: look again now and then, for songs the server got since.
        await wait(REST_MS);
        continue;
      }
      busy.add(song.id);
      try {
        const source = song.id.startsWith("jf:") ? "jf" : "ss";
        if (window.bytune?.scanPassages && requested !== song.id) {
          // Regular work uses the full shared pipeline, never a second excerpt pass over the library.
          try { await runPassageScan(source); }
          catch { failed.add(song.id); await wait(REST_MS); continue; }
          if (!alive()) return;
          await useSound.getState().load();
          for (const id of await window.bytune.soundMeasured().catch(() => [] as string[])) measured.add(id);
          if (!alive()) return;
          // A finished source scan has already tried every available recording. Legacy/excerpt
          // entries in soundMeasured are not complete, and must not cause an endless rescan. Nor must
          // the songs off the library's list: other copies of a song, and what the queue, Liked Songs, the
          // history or a playlist still name but the server no longer has. Left out, each started the next
          // scan at once, round and round after the analysis was through (the user's PC, 2026-12-05).
          if (useSettings.getState().soundAnalysis) {
            const unresolved = waitingTest(measured, new Set());
            const { tracks, byId } = useCatalog.getState();
            for (const list of [[song], tracks, byId.values(), nearSongs()]) {
              for (const track of list) if (track.id.startsWith(source + ":") && unresolved(track)) failed.add(track.id);
            }
          }
          await wait(PAUSE_MS);
          continue;
        }
        const status = await window.bytune?.passageStatus?.(source).catch(() => null);
        if (!alive()) return;
        // An explicitly requested quick result waits if this exact recording is already being read.
        if (status?.running && status.currentId === song.id) { first = song.id; await wait(PAUSE_MS); continue; }
        const got = await window.bytune?.soundExcerpt(song.id, startOf(song)).catch(() => null);
        if (!alive()) return;
        const refused = typeof got === "number" && SONG_REFUSAL.has(got);
        const working = refused && await serverWorks(measured, alive);
        if (!alive()) return;
        if (working) {
          // The server makes stretches of other songs, not of this one: it can't be measured.
          skip(song.id, "refused");
          settleRefused();
          await wait(PAUSE_MS);
          continue;
        }
        const bytes = got instanceof Uint8Array ? got : null;
        if (!bytes) {
          // No answer (the server away, or it said no to everything lately): tried again next session;
          // several in a row, a rest. An empty answer is an answer: it can't be measured (below).
          failed.add(song.id);
          // Refused while the server doesn't seem to work: decided once a stretch comes.
          if (refused) refusedEarly.add(song.id);
          fails += 1;
          const rest = fails >= FAILS_BEFORE_REST;
          if (rest) fails = 0;
          await wait(rest ? REST_MS : PAUSE_MS);
          continue;
        }
        fails = 0;
        const samples = await decode(bytes, shortestStretch(song));
        if (!alive()) return;
        if (typeof samples === "string") {
          // The server answered with something that can't be measured: left for a month, and counted.
          skip(song.id, samples);
        } else {
          workedAt = Date.now();
          settleRefused();
          try {
            const facts = { ...(await analyseSamples(samples, RATE, breathe)), excerpt: true };
            if (!alive()) return;
            const kept = await window.bytune?.soundKeep(song.id, facts).catch(() => false);
            if (!alive()) return;
            if (kept) { measured.add(song.id); useSound.getState().noteMeasured(song.id, facts); }
            else failed.add(song.id);
          } catch {
            if (alive()) skip(song.id, "unreadable");
          }
        }
      } finally {
        busy.delete(song.id);
      }
      if (!alive()) return;
      // Playback goes first: while a server song plays, the server gets more room.
      const { playing, queue, index } = usePlayer.getState();
      const serverPlaying = playing && isServerSong(queue[index]?.id ?? "");
      await wait(serverPlaying ? (fast ? PAUSE_FAST_PLAYING_MS : PAUSE_PLAYING_MS) : fast ? PAUSE_FAST_MS : PAUSE_MS);
    }
  };
  await Promise.all([worker(false), worker(true)]);
}

/** Mount once (App): measures in the background for as long as the app runs; the returned function stops it. */
export function watchServerSound(): () => void {
  const generation = ++session;
  wakeAll();
  // Each mount owns its start timer; a cancelled first mount must not block a later one.
  const start = window.setTimeout(() => void run(generation).catch(() => undefined), 20_000);
  return () => {
    window.clearTimeout(start);
    if (generation === session) { session++; wakeAll(); }
  };
}
