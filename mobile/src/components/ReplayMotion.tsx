/**
 * Replay's movement on the phone, quiet since 2026-12-24 (the user: "die animationen der replays sind jetzt
 * etwas too much … alle animationen haben immer am ende ein kleines ruckeln"): the next slide fades over the
 * one before, and what's on it fades in where it stands, numbers count, bars grow to their length. Nothing
 * flies, swings past its place and back, or covers the screen in a colour that isn't the slide's own. The
 * computer's is src/components/ReplayMotion.tsx. With the system's reduced motion everything is simply there.
 *
 * All of it runs on the native side; one value moves a whole list of bars (`eased`), not one a bar.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text as PlainText, View, type LayoutChangeEvent, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from "react-native";
import { currentLanguage } from "../../../src/lib/i18n";

/** Whether the system asks for less movement; null until it said. */
export function useReducedMotion(): boolean | null {
  const [reduce, setReduce] = useState<boolean | null>(null);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduce, () => setReduce(false));
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => sub.remove();
  }, []);
  return reduce;
}

/** Whether things move on this slide, and how long its field takes to come before them. */
const Stage = createContext({ live: true, wait: 0 });
export const useStage = (): { live: boolean; wait: number } => useContext(Stage);

/** The height a part of a slide was given once laid out: the lists size their rows from it. */
export function useRoom(): [number, (e: LayoutChangeEvent) => void] {
  const [room, setRoom] = useState(0);
  const onLayout = (e: LayoutChangeEvent): void => {
    const next = Math.floor(e.nativeEvent.layout.height);
    setRoom((old) => (Math.abs(old - next) > 1 ? next : old));
  };
  return [room, onLayout];
}

/**
 * A slide's words. A slide is laid out like a picture, to fill the screen once and not to scroll: type set larger
 * in Android grows here by a tenth at most, or it would run into what stands beside it.
 */
export function Text(props: TextProps) {
  return <PlainText maxFontSizeMultiplier={1.1} {...props} />;
}

/** One of the slides' colours, see-through. */
export function alpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** A slide is all there soon: its parts come one after another, but close together. */
export const soon = (delay: number): number => Math.round(Math.min(400, delay * 0.35));

/** Runs from 0 to 1 once after its slide came, slowing down or evenly; `delay` is the order, in ms as if there were time. */
export function useEnter(delay = 0, duration = 480, how: "slow" | "even" = "slow"): Animated.Value {
  const { live, wait } = useContext(Stage);
  const v = useRef(new Animated.Value(live ? 0 : 1)).current;
  useEffect(() => {
    if (!live) {
      v.setValue(1);
      return;
    }
    const run = Animated.timing(v, { toValue: 1, delay: wait + soon(delay), duration, easing: how === "even" ? Easing.linear : Easing.out(Easing.cubic), useNativeDriver: true });
    run.start();
    return () => run.stop();
    // It plays once, when its slide comes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v, live]);
  return v;
}

const SAMPLES = [0, 0.06, 0.13, 0.21, 0.3, 0.4, 0.52, 0.66, 0.82, 1];
/** The part of an even run between `start` and `end` (0–1), slowing down (the native side only knows straight lines, so it's drawn in short ones). */
export function eased(v: Animated.Value, start: number, end: number, from: number, to: number): Animated.AnimatedInterpolation<number> {
  const a = Math.min(0.98, Math.max(0, start));
  const b = Math.min(1, Math.max(a + 0.01, end));
  return v.interpolate({
    inputRange: SAMPLES.map((t) => a + (b - a) * t),
    outputRange: SAMPLES.map((t) => from + (to - from) * (1 - Math.pow(1 - t, 3))),
    extrapolate: "clamp",
  });
}
/** Where the `i`th of `count` begins and ends in a run they share, each a little after the last. */
export function turnOf(i: number, count: number, overlap = 0.5): [number, number] {
  const start = count > 1 ? (i / (count - 1)) * overlap : 0;
  return [start, start + (1 - overlap)];
}

/** A part of a slide fading in where it stands; `tilt` is how it lies there. */
export function Rise({ delay = 0, tilt = 0, style, children }: { delay?: number; tilt?: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const v = useEnter(delay);
  return (
    <Animated.View style={[style, tilt ? { transform: [{ rotate: `${tilt}deg` }] } : null, { opacity: v }]}>
      {children}
    </Animated.View>
  );
}

/** A bar growing from one of its ends, or from its middle. */
export function Grow({ delay = 0, duration = 700, axis = "x", from, style, children }: { delay?: number; duration?: number; axis?: "x" | "y"; from?: "left" | "right" | "top" | "bottom" | "center"; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const v = useEnter(delay, duration);
  return <Animated.View style={[style, { transformOrigin: from ?? (axis === "x" ? "left" : "bottom"), transform: [axis === "x" ? { scaleX: v } : { scaleY: v }] }]}>{children}</Animated.View>;
}

/** Big type, the last word slanted. */
export function Words({ text, style, delay = 0, slant = true }: { text: string; style: StyleProp<TextStyle>; delay?: number; slant?: boolean }) {
  // What a hard space joins stays together: a date, a quote and its mark.
  const words = useMemo(() => text.split(/[ \n\t]+/).filter(Boolean), [text]);
  // Japanese and Chinese have no italics, and one word alone needs none.
  const italic = slant && words.length > 1 && currentLanguage() !== "ja" && currentLanguage() !== "zh-Hans";
  return (
    <Rise delay={delay}>
      <Text style={[style, { overflow: "visible" }]}>
        {words.slice(0, -1).join(" ")}
        {words.length > 1 ? " " : ""}
        <Text style={italic ? { fontStyle: "italic" } : undefined}>{words[words.length - 1]}</Text>
      </Text>
    </Rise>
  );
}

/** A number that counts up once its slide is there. */
export function CountUp({ value, format, delay = 0, duration = 800, style }: { value: number; format: (value: number) => string; delay?: number; duration?: number; style?: StyleProp<TextStyle> }) {
  const { live, wait } = useContext(Stage);
  const [at, setAt] = useState(live ? 0 : value);
  const from = useRef(0);
  useEffect(() => {
    if (!live) {
      setAt(value);
      return;
    }
    const start = from.current;
    const begin = Date.now() + (start ? 0 : wait + soon(delay));
    let frame = 0;
    const step = (): void => {
      const t = Math.min(1, Math.max(0, (Date.now() - begin) / duration));
      from.current = t >= 1 ? value : start + (value - start) * (1 - Math.pow(1 - t, 3));
      setAt(from.current);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, live]);
  return (
    <Text numberOfLines={1} style={[style, { fontVariant: ["tabular-nums"] }]}>
      {format(at)}
    </Text>
  );
}

export const FADE_MS = 300;
/** What's on the slide begins once most of its field is there. */
export const FADE_WAIT = 170;

/** One slide in the pile: it fades over the one before, field and all, and stands there. */
export function ReplayLayer({ fade, color, leaving, live, children }: { /** it comes over another one */ fade: boolean; color: string; leaving: boolean; live: boolean; children: ReactNode }) {
  const moves = fade && live;
  const stage = useMemo(() => ({ live, wait: moves ? FADE_WAIT : 0 }), [live, moves]);
  const field = useRef(new Animated.Value(moves ? 0 : 1)).current;
  const there = useRef(new Animated.Value(moves ? 0 : 1)).current;
  useEffect(() => {
    if (!moves) {
      field.setValue(1);
      there.setValue(1);
      return;
    }
    const run = Animated.parallel([
      Animated.timing(field, { toValue: 1, duration: FADE_MS, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      // Nothing of it stands on the slide before: what doesn't come in by itself shows once the field is up.
      Animated.timing(there, { toValue: 1, duration: FADE_MS - FADE_WAIT, delay: FADE_WAIT, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]);
    run.start();
    return () => run.stop();
    // It fades in once, when it comes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [field, there]);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={leaving ? "none" : "auto"}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: color, opacity: field }]} />
      <Stage.Provider value={stage}>
        <Animated.View style={{ flex: 1, opacity: there }}>{children}</Animated.View>
      </Stage.Provider>
    </View>
  );
}
