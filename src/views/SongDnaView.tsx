/**
 * Song DNA: where a song shares passages with others, one card per song (the user's pick of 2026-11-27:
 * mockup A, "Doppelstrang", with the "More with it" row of B). The song on top as a plain line with the
 * passages in the colours of the songs that share them; each related song a card with both songs as
 * strands, ribbons joining the passages, A/B in time and a way over into the other song. Pointed at, the
 * lines rise into the songs' waves. Below: the echo mix, the marks in the player, other takes, the family.
 * The engine is Codex's (electron/song-dna.ts); this page reads it through lib/songDna.ts.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Copy, Music2, Network, Pause, Play, Repeat, Sparkles } from "lucide-react";
import { Artwork } from "../components/primitives";
import { TrackGenreTags } from "../components/TrackGenreTags";
import { DoubleStrand, Strand } from "../components/SongStrand";
import { LibraryAudioAnalysis } from "../components/PassageIndex";
import { passageFinished } from "../lib/autoPassages";
import { familyOf, type DnaPassage, type DnaRelative, type FamilyMember } from "../lib/songDna";
import { fmtTime } from "../lib/format";
import { T } from "../lib/i18n";
import { useCatalog } from "../stores/catalog";
import { usePlayer } from "../stores/player";
import { useUI } from "../stores/ui";
import { DNA_COLORS, buildEchoMix, changeOver, loadDna, playEchoMix, useSongDna, type EchoLeg } from "../stores/songDna";
import type { Track } from "../types";

const FAINT = "#a1a1aa";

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

export function SongDnaView({ id }: { id?: string }) {
  const byId = useCatalog((s) => s.byId);
  const track = id ? byId.get(id) : undefined;
  const entry = useSongDna((s) => (id ? s.entries[id] : undefined));
  const navigate = useUI((s) => s.navigate);
  const [error, setError] = useState("");
  const [asked, setAsked] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const [faint, setFaint] = useState(false);
  const [takesOnly, setTakesOnly] = useState(false);
  const cards = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!id) return undefined;
    let live = true;
    setError("");
    setAsked(false);
    const ask = (): void => {
      void loadDna(id, true)
        .then(() => {
          if (live) setAsked(true);
        })
        .catch(() => {
          if (live) setError(T("Comparison failed"));
        });
    };
    ask();
    window.addEventListener(passageFinished, ask);
    return () => {
      live = false;
      window.removeEventListener(passageFinished, ask);
    };
  }, [id]);

  const relatives = useMemo(() => (entry?.relatives ?? []).filter((r) => byId.has(r.id)), [entry, byId]);
  const strong = useMemo(() => relatives.filter((r) => !r.weak), [relatives]);
  const weak = useMemo(() => relatives.filter((r) => r.weak), [relatives]);
  const colorOf = (r: DnaRelative): string => {
    const i = strong.indexOf(r);
    return i < 0 ? FAINT : DNA_COLORS[i % DNA_COLORS.length];
  };
  const takes = strong.filter((r) => r.kinship === "version");
  const open = openId ?? strong[0]?.id ?? null;

  if (!track) return <p className="text-ink-dim">{T("Select a library song first.")}</p>;
  const seconds = Math.max(track.duration, 1);
  const shown = takesOnly ? takes : strong;
  const ticks: number[] = [];
  const every = seconds > 480 ? 120 : 60;
  for (let t = 0; t < seconds - every * 0.4; t += every) ticks.push(t);

  return (
    <div className="pb-12">
      <div className="relative">
        <header className="flex items-end gap-5">
          <Artwork src={track.thumb} className="w-[104px] h-[104px] shrink-0 shadow-[0_14px_30px_rgba(0,0,0,0.45)]" />
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-extrabold uppercase tracking-[0.14em] text-accent">{T("Song DNA")}</p>
            <h1 className="font-display text-[40px] font-black leading-[1.05] tracking-tight text-ink-hi truncate">{track.title}</h1>
            <p className="text-[14px] text-ink-dim truncate">
              {[track.artist, track.album, fmtTime(track.duration)].filter(Boolean).join(" · ")}
            </p>
          {entry?.indexed && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {strong.length > 0 && (
                <span className="rounded-full bg-ink-hi/[0.07] px-3 py-1.5 text-[12.5px] font-semibold text-ink-hi/85 whitespace-nowrap">
                  {strong.length === 1 ? T("1 song with shared passages") : T("{count} songs with shared passages", { count: strong.length })}
                </span>
              )}
              <span className="rounded-full bg-ink-hi/[0.07] px-3 py-1.5 text-[12.5px] font-semibold text-ink-hi/85 whitespace-nowrap">
                {T("{count} songs compared", { count: entry.compared })}
              </span>
            </div>
          )}
          </div>
        </header>
      </div>

      {error && <p role="status" className="mt-6 text-ink-dim">{error}</p>}
      {!entry && !error && <p className="mt-6 text-ink-dim">{T("Comparing passages…")}</p>}
      {entry && !entry.indexed && (
        <div className="mt-6 space-y-4">
          <p className="text-ink-dim">{T("This song is waiting for audio analysis.")}</p>
          <LibraryAudioAnalysis source={id?.startsWith("jf:") ? "jf" : id?.startsWith("ss:") ? "ss" : "local"} />
        </div>
      )}
      {entry?.indexed && !relatives.length && asked && (
        <p className="mt-6 text-ink-dim">{T(entry.compared ? "No distinctive matching passage found." : "Index a second distinct song to compare passages.")}</p>
      )}

      {entry?.indexed && strong.length > 0 && (
        <section className="mt-7" aria-label={T("Matching passages")}>
          <h2 className="text-[13px] font-extrabold uppercase tracking-[0.1em] text-ink-hi/45">
            {T("Where “{title}” is like other songs", { title: track.title })}
          </h2>
          <div className="mt-9">
            <Strand
              track={track}
              seconds={seconds}
              height={46}
              spans={strong.flatMap((r) => r.passages.map((p) => ({ from: p.a, length: p.length, color: colorOf(r), lit: pointed === r.id })))}
            >
              {strong.flatMap((r) =>
                r.passages.map((p, i) => {
                  const other = byId.get(r.id);
                  return (
                    <button
                      key={`${r.id}:${i}`}
                      onPointerEnter={() => setPointed(r.id)}
                      onPointerLeave={() => setPointed(null)}
                      onClick={() => {
                        setOpenId(r.id);
                        cards.current?.querySelector(`[data-relative="${CSS.escape(r.id)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
                      }}
                      title={`${other?.title ?? ""} · ${fmtTime(p.a)}`}
                      className="absolute -top-8 w-[22px] h-[22px] -translate-x-1/2 rounded-[5px] overflow-hidden transition-transform hover:scale-110"
                      style={{ left: `${((p.a + p.length / 2) / seconds) * 100}%`, boxShadow: `0 0 0 2px ${colorOf(r)}` }}
                    >
                      {other?.thumb ? <img src={other.thumb} alt="" className="w-full h-full object-cover" /> : <span className="block w-full h-full" style={{ background: colorOf(r) }} />}
                    </button>
                  );
                })
              )}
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

          <div ref={cards} className="mt-6 flex flex-col gap-2.5">
            {takesOnly && (
              <button onClick={() => setTakesOnly(false)} className="self-start rounded-full bg-accent/[0.14] px-3 py-1.5 text-[12.5px] font-bold text-accent hover:bg-accent/[0.24]">
                {T("Show all")}
              </button>
            )}
            {shown.map((r) => (
              <RelativeCard
                key={r.id}
                song={track}
                relative={r}
                other={byId.get(r.id) as Track}
                color={colorOf(r)}
                open={open === r.id}
                lit={pointed === r.id}
                onToggle={() => setOpenId(open === r.id ? "" : r.id)}
                onOpenDna={() => navigate({ name: "songdna", param: r.id })}
              />
            ))}
            {!takesOnly && weak.length > 0 && (
              <>
                <button onClick={() => setFaint(!faint)} className="self-start flex items-center gap-1.5 mx-1 mt-1 text-[12.5px] text-ink-hi/45 hover:text-ink-hi/75">
                  {faint ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                  {faint ? T("Hide the faint ones") : weak.length === 1 ? T("1 more with a faint likeness") : T("{count} more with a faint likeness", { count: weak.length })}
                </button>
                {faint &&
                  weak.map((r) => (
                    <RelativeCard
                      key={r.id}
                      song={track}
                      relative={r}
                      other={byId.get(r.id) as Track}
                      color={FAINT}
                      open={open === r.id}
                      lit={false}
                      onToggle={() => setOpenId(open === r.id ? "" : r.id)}
                      onOpenDna={() => navigate({ name: "songdna", param: r.id })}
                    />
                  ))}
              </>
            )}
          </div>

          <MoreWithIt song={track} strong={strong} takes={takes} colorOf={colorOf} onTakes={() => setTakesOnly(true)} />
        </section>
      )}

      {entry?.indexed && (
        <div className="mt-10">
          <LibraryAudioAnalysis source={id?.startsWith("jf:") ? "jf" : id?.startsWith("ss:") ? "ss" : "local"} />
        </div>
      )}
      <div className="mt-6">
        <TrackGenreTags track={track} recording={track} indexed={!!entry?.indexed} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ one related song */

function RelativeCard({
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
  const links = r.passages.map((p, i) => ({ a: p.a, b: p.b, length: p.length, color, lit: open ? i === chosen : undefined }));
  return (
    <div
      data-relative={r.id}
      className={`dna-card rounded-[14px] px-4 py-3 transition-colors ${open ? "bg-ink-hi/[0.065] ring-1 ring-inset ring-ink-hi/[0.09]" : lit ? "bg-ink-hi/[0.06]" : "bg-ink-hi/[0.035] hover:bg-ink-hi/[0.05]"}`}
    >
      <div className="flex items-center gap-3.5 min-w-0 cursor-pointer select-none" onClick={onToggle}>
        <Artwork src={other.thumb} className={`${open ? "w-[52px] h-[52px]" : "w-11 h-11"} shrink-0`} />
        <div className={`min-w-0 flex-1 ${open ? "" : "max-w-[300px]"}`}>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onOpenDna();
            }}
            title={T("Open its Song DNA")}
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
        {!open && <span className="flex-1" />}
        {!open && (
          <DoubleStrand
            className="dna-mini w-[170px] shrink-0"
            upper={song}
            lower={other}
            upperSeconds={Math.max(song.duration, 1)}
            lowerSeconds={Math.max(other.duration, 1)}
            links={links}
            height={34}
            row={9}
          />
        )}
        <span className="shrink-0 text-right text-[12.5px] text-ink-hi/80 tabular-nums whitespace-nowrap">{passagesText(r)}</span>
        <Meter level={r.level} color={color} />
        {open ? <ChevronDown className="w-4 h-4 text-ink-hi/40 shrink-0" /> : <ChevronRight className="w-4 h-4 text-ink-hi/40 shrink-0" />}
      </div>
      {open && passage && (
        <div className="animate-fade-in">
          <div className="mt-5 mb-1 px-0.5">
            <div className="flex justify-between text-[11px] font-bold text-ink-hi/55">
              <span className="truncate">{song.title}</span>
              <span className="font-normal text-ink-hi/40 tabular-nums">{fmtTime(song.duration)}</span>
            </div>
            <DoubleStrand
              className="my-1.5"
              upper={song}
              lower={other}
              upperSeconds={Math.max(song.duration, 1)}
              lowerSeconds={Math.max(other.duration, 1)}
              links={links}
              height={96}
              row={26}
              onLink={choose}
            />
            <div className="flex justify-between text-[11px] font-bold text-ink-hi/55">
              <span className="truncate">{other.title}</span>
              <span className="font-normal text-ink-hi/40 tabular-nums">{fmtTime(other.duration)}</span>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="mr-1 text-[11px] font-extrabold uppercase tracking-[0.1em] text-ink-hi/45">{T("Passages")}</span>
            {r.passages.map((p, i) => (
              <button
                key={i}
                onClick={() => choose(i)}
                aria-pressed={i === chosen}
                className="rounded-lg px-2.5 py-1 text-[12px] font-semibold text-ink-hi/90 tabular-nums transition-colors"
                style={i === chosen ? { background: `${color}1f`, boxShadow: `inset 0 0 0 1.5px ${color}` } : { background: "rgb(var(--ink-hi) / 0.06)" }}
              >
                {fmtTime(p.a)}–{fmtTime(p.a + p.length)} <span className="text-ink-hi/45">↔</span> {fmtTime(p.b)}–{fmtTime(p.b + p.length)}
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
  const origin = useRef<string>();
  const serial = useRef(0);
  const offset = useRef(0);
  const looping = useRef(loop);
  looping.current = loop;

  function stop(): void {
    serial.current++;
    if (preview.current) {
      preview.current.pause();
      preview.current.removeAttribute("src");
      preview.current.load();
      preview.current = undefined;
    }
    const s = usePlayer.getState();
    if (origin.current && s.queue[s.index]?.id === origin.current && !s.playing) s.setPlaying(true);
    origin.current = undefined;
    setSide(undefined);
  }
  useEffect(() => () => stop(), []);
  // Another passage chosen: what played was the old one.
  useEffect(() => stop(), [passage.a, passage.b, other.id]);

  async function listen(target: "A" | "B"): Promise<void> {
    const token = ++serial.current;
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
      const start = target === "A" ? passage.a : passage.b;
      offset.current = start;
      audio.volume = p.muted ? 0 : p.volume;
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

function MoreWithIt({
  song,
  strong,
  takes,
  colorOf,
  onTakes,
}: {
  song: Track;
  strong: DnaRelative[];
  takes: DnaRelative[];
  colorOf: (r: DnaRelative) => string;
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

  const marks = strong.flatMap((r) => r.passages.map((p) => ({ from: p.a, length: p.length, color: colorOf(r) })));
  const seconds = Math.max(song.duration, 1);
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
      {/* Four in a row when there's room, two by two on a half-screen page. */}
      <div className="mt-3 grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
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
          {head(<Music2 className="w-4 h-4" />, "#4ade80", T("In the player"))}
          <p className="text-[12.5px] leading-snug text-ink-dim">
            {T("The passages show as marks on the seek bar. While one plays, the player says what it's like, and a click changes over.")}
          </p>
          <div className="relative mt-auto h-[18px]" aria-hidden>
            <span className="absolute inset-x-0 top-[7px] h-1 rounded-full bg-ink-hi/[0.14]" />
            {marks.map((m, i) => (
              <span
                key={i}
                className="absolute top-[3px] h-3 rounded-[3px] opacity-90"
                style={{ left: `${(m.from / seconds) * 100}%`, width: `${Math.max(1.2, (m.length / seconds) * 100)}%`, background: m.color }}
              />
            ))}
          </div>
        </div>
        <div className={card}>
          {head(<Copy className="w-4 h-4" />, "#fbbf24", T("Other takes"))}
          <p className="text-[12.5px] leading-snug text-ink-dim">
            {T("When almost the whole song matches, it's probably the same song in another take (live, demo, remaster).")}
          </p>
          <div className="mt-auto">
            {takes.length ? (
              <button className={button} onClick={onTakes}>
                {T("Show {count}", { count: takes.length })} <ChevronRight className="w-3 h-3" />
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
    <button onClick={onOpen} title={T("Open its Song DNA")} className="flex items-center gap-2.5 rounded-xl bg-ink-hi/[0.05] hover:bg-ink-hi/[0.09] pl-1.5 pr-3 py-1.5 text-left transition-colors max-w-[280px]">
      <Artwork src={track.thumb} className="w-9 h-9 shrink-0" />
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-bold text-ink-hi">{track.title}</span>
        <span className="block truncate text-[11.5px] text-ink-dim">{via?.length ? T("via {title}", { title: via.join(", ") }) : track.artist}</span>
      </span>
    </button>
  );
}
