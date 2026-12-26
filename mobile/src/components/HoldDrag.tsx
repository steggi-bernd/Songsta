/**
 * Hold a row and drag it onto another (the user's wish, 2026-11-23: albums and playlists dragged onto
 * each other make groups, instead of the hold opening a menu). Held still and let go, it still opens
 * the row's menu.
 *
 * The rows are all one height in a FlatList. Held long enough (the row's onLongPress calls `lift`),
 * the list stops scrolling and the row follows the finger as a copy over the list. The row under the
 * finger is worked out from the finger, the list's place on screen and how far it's scrolled; near the
 * list's top or bottom edge it scrolls on by itself. The wrapper takes the gesture over in its capture
 * phase, before the row's own swipe could.
 */
import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { Animated, PanResponder, type FlatList, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type View } from "react-native";
import { feel } from "../stores/settings";

export type Drop = "pair" | "join" | "place";

export interface Over {
  /** the row's key (keyOf) */
  key: string;
  drop: Drop;
  /** "place": after the row rather than before it */
  after: boolean;
}

/** How near the list's edge the finger makes it scroll, and how fast at the very edge (px a frame). */
const EDGE = 72;
const EDGE_SPEED = 16;
/** Moved less than this since the hold: it was a hold, not a drag. */
const STILL = 10;

export function useHoldDrag<R>({
  rows,
  rowHeight,
  keyOf,
  dropOn,
  onDrop,
  onHold,
  pastEnd = false,
}: {
  rows: readonly R[];
  rowHeight: number;
  keyOf: (row: R) => string;
  /** what letting go over `target` would do with `held` (`lower`: the finger is on its lower half), or null */
  dropOn: (held: R, target: R, lower: boolean) => Drop | null;
  onDrop: (held: R, target: R, drop: Drop, after: boolean) => void;
  /** held and let go without moving: the row's menu */
  onHold: (row: R) => void;
  /** below the last row counts as on it (a list that only changes its order) */
  pastEnd?: boolean;
}) {
  const [held, setHeld] = useState<R | null>(null);
  const [over, setOver] = useState<Over | null>(null);
  const floatY = useRef(new Animated.Value(0)).current;
  const list = useRef<FlatList<R>>(null);
  const wrap = useRef<ComponentRef<typeof View>>(null);
  const heldRef = useRef<R | null>(null);
  const overRef = useRef<Over | null>(null);
  const top = useRef(0);
  const height = useRef(0);
  const scrolled = useRef(0);
  const content = useRef(0);
  const finger = useRef(0);
  const startY = useRef(0);
  const moved = useRef(false);
  const taken = useRef(false);
  const frame = useRef<number | null>(null);
  // The latest of what the screen passes in, for the gesture's handlers made once.
  const now = useRef({ rows, rowHeight, keyOf, dropOn, onDrop, onHold, pastEnd });
  now.current = { rows, rowHeight, keyOf, dropOn, onDrop, onHold, pastEnd };

  const place = (pageY: number): void => {
    finger.current = pageY;
    floatY.setValue(Math.max(-rowHeight / 2, Math.min(height.current - rowHeight / 2, pageY - top.current - rowHeight / 2)));
    const lifted = heldRef.current;
    if (!lifted) return;
    const { rows: list_, rowHeight: h, keyOf: key, dropOn: drop } = now.current;
    const y = pageY - top.current + scrolled.current;
    const at = Math.floor(y / h);
    const target = y >= 0 ? list_[now.current.pastEnd ? Math.min(at, list_.length - 1) : at] : undefined;
    const lower = y - Math.floor(y / h) * h > h / 2;
    const what = target !== undefined && key(target) !== key(lifted) ? drop(lifted, target, lower) : null;
    const next: Over | null = what && target !== undefined ? { key: key(target), drop: what, after: what === "place" && lower } : null;
    const before = overRef.current;
    if (next?.key === before?.key && next?.drop === before?.drop && next?.after === before?.after) return;
    if (next && next.key !== before?.key) feel("tick");
    overRef.current = next;
    setOver(next);
  };

  /** Near an edge the list scrolls on, a frame at a time, and what's under the finger is looked at again. */
  const roll = (): void => {
    frame.current = null;
    if (!heldRef.current) return;
    const fromTop = finger.current - top.current;
    const fromBottom = top.current + height.current - finger.current;
    const speed = fromTop < EDGE ? -EDGE_SPEED * (1 - Math.max(0, fromTop) / EDGE) : fromBottom < EDGE ? EDGE_SPEED * (1 - Math.max(0, fromBottom) / EDGE) : 0;
    const most = Math.max(0, content.current - height.current);
    const to = Math.max(0, Math.min(most, scrolled.current + speed));
    if (speed !== 0 && to !== scrolled.current) {
      scrolled.current = to;
      list.current?.scrollToOffset({ offset: to, animated: false });
      place(finger.current);
    }
    frame.current = requestAnimationFrame(roll);
  };

  const end = (dropIt: boolean): void => {
    const lifted = heldRef.current;
    const target = overRef.current;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    heldRef.current = null;
    overRef.current = null;
    taken.current = false;
    setHeld(null);
    setOver(null);
    if (!lifted) return;
    const { rows: list_, keyOf: key, onDrop: drop, onHold: hold } = now.current;
    if (dropIt && target) {
      const row = list_.find((r) => key(r) === target.key);
      if (row !== undefined) {
        feel("press");
        drop(lifted, row, target.drop, target.after);
      }
    } else if (dropIt && !moved.current) hold(lifted);
  };

  /** From the row's onLongPress: it's lifted where the finger is. */
  const lift = (row: R, pageY: number): void => {
    feel("press");
    heldRef.current = row;
    moved.current = false;
    taken.current = false;
    startY.current = pageY;
    setHeld(row);
    wrap.current?.measureInWindow((_x, y, _w, h) => {
      top.current = y;
      height.current = h;
      place(finger.current || pageY);
    });
    place(pageY);
    if (frame.current === null) frame.current = requestAnimationFrame(roll);
  };

  /**
   * The list goes to this row, unless it's in sight already: a group just made or renamed stands under its
   * name, which can be far from where it was dropped. Looked at once the list is laid out with it.
   */
  const goTo = (key: string): void => {
    setTimeout(() => {
      const { rows: list_, rowHeight: h, keyOf } = now.current;
      const at = list_.findIndex((r) => keyOf(r) === key);
      if (at < 0 || (at * h >= scrolled.current && (at + 1) * h <= scrolled.current + height.current)) return;
      list.current?.scrollToOffset({ offset: Math.max(0, at * h - height.current / 3), animated: true });
    }, 80);
  };

  /** From the row's onPressOut: let go before the wrapper took the gesture, it was held still. */
  const pressOut = (): void => {
    if (heldRef.current && !taken.current) end(true);
  };

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: () => {
          if (!heldRef.current) return false;
          taken.current = true;
          return true;
        },
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (e) => {
          const y = e.nativeEvent.pageY;
          if (Math.abs(y - startY.current) > STILL) moved.current = true;
          place(y);
        },
        onPanResponderRelease: () => end(true),
        onPanResponderTerminate: () => end(false),
      }),
    // The handlers read refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    []
  );

  return {
    held,
    over,
    floatY,
    lift,
    pressOut,
    goTo,
    wrapProps: {
      ref: wrap,
      ...pan.panHandlers,
      onLayout: (e: LayoutChangeEvent) => {
        height.current = e.nativeEvent.layout.height;
        wrap.current?.measureInWindow((_x, y) => {
          top.current = y;
        });
      },
    },
    listProps: {
      ref: list,
      // All one height: the list knows its whole length, so it can go to a row it hasn't drawn yet (goTo).
      getItemLayout: (_rows: ArrayLike<R> | null | undefined, index: number) => ({ length: rowHeight, offset: rowHeight * index, index }),
      scrollEnabled: held === null,
      scrollEventThrottle: 16,
      onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        scrolled.current = e.nativeEvent.contentOffset.y;
      },
      onContentSizeChange: (_w: number, h: number) => {
        content.current = h;
      },
    },
  };
}
