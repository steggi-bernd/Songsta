/**
 * The A–Z rail beside Explore's lists while they run alphabetically: a letter
 * jumps to the first entry filed under it (that entry carries `data-az`), and
 * a drag along the rail runs through the letters. Letters nothing starts with
 * stay dim. It stays where it starts as the page scrolls, and the letter of
 * what's at the top of the page stands out in the accent (the user's wish,
 * 2026-11-27: it moved up as the page scrolled and only did something when used).
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { T } from "../lib/i18n";

export const AZ_LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ", "#"];

/** The letter a name files under: its first letter without accents, "#" for digits and signs. */
export function azLetter(name: string): string {
  const first = name.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().charAt(0).toUpperCase();
  return first >= "A" && first <= "Z" ? first : "#";
}

/** The first entry of each letter in the order shown, as entry key → letter. */
export function azFirsts<R>(rows: R[], keyOf: (row: R) => string, nameOf: (row: R) => string): Map<string, string> {
  const out = new Map<string, string>();
  const seen = new Set<string>();
  for (const row of rows) {
    const letter = azLetter(nameOf(row));
    if (seen.has(letter)) continue;
    seen.add(letter);
    out.set(keyOf(row), letter);
  }
  return out;
}

export function AzRail({ letters }: { letters: ReadonlySet<string> }) {
  const dragging = useRef(false);
  const last = useRef("");
  const nav = useRef<HTMLElement | null>(null);
  /** where it sticks: where it stands with the page at the top, so it never moves (null until measured) */
  const [stickAt, setStickAt] = useState<number | null>(null);
  /** the letter of what's at the top of the page */
  const [here, setHere] = useState<string | null>(null);
  const jump = (letter: string | null | undefined, smooth: boolean): void => {
    if (!letter || !letters.has(letter) || (letter === last.current && !smooth)) return;
    last.current = letter;
    setHere(letter);
    document.querySelector<HTMLElement>(`[data-az="${letter}"]`)?.scrollIntoView({ block: "start", behavior: smooth ? "smooth" : "auto" });
  };
  const letterAt = (x: number, y: number): string | undefined =>
    (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>("[data-az-letter]")?.dataset.azLetter;
  const stop = (): void => {
    dragging.current = false;
  };

  // Stuck from the start at the height it starts at: the page scrolls past it, it stays (clamped so it fits).
  useLayoutEffect(() => {
    const el = nav.current;
    const box = document.getElementById("view-scroll");
    const row = el?.parentElement;
    if (!el || !box || !row) return;
    const measure = (): void => {
      const natural = row.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
      const most = box.clientHeight - el.offsetHeight - 16;
      setStickAt(Math.max(16, Math.min(natural, most)));
    };
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(box);
    return () => seen.disconnect();
  }, []);

  // The letter of what's at the top of the page, looked at as it scrolls.
  useEffect(() => {
    const box = document.getElementById("view-scroll");
    if (!box) return;
    let frame = 0;
    const look = (): void => {
      frame = 0;
      const line = box.getBoundingClientRect().top + 96;
      let now: string | null = null;
      for (const el of box.querySelectorAll<HTMLElement>("[data-az]")) {
        if (el.getBoundingClientRect().top > line) break;
        now = el.dataset.az ?? now;
      }
      // A letter the rail doesn't offer (nothing to jump to there) lights the nearest one before it.
      let at = now ? AZ_LETTERS.indexOf(now) : -1;
      while (at >= 0 && !letters.has(AZ_LETTERS[at])) at--;
      setHere(at >= 0 ? AZ_LETTERS[at] : [...letters][0] ?? null);
    };
    const onScroll = (): void => {
      if (!frame) frame = requestAnimationFrame(look);
    };
    look();
    box.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      box.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [letters]);

  return (
    <nav
      ref={nav}
      aria-label={T("Jump to a letter")}
      className="sticky self-start shrink-0 w-5 flex flex-col items-center select-none touch-none"
      style={{ top: stickAt ?? 16 }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        dragging.current = true;
        last.current = "";
        e.currentTarget.setPointerCapture?.(e.pointerId);
        jump(letterAt(e.clientX, e.clientY), false);
      }}
      onPointerMove={(e) => {
        if (dragging.current) jump(letterAt(e.clientX, e.clientY), false);
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
    >
      {AZ_LETTERS.map((l) => {
        const has = letters.has(l);
        const current = has && l === here;
        return (
          <button
            key={l}
            type="button"
            data-az-letter={l}
            disabled={!has}
            aria-current={current ? "true" : undefined}
            // The pointer jumps on press; a click from the keyboard (detail 0) jumps smoothly.
            onClick={(e) => {
              if (e.detail === 0) jump(l, true);
            }}
            aria-label={T("Jump to {letter}", { letter: l })}
            className={`h-[17px] w-5 grid place-items-center rounded text-[10.5px] font-extrabold leading-none transition-[color,transform] duration-150 ${
              current ? "text-accent scale-[1.35]" : has ? "text-ink-hi/75 hover:text-accent" : "text-ink-hi/20 cursor-default"
            }`}
          >
            {l}
          </button>
        );
      })}
    </nav>
  );
}
