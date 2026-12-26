/**
 * Something that has just moved to another place in a long list: a group made or renamed stands under its
 * name (lib/libraryGroups.ts filedByName), which can be far from where it was dropped. The list goes there,
 * unless it's in sight already, and `then` runs once it is.
 */
import { useSettings } from "../stores/settings";

/** What scrolls the element: the first box around it that can. */
export function scrollBoxOf(el: HTMLElement): HTMLElement | null {
  for (let box = el.parentElement; box; box = box.parentElement) {
    if (box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY)) return box;
  }
  return null;
}

/** Longer than a smooth scroll takes, for one that ends without saying so. */
const SCROLL_MS = 900;
/** The stretch glided over from far away, in heights of what's in sight. */
const GLIDE = 1.5;

export function bringIntoView(selector: string, then?: () => void): void {
  // By the second frame the list is laid out with what was just set.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return;
      const box = scrollBoxOf(el);
      const at = el.getBoundingClientRect();
      const room = box?.getBoundingClientRect();
      if (!box || !room || (at.top >= room.top && at.bottom <= room.bottom)) {
        then?.();
        return;
      }
      if (then) {
        let told = false;
        const tell = (): void => {
          if (told) return;
          told = true;
          then();
        };
        box.addEventListener("scrollend", tell, { once: true });
        window.setTimeout(tell, SCROLL_MS);
      }
      // From far away in a long list it glides the last stretch only: all the way took a second and more.
      const far = at.top + at.height / 2 - (room.top + room.height / 2);
      const stretch = room.height * GLIDE;
      if (Math.abs(far) > 2 * stretch) box.scrollTop += far - Math.sign(far) * stretch;
      el.scrollIntoView({ block: "center", behavior: useSettings.getState().reduceAnimation ? "auto" : "smooth" });
    })
  );
}
