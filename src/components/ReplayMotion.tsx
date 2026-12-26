/**
 * Replay's movement (src/replay.css): a slide knows when it's on screen, and what's in it fades in then,
 * bars grow, numbers count up. Quiet on purpose (the user, 2026-12-24): nothing flies, swings or covers the
 * page in colour. With "Reduce animation", or the system's own setting, everything is simply there.
 */
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useSettings } from "../stores/settings";
import "../replay.css";

const Stage = createContext({ on: true, live: false });

const systemCalm = (): boolean => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Whether things may move here. */
export function useLively(): boolean {
  return !useSettings((s) => s.reduceAnimation) && !systemCalm();
}

/** A slide is all there soon: its parts come one after another, but close together. */
const soon = (delay: number): number => Math.round(Math.min(400, delay * 0.35));
/** When a part comes in after its slide; what's given is the order, in ms as if there were time. */
export const enter = (delay: number): CSSProperties => ({ "--d": `${soon(delay)}ms` }) as CSSProperties;

/** What stays free over and under a slide's content at the least. */
const TIGHT = 12;

/**
 * One part of Replay: as tall as the panel shows, its content in the middle; only what needs more than that
 * (a low window, both side panels open) makes its slide taller, so nothing is cut off. Replay pages from one
 * to the next (lib/slidePaging.ts), so one turn of the wheel goes to the next part.
 */
export function Slide({ height, pad, className = "", back, children }: { height: number; pad: number; className?: string; back?: ReactNode; children: ReactNode }) {
  const live = useLively();
  const ref = useRef<HTMLElement>(null);
  const [on, setOn] = useState(false);
  const inside = useRef<HTMLDivElement>(null);
  const [need, setNeed] = useState(0);
  // After every change of what's in it. Measured at the usual height, on the inside only: the page keeps its length.
  useLayoutEffect(() => {
    const el = inside.current;
    const [first, last] = [el?.firstElementChild, el?.lastElementChild] as (HTMLElement | null | undefined)[];
    if (!el || !first || !last) return;
    if (need) el.style.height = `${height}px`;
    const content = last.offsetTop + last.offsetHeight - first.offsetTop;
    if (need) el.style.height = "";
    const wanted = content > height - TIGHT * 2 ? Math.ceil(content + pad * 2) : 0;
    if (wanted !== need) setNeed(wanted);
  });
  useEffect(() => {
    const el = ref.current;
    if (!el || !live) return;
    // In from a third of it on, out when none of it is left: turning back plays it again.
    const seen = new IntersectionObserver(
      (entries) => {
        const last = entries[entries.length - 1];
        // (Of a slide taller than the panel it's a third of what the panel shows.)
        const whole = Math.min(last.boundingClientRect.height, last.rootBounds?.height ?? Infinity);
        if (last.intersectionRect.height >= whole * 0.33) setOn(true);
        else if (!last.isIntersecting) setOn(false);
      },
      { root: document.getElementById("view-scroll"), threshold: [0, 0.1, 0.2, 0.34, 0.5] }
    );
    seen.observe(el);
    return () => seen.disconnect();
  }, [live]);
  const stage = useMemo(() => ({ on: on || !live, live }), [on, live]);
  return (
    <section ref={ref} data-slide="" data-on={on && live ? "" : undefined} className={`relative overflow-hidden ${live ? "rp-live" : ""} ${className}`} style={{ height: need || height }}>
      <Stage.Provider value={stage}>
        {back}
        <div ref={inside} className="relative h-full page-pad flex flex-col justify-center" style={{ paddingTop: pad, paddingBottom: pad }}>
          {children}
        </div>
      </Stage.Provider>
    </section>
  );
}

const slowing = (t: number): number => 1 - Math.pow(1 - t, 3);

/** A number that counts up when its slide comes, and on to a new one from where it stands. */
export function CountUp({ value, format, delay = 0, duration = 800 }: { value: number; format: (value: number) => string; delay?: number; duration?: number }) {
  const { on, live } = useContext(Stage);
  const [at, setAt] = useState(live ? 0 : value);
  const from = useRef(0);
  useEffect(() => {
    if (!live) return;
    if (!on) {
      from.current = 0;
      setAt(0);
      return;
    }
    const start = from.current;
    const begin = performance.now() + (start ? 0 : soon(delay));
    let frame = 0;
    const step = (now: number): void => {
      const t = Math.min(1, Math.max(0, (now - begin) / duration));
      from.current = t >= 1 ? value : start + (value - start) * slowing(t);
      setAt(from.current);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, on, live, delay, duration]);
  const final = format(value);
  if (!live) return <>{final}</>;
  // Its final width is held from the start, so nothing beside it moves while it counts.
  return (
    <span className="inline-grid tabular-nums">
      <span className="invisible [grid-area:1/1]">{final}</span>
      <span aria-hidden className="[grid-area:1/1]">{format(at)}</span>
    </span>
  );
}

/** The change to another stretch: the opening goes into the page's dark, the new one is put there, and it comes out again. */
export function useReplayFade(): { layer: ReactNode; cover: () => Promise<void>; uncover: () => Promise<void> } {
  const live = useLively();
  const veil = useRef<HTMLSpanElement>(null);
  const to = async (opacity: 0 | 1, duration: number, easing: string): Promise<void> => {
    const el = veil.current;
    if (!live || !el) return;
    const run = el.animate([{ opacity: getComputedStyle(el).opacity }, { opacity }], { duration, easing, fill: "both" });
    // Another change on its way takes this one's place.
    await run.finished.catch(() => undefined);
    el.style.opacity = String(opacity);
    run.cancel();
  };
  return { layer: <span ref={veil} className="rp-veil" aria-hidden />, cover: () => to(1, 200, "ease-in"), uncover: () => to(0, 360, "ease-out") };
}
