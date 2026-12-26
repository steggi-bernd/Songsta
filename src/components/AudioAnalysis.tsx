/**
 * One card for both analyses of a library (the user's pick A of 2026-12-04, canvas page "Feinschliff"):
 * tempo, key and energy (components/MediaAnalysis.tsx, for Klingt wie, mixes that flow and smooth
 * transitions) and the shared passages (components/PassageIndex.tsx, for Song DNA). Each says how far it
 * got on a thin line in the app's accent, with its own button or Done; one switch below has new songs
 * analysed by themselves. On the library pages and in Song DNA; Settings and Klingt wie keep the media
 * analysis' own card.
 */
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { AudioLines, AudioWaveform, Check, Pause, Play, RotateCcw } from "lucide-react";
import type { PassageSource } from "../../electron/passage-worker";
import { autoEnabled, passageChanged, setAutomatic } from "../lib/autoPassages";
import { fmtBytes, fmtDuration } from "../lib/format";
import { T, textLocale } from "../lib/i18n";
import { useSettings } from "../stores/settings";
import { Unmeasurable, useAnalysis } from "./MediaAnalysis";
import type { usePassageIndex } from "./PassageIndex";
import { Switch } from "./SettingsChrome";

type Tone = "run" | "paused" | "done";

/** How far an analysis got: the accent while it runs, a softer one once done, grey while paused. */
function Line({ done, total, tone, label }: { done: number; total: number; tone: Tone; label: string }) {
  const share = total > 0 ? Math.min(1, done / total) : 0;
  return (
    <span className="block h-1 rounded-full bg-ink-hi/[0.1] overflow-hidden" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
      <span
        className={`block h-full rounded-full transition-[width] duration-700 ${tone === "done" ? "bg-accent/55" : tone === "paused" ? "bg-ink-hi/40" : "bg-accent"}`}
        style={{ width: `${Math.round(share * 1000) / 10}%` }}
      />
    </span>
  );
}

const SMALL = "inline-flex h-[30px] shrink-0 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-semibold transition disabled:opacity-45";
const QUIET = `${SMALL} bg-ink-hi/[0.08] text-ink-hi hover:bg-ink-hi/[0.14]`;
const SOLID = `${SMALL} bg-primary text-on-primary hover:brightness-110`;

function DoneMark() {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[12.5px] font-bold text-[#b4e3c0]">
      <Check className="h-3.5 w-3.5" />
      {T("Done")}
    </span>
  );
}

function Row({ icon: Icon, title, count, line, note, end }: { icon: ComponentType<{ className?: string }>; title: string; count: string; line: ReactNode; note: string; end: ReactNode }) {
  return (
    <div className="flex items-center gap-3.5 py-3">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[calc(10px*var(--radius-scale))] bg-accent/[0.16] text-accent">
        <Icon className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline justify-between gap-x-3">
          <span className="text-[14.5px] font-bold text-ink-hi">{title}</span>
          <span className="whitespace-nowrap text-[12.5px] tabular-nums text-ink-dim">{count}</span>
        </span>
        <span className="mt-1.5 block">{line}</span>
        <span className="mt-1.5 block text-[12.5px] leading-snug text-ink-dim [overflow-wrap:anywhere]" aria-live="polite">
          {note}
        </span>
      </span>
      {end}
    </div>
  );
}

export function AudioAnalysis({ source, index }: { source: PassageSource; index: ReturnType<typeof usePassageIndex> }) {
  const a = useAnalysis();
  const startSound = useSettings((s) => s.startSoundAnalysis);
  const setSound = useSettings((s) => s.setSoundAnalysis);
  const { status, error, toggle } = index;
  const n = (v: number): string => v.toLocaleString(textLocale());

  // Whether this library's new songs get their passages by themselves (lib/autoPassages.ts).
  const [auto, setAuto] = useState(() => autoEnabled(source));
  useEffect(() => {
    const read = (): void => setAuto(autoEnabled(source));
    read();
    window.addEventListener(passageChanged, read);
    return () => window.removeEventListener(passageChanged, read);
  }, [source]);

  // Tempo, key and energy of this library's songs: the folders', or the server's.
  const mine = source === "local" ? a.local : a.server;
  const soundDone = mine.total > 0 && mine.done >= mine.total;
  const soundRuns = a.started && a.on && !soundDone;

  // The passages, and their pace while they run (for the time still to go). Done means whole: passages and
  // sound come from one decode, so a pass that only redoes the sound shows as running, not as finished.
  const passTotal = status?.total ?? 0;
  const passDone = status ? Math.min(passTotal, status.complete ?? status.indexed) : 0;
  const passFinished = passTotal > 0 && passDone >= passTotal;
  const pace = useRef<{ at: number; done: number }[]>([]);
  let passLeft = 0;
  if (status?.running) {
    const now = Date.now();
    const samples = pace.current;
    if (!samples.length || samples[samples.length - 1].done !== passDone) samples.push({ at: now, done: passDone });
    while (samples.length > 2 && now - samples[0].at > 120_000) samples.shift();
    const first = samples[0];
    const rate = samples.length > 1 && now - first.at > 8000 ? (passDone - first.done) / ((now - first.at) / 1000) : 0;
    if (rate > 0) passLeft = (passTotal - passDone) / rate;
  } else if (pace.current.length) pace.current = [];
  const left = Math.max(soundRuns ? a.left : 0, passLeft);

  // One switch for both: new songs measured, and their passages found, by themselves.
  const following = a.started && a.on && auto;
  const follow = (on: boolean): void => {
    if (on) {
      if (a.started) setSound(true);
      else startSound();
      setAutomatic(source, true);
      return;
    }
    setSound(false);
    setAutomatic(source, false);
    if (status?.running) void window.bytune?.stopPassages(source);
  };

  const soundEnd = soundDone ? (
    <DoneMark />
  ) : !mine.total ? null : !a.started ? (
    <button className={SOLID} onClick={() => { startSound(); if (!status?.running) void toggle(); }}>
      <Play className="h-3.5 w-3.5" />
      {T("Start")}
    </button>
  ) : (
    <button className={QUIET} onClick={() => { setSound(!a.on); if (!a.on && !status?.running) void toggle(); }}>
      {a.on ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
      {a.on ? T("Pause") : T("Go on")}
    </button>
  );
  const soundNote = !mine.total
    ? T("Nothing to measure yet: add music first.")
    : source === "local" && !a.ffmpeg && !soundDone
      ? T("Your folders' songs need FFmpeg (Settings → Library).")
      : !a.started && !soundDone
        ? T("{count} songs, about {time} the first time. After that, only new songs are measured.", { count: n(mine.total - mine.done), time: fmtDuration(a.left) })
        : T("For Song DNA, mixes that flow and smooth transitions");

  const retry = !status?.running && !!status?.failed && passDone + status.failed >= passTotal;
  const passEnd =
    passFinished && !status?.running ? (
      <DoneMark />
    ) : !passTotal ? null : (
      <button className={status?.running || passDone ? QUIET : SOLID} disabled={!!status?.busyElsewhere} onClick={() => void toggle()}>
        {status?.running ? <Pause className="h-3.5 w-3.5" /> : retry ? <RotateCcw className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        {status?.running ? T("Pause") : retry ? T("Try again") : passDone ? T("Go on") : T("Start")}
      </button>
    );
  const passNote =
    error ||
    (status?.running && status.currentTitle
      ? T("Analyzing {title}", { title: status.currentTitle })
      : status?.busyElsewhere
        ? T("Another library is being indexed.")
        : status?.failed
          ? T("{count} failed", { count: status.failed })
          : T(source === "local" ? "Index your local files once to recognize recordings and compare passages." : "Songsta streams each song once and saves its audio analysis on this computer."));

  return (
    <section className="rounded-[calc(16px*var(--radius-scale))] bg-ink-hi/[0.035] p-[18px] ring-1 ring-inset ring-ink-hi/[0.05]" aria-label={T("Analysis")}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-[16px] font-bold text-ink-hi">{T("Analysis")}</h2>
        {left > 0 && <span className="text-[12.5px] tabular-nums text-ink-dim">{T("{time} to go", { time: fmtDuration(left) })}</span>}
      </div>
      <Row
        icon={AudioLines}
        title={T("Tempo, key and energy")}
        count={mine.total ? T("{done} of {total}", { done: n(mine.done), total: n(mine.total) }) : ""}
        line={<Line done={mine.done} total={mine.total} tone={soundDone ? "done" : soundRuns ? "run" : "paused"} label={T("Tempo, key and energy")} />}
        note={soundNote}
        end={soundEnd}
      />
      {a.started && a.skipped > 0 && (
        <div className="-mt-1 pb-2 pl-[54px]">
          <Unmeasurable count={a.skipped} />
        </div>
      )}
      <Row
        icon={AudioWaveform}
        title={T("Shared passages")}
        count={status ? `${T("{done} of {total}", { done: n(passDone), total: n(passTotal) })}${status.bytes ? ` · ${fmtBytes(status.bytes)}` : ""}` : ""}
        line={<Line done={passDone} total={passTotal} tone={passFinished ? "done" : status?.running ? "run" : "paused"} label={T("Shared passages")} />}
        note={passNote}
        end={passEnd}
      />
      <div className="mt-1 flex items-center gap-3 border-t border-ink-hi/[0.06] pt-3">
        <span className="flex-1 text-[14px] font-semibold text-ink-hi">{T("Analyze new songs by themselves")}</span>
        <Switch checked={following} onChange={follow} label={T("Analyze new songs by themselves")} />
      </div>
    </section>
  );
}
