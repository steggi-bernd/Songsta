import { useEffect, useRef, useState } from "react";

/** As long as the library's own folding takes. */
export const PANEL_MS = 200;

/**
 * A side panel that goes or comes with the window's width: it stays in the page while it closes, and it
 * starts from nothing when it comes back. `moving` is true only meanwhile, so dragging the panel's edge or
 * the window's is followed at once and not 200 ms behind.
 */
export function usePanelPresence(visible: boolean): { there: boolean; open: boolean; moving: boolean } {
  const [there, setThere] = useState(visible);
  const [open, setOpen] = useState(visible);
  const [moving, setMoving] = useState(false);
  const before = useRef(visible);
  useEffect(() => {
    if (before.current === visible) return undefined;
    before.current = visible;
    setMoving(true);
    setThere(true);
    let frame = 0;
    if (visible) {
      // Two frames: the closed panel has to be laid out once before it can open from there.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => setOpen(true));
      });
    } else setOpen(false);
    const done = window.setTimeout(() => {
      setMoving(false);
      setThere(visible);
      setOpen(visible);
    }, PANEL_MS + 60);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(done);
    };
  }, [visible]);
  return { there, open, moving };
}
