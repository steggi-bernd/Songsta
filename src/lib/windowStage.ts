/**
 * How the shell arranges itself for the window it gets (issue 2, 2027-01-01: a tiling desktop such as
 * Hyprland hands out narrow tiles and doesn't ask how wide a window would like to be).
 *
 *  - wide: library, page and song panel side by side, each as the listener left it
 *  - medium: the library folds to its covers by itself; unfolded, it takes the song panel's place
 *  - small: one page at a time with tabs at the foot, as on the phone
 *
 * Nothing of this is written down: back at the width it had, the window looks as it did before.
 */
import { useSyncExternalStore } from "react";

export type WindowStage = "wide" | "medium" | "small";

export const WIDE_FROM = 1000;
/** Library covers (72), song panel (328) and the gaps leave a page as wide here as at WIDE_FROM with both panels open. */
export const MEDIUM_FROM = 750;

export function stageOf(width: number): WindowStage {
  return width >= WIDE_FROM ? "wide" : width >= MEDIUM_FROM ? "medium" : "small";
}

/** The stage right now; wide where there is no window (tests). */
export function windowStage(): WindowStage {
  return typeof window === "undefined" || !window.innerWidth ? "wide" : stageOf(window.innerWidth);
}

function subscribe(changed: () => void): () => void {
  window.addEventListener("resize", changed);
  return () => window.removeEventListener("resize", changed);
}

/** Renders again only when the stage changes, not with every pixel of a resize. */
export function useWindowStage(): WindowStage {
  return useSyncExternalStore(subscribe, windowStage);
}
