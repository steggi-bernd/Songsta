/**
 * Song DNA's parts: where a song shares passages with others, one card per song (the user's pick of
 * 2026-11-27: mockup A, "Doppelstrang", with the "More with it" row of B), A/B in time and a way over into
 * the other song. Since mockup E (the user's own page, 2026-12-04) they live in Klingt wie
 * (views/SoundsLikeView.tsx): the passages under "<song> klingt wie", the cards closed without the little
 * double strand, and no marks on the seek bar any more. The engine is Codex's (electron/song-dna.ts); it's
 * read through lib/songDna.ts and stores/songDna.ts.
 */
import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Copy, Network, Pause, Play, Repeat, Sparkles } from "lucide-react";
import { Artwork } from "../components/primitives";
import { Strand } from "../components/SongStrand";
import { followPlayerVolume, replayGain } from "../lib/audioVolume";
import { followPreviewOutput } from "../lib/previewOutput";
import { familyOf, type DnaPassage, type DnaRelative, type FamilyMember } from "../lib/songDna";
import { fmtTime } from "../lib/format";
import { T } from "../lib/i18n";
import { useCatalog } from "../stores/catalog";
import { usePlayer } from "../stores/player";
import { useSettings } from "../stores/settings";
import { useUI } from "../stores/ui";
import { buildEchoMix, changeOver, loadDna, playEchoMix, useSongDna, type EchoLeg } from "../stores/songDna";
import type { Track } from "../types";

/** A faint likeness's colour, on the strand and its card. */
export const FAINT = "#a1a1aa";

function kinshipText(r: DnaRelative): string {
  switch (r.kinship) {
    case "version":
      return T("Probably another take");
    case "transposed": {
      const n = Math.abs(r.shift);
      if (r.shift > 0) return n === 1 ? T("Same melody, 1 semitone higher") : T("Same melody, {count} semitones higher", { count: n });
      return n === 1 ? T("Same melody, 1 semitone lower") : T("Same melody, {count} semitones lower", { count: n });
    }
    case "album":
      return T("A motif that returns on the same album");
    case "long":
      return T("One long shared passage");
    default:
      return T("A similar run of notes");
  }
}

const passagesText = (r: DnaRelative): string =>
  `${r.passages.length === 1 ? T("1 passage") : T("{count} passages", { count: r.passages.length })} · ${Math.round(r.shared)} s`;

function Meter({ level, color }: { level: number; color: string }) {
  return (
    <span className="inline-flex items-end gap-[2px] shrink-0" aria-hidden>
      {[0, 1, 2, 3, 4].map((i) => (
        <span key={i} className="block w-1 rounded-[1px]" style={{ height: 6 + i * 3, background: i < level ? color : "rgb(var(--ink-hi) / 0.14)" }} />
      ))}
    </span>
  );
}

/* ------------------------------------------------------------ one related song */

export function RelativeCard({
  song,
  relative: r,
  other,
  color,
  open,
  lit,
  onToggle,
  onOpenDna,
}: {
  song: Track;
  relative: DnaRelative;
  other: Track;
  color: string;
  open: boolean;
  lit: boolean;
  onToggle: () => void;
  onOpenDna: () => void;
}) {
  const [chosen, choose] = useState(0);
  const passage = r.passages[Math.min(chosen, r.passages.length - 1)];
  const seconds = Math.max(song.duration, 1);
  const every = seconds > 480 ? 120 : 60;
  const ticks: number[] = [];
  for (let t = 0; t < seconds - every * 0.4; t += every) ticks.push(t);
  return (
    <div
      data-relative={r.id}
      className={`dna-card rounded-[14px] px-4 py-3 transition-colors ${open ? "bg-ink-hi/[0.065] ring-1 ring-inset ring-ink-hi/[0.09]" : lit ? "bg-ink-hi/[0.06]" : "bg-ink-hi/[0.035] hover:bg-ink-hi/[0.05]"}`}
    >
      <div className="flex items-center gap-3.5 min-w-0 cursor-pointer select-none" onClick={onToggle}>
        <Artwork src={other.thumb} className={`${open ? "w-[52px] h-[52px]" : "w-11 h-11"} shrink-0`} />
        <div className={`min-w-0 flex-1 ${open ? "" : "dna-who"}`}>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onOpenDna();
            }}
            title={T("Sounds like {title}", { title: other.title })}
            className="block max-w-full truncate text-left text-[15px] font-bold text-ink-hi hover:underline"
          >
            {other.title}
          </button>
          <div className="truncate text-[12.5px] text-ink-dim mt-0.5">{[other.artist, other.album].filter(Boolean).join(" · ")}</div>
          <span className="dna-tag-below mt-1.5 max-w-full truncate rounded-full px-2.5 py-0.5 text-[11.5px] font-bold" style={{ background: `${color}22`, color }}>
            {kinshipText(r)}
          </span>
        </div>
        <span className="dna-tag-inline max-w-[40%] shrink-0 truncate rounded-full px-2.5 py-1 text-[12px] font-bold" style={{ background: `${color}22`, color }}>
          {kinshipText(r)}
        </span>
        {!open && <span className="dna-spacer flex-1" />}
        <span className="shrink-0 text-right text-[12.5px] text-ink-hi/80 tabular-nums whitespace-nowrap">{passagesText(r)}</span>
        <Meter level={r.level} color={color} />
        {open ? <ChevronDown className="w-4 h-4 text-ink-hi/40 shrink-0" /> : <ChevronRight className="w-4 h-4 text-ink-hi/40 shrink-0" />}
      </div>
      {open && passage && (
        <div className="animate-fade-in">
          {/* Only this song (the user's pick C, 2026-12-04: the double strand's crossing ribbons were too
              busy): the chosen passage in full colour, the others faded, with no ring round it and no
              numbers (the user, the same evening). Where each passage is in the other song, the chips say
              in words. The wave rises only when pointed at, as on every strand (the user's choice). A
              passage on the strand is chosen by clicking it, as its chip is. */}
          <div className="mt-5 mb-1 px-0.5">
            <div className="flex justify-between text-[11px] font-bold text-ink-hi/55">
              <span className="truncate">{song.title}</span>
              <span className="font-normal text-ink-hi/40 tabular-nums">{fmtTime(song.duration)}</span>
            </div>
            <Strand
              className="mt-2"
              track={song}
              seconds={seconds}
              height={48}
              spans={r.passages.map((p, i) => ({ from: p.a, length: p.length, color: i === chosen ? color : `${color}66`, lit: i === chosen }))}
            >
              {r.passages.map((p, i) => (
                <button
                  key={i}
                  onClick={() => choose(i)}
                  title={`${fmtTime(p.a)}–${fmtTime(p.a + p.length)}`}
                  aria-label={`${fmtTime(p.a)}–${fmtTime(p.a + p.length)}`}
                  aria-pressed={i === chosen}
                  className="absolute inset-y-0"
                  style={{ left: `${(p.a / seconds) * 100}%`, width: `max(12px, ${(p.length / seconds) * 100}%)` }}
                />
              ))}
            </Strand>
            <div className="relative h-5 mt-1.5 text-[11px] text-ink-hi/40 tabular-nums">
              {ticks.map((t) => (
                <span key={t} className="absolute -translate-x-1/2 first:translate-x-0" style={{ left: `${(t / seconds) * 100}%` }}>
                  {fmtTime(t)}
                </span>
              ))}
              <span className="absolute right-0">{fmtTime(seconds)}</span>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="mr-1 text-[11px] font-extrabold uppercase tracking-[0.1em] text-ink-hi/45">{T("Passages")}</span>
            {r.passages.map((p, i) => (
              <button
                key={i}
                onClick={() => choose(i)}
                aria-pressed={i === chosen}
                className="inline-flex max-w-full items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-semibold text-ink-hi/90 tabular-nums transition-colors"
                style={i === chosen ? { background: `${color}1f`, boxShadow: `inset 0 0 0 1.5px ${color}` } : { background: "rgb(var(--ink-hi) / 0.06)" }}
              >
                <span className="shrink-0">
                  {fmtTime(p.a)}–{fmtTime(p.a + p.length)}
                </span>
                <span className="min-w-0 truncate text-ink-hi/45">{T("in “{title}” at", { title: other.title })}</span>
                <span className="shrink-0">{fmtTime(p.b)}</span>
              </button>
            ))}
          </div>
          <Compare song={song} other={other} passage={passage} />
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ A/B */

/**
 * Both songs at the passage, one at a time: A and B change over in time (the loop's phase carries across),
 * so the likeness is heard rather than read. Codex's preview, kept: the player pauses meanwhile and goes
 * on afterwards. "Loop" keeps to the passage; off, it plays on past it.
 */
function Compare({ song, other, passage }: { song: Track; other: Track; passage: DnaPassage }) {
  const [side, setSide] = useState<"A" | "B">();
  const [loop, setLoop] = useState(true);
  const [error, setError] = useState("");
  const preview = useRef<HTMLAudioElement>();
  const releaseVolume = useRef<() => void>();
  const output = useRef<ReturnType<typeof followPreviewOutput>>();
  const pending = useRef(false);
  const origin = useRef<string>();
  const serial = useRef(0);
  const offset = useRef(0);
  const looping = useRef(loop);
  looping.current = loop;

  function stop(resume = true): void {
    serial.current++;
    pending.current = false;
    output.current?.release();
    output.current = undefined;
    releaseVolume.current?.();
    releaseVolume.current = undefined;
    if (preview.current) {
      preview.current.pause();
      preview.current.removeAttribute("src");
      preview.current.load();
      preview.current = undefined;
    }
    const wasPlaying = origin.current;
    origin.current = undefined;
    const s = usePlayer.getState();
    if (resume && wasPlaying && s.queue[s.index]?.id === wasPlaying && !s.playing) s.setPlaying(true);
    setSide(undefined);
  }
  useEffect(() => {
    const off = usePlayer.subscribe((state, before) => {
      if (!preview.current && !pending.current) return;
      if ((state.playing && !before.playing) || state.queue[state.index]?.id !== before.queue[before.index]?.id) stop(false);
    });
    return () => { off(); stop(); };
  }, []);
  // Another passage chosen: what played was the old one.
  useEffect(() => stop(), [passage.a, passage.b, passage.length, song.id, other.id]);
  // While the card is open, the passage scan gives way on the server's line, so a press doesn't wait
  // behind it (the user, 2026-12-04: previews loaded slowly while the scan ran; electron/server-line.ts).
  useEffect(() => {
    let timer: number | undefined;
    const hold = (): void => {
      window.bytune?.holdServerLine?.();
      timer = window.setTimeout(hold, 10_000);
    };
    hold();
    return () => window.clearTimeout(timer);
  }, []);

  async function listen(target: "A" | "B"): Promise<void> {
    const token = ++serial.current;
    pending.current = true;
    const old = preview.current;
    const along = old && !old.paused ? Math.max(0, old.currentTime - offset.current) : 0;
    const phase = looping.current ? along % passage.length : along;
    old?.pause();
    setError("");
    try {
      const url = await window.bytune?.localTrackUrl(target === "A" ? song.id : other.id);
      if (serial.current !== token) return;
      if (!url) throw Error();
      const p = usePlayer.getState();
      if (p.playing) {
        origin.current = p.queue[p.index]?.id;
        p.setPlaying(false);
      }
      const audio = old ?? new Audio();
      preview.current = audio;
      if (!old) output.current = followPreviewOutput(audio, useSettings);
      releaseVolume.current?.();
      const track = target === "A" ? song : other;
      releaseVolume.current = followPlayerVolume(audio, usePlayer, {
        getGain: () => replayGain(track, useSettings.getState()),
        subscribe: (update) => useSettings.subscribe((settings, before) => {
          if (settings.replayGainMode !== before.replayGainMode || settings.replayGainTarget !== before.replayGainTarget) update();
        }),
      });
      const start = target === "A" ? passage.a : passage.b;
      offset.current = start;
      audio.src = url;
      audio.currentTime = start + phase;
      audio.ontimeupdate = () => {
        if (looping.current && audio.currentTime >= start + passage.length) audio.currentTime = start;
      };
      audio.onended = () => {
        if (serial.current === token) stop();
      };
      audio.onerror = () => {
        if (serial.current === token) {
          stop();
          setError(T("Preview unavailable"));
        }
      };
      await output.current?.ready();
      if (serial.current !== token) return;
      pending.current = false;
      await audio.play();
      if (serial.current === token) setSide(target);
    } catch {
      if (serial.current === token) {
        stop();
        setError(T("Preview unavailable"));
      }
    }
  }

  const pill = "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-bold whitespace-nowrap transition-colors";
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-2">
      <span className="inline-flex rounded-full bg-ink-hi/[0.07] p-[3px] gap-0.5" role="group" aria-label={T("Compare passages")}>
        {(["A", "B"] as const).map((k) => (
          <button
            key={k}
            onClick={() => (side === k ? stop() : void listen(k))}
            aria-pressed={side === k}
            className={`${pill} ${side === k ? "bg-ink-hi text-surface" : "text-ink-hi/85 hover:bg-ink-hi/[0.08]"}`}
          >
            {side === k ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            {k} · <span className="max-w-[160px] truncate">{k === "A" ? song.title : other.title}</span>
          </button>
        ))}
      </span>
      <button onClick={() => setLoop(!loop)} aria-pressed={loop} className={`${pill} ${loop ? "bg-ink-hi/[0.14] text-ink-hi" : "bg-ink-hi/[0.06] text-ink-hi/60"}`}>
        <Repeat className="w-3.5 h-3.5" />
        {T("Loop")}
      </button>
      <button
        onClick={() => {
          stop();
          changeOver(other, passage.b);
        }}
        className={`${pill} bg-ink-hi/[0.1] text-ink-hi hover:bg-ink-hi/[0.16]`}
      >
        {T("Go on listening from here")}
      </button>
      <span className="flex-1" />
      <span className="text-[12.5px] text-ink-hi/40">{error || T("A/B changes in time, at the same spot")}</span>
    </div>
  );
}

/* ------------------------------------------------------------ more with it */

export function MoreWithIt({
  song,
  strong,
  takes,
  onTakes,
}: {
  song: Track;
  strong: DnaRelative[];
  /** how many other takes the page shows (its own section) */
  takes: number;
  onTakes: () => void;
}) {
  const byId = useCatalog((s) => s.byId);
  const mix = useSongDna((s) => s.mix);
  const [building, setBuilding] = useState<number | null>(null);
  const [legs, setLegs] = useState<EchoLeg[] | null>(null);
  const [family, setFamily] = useState<FamilyMember[] | null>(null);
  const [looking, setLooking] = useState<string | null>(null);
  const navigate = useUI((s) => s.navigate);
  const playing = !!mix && mix.legs[0]?.id === song.id;

  async function startMix(): Promise<void> {
    setBuilding(1);
    const found = await buildEchoMix(song.id, (n) => setBuilding(n));
    setBuilding(null);
    setLegs(found);
    if (found.length > 1) playEchoMix(found);
  }

  async function showFamily(): Promise<void> {
    const second = new Map<string, DnaRelative[]>();
    for (const r of strong) {
      setLooking(byId.get(r.id)?.title ?? "");
      const entry = await loadDna(r.id).catch(() => null);
      if (entry) second.set(r.id, entry.relatives);
    }
    setLooking(null);
    setFamily(familyOf(song.id, strong, second).filter((m) => byId.has(m.id)));
  }

  const button = "inline-flex items-center gap-1.5 rounded-full bg-ink-hi/[0.1] px-3 py-1.5 text-[12.5px] font-bold text-ink-hi hover:bg-ink-hi/[0.16] transition-colors whitespace-nowrap disabled:opacity-50";
  const card = "min-w-0 rounded-[14px] bg-ink-hi/[0.045] p-3.5 flex flex-col gap-2";
  const head = (icon: React.ReactNode, color: string, title: string) => (
    <span className="flex items-center gap-2">
      <span className="grid w-[30px] h-[30px] place-items-center rounded-[9px]" style={{ background: `${color}26`, color }}>
        {icon}
      </span>
      <b className="text-[14px] font-extrabold text-ink-hi">{title}</b>
    </span>
  );
  const direct = family?.filter((m) => m.depth === 1) ?? [];
  const corner = family?.filter((m) => m.depth === 2) ?? [];

  return (
    <section className="mt-9" aria-label={T("More with it")}>
      <h2 className="text-[13px] font-extrabold uppercase tracking-[0.1em] text-ink-hi/45">{T("More with it")}</h2>
      {/* Three in a row when there's room, fewer on a half-screen page. */}
      <div className="mt-3 grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))" }}>
        <div className={card}>
          {head(<Sparkles className="w-4 h-4" />, "#a78bfa", T("Echo mix"))}
          <p className="text-[12.5px] leading-snug text-ink-dim">{T("A mix that wanders from song to song over shared passages, changing over right there.")}</p>
          <div className="mt-auto flex items-center gap-1">
            {(legs ?? []).slice(0, 5).map((l) => (
              <Artwork key={l.id} src={byId.get(l.id)?.thumb} className="w-[26px] h-[26px] shrink-0" />
            ))}
            <span className="flex-1" />
            {building !== null ? (
              <span className="text-[12px] text-ink-dim">{T("Finding the way… {count} songs", { count: building })}</span>
            ) : legs && legs.length < 2 ? (
              <span className="text-[12px] text-ink-dim">{T("No way on from this song yet.")}</span>
            ) : (
              <button className={button} onClick={() => void startMix()}>
                <Play className="w-3 h-3 fill-current" />
                {playing ? T("Playing: {count} songs", { count: mix?.legs.length ?? 0 }) : T("Start the mix")}
              </button>
            )}
          </div>
        </div>
        <div className={card}>
          {head(<Copy className="w-4 h-4" />, "#fbbf24", T("Other takes"))}
          <p className="text-[12.5px] leading-snug text-ink-dim">
            {T("When almost the whole song matches, it's probably the same song in another take (live, demo, remaster).")}
          </p>
          <div className="mt-auto">
            {takes ? (
              <button className={button} onClick={onTakes}>
                {T("Show {count}", { count: takes })} <ChevronRight className="w-3 h-3" />
              </button>
            ) : (
              <span className="text-[12px] text-ink-dim">{T("None found for this song")}</span>
            )}
          </div>
        </div>
        <div className={card}>
          {head(<Network className="w-4 h-4" />, "#60a5fa", T("Family"))}
          <p className="text-[12.5px] leading-snug text-ink-dim">{T("Songs linked over shared passages, also over a corner: the relatives of its relatives.")}</p>
          <div className="mt-auto">
            {looking !== null ? (
              <span className="text-[12px] text-ink-dim">{T("Looking at {title}…", { title: looking })}</span>
            ) : (
              <button className={button} onClick={() => void showFamily()} disabled={!strong.length}>
                {T("Show the family")} <ChevronRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      </div>
      {family && (
        <div className="mt-4 rounded-[14px] bg-ink-hi/[0.035] p-4 animate-fade-in">
          <h3 className="text-[15px] font-bold text-ink-hi">{T("Family of “{title}”", { title: song.title })}</h3>
          <p className="mt-3 text-[11px] font-extrabold uppercase tracking-[0.1em] text-ink-hi/45">{T("Directly")}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {direct.map((m) => (
              <FamilyChip key={m.id} track={byId.get(m.id)} onOpen={() => navigate({ name: "songdna", param: m.id })} />
            ))}
          </div>
          <p className="mt-4 text-[11px] font-extrabold uppercase tracking-[0.1em] text-ink-hi/45">{T("Over a corner")}</p>
          {corner.length ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {corner.map((m) => (
                <FamilyChip
                  key={m.id}
                  track={byId.get(m.id)}
                  via={m.via.map((v) => byId.get(v)?.title ?? "").filter(Boolean)}
                  onOpen={() => navigate({ name: "songdna", param: m.id })}
                />
              ))}
            </div>
          ) : (
            <p className="mt-2 text-[12.5px] text-ink-dim">{T("No relatives over a corner yet.")}</p>
          )}
        </div>
      )}
    </section>
  );
}

function FamilyChip({ track, via, onOpen }: { track?: Track; via?: string[]; onOpen: () => void }) {
  if (!track) return null;
  return (
    <button onClick={onOpen} title={T("Sounds like {title}", { title: track.title })} className="flex items-center gap-2.5 rounded-xl bg-ink-hi/[0.05] hover:bg-ink-hi/[0.09] pl-1.5 pr-3 py-1.5 text-left transition-colors max-w-[280px]">
      <Artwork src={track.thumb} className="w-9 h-9 shrink-0" />
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-bold text-ink-hi">{track.title}</span>
        <span className="block truncate text-[11.5px] text-ink-dim">{via?.length ? T("via {title}", { title: via.join(", ") }) : track.artist}</span>
      </span>
    </button>
  );
}
