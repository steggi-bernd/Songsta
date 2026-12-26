/**
 * How far ahead a device plays when several play together: for one that still sounds behind the
 * others however close Songsta gets them, a receiver that works on the sound, say. Both ways, in steps.
 */
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Minus, Plus, X } from "lucide-react";
import { PLAY_AHEAD_MAX_MS, PLAY_AHEAD_STEP_MS } from "../lib/groupSync";
import { T } from "../lib/i18n";

export function playAheadText(ms: number): string {
  if (!ms) return T("On time");
  return ms > 0 ? T("{ms} ms earlier", { ms }) : T("{ms} ms later", { ms: -ms });
}

export function TimingDialog({
  name,
  ms,
  onSet,
  note,
  max = PLAY_AHEAD_MAX_MS,
  step = PLAY_AHEAD_STEP_MS,
  onClose,
}: {
  name: string;
  ms: number;
  onSet: (ms: number) => void;
  /** what comes of a change */
  note: string;
  max?: number;
  step?: number;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const to = (value: number): void => onSet(Math.max(-max, Math.min(max, value)));
  const stepButton = "grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink-hi/[0.08] text-ink-hi transition-colors hover:bg-ink-hi/[0.14] disabled:opacity-35";

  return createPortal(
    <div
      className="fixed inset-0 z-[115] grid place-items-center animate-fade-in"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="absolute inset-0 bg-black/55 backdrop-blur-[3px]" aria-hidden />
      <div role="dialog" aria-modal="true" aria-label={T("Timing of {device}", { device: name })} className="relative w-[min(400px,calc(100vw-48px))] rounded-2xl glass-strong p-5 animate-pop-in">
        <div className="flex items-start gap-2">
          <h2 className="min-w-0 flex-1 font-display text-lg font-bold tracking-tight text-ink-hi">{T("Timing of {device}", { device: name })}</h2>
          <button onClick={onClose} title={T("Close")} aria-label={T("Close")} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-ink-dim transition-colors hover:text-ink-hi">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-2 text-[13px] leading-snug text-ink-dim">
          {T("When several devices play together and {device} sounds behind the others, play it earlier. If it's ahead, play it later.", { device: name })}
        </p>

        <div className="mt-5 flex items-center gap-3">
          <button className={stepButton} onClick={() => to(ms - step)} disabled={ms <= -max} title={T("Later")} aria-label={T("Later")}>
            <Minus className="h-5 w-5" />
          </button>
          <p className="min-w-0 flex-1 text-center text-[17px] font-bold tabular-nums text-ink-hi" aria-live="polite">
            {playAheadText(ms)}
          </p>
          <button className={stepButton} onClick={() => to(ms + step)} disabled={ms >= max} title={T("Earlier")} aria-label={T("Earlier")}>
            <Plus className="h-5 w-5" />
          </button>
        </div>
        <div className="mt-1.5 flex justify-between px-1 text-[11px] font-bold uppercase tracking-[0.08em] text-ink-dim" aria-hidden>
          <span>{T("Later")}</span>
          <span>{T("Earlier")}</span>
        </div>

        <p className="mt-4 text-[12px] leading-snug text-ink-dim">{note}</p>
        {/* Always there, so nothing moves under the pointer after the first step. */}
        <button
          className="mt-3 h-9 w-full rounded-xl text-[13px] font-semibold text-ink-dim transition-colors enabled:hover:bg-ink-hi/[0.08] enabled:hover:text-ink-hi disabled:opacity-35"
          disabled={ms === 0}
          onClick={() => to(0)}
        >
          {T("Back to on time")}
        </button>
      </div>
    </div>,
    document.body
  );
}
