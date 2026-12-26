/**
 * The A–Z bar at the right edge of a long list that runs by name, as beside Explore's lists on the
 * computer: the finger slides over it as over a scroll bar, and the list is always at the letter
 * under it (the user's wish, 2026-12-25). The letters swing out around the finger, a drop beside it
 * says the letter, and each new one is felt. Where the finger is and how far the bar is awake are
 * two native values, so everything hanging on them stays smooth while the list draws.
 */
import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { Animated, Easing, StyleSheet, Text, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { nearestStop, stopAt, T } from "../shared";
import { feel, useSettings } from "../stores/settings";
import { colors } from "../theme";

/** A letter, and how far the list is scrolled with it at the top; null when nothing starts with it. */
export interface BarStop {
  letter: string;
  at: number | null;
}

export interface AzBarHandle {
  /** The list was scrolled to here: the letter at its top lights up. */
  scrolled: (y: number) => void;
}

/** Rows a list needs before the bar is worth its place (the computer's rail comes with as many). */
export const BAR_FROM = 20;
/** The letters stand at the very edge; the finger finds them a little further in. */
const COLUMN = 18;
const TOUCH = 30;
/**
 * What a list leaves free at its right beside its own margin while the bar is there: as far as the letters
 * reach in, which stand in the middle of their column. So the covers end as far from the letters as they
 * begin from the left edge (the user, 2026-12-26).
 */
export const BAR_ROOM = 12;
/** A letter's height at most, and at least so it can be read: closer than that, every second is a dot. */
const MOST_STEP = 18;
const LEAST_STEP = 11;
/** How far the letters swing out beside the finger, and how far up and down that reaches. */
const SWING = 30;
const REACH = 66;
const DROP = 60;
/** The swing's shape: a wave's crest, from -1 to 1 along the bar. */
const CREST = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1].map((d) => [d, 0.5 + 0.5 * Math.cos(Math.PI * d)] as const);

/** A letter's rows come in from the side the finger comes from, this far (dp) and this long (ms). */
const GLIDE = 150;
const GLIDE_MS = 240;
/** The list itself follows once the finger rests this long, and is shown again once its covers are there. */
const REST_MS = 110;
const SETTLE_MS = 420;

/** Every line of a list: where it begins, from the top of what scrolls, and what it looks like. */
export interface AzLines {
  count: number;
  /** where line `i` begins; for `count`, where the last one ends */
  top: (i: number) => number;
  draw: (i: number) => ReactNode;
}

interface Slide {
  /** how far the list would be scrolled */
  y: number;
  /** the side it comes in from: 1 from below, -1 from above, 0 it's just there */
  from: -1 | 0 | 1;
  turn: number;
}

interface SlidesHandle {
  show: (slide: Omit<Slide, "turn">) => void;
  hide: () => void;
}

/** The first line that ends below `y`. */
function lineAt(lines: AzLines, y: number): number {
  let low = 0;
  let high = lines.count;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (lines.top(mid + 1) <= y) low = mid + 1;
    else high = mid;
  }
  return low;
}

function SlideRows({ slide, lines, height, onDrawn }: { slide: Slide; lines: AzLines; height: number; onDrawn: () => void }) {
  // Made with its first place already in it: there's no moment in which it stands somewhere else.
  const shift = useRef(new Animated.Value(slide.from * GLIDE)).current;
  useLayoutEffect(() => {
    onDrawn();
    if (slide.from) Animated.timing(shift, { toValue: 0, duration: GLIDE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const rows: ReactNode[] = [];
  const end = slide.y + height + (slide.from < 0 ? GLIDE : 0);
  for (let i = lineAt(lines, slide.y - (slide.from > 0 ? GLIDE : 0)); i < lines.count && lines.top(i) < end; i++) {
    rows.push(
      <View key={i} style={[styles.line, { top: lines.top(i) - slide.y, height: lines.top(i + 1) - lines.top(i) }]}>
        {lines.draw(i)}
      </View>
    );
  }
  return <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateY: shift }] }]}>{rows}</Animated.View>;
}

/**
 * What the list shows while the finger is on the bar, drawn over it: a letter's rows are there in one
 * go. The list itself jumps a moment before its rows are drawn or after, and flashed black under a
 * fast finger; it follows underneath, where nobody sees it. Another list needs another one of these (a `key`
 * of its own): what was drawn for the last one, at the last one's place, mustn't lie over it.
 */
export function AzSlides({ ref, lines, height, onDrawn }: { ref?: Ref<SlidesHandle>; lines: AzLines; height: () => number; onDrawn: () => void }) {
  const [slide, setSlide] = useState<Slide | null>(null);
  const turns = useRef(0);
  /** shown, and not on its way out */
  const up = useRef(false);
  const there = useRef(new Animated.Value(1)).current;
  useImperativeHandle(
    ref,
    () => ({
      show: (next) => {
        up.current = true;
        there.stopAnimation();
        there.setValue(1);
        setSlide({ ...next, turn: ++turns.current });
      },
      hide: () => {
        if (!up.current) return;
        up.current = false;
        Animated.timing(there, { toValue: 0, duration: 120, useNativeDriver: true }).start(({ finished }) => {
          if (finished) setSlide(null);
        });
      },
    }),
    [there]
  );
  if (!slide) return null;
  return (
    // Faded as one picture over the same picture underneath: part by part, it would darken in the middle.
    <Animated.View needsOffscreenAlphaCompositing pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.slides, { opacity: there }]}>
      <SlideRows key={slide.turn} slide={slide} lines={lines} height={height()} onDrawn={onDrawn} />
    </Animated.View>
  );
}

/**
 * A list with the bar on it: `listProps` for the list, `slides` for the AzSlides right over it, and what
 * the AzBar asks for. `scrollTo` puts the list somewhere at once; another `id` is another list, which
 * starts at its top, and nothing meant for the last one reaches it (Explore's next tab was sent to where the
 * bar had gone in the one before: the user, 2026-12-26).
 */
export function useAzList(id: string, scrollTo: (y: number) => void) {
  const bar = useRef<AzBarHandle>(null);
  const slides = useRef<SlidesHandle>(null);
  const place = useRef(0);
  const view = useRef(0);
  const content = useRef(0);
  /** where the finger wants it, where the slides are, and whether those are still being drawn */
  const wanted = useRef<number | null>(null);
  const shown = useRef(0);
  const drawing = useRef(false);
  const frame = useRef<number | null>(null);
  /** the list following a finger at rest, and the slides' end after it's off: two, so neither calls off the other */
  const rest = useRef<ReturnType<typeof setTimeout> | null>(null);
  const end = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** where the list itself was last, also under the slides */
  const seen = useRef(0);

  /** The finger's part is over: nothing that waited for it comes any more. */
  const over = (): void => {
    if (rest.current) clearTimeout(rest.current);
    if (end.current) clearTimeout(end.current);
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    rest.current = null;
    end.current = null;
    frame.current = null;
    wanted.current = null;
    drawing.current = false;
  };
  const on = useRef(id);
  if (on.current !== id) {
    on.current = id;
    over();
    place.current = 0;
    seen.current = 0;
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => over, []);

  const send = (): void => {
    const to = wanted.current;
    if (to === null) return;
    drawing.current = true;
    const from = useSettings.getState().reduceMotion ? 0 : (Math.sign(to - shown.current) as -1 | 0 | 1);
    shown.current = to;
    slides.current?.show({ y: to, from });
    // The finger is off already: the list is where it goes, and the slides' end stays as set.
    if (end.current) return;
    if (rest.current) clearTimeout(rest.current);
    rest.current = setTimeout(() => {
      rest.current = null;
      scrollTo(to);
    }, REST_MS);
  };

  return {
    bar,
    /** The list goes to `y`; answers where it will really stand (its end may come first). */
    aim: (y: number): number => {
      const to = Math.max(0, Math.min(y, content.current - view.current));
      // The finger is back before the slides were gone: they stay.
      if (end.current) clearTimeout(end.current);
      end.current = null;
      // The first of them: the slides take over where the list is, and what goes by its place goes along.
      const first = wanted.current === null;
      wanted.current = to;
      if (first) {
        shown.current = place.current;
        send();
        scrollTo(to);
      } else if (!drawing.current) send();
      // One at a time: what came while a letter's rows were drawn is next, the last of it.
      return to;
    },
    /** The finger is off: the list is what's seen again, once it's there and has its covers. */
    letGo: (): void => {
      const to = wanted.current;
      if (to === null) return;
      if (rest.current) clearTimeout(rest.current);
      rest.current = null;
      scrollTo(to);
      if (end.current) clearTimeout(end.current);
      end.current = setTimeout(() => {
        end.current = null;
        wanted.current = null;
        place.current = seen.current;
        bar.current?.scrolled(place.current);
        slides.current?.hide();
      }, SETTLE_MS);
    },
    place: () => place.current,
    slides: {
      ref: slides,
      height: () => view.current,
      onDrawn: (): void => {
        if (frame.current !== null) cancelAnimationFrame(frame.current);
        frame.current = requestAnimationFrame(() => {
          frame.current = null;
          drawing.current = false;
          if (wanted.current !== null && wanted.current !== shown.current) send();
        });
      },
    },
    listProps: {
      scrollEventThrottle: 16,
      onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>): void => {
        seen.current = e.nativeEvent.contentOffset.y;
        if (wanted.current !== null) return;
        place.current = seen.current;
        bar.current?.scrolled(place.current);
      },
      // A finger on the list itself, the slides still over it: it's the list's turn at once.
      onScrollBeginDrag: (): void => {
        over();
        slides.current?.hide();
      },
      onLayout: (e: LayoutChangeEvent): void => {
        view.current = e.nativeEvent.layout.height;
      },
      onContentSizeChange: (_w: number, h: number): void => {
        content.current = h;
      },
    },
  };
}

export function AzBar({
  ref,
  stops,
  top,
  bottom,
  place,
  onAim,
  onLetGo,
}: {
  ref?: Ref<AzBarHandle>;
  /** in the order the list runs (azStops) */
  stops: BarStop[];
  /** the room it has in the page, from the page's top and bottom */
  top: number;
  bottom: number;
  /** where the list is now */
  place: () => number;
  /** the list goes to `y`, and answers where it will really stand (its end may come first) */
  onAim: (y: number) => number;
  onLetGo: () => void;
}) {
  const calm = useSettings((s) => s.reduceMotion);
  const [height, setHeight] = useState(0);
  /** the letter lit, by its place in the bar */
  const [here, setHere] = useState<number | null>(null);
  const finger = useRef(new Animated.Value(0)).current;
  const awake = useRef(new Animated.Value(0)).current;
  const held = useRef(false);
  /** the letter under the finger, whether anything starts with it or not */
  const under = useRef<number | null>(null);
  const aimed = useRef<number | null>(null);
  /** where it sent the list: there it's at the letter it was sent to, which at the list's end isn't the one at the top */
  const sent = useRef<number | null>(null);
  const falling = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * Where the bar begins on the page, from the first touch. Android measures a move's `locationY` within
   * whatever lies under the finger by then, not within the bar: one that drifted off to the left onto a cover
   * was at that cover's top, and the list jumped from letter to letter (the user, 2026-12-26). `pageY` stays.
   */
  const begins = useRef(0);

  const count = stops.length;
  const step = Math.min(MOST_STEP, height / count);
  const long = step * count;
  const every = step > 0 ? Math.ceil(LEAST_STEP / step) : 1;

  const look = (y: number): void => {
    if (held.current) return;
    if (sent.current !== null && Math.abs(y - sent.current) < 2) return;
    sent.current = null;
    // The letter whose first row is at the top or nearly there; above them all the first, as on the computer.
    setHere(stopAt(stops, y + 40) ?? nearestStop(stops, 0));
  };
  useImperativeHandle(ref, () => ({ scrolled: look }));
  // Another order, another list: what was sent somewhere is gone with it.
  useEffect(() => {
    aimed.current = null;
    if (!held.current) look(place());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stops]);

  // A bar that goes while the finger is on it (its list became too short, say) lets go of the list as well.
  const off = useRef(onLetGo);
  off.current = onLetGo;
  useEffect(
    () => () => {
      if (falling.current) clearTimeout(falling.current);
      if (held.current) off.current();
    },
    []
  );

  const goTo = (at: number): void => {
    aimed.current = at;
    sent.current = onAim(stops[at].at as number);
    setHere(at);
  };
  const point = (y: number): void => {
    finger.setValue(Math.max(step / 2, Math.min(long - step / 2, y)));
    // On the line between two letters it doesn't flutter: the next one is a little way in.
    if (under.current !== null && Math.abs(y - (under.current + 0.5) * step) < step * 0.62) return;
    under.current = Math.max(0, Math.min(count - 1, Math.floor(y / step)));
    const at = nearestStop(stops, under.current);
    if (at === null || at === aimed.current) return;
    feel("tick");
    goTo(at);
  };
  const grab = (y: number): void => {
    if (falling.current) clearTimeout(falling.current);
    falling.current = null;
    held.current = true;
    under.current = null;
    aimed.current = null;
    point(y);
    if (calm) Animated.timing(awake, { toValue: 1, duration: 90, useNativeDriver: true }).start();
    else Animated.spring(awake, { toValue: 1, stiffness: 420, damping: 27, mass: 1, useNativeDriver: true }).start();
  };
  const letGo = (): void => {
    held.current = false;
    onLetGo();
    falling.current = setTimeout(() => {
      falling.current = null;
      Animated.timing(awake, { toValue: 0, duration: calm ? 90 : 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    }, 140);
  };

  /** Each letter's place in the wave: out to the side and larger, the nearer the finger the more. */
  const waves = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const y = (i + 0.5) * step;
        const near = finger.interpolate({ inputRange: CREST.map(([d]) => y + d * REACH), outputRange: CREST.map(([, h]) => h), extrapolate: "clamp" });
        const out = Animated.multiply(awake, near);
        return [
          { translateX: out.interpolate({ inputRange: [0, 1], outputRange: [0, -SWING] }) },
          { scale: out.interpolate({ inputRange: [0, 1], outputRange: [1, 1.5] }) },
        ];
      }),
    [count, step, finger, awake]
  );

  const size = Math.min(11, Math.max(8, step * every * 0.74));
  const letter = here === null ? "" : stops[here]?.letter ?? "";
  /** One letter on, or back, for a screen reader. */
  const next = (by: 1 | -1): void => {
    for (let i = (here ?? (by > 0 ? -1 : count)) + by; i >= 0 && i < count; i += by) {
      if (stops[i].at === null) continue;
      goTo(i);
      onLetGo();
      return;
    }
  };

  return (
    <>
      <Animated.View pointerEvents="none" style={[styles.shade, { top, opacity: awake }]}>
        <LinearGradient colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.5)", "rgba(0,0,0,0.85)"]} locations={[0, 0.55, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
      </Animated.View>
      <View pointerEvents="box-none" style={[styles.room, { top, bottom }]} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
        {long >= LEAST_STEP * 9 && (
          <>
            <View
              // The letters pass the touch on, so its place is always the bar's own.
              pointerEvents="box-only"
              style={[styles.bar, { height: long }]}
              onStartShouldSetResponder={() => true}
              onMoveShouldSetResponder={() => true}
              onResponderTerminationRequest={() => false}
              onResponderGrant={(e) => {
                begins.current = e.nativeEvent.pageY - e.nativeEvent.locationY;
                grab(e.nativeEvent.locationY);
              }}
              onResponderMove={(e) => point(e.nativeEvent.pageY - begins.current)}
              onResponderRelease={letGo}
              onResponderTerminate={letGo}
              accessible
              accessibilityRole="adjustable"
              accessibilityLabel={T("Jump to a letter")}
              accessibilityValue={{ text: letter }}
              accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
              onAccessibilityAction={(e) => next(e.nativeEvent.actionName === "increment" ? 1 : -1)}
            >
              {stops.map((stop, i) => (
                <Animated.View key={i} style={[styles.place, { top: i * step, height: step }, !calm && { transform: waves[i] }]}>
                  <Text
                    allowFontScaling={false}
                    style={[styles.letter, { fontSize: size }, stop.at === null && styles.empty, here === i && styles.here]}
                  >
                    {i % every && here !== i ? "·" : stop.letter}
                  </Text>
                </Animated.View>
              ))}
            </View>
            <Animated.View
              pointerEvents="none"
              style={[
                styles.drop,
                {
                  top: (height - long) / 2 - DROP / 2,
                  opacity: awake,
                  transform: [
                    // Beside the finger, and always in the room above the player.
                    { translateY: finger.interpolate({ inputRange: [0, Math.max(1, long - DROP * 0.3)], outputRange: [0, Math.max(1, long - DROP * 0.3)], extrapolate: "clamp" }) },
                    ...(calm ? [] : [{ translateX: awake.interpolate({ inputRange: [0, 1], outputRange: [DROP * 0.8, 0] }) }, { scale: awake.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }) }]),
                  ],
                },
              ]}
            >
              <View style={styles.dropShape} />
              <Text allowFontScaling={false} style={styles.dropLetter}>
                {letter}
              </Text>
            </Animated.View>
          </>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  slides: { ...StyleSheet.absoluteFill, backgroundColor: colors.base, overflow: "hidden" },
  line: { position: "absolute", left: 0, right: 0 },
  /** darkens the covers behind the letters while they swing out over them */
  shade: { position: "absolute", right: 0, bottom: 0, width: 168 },
  room: { position: "absolute", right: 0, width: TOUCH, justifyContent: "center" },
  bar: { width: TOUCH },
  place: { position: "absolute", right: 0, width: COLUMN, alignItems: "center", justifyContent: "center" },
  letter: { color: "rgba(255,255,255,0.68)", fontWeight: "800", includeFontPadding: false, textAlign: "center", overflow: "visible" },
  empty: { color: "rgba(255,255,255,0.24)" },
  here: { color: colors.accent },
  /** left of the finger, its tip towards the bar */
  drop: { position: "absolute", right: TOUCH + SWING + 18, width: DROP, height: DROP, alignItems: "center", justifyContent: "center" },
  dropShape: { ...StyleSheet.absoluteFill, backgroundColor: colors.accent, borderRadius: DROP / 2, borderTopRightRadius: 9, transform: [{ rotate: "45deg" }] },
  dropLetter: { color: colors.onAccent, fontSize: 29, fontWeight: "900", includeFontPadding: false },
});
