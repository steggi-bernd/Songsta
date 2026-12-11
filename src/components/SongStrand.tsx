/**
 * Song DNA's strands: a song as a plain line across its length, the passages it shares drawn on it in the
 * colour of the song that shares them. Pointed at, the line rises into the song's wave (the user's wish,
 * 2026-11-27: "die Stränge als ganz simple Linien … beim hovern daraus die song wellen erscheinen lassen").
 * Two strands joined by ribbons where they share a passage make the ladder the feature is named after.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { songWave, waveBars } from "../lib/songWave";
import type { Track } from "../types";

export interface StrandSpan {
  from: number;
  length: number;
  color: string;
  /** stands out (the passage chosen, the song pointed at) */
  lit?: boolean;
}

export interface StrandLink {
  /** in the upper song */
  a: number;
  /** in the lower song */
  b: number;
  length: number;
  color: string;
  lit?: boolean;
}

/** px from one bar to the next */
const STEP = 4;

function useWidth(): [React.MutableRefObject<HTMLDivElement | null>, number] {
  const box = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = (): void => setWidth(Math.round(el.getBoundingClientRect().width));
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [box, width];
}

/** The song's wave once it's wanted (first pointed at), null until it's read or when it can't be. */
function useWave(track: Track | undefined, wanted: boolean): Float32Array | null {
  const [wave, setWave] = useState<{ id: string; data: Float32Array | null } | null>(null);
  const id = track?.id;
  useEffect(() => {
    if (!track || !wanted || wave?.id === track.id) return undefined;
    let live = true;
    void songWave(track).then((data) => {
      if (live) setWave({ id: track.id, data });
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, wanted]);
  return wave && wave.id === id ? wave.data : null;
}

/** One strand's drawing, `height` tall from `top`: a line at rest, the wave's bars when raised. */
function StrandLayer({
  width,
  top,
  height,
  seconds,
  spans,
  wave,
  raised,
}: {
  width: number;
  top: number;
  height: number;
  seconds: number;
  spans: StrandSpan[];
  wave: Float32Array | null;
  raised: boolean;
}) {
  const mid = top + height / 2;
  const x = (t: number): number => (seconds > 0 ? (t / seconds) * width : 0);
  const count = Math.max(1, Math.floor(width / STEP));
  const bars = wave ? waveBars(wave, seconds, count) : null;
  const colorAt = (t: number): string | null => spans.find((s) => t >= s.from && t < s.from + s.length)?.color ?? null;
  // The bars come in at rest and rise a frame later. The wave is read the first time a strand is pointed at;
  // drawn straight up when it arrived, they had nothing to rise from, and the first hover jumped (the user,
  // 2026-12-11). From the second hover on they were already there, at rest.
  const has = !!bars;
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!has) {
      setSettled(false);
      return undefined;
    }
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setSettled(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [has]);
  const up = raised && has && settled;
  return (
    <g>
      <g style={{ opacity: up ? 0 : 1, transition: "opacity 220ms ease" }}>
        <rect x={0} y={mid - 1} width={width} height={2} rx={1} fill="currentColor" opacity={0.2} />
        {spans.map((s, i) => (
          <rect
            key={i}
            x={x(s.from)}
            y={mid - (s.lit ? 3 : 2)}
            width={Math.max(3, x(s.length))}
            height={s.lit ? 6 : 4}
            rx={s.lit ? 3 : 2}
            fill={s.color}
          />
        ))}
      </g>
      {bars && (
        <g>
          {bars.map((v, i) => {
            const t = ((i + 0.5) / count) * seconds;
            const h = Math.max(2, v * height);
            const color = colorAt(t);
            return (
              <rect
                key={i}
                x={i * STEP}
                y={mid - h / 2}
                width={STEP * 0.6}
                height={h}
                rx={1}
                fill={color ?? "currentColor"}
                opacity={color ? 1 : 0.32}
                style={{
                  transformBox: "fill-box",
                  transformOrigin: "center",
                  transform: up ? "scaleY(1)" : `scaleY(${Math.min(1, 2 / h)})`,
                  transition: `transform 420ms cubic-bezier(0.2, 0.8, 0.2, 1) ${up ? Math.round((i / count) * 160) : 0}ms, opacity 220ms ease`,
                  ...(up ? {} : { opacity: 0 }),
                }}
              />
            );
          })}
        </g>
      )}
    </g>
  );
}

/** A song as one strand: its passages shared with others in their colours; the wave when pointed at. */
export function Strand({
  track,
  seconds,
  spans,
  height = 44,
  className = "",
  children,
}: {
  track?: Track;
  seconds: number;
  spans: StrandSpan[];
  height?: number;
  className?: string;
  /** laid over the strand, e.g. the covers above the passages (positioned in %) */
  children?: ReactNode;
}) {
  const [box, width] = useWidth();
  const [pointed, setPointed] = useState(false);
  const wave = useWave(track, pointed);
  return (
    <div ref={box} className={`relative text-ink-hi ${className}`} onPointerEnter={() => setPointed(true)} onPointerLeave={() => setPointed(false)}>
      {width > 0 && (
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block overflow-visible">
          <StrandLayer width={width} top={0} height={height} seconds={seconds} spans={spans} wave={wave} raised={pointed} />
        </svg>
      )}
      {children}
    </div>
  );
}

/**
 * Two songs as strands, this one above and the other below, ribbons joining the passages they share, with
 * rungs across like a ladder. Both rise into their waves when pointed at.
 */
export function DoubleStrand({
  upper,
  lower,
  upperSeconds,
  lowerSeconds,
  links,
  height = 104,
  row = 26,
  onLink,
  className = "",
}: {
  upper?: Track;
  lower?: Track;
  upperSeconds: number;
  lowerSeconds: number;
  links: StrandLink[];
  height?: number;
  /** each strand's own height */
  row?: number;
  onLink?: (index: number) => void;
  className?: string;
}) {
  const [box, width] = useWidth();
  const [pointed, setPointed] = useState(false);
  const waveUp = useWave(upper, pointed);
  const waveDown = useWave(lower, pointed);
  const xa = (t: number): number => (upperSeconds > 0 ? (t / upperSeconds) * width : 0);
  const xb = (t: number): number => (lowerSeconds > 0 ? (t / lowerSeconds) * width : 0);
  const y1 = row / 2;
  const y2 = height - row / 2;
  const ym = (y1 + y2) / 2;
  return (
    <div ref={box} className={`relative text-ink-hi ${className}`} onPointerEnter={() => setPointed(true)} onPointerLeave={() => setPointed(false)}>
      {width > 0 && (
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block overflow-visible">
          {links.map((l, i) => {
            const a1 = xa(l.a);
            const a2 = xa(l.a + l.length);
            const b1 = xb(l.b);
            const b2 = xb(l.b + l.length);
            const ease = (f: number): number => f * f * (3 - 2 * f);
            const at = (p: number, q: number, f: number): number => p + (q - p) * ease(f);
            return (
              <g
                key={i}
                onClick={onLink ? () => onLink(i) : undefined}
                className={onLink ? "cursor-pointer" : undefined}
                style={{ transition: "opacity 200ms ease" }}
                opacity={l.lit === false ? 0.55 : 1}
              >
                <path
                  d={`M${a1},${y1} L${a2},${y1} C${a2},${ym} ${b2},${ym} ${b2},${y2} L${b1},${y2} C${b1},${ym} ${a1},${ym} ${a1},${y1} Z`}
                  fill={l.color}
                  fillOpacity={l.lit ? 0.34 : 0.2}
                  stroke={l.color}
                  strokeOpacity={l.lit ? 0.9 : 0.55}
                  strokeWidth={1}
                />
                {[0.25, 0.5, 0.75].map((f) => (
                  <line
                    key={f}
                    x1={at(a1, b1, f)}
                    y1={y1 + (y2 - y1) * f}
                    x2={at(a2, b2, f)}
                    y2={y1 + (y2 - y1) * f}
                    stroke={l.color}
                    strokeOpacity={l.lit ? 0.6 : 0.35}
                    strokeWidth={1.2}
                  />
                ))}
              </g>
            );
          })}
          <StrandLayer
            width={width}
            top={0}
            height={row}
            seconds={upperSeconds}
            spans={links.map((l) => ({ from: l.a, length: l.length, color: l.color, lit: l.lit }))}
            wave={waveUp}
            raised={pointed}
          />
          <StrandLayer
            width={width}
            top={height - row}
            height={row}
            seconds={lowerSeconds}
            spans={links.map((l) => ({ from: l.b, length: l.length, color: l.color, lit: l.lit }))}
            wave={waveDown}
            raised={pointed}
          />
        </svg>
      )}
    </div>
  );
}
