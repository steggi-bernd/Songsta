/**
 * A page gone back to stands where it was left. One that gets its songs a moment later (a server's page, Local
 * Music) is too short for that at first and stood at its top: it's scrolled there once it has grown, unless
 * somebody scrolls it before that.
 */

/** A page that isn't that long any more: not later than this. */
const PATIENCE_MS = 4000;
const HANDS_ON = ["wheel", "pointerdown", "keydown", "touchstart"] as const;

let stopWaiting: (() => void) | null = null;

export function restoreScroll(box: HTMLElement | null, to: number): void {
  stopWaiting?.();
  if (!box) return;
  box.scrollTop = to;
  const there = (): boolean => box.scrollTop >= to - 1;
  const page = box.firstElementChild;
  if (there() || !page) return;
  const grown = new ResizeObserver(() => {
    box.scrollTop = to;
    if (there()) stop();
  });
  const timer = window.setTimeout(() => stop(), PATIENCE_MS);
  const stop = (): void => {
    grown.disconnect();
    window.clearTimeout(timer);
    for (const event of HANDS_ON) window.removeEventListener(event, stop, true);
    stopWaiting = null;
  };
  stopWaiting = stop;
  for (const event of HANDS_ON) window.addEventListener(event, stop, { capture: true, passive: true });
  grown.observe(page);
}
