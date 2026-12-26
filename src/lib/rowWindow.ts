/**
 * A long list with only the rows in sight on the page, and some more above and below them; the rest is empty room
 * as tall as they'd be. The page of a server with 25,000 songs held 800,000 elements and 2 GB, and stood still for
 * four seconds. Every row has to be of one height. A short list has all its rows, as ever.
 */
import { useLayoutEffect, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { useUI } from "../stores/ui";
import { scrollBoxOf } from "./bringIntoView";

/** Up to this many rows a list just has them all. */
const ALL_UP_TO = 120;
/** Rows kept ready above and below the ones in sight: more than a turn of the wheel goes. */
const MARGIN = 24;
/** The rows change by this many at once, so a page scrolled a little changes nothing. */
const STEP = 12;

export interface Rows {
  /** the first row on the page */
  from: number;
  /** the row after the last one */
  to: number;
}

/** Which rows to have on the page: `top` is how far the list's start is above the top of what's in sight. */
export function rowsInSight(top: number, height: number, row: number, count: number): Rows {
  const from = Math.floor((Math.floor(top / row) - MARGIN) / STEP) * STEP;
  const to = Math.ceil((Math.ceil((top + height) / row) + MARGIN) / STEP) * STEP;
  // Scrolled past it, or not down to it yet: its nearest end.
  if (from >= count) return { from: Math.max(0, count - STEP), to: count };
  if (to <= 0) return { from: 0, to: Math.min(count, STEP) };
  return { from: Math.max(0, from), to: Math.min(count, to) };
}

// A row being dragged stays on the page until it's let go of: taken away, its drag would never be told to have ended.
let dragging = false;
if (typeof document !== "undefined") {
  document.addEventListener("dragstart", () => (dragging = true), true);
  for (const end of ["dragend", "drop", "pointerdown"]) document.addEventListener(end, () => (dragging = false), true);
}

/** The rows a list of `count` has on the page now, each `row` pixels tall; `box` holds them and the room for the rest. */
export function useRowWindow(count: number, row: number, box: RefObject<HTMLElement | null>): Rows {
  const long = count > ALL_UP_TO;
  // A page gone back to stands where it was left, from its first picture on.
  const [rows, setRows] = useState<Rows>(() => rowsInSight(useUI.getState().pendingScroll ?? 0, window.innerHeight, row, count));
  useLayoutEffect(() => {
    const list = box.current;
    if (!long || !list) return undefined;
    const scroller = scrollBoxOf(list) ?? document.getElementById("view-scroll");
    if (!scroller) {
      // Nothing it could be scrolled in: all of it.
      setRows({ from: 0, to: count });
      return undefined;
    }
    const look = (): void => {
      const at = list.getBoundingClientRect();
      const seen = scroller.getBoundingClientRect();
      // Put away just now (another view lies over it): it stays as it is.
      if (!seen.height || !at.height) return;
      const next = rowsInSight(seen.top - at.top, seen.height, at.height / count || row, count);
      setRows((now) => {
        const all = dragging ? { from: Math.min(now.from, next.from), to: Math.max(now.to, next.to) } : next;
        return all.from === now.from && all.to === now.to ? now : all;
      });
    };
    // In the same frame as the scrolling: no empty room is seen.
    const onScroll = (): void => flushSync(look);
    look();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    // What's above the list grows or shrinks as well.
    const sizes = new ResizeObserver(look);
    sizes.observe(scroller);
    if (scroller.firstElementChild) sizes.observe(scroller.firstElementChild);
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      sizes.disconnect();
    };
  }, [long, count, row, box]);
  if (!long) return { from: 0, to: count };
  const to = Math.min(rows.to, count);
  return { from: Math.min(rows.from, Math.max(0, to - STEP)), to };
}
