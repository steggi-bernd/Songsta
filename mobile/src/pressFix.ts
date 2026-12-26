/**
 * A press counts where the finger came down.
 *
 * The screen itself finds the button under a finger. With every movement after that, React Native asks its
 * own layout whether the finger is still on it, and that layout doesn't know of what the screen moves by
 * itself: a head that went up with its list, a sheet still sliding in, a row pushed aside. It learns of it
 * once the finger's own scrolling has come to rest, and after a jump made by the app not at all. Every real
 * finger trembles by a hair, so such a press was taken for one that had left the button, and dropped: in
 * Explore, no tab answered after the A–Z bar had been used, or while the list was still rolling (the user,
 * 2026-12-26).
 *
 * So a finger that stays near where it came down is still on the button; further off, the layout decides as
 * before. Near is as far as React Native lets a finger stray over a button's edge anyway: where the layout is
 * right, nothing changes.
 */
export interface Point {
  pageX: number;
  pageY: number;
}
export interface Region {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
interface Press {
  /** where the finger came down (React Native's own note of it) */
  _touchActivatePosition?: Point | null;
}
type Within = (this: Press, touch: Point, region: Region) => boolean;

/** React Native's smallest allowance beyond a button's edge (DEFAULT_PRESS_RECT_OFFSETS), in dp. */
export const NEAR = 20;

export function nearCounts(within: Within): Within {
  return function (touch, region) {
    const began = this._touchActivatePosition;
    if (began && Math.hypot(touch.pageX - began.pageX, touch.pageY - began.pageY) <= NEAR) return true;
    return within.call(this, touch, region);
  };
}

let installed = false;

/** Once, before the first screen; without the function it's about, everything stays as React Native has it. */
export function installPressFix(): void {
  if (installed) return;
  installed = true;
  const { default: Pressability } = require("react-native/Libraries/Pressability/Pressability") as {
    default?: { prototype: { _isTouchWithinResponderRegion?: Within } };
  };
  const proto = Pressability?.prototype;
  const within = proto?._isTouchWithinResponderRegion;
  if (proto && typeof within === "function") proto._isTouchWithinResponderRegion = nearCounts(within);
}
