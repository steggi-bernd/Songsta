/**
 * Things of a long page that are only made once they come near what's in sight (Explore's tiles; rows of one
 * height have rowWindow.ts). Until then a box as large as they'll be holds their place; once made they stay.
 * Opening the tiles of 2,500 albums made 40,000 elements at once.
 */
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";

/** How far above and below what's in sight they're made, in pixels: more than a turn of the wheel goes. */
const MARGIN = 1000;

/** What isn't made yet, and how to tell it. */
const waiting = new Map<Element, () => void>();
let page: HTMLElement | null = null;
let sizes: ResizeObserver | null = null;
let asked = false;

function look(): void {
  asked = false;
  if (!page?.isConnected || !waiting.size) return;
  const { top, bottom } = page.getBoundingClientRect();
  if (bottom <= top) return;
  const due: (() => void)[] = [];
  for (const [el, make] of waiting) {
    const at = el.getBoundingClientRect();
    if (at.bottom < top - MARGIN || at.top > bottom + MARGIN) continue;
    waiting.delete(el);
    due.push(make);
  }
  // Before the picture is drawn: no empty box is seen.
  if (due.length) flushSync(() => due.forEach((make) => make()));
}

function ask(): void {
  if (asked) return;
  asked = true;
  // After everything of this change is on the page, and the page stands where it was left.
  queueMicrotask(look);
}

function wait(el: Element, make: () => void): () => void {
  waiting.set(el, make);
  const now = document.getElementById("view-scroll");
  if (now !== page) {
    page?.removeEventListener("scroll", look);
    sizes?.disconnect();
    page = now;
    page?.addEventListener("scroll", look, { passive: true });
    if (page) {
      // In the next frame: made within the measuring, the sizes would change under it.
      sizes = new ResizeObserver(() => requestAnimationFrame(look));
      sizes.observe(page);
      if (page.firstElementChild) sizes.observe(page.firstElementChild);
    }
  }
  if (page) ask();
  else queueMicrotask(make);
  return () => waiting.delete(el);
}

/** For the box that holds the place: whether what goes in it is to be made (`now` for right away). */
export function useNear<T extends HTMLElement>(now = false): [RefObject<T>, boolean] {
  const box = useRef<T>(null);
  const [near, setNear] = useState(now);
  useLayoutEffect(() => (near || !box.current ? undefined : wait(box.current, () => setNear(true))), [near]);
  return [box, near];
}
