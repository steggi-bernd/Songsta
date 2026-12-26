/**
 * Replay on the phone as a story (the user's wish, 2026-11-16), in the look they picked from the mockups
 * ("Farbflächen", A on the canvas page "Replay (Handy)"): every slide a field of one colour with big type,
 * made for portrait from the start; deep fields with light ink since 2026-12-24.
 *
 * Its stretches roll (the user, 2026-12-22, row A of "Replay neu"): the last 7 days, 4 weeks or 12 months
 * up to now, or all of it, with the ones before a step away. The story of the day opens it, another one
 * every day (src/lib/replayLead.ts), over the week's days or the top albums; the four weeks then tell who
 * climbed and who came back, the twelve months how they went by, season by season. After that the album,
 * a new face, five songs, a comeback, prime time hour by hour, the pulse day by day, the day of the week,
 * the faces, the songs new to you, mostly which genre with how it sounded and where it came from, and the
 * ticket with the songs to play or keep and the listening history.
 *
 * As stories go: the bars on top say where you are and run on by themselves; a tap on the right goes
 * on, on the left back; holding stops the clock; pulling down closes. How one slide comes over the other
 * and what moves on it is components/ReplayMotion.tsx. Counted from every play: this phone's and, with a
 * sync service, every other device's.
 */
import { useNavigation } from "@react-navigation/native";
import { enoughGenreCoverage } from "../../../src/lib/genreProfile";
import { replayFirstHeard, replayLineHeight, replayText, replayTextUnits, replayWordLength } from "../../../src/lib/replayCopy";
import { replayHeadline } from "../../../src/lib/replayVariants";
import type { Comeback, NewFace } from "../../../src/lib/replayStories";
import { albumRunOf, replayFacts, replayHas, replayLine, replayLineOf, replayLinesSpoken, type ReplayCategory, type ReplayLine } from "../../../src/lib/replayLines";
import { ROLLING_PERIODS, rollingSummary, type Mover, type Movers, type ReplayDay, type ReplayMonth, type RollingPeriod, type RollingSummary } from "../../../src/lib/replayWindow";
import { averageTempo, changeOf, chaptersOf, chaptersText, climberIn, dayLabel, hoursText, leadStories, listenedTime as fmtHours, moversHeadline, moverText, periodNames, rangeText, seasonName, windowId, type Chapter, type LeadKind, type LeadStory } from "../../../src/lib/replayLead";
import { countText, unitCount } from "../../../src/lib/counts";
import { replayArtworkIndex } from "../../../src/lib/replayArtwork";
import { artistSteps, phoneStory, type ArtistStep } from "../replayMeasured";
import { slidesOfToday, storyOfToday } from "../replayLeads";
import { energyThirds, slidePool, songsByRow, type Told } from "../../../src/lib/replayPool";
import { phoneReplayBuckets, useReplay } from "../stores/replay";
import { LinearGradient } from "expo-linear-gradient";
import { StatusBar } from "expo-status-bar";
import { ChevronLeft, ChevronRight, Dices, Play, X } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text as PageText, View, useWindowDimensions, type GestureResponderEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path, Text as SvgText } from "react-native-svg";
import { PullDownToClose } from "../components/PullDownToClose";
import { alpha, CountUp, eased, FADE_MS, FADE_WAIT, Grow, ReplayLayer, Rise, Text, turnOf, useEnter, useReducedMotion, useRoom, useStage, Words } from "../components/ReplayMotion";
import { ToldSlide, type Look } from "../components/ReplayTold";
import { Cover } from "../components/ui";
import { artistPhotoUrl } from "../jellyfin";
import { shareParts, type PulseRow } from "../replayStory";
import { plural, T, textLocale } from "../shared";
import { useLibrary } from "../stores/library";
import { useListens, type PhoneListen, type ReplaySummary, type ReplayTop } from "../stores/listens";
import { usePlayer } from "../stores/player";
import { usePlaylists } from "../stores/playlists";
import { toast } from "../stores/popups";
import { useSession } from "../stores/session";
import { sharedEnergyOf, sharedSoundOf } from "../stores/soundShare";
import { useNoStatusScrim } from "../stores/statusScrim";
import { readListensNow } from "../sync";
import { colors } from "../theme";

/** The slides' margin at the sides. */
const PAD = 22;

/* Deep fields with light ink since 2026-12-24 (the user: "nicht darkmode freundlich"): each keeps the hue it had when they were bright. */
const LOOK = {
  open: { back: "#1d1238", ink: "#e9e2ff", pick: "#3b2470", dark: true },
  first: { back: "#34122a", ink: "#fbcfe8", dark: true },
  five: { back: "#38121b", ink: "#fecdd3", dark: true },
  prime: { back: "#1e1b4b", ink: "#ffffff", pick: "#fbbf24", dark: true },
  pulse: { back: "#0b2f2c", ink: "#99f6e4", dark: true },
  day: { back: "#33230a", ink: "#fde68a", dark: true },
  faces: { back: "#1c1917", ink: "#f4efe6", dark: true },
  fresh: { back: "#0c2a3f", ink: "#bae6fd", dark: true },
  back: { back: "#12234a", ink: "#bfdbfe", dark: true },
  face: { back: "#1d2b0c", ink: "#d9f99d", dark: true },
  week: { back: "#221c44", ink: "#ddd6fe", dark: true },
  change: { back: "#3a1f0c", ink: "#fed7aa", dark: true },
  mostly: { back: "#1a1730", ink: "#ede9fe", dark: true },
  ticket: { back: "#24104d", ink: "#ffffff", pick: "#c4b5fd", dark: true },
} satisfies Record<string, Look>;
/** The told slides' fields, taking turns; never the one of the slide before. */
const TOLD_LOOKS: Look[] = [LOOK.change, LOOK.fresh, LOOK.face, LOOK.back, LOOK.day, LOOK.pulse, LOOK.first];
const GENRE_COLORS = ["#38bdf8", "#a78bfa", "#f59e0b", "#2dd4bf"];

/** Numbers and dates in the interface's language, not the phone's. */
const count = (n: number): string => Math.round(n).toLocaleString(textLocale());

const clock = (h: number): string => `${String(h).padStart(2, "0")}:00`;

/** Monday first; 2024-01-01 was a Monday. */
function weekdayNames(): { short: string; long: string }[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(2024, 0, 1 + i);
    return { short: d.toLocaleDateString(textLocale(), { weekday: "short" }), long: d.toLocaleDateString(textLocale(), { weekday: "long" }) };
  });
}

/** A pulse row's name: "Mo 9." for a day, "Nov." for a month. */
function rowLabel(r: PulseRow): string {
  const d = new Date(r.at);
  if (r.unit === "month") return d.toLocaleDateString(textLocale(), { month: "short" });
  return T("{weekday} {day}", { weekday: d.toLocaleDateString(textLocale(), { weekday: "short" }).replace(/\.$/, ""), day: d.getDate() });
}

const longestWord = (text: string): number => Math.max(4, replayWordLength(text));

interface CoverIndex {
  art: ReturnType<typeof replayArtworkIndex>;
  byId: Map<string, string>;
  bySong: Map<string, string>;
  byAlbum: Map<string, string>;
  byArtist: Map<string, string>;
}

/** This phone's covers by song, album and artist: the computer's songs are shown with the phone's own pictures where it has them. */
function coverIndex(tracks: { id: string; title: string; artist: string; album?: string; albumArtist?: string; thumb?: string }[]): CoverIndex {
  const index: CoverIndex = { art: replayArtworkIndex(tracks), byId: new Map(), bySong: new Map(), byAlbum: new Map(), byArtist: new Map() };
  for (const t of tracks) {
    if (!t.thumb) continue;
    index.byId.set(t.id, t.thumb);
    index.bySong.set(`${t.title}|${t.artist}`.toLowerCase(), t.thumb);
    if (t.album) {
      index.byAlbum.set(`${t.album}|${t.albumArtist || t.artist}`.toLowerCase(), t.thumb);
      index.byAlbum.set(`${t.album}|${t.artist}`.toLowerCase(), t.thumb);
    }
    if (!index.byArtist.has(t.artist.toLowerCase())) index.byArtist.set(t.artist.toLowerCase(), t.thumb);
  }
  return index;
}

/** The phone's own picture first (the computer's addresses lead to the server its own way), the computer's where the phone has none. */
const songCover = (t: { id?: string; name: string; sub: string; thumb: string }, index: CoverIndex): string =>
  index.art.song({ id: t.id, title: t.name, artist: t.sub, thumb: t.thumb })[0] || "";

function withCovers(summary: ReplaySummary, index: CoverIndex): ReplaySummary {
  return {
    ...summary,
    tracks: summary.tracks.map((t) => ({ ...t, thumb: songCover(t, index), coverFallbacks: index.art.song({ id: t.id, title: t.name, artist: t.sub, thumb: t.thumb }) })),
    albums: summary.albums.map((a) => ({ ...a, thumb: index.art.album({ name: a.name, artist: a.sub, thumb: a.thumb })[0] || "", coverFallbacks: index.art.album({ name: a.name, artist: a.sub, thumb: a.thumb }) })),
    artists: summary.artists.map((a) => ({ ...a, thumb: index.byArtist.get(a.name.toLowerCase()) || a.thumb })),
  };
}

/** Whose listening it is besides this phone's, and how far it goes: the time today, else the day. */
function whoseSaid(devices: string, at: number): string {
  const d = new Date(at);
  return d.toDateString() === new Date().toDateString()
    ? T("This phone and {devices} · as of {time}", { devices, time: `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` })
    : T("This phone and {devices} · up to {date}", { devices, date: d.toLocaleDateString(textLocale(), { day: "numeric", month: "short" }) });
}

/** "Today", "Yesterday", else the weekday and date. */
function dayTitle(at: number): string {
  const d = new Date(at);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return T("Today");
  if (d.toDateString() === yesterday.toDateString()) return T("Yesterday");
  return d.toLocaleDateString(textLocale(), { weekday: "long", day: "numeric", month: "long", ...(d.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}) });
}

/**
 * Big type, tight. The lines are closer than the font's own height, so the first line's top and the last
 * line's bottom lose a little of the glyphs: the room above keeps an umlaut whole, the room below a g, p or y.
 */
const bigType = (size: number) => ({ fontSize: size, lineHeight: Math.round(size * replayLineHeight()), letterSpacing: -size * 0.045, paddingTop: Math.round(size * 0.1), paddingBottom: Math.round(size * 0.16) });

/** A size at which all of `text` fits in `lines` lines of `width`: no word broken, nothing cut off, as big as `max`. */
function fitType(text: string, width: number, max: number, lines: number, min = 22): number {
  const byWord = width / (longestWord(text) * 0.6);
  const byLines = (width * lines) / replayTextUnits(text);
  return Math.round(Math.max(min, Math.min(max, byWord, byLines)));
}

/** A slide's headline, its words coming up one after another, as big as the look asks and smaller where a word wouldn't fit; Codex's second line under it. */
function Headline({ text, body, size, width, look, pick }: { text: string; body?: string; size: number; width: number; look: Look; pick?: boolean }) {
  const fit = fitType(text, width, size, 2);
  return (
    <>
      <Words text={text} style={[styles.heavy, bigType(fit), { color: pick && look.pick ? look.pick : look.ink }]} />
      {!!body && (
        <Rise delay={300}>
          <Text style={[styles.sayBody, { color: look.ink }]}>{body}</Text>
        </Rise>
      )}
    </>
  );
}

/** A round-ended button across the slide. */
function Pill({ label, onPress, back, ink, height, icon = true }: { label: string; onPress: () => void; back: string; ink: string; height: number; icon?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.pill, { height, borderRadius: height / 2, backgroundColor: back, opacity: pressed ? 0.85 : 1 }]}>
      {icon && <Play size={18} color={ink} fill={ink} />}
      <Text style={[styles.pillText, { color: ink }]}>{label}</Text>
    </Pressable>
  );
}

/** A rank drawn in outline only, as the five songs' numbers are. */
function Outline({ n, size, width, ink }: { n: number; size: number; width: number; ink: string }) {
  return (
    <Svg width={width} height={Math.round(size * 0.8)}>
      <SvgText x={width / 2} y={Math.round(size * 0.74)} fontSize={size} fontWeight="900" textAnchor="middle" fill="none" stroke={ink} strokeWidth={Math.max(1.5, size / 52)}>
        {String(n)}
      </SvgText>
    </Svg>
  );
}

interface Part {
  label: string;
  share: number;
  color: string;
}

/** A share of a whole as one thin bar in parts, each named under it with its share. */
function ShareBlock({ title, parts, ink, delay, big }: { title: string; parts: Part[]; ink: string; delay: number; big?: boolean }) {
  return (
    <View style={styles.shareBlock}>
      <Text style={[styles.label, { color: ink, opacity: 0.6 }]}>{title}</Text>
      <Grow delay={delay} duration={900} style={[styles.shareBar, big && { height: 34, borderRadius: 10 }]}>
        {parts.map((p) => (
          <View key={p.label} style={{ flex: Math.max(0.0001, p.share), backgroundColor: p.color }} />
        ))}
      </Grow>
      <View style={styles.shareLegend}>
        {parts.map((p) => (
          <View key={p.label} style={styles.shareItem}>
            <View style={[styles.shareDot, { backgroundColor: p.color }]} />
            <Text numberOfLines={1} style={[styles.shareLabel, { color: ink }]}>
              {p.label} {T("{n}%", { n: Math.round(p.share * 100) })}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Hours, plays and, where there's room, songs and artists, counting up; what changed against the stretch before beside their names. */
function Numbers({ s, look, size, W, four }: { s: RollingSummary; look: Look; size: number; W: number; four: boolean }) {
  const { before } = s;
  const short = s.totalMs < 3_600_000;
  const said = (c: ReturnType<typeof changeOf>, what: (c: { percent: number; by: number }) => string): string => (c && c.way !== "same" ? `${c.way === "up" ? "+" : "−"}${what(c)}` : "");
  const cells = [
    { value: s.totalMs, format: short ? (n: number) => count(n / 60_000) : hoursText, label: short ? T("MINUTES") : T("HOURS"), more: said(changeOf(s.totalMs, before?.totalMs, 30 * 60_000), (c) => T("{n}%", { n: count(c.percent) })) },
    { value: s.plays, format: count, label: T("PLAYS"), more: before?.detailed ? said(changeOf(s.plays, before.plays, 10), (c) => count(c.by)) : "" },
    { value: s.counts.tracks, format: count, label: T("SONGS"), more: "" },
    { value: s.counts.artists, format: count, label: T("ARTISTS"), more: s.window.period !== "all" && s.newFaceCount > 0 ? T("{count} new", { count: s.newFaceCount }) : "" },
  ].slice(0, four ? 4 : 2);
  return (
    <View style={styles.numbers}>
      {cells.map((c, i) => {
        // As big as its last figure lets it be, so it doesn't change while it counts.
        const fit = Math.round(Math.min(size, (W / 2 - 14) / (Math.max(2, c.format(c.value).length) * 0.6)));
        return (
          <Rise key={i} delay={420 + i * 90} style={styles.numberCell}>
            <CountUp value={c.value} format={c.format} delay={420 + i * 90} style={[styles.number, { color: look.ink, fontSize: fit, lineHeight: Math.round(size * 1.08), letterSpacing: -fit * 0.045 }]} />
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={[styles.label, { color: look.ink }]}>
              {[c.label, c.more].filter(Boolean).join(" · ")}
            </Text>
          </Rise>
        );
      })}
    </View>
  );
}

/** The seven days as bars, the part after ten at night dark, the rest light under it. */
function DayBars({ days, running, look, k }: { days: ReplayDay[]; running: boolean; look: Look; k: number }) {
  const [room, onLayout] = useRoom();
  const v = useEnter(260, 900, "even");
  const most = Math.max(1, ...days.map((d) => d.ms));
  const night = days.some((d) => d.nightMs >= 60_000);
  const barRoom = Math.min(230 * k, room - 44 - (night ? 26 : 0));
  return (
    <View style={[styles.flex, { justifyContent: "flex-end" }]} onLayout={onLayout}>
      {barRoom > 30 && (
        <>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {days.map((d, i) => {
              const h = d.ms > 0 ? Math.max(6, Math.round((d.ms / most) * barRoom)) : 3;
              const dark = d.ms > 0 ? Math.round((d.nightMs / d.ms) * h) : 0;
              const today = running && i === days.length - 1;
              const { weekday, day } = dayLabel(d);
              const [a, b] = turnOf(i, days.length, 0.45);
              return (
                <View key={d.date} style={{ flex: 1, justifyContent: "flex-end" }}>
                  <Animated.View style={{ height: h, borderRadius: Math.min(7, h / 2), overflow: "hidden", transformOrigin: "bottom", transform: [{ scaleY: eased(v, a, b, 0.001, 1) }] }}>
                    <View style={{ height: dark, backgroundColor: look.ink }} />
                    <View style={{ flex: 1, backgroundColor: alpha(look.ink, d.ms > 0 ? 0.32 : 0.2) }} />
                  </Animated.View>
                  <Text numberOfLines={1} style={[styles.barDay, { color: look.ink }]}>
                    {weekday}
                  </Text>
                  <Text style={[styles.barDate, { color: look.ink }, today && { textDecorationLine: "underline", opacity: 1, fontWeight: "800" }]}>{day}</Text>
                </View>
              );
            })}
          </View>
          {night && (
            <View style={styles.legend}>
              {[
                { color: look.ink, text: T("22:00 to 5:00") },
                { color: alpha(look.ink, 0.32), text: T("the rest of the day") },
              ].map((x) => (
                <View key={x.text} style={styles.shareItem}>
                  <View style={[styles.legendDot, { backgroundColor: x.color }]} />
                  <Text style={[styles.shareLabel, { color: look.ink }]}>{x.text}</Text>
                </View>
              ))}
            </View>
          )}
        </>
      )}
    </View>
  );
}

/** The opening: which stretch it's about, the story of the day, loud, over the week's days or the top albums, and the numbers. */
function OpenSlide(props: {
  k: number;
  W: number;
  s: RollingSummary;
  asked: Asked;
  source: string;
  note: string;
  onPeriod: (p: RollingPeriod) => void;
  onStep: (by: 1 | -1) => void;
  lead?: LeadStory;
  at: number;
  stories: number;
  onStory: () => void;
  covers: string[];
}) {
  const { k, W, s, asked, source, note, onPeriod, onStep, lead, at, stories, onStory, covers } = props;
  const look = LOOK.open;
  const { window: w, before } = s;
  const has = !!lead;
  const headline = lead?.headline ?? T("Nothing here yet");
  const week = w.period === "week";
  const range = rangeText(w.firstDay, w.lastDay);
  const size = fitType(headline, W, 58 * k, week ? 3 : 2);
  // The first story comes with the slide; one asked for comes at once.
  const turned = useRef(false);
  const arrow = (by: 1 | -1, on: boolean): ReactNode => (
    <Pressable onPress={() => onStep(by)} disabled={!on} accessibilityRole="button" accessibilityLabel={by === 1 ? T("The stretch before") : T("The stretch after")} hitSlop={8} style={({ pressed }) => [styles.arrow, { backgroundColor: alpha(look.ink, pressed ? 0.24 : 0.12), opacity: on ? 1 : 0.35 }]}>
      {by === 1 ? <ChevronLeft size={17} color={look.ink} strokeWidth={3} /> : <ChevronRight size={17} color={look.ink} strokeWidth={3} />}
    </Pressable>
  );
  return (
    <>
      <Rise>
        <Text style={[styles.eyebrow, { color: look.ink }]}>{T("SONGSTA REPLAY")}</Text>
        {!!source && <Text style={[styles.source, { color: look.ink }]}>{source}</Text>}
      </Rise>
      <Rise delay={80}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.periods} style={styles.periodRow}>
          {ROLLING_PERIODS.map((p) => {
            const on = p === asked.period;
            return (
              <Pressable key={p} onPress={() => onPeriod(p)} accessibilityRole="button" accessibilityLabel={[periodNames(p).pill, periodNames(p).counted].filter(Boolean).join(", ")} accessibilityState={{ selected: on }} style={[styles.chip, { backgroundColor: on ? look.ink : alpha(look.ink, 0.12) }]}>
                <Text style={[styles.chipText, { color: on ? look.pick : look.ink }]}>{periodNames(p).pill}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
        {(has || s.older || !w.running) && (
          <View style={styles.rangeRow}>
            {w.period !== "all" && arrow(1, s.older)}
            <Text numberOfLines={1} style={[styles.range, { color: look.ink, fontSize: Math.min(14, (W - 96 - (stories > 1 ? 76 : 0)) / (range.length * 0.46)) }]}>
              {range}
            </Text>
            {w.period !== "all" && arrow(-1, !w.running)}
            <View style={styles.flex} />
            {stories > 1 && (
              <Pressable
                onPress={() => {
                  turned.current = true;
                  onStory();
                }}
                accessibilityRole="button"
                accessibilityLabel={T("Story {number} of {count} · Show another", { number: at + 1, count: stories })}
                hitSlop={8}
                style={({ pressed }) => [styles.dice, { backgroundColor: alpha(look.ink, pressed ? 0.24 : 0.12) }]}
              >
                <TurningDice at={at} ink={look.ink} />
                <Text style={[styles.chipText, { color: look.ink }]}>{`${at + 1}/${stories}`}</Text>
              </Pressable>
            )}
          </View>
        )}
        {has && !!before && <Text style={[styles.compared, { color: look.ink }]}>{T("compared with {range}", { range: rangeText(before.firstDay, before.lastDay) })}</Text>}
      </Rise>
      <View style={{ marginTop: Math.round(16 * k) }}>
        <Rise delay={140}>
          <Text style={[styles.label, { color: look.ink }]}>{w.running ? periodNames(w.period).own : T("Looking back")}</Text>
        </Rise>
        <Words key={headline} text={headline} delay={turned.current ? 0 : 160} style={[styles.heavy, bigType(size), { color: look.ink, marginTop: Math.round(4 * k) }]} />
        {!!lead?.body && (
          <Rise key={lead.kind} delay={turned.current ? 200 : 420}>
            <Text style={[styles.leadBody, { color: look.ink }]}>{lead.body}</Text>
          </Rise>
        )}
      </View>
      {!has && <Text style={[styles.empty, { color: look.ink }]}>{T("Play something first — Replay fills in as this phone counts what you listen to.")}</Text>}
      {has && (week ? <DayBars days={s.dayRows} running={w.running} look={look} k={k} /> : <CoverFan covers={covers} k={k} W={W} back={look.back} />)}
      {has && <Numbers s={s} look={look} size={Math.round(50 * k)} W={W} four={!week} />}
      {has && !!note && k > 0.9 && <Text style={[styles.small, { color: look.ink }]}>{note}</Text>}
    </>
  );
}

/** The dice of "Show another": it rolls with every story. */
function TurningDice({ at, ink }: { at: number; ink: string }) {
  const v = useRef(new Animated.Value(at)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: at, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [v, at]);
  return (
    <Animated.View style={{ transform: [{ rotate: v.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "180deg"] }) }] }}>
      <Dices size={15} color={ink} strokeWidth={2.5} />
    </Animated.View>
  );
}

/** Three covers dealt out in the room between the headline and the numbers, the first in the middle and on top. */
function CoverFan({ covers, k, W, back }: { covers: string[]; k: number; W: number; back: string }) {
  const [room, onLayout] = useRoom();
  const big = Math.round(Math.min(162 * k, room * 0.74, W * 0.47));
  const side = Math.round(big * 0.9);
  const shift = Math.round(big * 0.54);
  const at = (size: number, dx: number, dy: number) => ({ left: Math.round(W / 2 + dx - size / 2), top: Math.round(room / 2 + dy - size / 2) });
  const [mid, left, right] = covers;
  return (
    <View style={styles.flex} onLayout={onLayout}>
      {room > 60 && big > 48 && (
        <>
          {!!left && (
            <Rise delay={380} tilt={-10} style={[styles.fanCard, at(side, -shift, big * 0.07), { backgroundColor: back }]}>
              <Cover uri={left} size={side} radius={12} />
            </Rise>
          )}
          {!!right && (
            <Rise delay={460} tilt={10} style={[styles.fanCard, at(side, shift, big * 0.07), { backgroundColor: back }]}>
              <Cover uri={right} size={side} radius={12} />
            </Rise>
          )}
          {!!mid && (
            <Rise key={mid} delay={280} tilt={-2} style={[styles.fanCard, at(big, 0, -big * 0.05), { backgroundColor: back }]}>
              <Cover uri={mid} size={big} radius={12} />
            </Rise>
          )}
        </>
      )}
    </View>
  );
}

const MovingCircle = Animated.createAnimatedComponent(Circle);
/** A ring that fills as far as `part` (0–1), its words in the middle: an album's songs heard. */
function Ring({ part, size, ink, label }: { part: number; size: number; ink: string; label: string }) {
  const { live } = useStage();
  const r = size / 2 - 4;
  const round = 2 * Math.PI * r;
  // A line's dashes can't be moved by the native side: it's the one thing here JavaScript moves itself.
  const v = useRef(new Animated.Value(live ? 0 : 1)).current;
  useEffect(() => {
    if (!live) return;
    const run = Animated.timing(v, { toValue: 1, duration: 800, delay: 320, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    run.start();
    return () => run.stop();
  }, [v, live]);
  const full = round * (1 - Math.min(1, Math.max(0, part)));
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} style={{ position: "absolute", transform: [{ rotate: "-90deg" }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={alpha(ink, 0.18)} strokeWidth={5} fill="none" />
        <MovingCircle cx={size / 2} cy={size / 2} r={r} stroke={ink} strokeWidth={5} fill="none" strokeLinecap="round" strokeDasharray={`${round} ${round}`} strokeDashoffset={v.interpolate({ inputRange: [0, 1], outputRange: [round, full] })} />
      </Svg>
      <Text style={{ color: ink, fontSize: 11, fontWeight: "900" }}>{label}</Text>
    </View>
  );
}

/** N°1: the album of the period, rolling in and staying tilted, with its badge; how much of it was heard; the songs liked best from it. */
function FirstSlide({ k, W, eyebrow, album, favs, onPlay, run, runSay }: { k: number; W: number; eyebrow: string; album: ReplayTop; favs: ReplayTop[]; onPlay?: () => void; run?: { heard: number; total: number }; runSay?: string }) {
  const look = LOOK.first;
  const [room, onLayout] = useRoom();
  // Tilted, its corners stand out a little over its own height.
  const side = Math.round(Math.min(300 * k, W * 0.88, (room - 40 * k) * 0.93));
  const badge = Math.round(Math.min(92 * k, side * 0.32));
  const titleSize = fitType(album.name, W, 52 * k, 3);
  return (
    <>
      <Rise>
        <Text style={[styles.eyebrow, { color: look.ink }]}>{eyebrow}</Text>
      </Rise>
      <View style={[styles.flex, styles.center]} onLayout={onLayout}>
        {side > 64 && (
          <View style={{ width: side, height: side + Math.round(badge * 0.4) }}>
            <Rise delay={60} tilt={-3} style={[styles.lifted, { width: side, height: side, borderRadius: 14, backgroundColor: look.back }]}>
              <Cover uri={album.thumb} fallbacks={album.coverFallbacks} size={side} radius={14} />
            </Rise>
            <Rise delay={620} tilt={-12} style={[styles.badge, { width: badge, height: badge, borderRadius: badge / 2, left: Math.round(side * 0.92 - badge / 2), top: Math.round(side * 0.97 - badge / 2), backgroundColor: look.ink }]}>
              <Text style={[styles.badgeText, { color: look.back, fontSize: Math.round(badge * 0.37), letterSpacing: -badge * 0.02 }]}>N°1</Text>
            </Rise>
          </View>
        )}
      </View>
      <Words text={album.name} delay={300} slant={false} style={[styles.heavy, bigType(titleSize), { color: look.ink }]} />
      <Rise delay={460}>
        <Text numberOfLines={2} style={[styles.meta, { color: look.ink }]}>
          {[album.sub, fmtHours(album.ms), plural(album.plays, T("play"), T("plays"))].filter(Boolean).join(" · ")}
        </Text>
        {run && run.heard >= 3 ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 12 }}>
            <Ring part={run.heard / run.total} size={Math.round(48 * Math.max(0.85, k))} ink={look.ink} label={`${run.heard}/${run.total}`} />
            <View style={{ flex: 1 }}>
              {runSay ? <Text style={{ color: look.ink, fontSize: 15, fontWeight: "900" }}>{runSay}</Text> : null}
              <Text style={{ color: look.ink, fontSize: 13, opacity: 0.75 }}>{T("{heard} of {total} songs heard", { heard: run.heard, total: run.total })}</Text>
            </View>
          </View>
        ) : null}
      </Rise>
      {!!onPlay && <PlayRow label={T("Play album")} onPress={onPlay} look={look} round={Math.round(58 * k)} delay={560} />}
      {favs.length > 0 && (
        <Rise delay={660} style={[styles.favBox, { backgroundColor: alpha(look.ink, 0.08) }]}>
          <Text style={[styles.label, { color: look.ink, opacity: 0.6 }]}>{T("Most played from it")}</Text>
          {favs.map((t) => (
            <View key={t.id ?? t.name} style={styles.favRow}>
              <Cover uri={t.thumb} fallbacks={t.coverFallbacks} size={36} radius={6} />
              <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.favTitle, { color: look.ink }]}>
                {t.name}
              </Text>
              <Text style={[styles.favCount, { color: look.ink }]}>{t.plays}×</Text>
            </View>
          ))}
        </Rise>
      )}
    </>
  );
}

/** A round play button with what it plays beside it. */
function PlayRow({ label, onPress, look, round, delay }: { label: string; onPress: () => void; look: Look; round: number; delay: number }) {
  return (
    <Rise delay={delay} style={{ alignSelf: "flex-start", maxWidth: "100%" }}>
      <Pressable onPress={onPress} accessibilityRole="button" style={styles.playRow}>
        <View style={[styles.playRound, { width: round, height: round, borderRadius: round / 2, backgroundColor: look.ink }]}>
          <Play size={Math.round(round * 0.4)} color={look.back} fill={look.back} />
        </View>
        <Text numberOfLines={1} style={[styles.playLabel, { color: look.ink }]}>
          {label}
        </Text>
      </Pressable>
    </Rise>
  );
}

/** Five songs, by how often they played: the first big, ranks in outline; dealt in from both sides. */
function FiveSlide({ k, W, five, onPlay, pid, say }: { k: number; W: number; five: ReplayTop[]; onPlay: (at: number) => void; pid: string; say?: ReplayLine | null }) {
  const look = LOOK.five;
  const [room, onLayout] = useRoom();
  const r = Math.min(k, room / (150 + (five.length - 1) * 92));
  const most = Math.max(1, ...five.map((t) => t.plays));
  return (
    <>
      <Headline look={look} size={40 * k} width={W} text={say?.headline ?? replayHeadline("topSongs", pid)} body={say?.body} />
      <View style={[styles.flex, styles.middle]} onLayout={onLayout}>
        {room > 0 &&
          five.map((t, i) => {
            const first = i === 0;
            return (
              <Rise key={t.id ?? i} delay={160 + i * 110}>
                <Pressable
                  onPress={() => onPlay(i)}
                  accessibilityLabel={T("Play {title}", { title: t.name })}
                  style={[styles.fiveRow, { height: Math.round((first ? 150 : 84) * r), marginTop: i ? Math.round(8 * r) : 0 }]}
                >
                  <Outline n={i + 1} size={Math.round((first ? 132 : 70) * r)} width={Math.round((first ? 56 : 52) * r)} ink={look.ink} />
                  <View style={first ? [styles.lifted, { borderRadius: 12, backgroundColor: look.back }] : undefined}>
                    <Cover uri={t.thumb} fallbacks={t.coverFallbacks} size={Math.round((first ? 100 : 70) * r)} radius={first ? 12 : 9} />
                  </View>
                  <View style={styles.fiveText}>
                    <Text numberOfLines={first ? 3 : 2} adjustsFontSizeToFit style={[styles.fiveTitle, { color: look.ink, fontSize: Math.max(15, Math.round((first ? 23 : 17) * r)) }]}>
                      {t.name}
                    </Text>
                    <Text numberOfLines={1} style={[styles.fiveSub, { color: look.ink }]}>
                      {first ? t.sub : `${t.sub} · ${t.plays}×`}
                    </Text>
                    <Grow delay={460 + i * 110} style={{ height: first ? 8 : 6, borderRadius: 4, marginTop: first ? 8 : 4, width: `${Math.round((t.plays / most) * 100)}%`, backgroundColor: first ? look.ink : alpha(look.ink, 0.85) }} />
                    {first && <Text style={[styles.fivePlays, { color: look.ink }]}>{plural(t.plays, T("play"), T("plays"))}</Text>}
                  </View>
                </Pressable>
              </Rise>
            );
          })}
      </View>
      <Rise delay={820} style={styles.foot}>
        <Pill label={T("Play these five")} onPress={() => onPlay(0)} back={look.ink} ink={look.back} height={Math.round(Math.max(46, 52 * k))} />
      </Rise>
    </>
  );
}

/** Prime time, hour by hour from midnight down, along a line from night through the day to night again. */
function PrimeSlide({ k, W, hours, say }: { k: number; W: number; hours: number[]; say?: ReplayLine | null }) {
  const look = LOOK.prime;
  const [room, onLayout] = useRoom();
  const v = useEnter(220, 1000, "even");
  const peak = hours.reduce((best, ms, h, all) => (ms > all[best] ? h : best), 0);
  const max = Math.max(1, ...hours);
  const rowH = Math.min(26 * k, room / 24);
  const barH = Math.max(4, Math.min(14, Math.round(rowH * 0.58)));
  const reach = W - 44 - 74;
  return (
    <>
      <Headline look={look} pick size={42 * k} width={W} text={say?.headline ?? replayText("peakHour", { time: clock(peak) })} body={say?.body} />
      <Rise delay={160}>
        <Text style={[styles.note, { color: look.ink }]}>{T("Each bar is an hour, from midnight at the top to 23:00 at the bottom.")}</Text>
      </Rise>
      <View style={[styles.flex, styles.middle]} onLayout={onLayout}>
        {room > 0 && (
          <View style={{ height: Math.floor(rowH * 24) }}>
            <Animated.View style={[styles.dayLine, { transformOrigin: "top", transform: [{ scaleY: eased(v, 0, 0.8, 0.001, 1) }] }]}>
              <LinearGradient colors={["#312e81", "#f472b6", "#fde68a", "#fb923c", "#312e81"]} locations={[0, 0.26, 0.5, 0.74, 1]} style={[styles.flex, { borderRadius: 2 }]} />
            </Animated.View>
            {hours.map((ms, h) => {
              const [a, b] = turnOf(h, 24, 0.6);
              return (
                <View key={h} style={[styles.hourRow, { height: rowH }]}>
                  <Text style={[styles.hourLabel, { color: look.ink }]}>{h % 3 === 0 ? clock(h).slice(0, 2) : ""}</Text>
                  <Animated.View
                    style={{
                      height: barH,
                      borderRadius: barH / 2,
                      width: ms ? Math.max(6, (ms / max) * reach) : 4,
                      backgroundColor: h === peak ? look.pick : alpha(look.ink, ms ? 0.36 : 0.12),
                      transformOrigin: "left",
                      transform: [{ scaleX: eased(v, a, b, 0.001, 1) }],
                    }}
                  />
                  {h === peak && (
                    <Rise delay={1500} style={{ marginLeft: 8 }}>
                      <Text style={[styles.hourPeak, { color: look.pick }]}>{fmtHours(ms)}</Text>
                    </Rise>
                  )}
                </View>
              );
            })}
          </View>
        )}
      </View>
    </>
  );
}

/** The pulse: a row for every day (or month), the bar as wide as you listened, opening from the middle; the top one wears its song. */
function PulseSlide({ k, W, rows, cover, say }: { k: number; W: number; rows: PulseRow[]; cover?: string; say?: ReplayLine | null }) {
  const look = LOOK.pulse;
  const [room, onLayout] = useRoom();
  const v = useEnter(200, 1000, "even");
  const max = Math.max(1, ...rows.map((r) => r.ms));
  const peak = rows.findIndex((r) => r.ms === max);
  const rowH = Math.min(38 * k, room / Math.max(1, rows.length));
  const barH = Math.max(5, Math.min(22, Math.round(rowH * 0.6)));
  const font = Math.max(9, Math.min(12, Math.round(rowH * 0.42)));
  const reach = W - 52 - 64 - 8;
  const disc = Math.round(Math.min(40, rowH * 1.1));
  return (
    <>
      <Headline look={look} size={62 * k} width={W} text={say?.headline ?? replayText("pulse")} body={say?.body} />
      <Rise delay={160}>
        <Text style={[styles.note, { color: look.ink }]}>{rows[0]?.unit === "month" ? T("Each row is a month. The wider, the more played.") : T("Each row is a day. The wider, the more played.")}</Text>
      </Rise>
      <View style={[styles.flex, styles.middle]} onLayout={onLayout}>
        {room > 0 &&
          rows.map((r, i) => {
            const top = i === peak;
            const weight = top ? ("900" as const) : ("600" as const);
            const [a, b] = turnOf(i, rows.length, 0.6);
            return (
              <Animated.View key={r.at} style={[styles.pulseRow, { height: rowH, opacity: eased(v, a, a + 0.12, 0, 1) }]}>
                <Text numberOfLines={1} style={[styles.pulseLabel, { color: look.ink, fontSize: font, fontWeight: weight }]}>
                  {rowLabel(r)}
                </Text>
                <View style={styles.pulseMid}>
                  <Animated.View style={{ width: r.ms ? Math.max(barH, (r.ms / max) * reach) : barH, height: barH, borderRadius: barH / 2, backgroundColor: top ? look.ink : alpha(look.ink, r.ms ? 0.2 : 0.08), transform: [{ scaleX: eased(v, a, b, 0.05, 1) }] }} />
                  {top && !!cover && disc > 16 && (
                    <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
                      <Rise delay={1400} style={[styles.pulseDisc, { width: disc, height: disc, borderRadius: disc / 2, borderColor: look.back }]}>
                        <Cover uri={cover} size={disc - 6} radius={(disc - 6) / 2} />
                      </Rise>
                    </View>
                  )}
                </View>
                <Text numberOfLines={1} style={[styles.pulseValue, { color: look.ink, fontSize: font, fontWeight: weight }]}>
                  {r.ms ? fmtHours(r.ms) : ""}
                </Text>
              </Animated.View>
            );
          })}
      </View>
    </>
  );
}

/** Your day of the week: seven blocks pushed in, the day itself dark; the one close behind told at the foot. */
function DaySlide({ k, W, weekdays, names, say }: { k: number; W: number; weekdays: number[]; names: { long: string }[]; say?: ReplayLine | null }) {
  const look = LOOK.day;
  const [room, onLayout] = useRoom();
  const best = weekdays.reduce((b, ms, i, all) => (ms > all[b] ? i : b), 0);
  const max = Math.max(1, weekdays[best]);
  const second = weekdays.reduce((b, ms, i, all) => (i !== best && (b < 0 || ms > all[b]) ? i : b), -1);
  const rowH = Math.min(66 * k, room / 7.9);
  const gap = rowH * 0.15;
  const most = W - 82;
  const least = Math.min(most * 0.56, 150 * k);
  const font = Math.max(14, Math.min(20, Math.round(rowH * 0.31)));
  return (
    <>
      <Headline look={look} size={50 * k} width={W} text={say?.headline ?? replayText("weekHighlight", { weekday: names[best].long })} body={say?.body} />
      <View style={[styles.flex, styles.middle]} onLayout={onLayout}>
        {room > 0 &&
          weekdays.map((ms, i) => (
            <Rise key={i} delay={140 + i * 70} style={[styles.dayRow, { height: rowH, marginTop: i ? gap : 0 }]}>
              <View style={[styles.dayBlock, { width: least + (ms / max) * (most - least), borderRadius: Math.round(rowH * 0.27), paddingHorizontal: Math.round(rowH * 0.27), backgroundColor: i === best ? look.ink : alpha(look.ink, 0.14) }]}>
                <Text numberOfLines={1} style={[styles.dayName, { color: i === best ? look.back : look.ink, fontSize: font }]}>
                  {names[i].long}
                </Text>
              </View>
              <Text numberOfLines={1} style={[styles.dayValue, { color: look.ink }]}>
                {ms ? fmtHours(ms) : "–"}
              </Text>
            </Rise>
          ))}
      </View>
      {second >= 0 && weekdays[second] > 0 && (
        <Rise delay={760} style={styles.foot}>
          <Text style={[styles.footText, { color: look.ink }]}>{T("Close behind: {weekday} with {time}", { weekday: names[second].long, time: fmtHours(weekdays[second]) })}</Text>
        </Rise>
      )}
    </>
  );
}

/** The faces: the first as a big picture, the next four in rows with their time. */
function FacesSlide({ k, W, faces, photo, total, onOpen, say }: { k: number; W: number; faces: ReplayTop[]; photo: (a: ReplayTop) => string; total: number; onOpen: (name: string) => void; say?: ReplayLine | null }) {
  const look = LOOK.faces;
  const [room, onLayout] = useRoom();
  const first = faces[0];
  const rest = faces.slice(1, 5);
  const rowH = Math.round(Math.min(68 * k, Math.max(44, (room - 150) / Math.max(1, rest.length) - 8)));
  const cardH = Math.round(Math.max(120, Math.min(262 * k, room - rest.length * (rowH + 8) - 12)));
  const most = Math.max(1, ...rest.map((a) => a.ms));
  return (
    <>
      <Headline look={look} size={48 * k} width={W} text={say?.headline ?? replayText("artists")} body={say?.body} />
      <View style={[styles.flex, styles.middle]} onLayout={onLayout}>
        {room > 0 && (
          <>
            <Rise delay={140}>
              <Pressable onPress={() => onOpen(first.name)} accessibilityRole="button" style={[styles.faceCard, { height: cardH }]}>
                <Cover uri={photo(first)} size={W} radius={0} style={{ width: W, height: cardH }} />
                <LinearGradient colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.72)"]} locations={[0.45, 1]} style={StyleSheet.absoluteFill} />
                <View style={styles.faceCardText}>
                  <Text style={[styles.label, { color: "#fff", opacity: 0.8 }]}>{T("Number 1")}</Text>
                  <Text numberOfLines={1} adjustsFontSizeToFit style={styles.faceCardName}>
                    {first.name}
                  </Text>
                  <Text style={styles.faceCardLine}>{[fmtHours(first.ms), plural(first.plays, T("play"), T("plays"))].join(" · ")}</Text>
                </View>
              </Pressable>
            </Rise>
            {rest.map((a, i) => (
              <Rise key={a.name} delay={360 + i * 90}>
                <Pressable onPress={() => onOpen(a.name)} accessibilityRole="button" style={[styles.faceRow, { height: rowH }]}>
                  <Cover uri={photo(a)} size={Math.round(rowH * 0.82)} radius={Math.round(rowH * 0.41)} />
                  <View style={styles.faceText}>
                    <View style={styles.faceLine}>
                      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.faceName, { color: look.ink }]}>
                        {a.name}
                      </Text>
                      <Text style={[styles.faceTime, { color: look.ink }]}>{fmtHours(a.ms)}</Text>
                    </View>
                    <Grow delay={600 + i * 90} style={[styles.faceBar, { width: `${Math.round((a.ms / most) * 100)}%`, backgroundColor: look.ink }]} />
                  </View>
                </Pressable>
              </Rise>
            ))}
          </>
        )}
      </View>
      <Rise delay={860} style={styles.foot}>
        <Text style={[styles.footText, { color: look.ink, opacity: 0.6 }]}>{T("{artists} in all", { artists: plural(total, T("artist"), T("artists")) })}</Text>
      </Rise>
    </>
  );
}

/** New to you: how many, as big as it goes, and the songs to play. */
function FreshSlide({ k, W, total, fresh, onPlay, say }: { k: number; W: number; total: number; fresh: ReplayTop[]; onPlay: (at: number) => void; say?: ReplayLine | null }) {
  const look = LOOK.fresh;
  const [room, onLayout] = useRoom();
  const rowH = Math.round(46 * Math.min(1, k));
  const shown = fresh.slice(0, Math.max(0, Math.min(10, Math.floor((room + 6) / (rowH + 6)))));
  return (
    <>
      <Headline look={look} size={48 * k} width={W} text={say?.headline ?? replayFirstHeard(total)} body={say?.body} />
      <View style={[styles.flex, styles.middle]} onLayout={onLayout}>
        {shown.map((t, i) => (
          <Rise key={t.id ?? i} delay={160 + i * 60}>
            <Pressable onPress={() => onPlay(i)} accessibilityLabel={T("Play {title}", { title: t.name })} style={[styles.freshRow, { height: rowH, marginTop: i ? 6 : 0 }]}>
              <Cover uri={t.thumb} fallbacks={t.coverFallbacks} size={rowH - 4} radius={7} />
              <View style={styles.freshText}>
                <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.freshTitle, { color: look.ink }]}>
                  {t.name}
                </Text>
                <Text numberOfLines={1} style={[styles.freshSub, { color: look.ink }]}>
                  {t.sub}
                </Text>
              </View>
              <Text style={[styles.freshCount, { color: look.ink }]}>{t.plays}×</Text>
            </Pressable>
          </Rise>
        ))}
      </View>
      <Rise delay={760} style={styles.foot}>
        <Pill label={T("Play the new ones")} onPress={() => onPlay(0)} back={look.ink} ink={look.back} height={Math.round(Math.max(46, 52 * k))} />
      </Rise>
    </>
  );
}

/** The week's rhythm: an average weekday against an average weekend day, of the days the period had. */
function WeekSlide({ k, W, say, weekday, weekend }: { k: number; W: number; say: ReplayLine; weekday: number; weekend: number }) {
  const look = LOOK.week;
  const most = Math.max(1, weekday, weekend);
  return (
    <>
      <Headline look={look} size={46 * k} width={W} text={say.headline} body={say.body} />
      <View style={[styles.flex, styles.center, { alignSelf: "stretch", gap: 22 * k }]}>
        {[
          { label: T("Monday to Friday"), minutes: weekday },
          { label: T("Weekend"), minutes: weekend },
        ].map((row, i) => (
          <Rise key={row.label} delay={200 + i * 160} style={{ alignSelf: "stretch" }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Text style={{ color: look.ink, fontSize: 15, fontWeight: "800" }}>{row.label}</Text>
              <Text style={{ color: look.ink, fontSize: 14, opacity: 0.75 }}>{T("{minutes} min a day", { minutes: row.minutes })}</Text>
            </View>
            <View style={{ height: 14, borderRadius: 7, backgroundColor: alpha(look.ink, 0.12), marginTop: 8, overflow: "hidden" }}>
              <Grow delay={420 + i * 200} duration={900} style={{ height: 14, borderRadius: 7, width: `${Math.max(3, (row.minutes / most) * 100)}%`, backgroundColor: look.ink }} />
            </View>
          </Rise>
        ))}
      </View>
    </>
  );
}

/** The top five of each week and the ways between them; who climbed most stands out. */
function WeeksChart({ movers, rising, W, H, look }: { movers: Movers; rising?: string; W: number; H: number; look: Look }) {
  const v = useEnter(260, 900);
  const names = Math.round(W * 0.31);
  const left = 24;
  const right = W - names - 12;
  const top = 12;
  const bottom = H - 30;
  // Five places, and one line under them for everyone else.
  const step = (bottom - top) / 5.6;
  const y = (rank: number | null): number => (rank !== null && rank <= 5 ? top + (rank - 1) * step : bottom);
  const x = (week: number): number => left + ((right - left) / 3) * week;
  const heard = movers.weeks.map((w, i) => (w.ms > 0 ? i : -1)).filter((i) => i >= 0);
  const last = heard[heard.length - 1];
  const lines = movers.lines
    .map((m) => {
      const out = (m.ranks[last] ?? 99) > 5;
      const up = !out && m.key === rising;
      return { m, out, up, color: up ? look.ink : alpha(look.ink, out ? 0.25 : 0.45), width: up ? 6 : out ? 2 : 3 };
    })
    // The one on the way up lies over the others.
    .sort((a, b) => Number(a.up) - Number(b.up) || Number(b.out) - Number(a.out));
  const day = (d: string): string => new Date(`${d}T12:00:00`).toLocaleDateString(textLocale(), { day: "numeric", month: "numeric" });
  return (
    <View style={{ width: W, height: H }} accessible accessibilityLabel={T("Your top five, week by week")}>
      <Svg width={W} height={H} style={StyleSheet.absoluteFill}>
        {[1, 2, 3, 4, 5].map((r) => (
          <SvgText key={r} x={0} y={y(r) + 5} fontSize={13} fontWeight="800" fill={alpha(look.ink, 0.5)}>
            {String(r)}
          </SvgText>
        ))}
        {lines.map(({ m, out, color, width }) => (
          <Path
            key={m.key}
            d={heard
              .map((week, i) => {
                if (!i) return `M${x(week)} ${y(m.ranks[week])}`;
                const middle = (x(heard[i - 1]) + x(week)) / 2;
                return `C${middle} ${y(m.ranks[heard[i - 1]])} ${middle} ${y(m.ranks[week])} ${x(week)} ${y(m.ranks[week])}`;
              })
              .join(" ")}
            fill="none"
            stroke={color}
            strokeWidth={width}
            strokeLinecap="round"
            strokeDasharray={out ? "2 7" : undefined}
          />
        ))}
        {lines.flatMap(({ m, up }) => heard.filter((week) => (m.ranks[week] ?? 99) <= 5).map((week) => <Circle key={`${m.key}${week}`} cx={x(week)} cy={y(m.ranks[week])} r={up ? 8 : 5} fill={up ? look.ink : "#a77346"} />))}
      </Svg>
      {/* The slide's own colour, drawn away to the right: the ways appear week by week. */}
      <View style={{ position: "absolute", left: left - 14, top: 0, width: right - left + 30, height: bottom + 14, overflow: "hidden" }} pointerEvents="none">
        <Animated.View style={{ width: "100%", height: "100%", backgroundColor: look.back, transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [0, right - left + 30] }) }] }} />
      </View>
      {lines
        .filter((l) => !l.out)
        .map(({ m, up }) => (
          <Rise key={m.key} delay={900 + (m.ranks[last] ?? 5) * 60} style={{ position: "absolute", left: x(last) + 16, top: y(m.ranks[last]) - 11, width: W - x(last) - 16 }}>
            <Text numberOfLines={1} style={{ color: look.ink, fontSize: 14, lineHeight: 22, fontWeight: up ? "900" : "700", opacity: up ? 1 : 0.8 }}>
              {m.name}
            </Text>
          </Rise>
        ))}
      {movers.weeks.map((w, i) => (
        <Text key={w.firstDay} numberOfLines={1} style={{ position: "absolute", left: i ? x(i) - 40 : 0, top: bottom + 12, width: 80, textAlign: i ? "center" : "left", color: look.ink, fontSize: 11.5, fontWeight: "700", opacity: i === 3 ? 1 : 0.62 }}>
          {day(w.firstDay)}
        </Text>
      ))}
    </View>
  );
}

/** Four weeks: who climbed, who came back, who grew quieter. */
function MoversSlide({ k, W, movers, photo, onOpen }: { k: number; W: number; movers: Movers; photo: (m: Mover) => string; onOpen: (name: string) => void }) {
  const look = LOOK.change;
  const [room, onLayout] = useRoom();
  const chartH = Math.round(Math.min(250 * k, room * 0.5));
  const groups = [
    { kind: "riser" as const, title: T("Climbers"), list: movers.risers },
    { kind: "back" as const, title: T("Back again"), list: movers.back },
    { kind: "quieter" as const, title: T("Grown quieter"), list: movers.quieter },
  ].filter((g) => g.list.length > 0);
  // One of each first, then second ones as long as there's room (a title takes 22, a row 52).
  const show = groups.map(() => 1);
  let left = room - chartH - 28 - groups.length * (22 + 52);
  for (const more of [2, 3]) groups.forEach((g, i) => g.list.length >= more && show[i] === more - 1 && left >= 60 && ((show[i] = more), (left -= 52)));
  let n = 0;
  return (
    <>
      <Rise>
        <Text style={[styles.eyebrow, { color: look.ink }]}>{T("WHAT CHANGED")}</Text>
      </Rise>
      <Headline look={look} size={42 * k} width={W} text={moversHeadline(movers)} />
      <View style={[styles.flex, { marginTop: 14 }]} onLayout={onLayout}>
        {room > 0 && (
          <>
            {chartH > 110 && <WeeksChart movers={movers} rising={climberIn(movers)?.key} W={W} H={chartH} look={look} />}
            <View style={{ flex: 1, justifyContent: "space-evenly", paddingTop: 8 }}>
              {groups.map((g, i) => (
                <View key={g.kind}>
                  <Rise delay={700 + n * 100}>
                    <Text style={[styles.label, { color: look.ink, opacity: 0.6, height: 22 }]}>{g.title}</Text>
                  </Rise>
                  {g.list.slice(0, show[i]).map((m) => (
                    <Rise key={m.key} delay={740 + n++ * 100}>
                      <Pressable onPress={() => onOpen(m.name)} accessibilityLabel={T("Open {name}", { name: m.name })} style={styles.moverRow}>
                        <Cover uri={photo(m)} size={44} radius={22} />
                        <View style={styles.freshText}>
                          <Text numberOfLines={1} style={[styles.freshTitle, { color: look.ink, fontSize: 16.5, fontWeight: "900" }]}>
                            {m.name}
                          </Text>
                          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.freshSub, { color: look.ink, fontSize: 13 }]}>
                            {moverText(g.kind, m)}
                          </Text>
                        </View>
                      </Pressable>
                    </Rise>
                  ))}
                </View>
              ))}
            </View>
          </>
        )}
      </View>
    </>
  );
}

/** Twelve months, season by season: each month's album and how long it was, the longest one dark. */
function ChaptersSlide({ k, W, s, chapters, text, cover }: { k: number; W: number; s: RollingSummary; chapters: Chapter[]; text: { headline: string; body: string }; cover: (m: ReplayMonth) => string }) {
  const look = LOOK.change;
  const [room, onLayout] = useRoom();
  const v = useEnter(260, 1200, "even");
  const months = s.monthRows;
  const most = Math.max(1, ...months.map((m) => m.ms));
  // A chapter's name takes a little less than a month's row.
  const rowH = Math.min(30 * k, (room - 24) / (months.length + chapters.length * 0.85));
  const font = Math.max(10, Math.min(13, rowH * 0.48));
  const art = Math.round(rowH * 0.86);
  const reach = W - 40 - art - 10 - 62;
  return (
    <>
      <Rise>
        <Text style={[styles.eyebrow, { color: look.ink }]}>{T("YOUR YEAR IN CHAPTERS")}</Text>
        <Text style={[styles.source, { color: look.ink }]}>{`${rangeText(s.window.firstDay, s.window.lastDay)} · ${fmtHours(s.totalMs)}`}</Text>
      </Rise>
      <Headline look={look} size={44 * k} width={W} text={text.headline} />
      <View style={[styles.flex, styles.middle]} onLayout={onLayout}>
        {room > 0 &&
          chapters.map((c, i) => (
            <View key={i}>
              <Animated.View style={{ height: rowH * 0.85, justifyContent: "flex-end", paddingBottom: 3, opacity: eased(v, turnOf(c.from, months.length, 0.7)[0], turnOf(c.from, months.length, 0.7)[0] + 0.12, 0, 1) }}>
                <Text numberOfLines={1} style={[styles.label, { color: look.ink, opacity: 0.6, fontSize: Math.min(11, font) }]}>
                  {[seasonName(c.season), c.album?.name].filter(Boolean).join(" · ")}
                </Text>
              </Animated.View>
              {months.slice(c.from, c.to).map((m, n) => {
                const [a, b] = turnOf(c.from + n, months.length, 0.7);
                const peak = m.ms === most;
                const thumb = m.album ? cover(m) : "";
                return (
                  <View key={m.month} style={{ flexDirection: "row", alignItems: "center", height: rowH }}>
                    <Text numberOfLines={1} style={{ width: 40, color: look.ink, fontSize: font, fontWeight: peak ? "900" : "700" }}>
                      {new Date(`${m.month}-15T12:00:00`).toLocaleDateString(textLocale(), { month: "short" }).replace(/\.$/, "")}
                    </Text>
                    <Animated.View style={{ width: art, height: art, opacity: eased(v, a, b, 0, 1) }}>
                      {thumb ? <Cover uri={thumb} size={art} radius={5} /> : <View style={{ width: art, height: art, borderRadius: 5, backgroundColor: alpha(look.ink, 0.12) }} />}
                    </Animated.View>
                    <Animated.View style={{ marginLeft: 10, height: Math.round(rowH * 0.5), borderRadius: rowH * 0.25, width: m.ms ? Math.max(8, (m.ms / most) * reach) : 4, backgroundColor: peak ? look.ink : alpha(look.ink, m.ms ? 0.5 : 0.2), transformOrigin: "left", transform: [{ scaleX: eased(v, a, b, 0.001, 1) }] }} />
                    <Animated.View style={{ marginLeft: 8, opacity: eased(v, b - 0.08, b, 0, 1) }}>
                      <Text numberOfLines={1} style={{ color: look.ink, fontSize: font, fontWeight: peak ? "900" : "700" }}>
                        {m.ms ? fmtHours(m.ms) : ""}
                      </Text>
                    </Animated.View>
                  </View>
                );
              })}
            </View>
          ))}
      </View>
      <Rise delay={1500} style={[styles.foot, styles.footBox, { backgroundColor: alpha(look.ink, 0.1) }]}>
        <Text style={[styles.footText, { color: look.ink, lineHeight: 19 }]}>{text.body}</Text>
      </Rise>
    </>
  );
}

/** Back after a long pause: the song, rolling in, and the pause as a line drawn from then to now; the others to play. */
function ComebackSlide({ k, W, pid, songs, onPlay, say }: { k: number; W: number; pid: string; songs: Comeback[]; onPlay: (at: number) => void; say?: ReplayLine | null }) {
  const look = LOOK.back;
  const top = songs[0];
  const side = Math.round(Math.min(W * 0.62, 230 * k));
  const then = new Date(top.lastBefore).toLocaleDateString(textLocale(), { month: "long", year: "numeric" });
  const line = useEnter(760, 800);
  const dot = { position: "absolute", left: 0, width: 12, height: 12, borderRadius: 6, backgroundColor: look.ink } as const;
  return (
    <>
      <Headline look={look} size={50 * k} width={W} text={say?.headline ?? replayHeadline("comeback", pid)} body={say?.body} />
      <View style={[styles.flex, styles.center]}>
        <Rise delay={140} tilt={-3}>
          <Pressable onPress={() => onPlay(0)} accessibilityLabel={T("Play {title}", { title: top.title })}>
            <Cover uri={top.thumb} size={side} radius={14} />
          </Pressable>
        </Rise>
        <View style={{ alignSelf: "stretch", marginTop: 18 * k }}>
          <Rise delay={420}>
            <Text numberOfLines={2} style={{ color: look.ink, fontSize: Math.round(26 * k), fontWeight: "900", letterSpacing: -0.6, textAlign: "center" }}>
              {top.title}
            </Text>
            <Text numberOfLines={1} style={{ color: look.ink, opacity: 0.7, fontSize: 14, textAlign: "center", marginTop: 2 }}>
              {top.artist}
            </Text>
          </Rise>
          <Rise delay={1500} style={{ marginTop: 18 * k }}>
            <Text style={{ color: look.ink, fontSize: 15, fontWeight: "800", textAlign: "center" }}>{T("{days} days apart", { days: top.days })}</Text>
          </Rise>
          <View style={{ height: 14, justifyContent: "center", marginTop: 8, marginHorizontal: 8 }}>
            <Animated.View style={{ height: 2, backgroundColor: look.ink, opacity: 0.45, transformOrigin: "left", transform: [{ scaleX: line }] }} />
            <Rise delay={640} style={dot} />
            <Animated.View style={[dot, { opacity: line.interpolate({ inputRange: [0, 0.05], outputRange: [0, 1], extrapolate: "clamp" }), transform: [{ translateX: line.interpolate({ inputRange: [0, 1], outputRange: [0, W - 28] }) }] }]} />
          </View>
          <Rise delay={1300} style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 6, marginHorizontal: 4 }}>
            <Text style={{ color: look.ink, opacity: 0.7, fontSize: 12 }}>{`${T("then")} · ${then}`}</Text>
            <Text style={{ color: look.ink, opacity: 0.7, fontSize: 12 }}>{T("now")}</Text>
          </Rise>
        </View>
      </View>
      <Rise delay={900} style={styles.foot}>
        <Pill label={T("Play the comebacks")} onPress={() => onPlay(0)} back={look.ink} ink={look.back} height={Math.round(Math.max(46, 52 * k))} />
      </Rise>
    </>
  );
}

/** A new face: an artist heard for the first time, their way in part by part, and the others new with them. */
function NewFaceSlide({ k, W, period, range, faces, steps, plays, photo, onOpen, onPlay, say }: { k: number; W: number; period: RollingPeriod; range: string; faces: NewFace[]; steps: ArtistStep[]; plays: number; photo: (a: NewFace) => string; onOpen: (name: string) => void; onPlay?: () => void; say?: ReplayLine | null }) {
  const look = LOOK.face;
  const top = faces[0];
  const [room, onLayout] = useRoom();
  const v = useEnter(620, 900, "even");
  const side = Math.round(Math.min(266 * k, W * 0.78, room - 24 * k));
  const badge = Math.round(Math.min(86 * k, side * 0.34));
  const nameSize = fitType(top.name, W, 56 * k, 2);
  const most = Math.max(1, ...steps.map((x) => x.plays));
  const many = steps.length > 7;
  const align = steps.length > 4 ? ("center" as const) : ("left" as const);
  const eyebrow = period === "week" ? T("New in your week") : period === "fourWeeks" ? T("New in your month") : T("New in your year");
  const named = (x: ArtistStep): string => {
    const d = new Date(`${x.day}T12:00:00`);
    if (x.unit === "day") return d.toLocaleDateString(textLocale(), { weekday: "short" }).replace(/\.$/, "");
    if (x.unit === "week") return T("from {date}", { date: d.toLocaleDateString(textLocale(), { day: "numeric", month: "numeric" }) });
    return d.toLocaleDateString(textLocale(), { month: many ? "narrow" : "short" }).replace(/\.$/, "");
  };
  return (
    <>
      <Rise>
        <Text style={[styles.eyebrow, { color: look.ink }]}>{eyebrow}</Text>
        <Text style={[styles.source, { color: look.ink }]}>{range}</Text>
      </Rise>
      <View style={[styles.flex, styles.center]} onLayout={onLayout}>
        {side > 64 && (
          <View style={{ width: side, height: side }}>
            <Rise delay={80} tilt={-4}>
              <Pressable onPress={() => onOpen(top.name)} accessibilityLabel={T("Open {name}", { name: top.name })} style={[styles.lifted, { borderRadius: 14, backgroundColor: look.back }]}>
                <Cover uri={photo(top)} size={side} radius={14} />
              </Pressable>
            </Rise>
            <Rise delay={640} tilt={-12} style={[styles.badge, { width: badge, height: badge, borderRadius: badge / 2, left: Math.round(side * 0.95 - badge / 2), top: Math.round(side * 0.95 - badge / 2), backgroundColor: look.ink }]}>
              <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.badgeText, { color: look.back, fontSize: Math.round(badge * 0.3), paddingHorizontal: 6 }]}>
                {T("NEW")}
              </Text>
            </Rise>
          </View>
        )}
      </View>
      <Words text={top.name} delay={320} slant={false} style={[styles.heavy, bigType(nameSize), { color: look.ink, marginTop: Math.round(10 * k) }]} />
      <Rise delay={480}>
        <Text style={[styles.leadBody, { color: look.ink }]}>{T("{plays} so far, number {rank} of your artists.", { plays: countText(plays, "play"), rank: top.rank })}</Text>
        {!!say?.body && faces.length > 1 && <Text style={[styles.freshSub, { color: look.ink, marginTop: 4, fontSize: 13 }]}>{say.body}</Text>}
      </Rise>
      {steps.length > 1 && (
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: many ? 5 : 11, marginTop: Math.round(18 * k) }}>
          {steps.map((x, i) => {
            const [a, b] = turnOf(i, steps.length, 0.55);
            return (
              <View key={x.day} style={{ flex: 1 }}>
                <Animated.View style={{ opacity: eased(v, b - 0.15, b, 0, 1) }}>
                  <Text numberOfLines={1} style={{ color: look.ink, fontSize: many ? 11 : 13.5, fontWeight: "900", marginBottom: 4, textAlign: align }}>
                    {x.plays || !many ? `${x.plays}×` : ""}
                  </Text>
                </Animated.View>
                <Animated.View style={{ height: x.plays ? Math.max(6, (x.plays / most) * 74 * k) : 4, borderRadius: x.plays ? 6 : 2, backgroundColor: x.plays ? look.ink : alpha(look.ink, 0.25), transformOrigin: "bottom", transform: [{ scaleY: eased(v, a, b, 0.001, 1) }] }} />
                <Text numberOfLines={1} style={{ color: look.ink, fontSize: 11, fontWeight: "600", opacity: 0.7, marginTop: 5, textAlign: align }}>
                  {named(x)}
                </Text>
              </View>
            );
          })}
        </View>
      )}
      {!!onPlay && <PlayRow label={T("More from {artist}", { artist: top.name })} onPress={onPlay} look={look} round={Math.round(54 * k)} delay={1000} />}
      {faces.length > 1 && (
        <Rise delay={1120} style={{ flexDirection: "row", gap: 8, marginTop: 14 * k, overflow: "hidden" }}>
          {faces.slice(1, 4).map((a) => (
            <Pressable key={a.key} onPress={() => onOpen(a.name)} style={{ flexShrink: 1, flexDirection: "row", alignItems: "center", gap: 6, paddingRight: 11, borderRadius: 18, backgroundColor: alpha(look.ink, 0.1) }}>
              <Cover uri={photo(a)} size={30} radius={15} />
              <Text numberOfLines={1} style={{ flexShrink: 1, color: look.ink, fontSize: 13, fontWeight: "700" }}>
                {a.name}
              </Text>
            </Pressable>
          ))}
        </Rise>
      )}
    </>
  );
}

/** Mostly which genre, as one tall bar whose parts drop onto each other; how it sounded and where it came from under it. */
function MostlySlide({ k, W, genre, genres, formats, sources, say }: { k: number; W: number; genre?: string; genres: Part[]; formats: Part[]; sources: Part[]; say?: ReplayLine | null }) {
  const look = LOOK.mostly;
  const [room, onLayout] = useRoom();
  const minH = 30;
  const total = Math.min(room - 4, 410 * k);
  const spare = Math.max(0, total - genres.length * minH);
  const column = Math.round(112 * k);
  // Without genres they have the slide to themselves.
  const big = !genres.length;
  const blocks = (
    <View style={big && { gap: 34 * k }}>
      {formats.length > 0 && (
        <Rise delay={big ? 260 : 700}>
          <ShareBlock title={T("How it sounded")} parts={formats} ink={look.ink} delay={big ? 360 : 800} big={big} />
        </Rise>
      )}
      {sources.length > 0 && (
        <Rise delay={big ? 420 : 820}>
          <ShareBlock title={T("Where it came from")} parts={sources} ink={look.ink} delay={big ? 520 : 940} big={big} />
        </Rise>
      )}
    </View>
  );
  return (
    <>
      <Headline look={look} size={58 * k} width={W} text={say?.headline ?? (genre ? replayText("genreFocus", { genre }) : formats.length ? T("How it sounded") : T("Where it came from"))} body={say?.body} />
      <View style={[styles.flex, styles.middle]} onLayout={onLayout}>
        {!genres.length && blocks}
        {room > 0 &&
          genres.map((p, i) => {
            const top = i === 0 ? 18 : 0;
            const bottom = i === genres.length - 1 ? 18 : 0;
            // The lowest first, the biggest last and on top.
            const delay = 160 + (genres.length - 1 - i) * 130;
            return (
              <View key={p.label} style={[styles.genreRow, { height: Math.round(minH + spare * p.share) }]}>
                <Rise delay={delay} style={{ width: column, height: "100%", backgroundColor: p.color, borderTopLeftRadius: top, borderTopRightRadius: top, borderBottomLeftRadius: bottom, borderBottomRightRadius: bottom }} />
                <Rise delay={delay + 220} style={styles.flex}>
                  <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.genreName, { color: look.ink }]}>
                    {p.label}
                    <Text style={styles.genreShare}>{`  ${T("{n}%", { n: Math.round(p.share * 100) })}`}</Text>
                  </Text>
                </Rise>
              </View>
            );
          })}
      </View>
      {genres.length > 0 && blocks}
    </>
  );
}

/** The ending: a ticket for the period, and what to do with it. */
function TicketSlide(props: {
  k: number;
  W: number;
  periodName: string;
  line: string;
  headliner?: string;
  album?: string;
  cover?: string;
  onTop: () => void;
  onKeep: () => void;
  onHistory: () => void;
  /** the slides that didn't come into today's story */
  more: number;
  onMore: () => void;
  pid: string;
  say?: ReplayLine | null;
}) {
  const { k, W, periodName, line, headliner, album, cover, onTop, onKeep, onHistory, more, onMore, pid, say } = props;
  const look = LOOK.ticket;
  const [room, onLayout] = useRoom();
  const cardW = Math.round(W - 24 * k);
  // On a small screen the bar code goes first: the whole ticket stays clear of the words over it and the button under it.
  const short = room < 300;
  const coverH = Math.round(Math.max(short ? 30 : 64, Math.min(184 * k, room - (short ? 180 : 236))));
  const pillH = Math.round(Math.max(44, 52 * k));
  return (
    <>
      <Headline look={look} pick size={44 * k} width={W} text={say?.headline ?? replayHeadline("outro", pid)} body={say?.body} />
      <View style={[styles.flex, styles.center]} onLayout={onLayout}>
        {room > 0 && (
          <Rise delay={160} style={[styles.ticket, { width: cardW }]}>
            <Cover uri={cover} size={cardW} radius={0} style={{ width: cardW, height: coverH }} />
            <View style={[styles.perforation, { top: coverH - 13 }]}>
              <View style={[styles.notch, { left: -13, backgroundColor: look.back }]} />
              <View style={styles.dashes}>
                {Array.from({ length: 24 }, (_, i) => (
                  <View key={i} style={styles.dash} />
                ))}
              </View>
              <View style={[styles.notch, { right: -13, backgroundColor: look.back }]} />
            </View>
            <View style={styles.stub}>
              <Text style={styles.stubBrand}>{T("ADMIT ONE · SONGSTA REPLAY")}</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit style={styles.stubPeriod}>
                {periodName}
              </Text>
              <Text numberOfLines={1} adjustsFontSizeToFit style={styles.stubLine}>
                {line}
              </Text>
              {!!headliner && (
                <Text numberOfLines={1} adjustsFontSizeToFit style={styles.stubLine}>
                  {T("Headliner: {name}", { name: headliner })}
                </Text>
              )}
              {!!album && (
                <Text numberOfLines={1} adjustsFontSizeToFit style={styles.stubLine}>
                  {T("Album: {name}", { name: album })}
                </Text>
              )}
              {!short && (
                <Grow delay={760} duration={900} style={styles.barcode}>
                  {Array.from({ length: 96 }, (_, i) => (
                    <View key={i} style={{ width: [2, 1, 3, 1, 2, 1, 3][i % 7], backgroundColor: "#1c1917", marginRight: [2, 3, 2, 1, 3, 2, 1][i % 7] }} />
                  ))}
                </Grow>
              )}
            </View>
          </Rise>
        )}
      </View>
      <View style={[styles.foot, styles.actions]}>
        <Rise delay={560}>
          <Pill label={T("Play your top songs")} onPress={onTop} back="#ffffff" ink="#1a1033" height={pillH} />
        </Rise>
        <Rise delay={640}>
          <Pill label={T("Keep them as a playlist")} onPress={onKeep} back="rgba(255,255,255,0.14)" ink="#ffffff" height={pillH} icon={false} />
        </Rise>
        <Rise delay={720}>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <View style={styles.flex}>
              <Pill label={T("Listening history")} onPress={onHistory} back="rgba(255,255,255,0.14)" ink="#ffffff" height={pillH} icon={false} />
            </View>
            {more > 0 && (
              <View style={styles.flex}>
                <Pill label={`${T("Show more")} (${more})`} onPress={onMore} back="rgba(255,255,255,0.14)" ink="#ffffff" height={pillH} icon={false} />
              </View>
            )}
          </View>
        </Rise>
      </View>
    </>
  );
}

interface StorySlide {
  key: string;
  /** how long it stays before the next comes; 0 for the last */
  seconds: number;
  look: Look;
  render(): ReactNode;
}

/** Whether how it sounded and where it came from is worth a slide: all of it from one place, and nothing else known about it, tells nothing. */
function hasSound({ formats, sources }: { formats: { hires: number; lossless: number; lossy: number }; sources: { local: number; jf: number; ss: number } }): boolean {
  const total = sources.local + sources.jf + sources.ss;
  return formats.hires + formats.lossless + formats.lossy > 0 || [sources.local, sources.jf, sources.ss].filter((ms) => ms >= total * 0.005).length > 1;
}

type Asked = { period: RollingPeriod; back: number };
/** Which slide stands on the screen, and whether it came over another one; each change has a number of its own. */
interface Scene {
  turn: number;
  index: number;
  fade: boolean;
}

/** A new count while music plays: not after every few seconds of it. */
const RECOUNT_MS = 15_000;

export function ReplayScreen() {
  const nav = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const live = useReducedMotion() !== true;
  const [asked, setAsked] = useState<Asked>({ period: "week", back: 0 });
  // The stretch just tapped, while it's being counted.
  const [coming, setComing] = useState<Asked | null>(null);
  // The slides that didn't make it into today's story, behind the ticket once asked for.
  const [more, setMore] = useState(false);
  const [told, setTold] = useState<LeadKind | null>(null);
  const [scene, setScene] = useState<Scene>({ turn: 0, index: 0, fade: false });
  const [leaving, setLeaving] = useState<{ turn: number; slide: StorySlide } | null>(null);
  const [held, setHeld] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const listens = useListens((s) => s.listens);
  const shared = useListens((s) => s.shared);
  const missing = useListens((s) => s.missing);
  const libraryTracks = useLibrary((s) => s.data.tracks);
  const artistIds = useLibrary((s) => s.data.artistIds);
  const albums = useLibrary((s) => s.albums);
  const favorites = useLibrary((s) => s.data.favorites);
  const session = useSession((s) => s.session);
  // The slides' colour goes up to the screen's edge, without the app's dark shade over it.
  useNoStatusScrim();
  // With a sync service, the other devices' newest plays are asked for at once.
  useEffect(() => void readListensNow(), []);
  const all = useMemo<PhoneListen[]>(() => (shared.length ? [...listens, ...shared] : listens), [listens, shared]);
  const covers = useMemo(() => coverIndex(libraryTracks), [libraryTracks]);
  const byId = useMemo(() => new Map(libraryTracks.map((t) => [t.id, t])), [libraryTracks]);
  const ownStats = useReplay((s) => s.own);
  const remoteStats = useReplay((s) => s.remote);
  // Counted when it opens and for every other stretch; while music plays, now and then.
  const [nonce, setNonce] = useState(0);
  const counted = useMemo(() => {
    const buckets = phoneReplayBuckets(shared);
    return { at: Date.now(), buckets, summary: rollingSummary(buckets, all, asked.period, asked.back) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce, asked]);
  const heardNow = useRef([ownStats, remoteStats, all]);
  useEffect(() => {
    if (heardNow.current[0] === ownStats && heardNow.current[1] === remoteStats && heardNow.current[2] === all) return;
    heardNow.current = [ownStats, remoteStats, all];
    const timer = setTimeout(() => setNonce((n) => n + 1), counted.summary.totalMs ? Math.max(0, counted.at + RECOUNT_MS - Date.now()) : 0);
    return () => clearTimeout(timer);
  }, [ownStats, remoteStats, all, counted]);
  const { summary } = counted;
  const measured = useMemo(() => phoneStory(summary, (id) => byId.get(id)), [summary, byId]);
  const data = useMemo(() => withCovers(measured.data, covers), [measured, covers]);
  const { facts, pulse } = measured;

  // The stories the stretch has, today's first, then the others, the most striking first.
  const stories = useMemo(() => {
    const bpmOf = (id: string): number | undefined => {
      const t = byId.get(id);
      return t && sharedSoundOf(t)?.bpm;
    };
    const list = leadStories(summary, { tempo: averageTempo(summary.every, bpmOf), tempoBefore: summary.before && averageTempo(summary.before.every, bpmOf), here: T("This phone") });
    if (!list.length) return list;
    const first = asked.back === 0 ? storyOfToday(summary.window, list) : 0;
    return [list[first], ...list.filter((_, i) => i !== first)];
  }, [summary, byId, asked.back]);
  const storyAt = Math.max(0, told ? stories.findIndex((x) => x.kind === told) : 0);
  const lead = stories[storyAt];

  // The period's facts for Codex's lines (src/lib/replayLines.ts).
  const story = useMemo(() => {
    // The top album's run (Codex's "Ein Album am Stück"): the library's album of that name and artist, its
    // songs played in the period.
    const top = data.albums[0];
    const albumHere = top ? albums.find((a) => a.title.toLowerCase() === top.name.toLowerCase() && (!top.sub || a.artist.toLowerCase() === top.sub.toLowerCase())) : undefined;
    const played = new Set(summary.every.filter((t) => t.plays > 0).map((t) => t.id));
    return replayFacts({ ...measured.input, albumRun: albumRunOf(albumHere, played) });
  }, [summary, measured, data, albums]);
  const names = useMemo(weekdayNames, []);
  // The other devices that played something in this stretch (the computer, mostly), and their latest play.
  const { from, to } = summary.window;
  const others = useMemo(() => {
    const latest = new Map<string, number>();
    for (const l of shared) if (l.at >= from && l.at < to) latest.set(l.deviceName || "?", Math.max(latest.get(l.deviceName || "?") ?? 0, l.at));
    return latest;
  }, [shared, from, to]);
  const source = others.size
    ? whoseSaid([...others.keys()].join(", "), Math.max(...others.values()))
    : missing
      ? T("The computer's listening shows here once your sync service is updated.")
      : "";
  // The total is measured to the second; which song had which part of it, only by whole months.
  const note = data.estimatedMs ? T("Some plays include estimated time from song lengths.") : summary.estimated ? T("The total is measured. Time per song is worked out from the songs' lengths.") : "";
  const has = !!lead;

  const { period } = asked;
  const range = rangeText(summary.window.firstDay, summary.window.lastDay);
  const periodName = asked.back > 0 ? range : periodNames(period).own;
  const minutes = Math.round(data.totalMs / 60000);
  const topAlbum = data.albums[0];
  const photo = (a: { name: string; thumb?: string }): string => {
    const id = artistIds[a.name.toLowerCase()];
    return (id && session ? artistPhotoUrl(session, id) : "") || a.thumb || covers.byArtist.get(a.name.toLowerCase()) || "";
  };
  // The songs liked best from the album of the period.
  const albumFavs = useMemo<ReplayTop[]>(() => {
    if (!topAlbum) return [];
    const until = summary.window.running ? Infinity : to;
    const rows = new Map<string, ReplayTop>();
    for (const l of all) {
      if (l.at < from || l.at >= until || !l.album) continue;
      if (l.album.toLowerCase() !== topAlbum.name.toLowerCase() || l.artist.toLowerCase() !== topAlbum.sub.toLowerCase()) continue;
      const row = rows.get(l.id) ?? { name: l.title, sub: l.artist, thumb: l.thumb ?? "", ms: 0, plays: 0, id: l.id };
      row.plays += 1;
      row.ms += l.ms;
      rows.set(l.id, row);
    }
    return [...rows.values()]
      .sort((a, b) => b.plays - a.plays || b.ms - a.ms)
      .slice(0, 2)
      .map((t) => ({ ...t, thumb: songCover(t, covers) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summary, topAlbum, covers]);

  // The room on a slide: under the bars on top, over the bottom edge.
  const top = insets.top + 48;
  const bottom = insets.bottom + 24;
  const W = width - PAD * 2;
  const k = Math.min(width / 390, height / 844);

  const songs = (list: ReplayTop[]) => {
    const here = new Map(useLibrary.getState().data.tracks.map((t) => [t.id, t]));
    return list.map((t) => (t.id ? here.get(t.id) : undefined)).filter((t): t is NonNullable<typeof t> => !!t);
  };
  const playList = (list: ReplayTop[], at = 0): void => {
    const playable = songs(list);
    const wanted = list[at]?.id;
    const start = Math.max(0, playable.findIndex((t) => t.id === wanted));
    if (playable.length) usePlayer.getState().playTracks(playable, start, T("Replay"));
    else toast(T("Those songs aren't in this phone's library"));
  };
  const keepTop = (): void => {
    const playable = songs(data.tracks);
    if (!playable.length) return;
    const lists = usePlaylists.getState();
    const name = T("Replay · {period}", { period: periodName });
    const id = lists.create(name);
    for (const t of playable) lists.addTrack(id, t);
    toast(T("Saved as “{name}”", { name }));
  };
  const albumHere = topAlbum ? albums.find((a) => a.title.toLowerCase() === topAlbum.name.toLowerCase() && (!topAlbum.sub || a.artist.toLowerCase() === topAlbum.sub.toLowerCase())) : undefined;

  /* ------------------------------------------------------------- from scene to scene */

  // What's on the screen right now, for the ones that change it from outside a render.
  const now = useRef<{ scene: Scene; slide: StorySlide; last: number }>(null!);
  const show = (next: Omit<Scene, "turn">): void => {
    const { scene: old, slide } = now.current;
    setLeaving(live && next.fade ? { turn: old.turn, slide } : null);
    setScene({ ...next, turn: old.turn + 1 });
  };
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setLeaving(null), FADE_MS + 90);
    return () => clearTimeout(timer);
  }, [leaving]);
  const go = (by: 1 | -1): void => {
    const { scene: old, last } = now.current;
    const index = Math.max(0, Math.min(last, old.index + by));
    if (index === old.index) return;
    show({ index, fade: true });
  };
  // Another stretch: its button is lit at once, then it's counted and fades in.
  const countTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (countTimer.current && clearTimeout(countTimer.current)), []);
  const turnTo = (next: Asked): void => {
    if (countTimer.current) clearTimeout(countTimer.current);
    setComing(next);
    countTimer.current = setTimeout(() => {
      setComing(null);
      setTold(null);
      setMore(false);
      setAsked(next);
      show({ index: 0, fade: true });
    }, 40);
  };
  const choose = (p: RollingPeriod): void => {
    if (p === asked.period && asked.back === 0) return;
    turnTo({ period: p, back: 0 });
  };
  const step = (by: 1 | -1): void => turnTo({ period: asked.period, back: Math.max(0, asked.back + by) });

  // Headlines take turns from day to day (src/lib/replayVariants.ts).
  const pid = windowId(summary.window);
  const line = (category: ReplayCategory, values: Record<string, string | number | undefined> = {}): ReplayLine | null => (has ? replayLine(category, story, pid, values) : null);
  // Everything this stretch could tell, and today's pick of it (src/lib/replayPool.ts).
  const chosen = useMemo(() => {
    const track = songsByRow(libraryTracks);
    const likedHere = songsByRow(favorites.flatMap((id) => byId.get(id) ?? []));
    const pool = slidePool({
      summary,
      stories,
      facts: story,
      bpmOf: (row) => {
        const t = track(row);
        return t && sharedSoundOf(t)?.bpm;
      },
      energyOf: (row) => {
        const t = track(row);
        return t && sharedEnergyOf(t);
      },
      thirds: energyThirds(libraryTracks.map(sharedEnergyOf)),
      yearOf: (row) => track(row)?.year,
      liked: favorites.length >= 10 ? (row) => !!likedHere(row) : undefined,
      songOf: (row) => {
        const t = track(row);
        return t && { id: t.id, title: t.title, artist: t.artist, album: t.album, thumb: t.thumb ?? "" };
      },
      here: T("This phone"),
    });
    // What the phone has no drawing for, or nothing to say to.
    const cant = new Set<string>(["calendar", "decades"]);
    if (pulse.filter((r) => r.ms > 0).length < 2) cant.add("pulse");
    if (!replayHas("weekend", story) || !replayLine("weekend", story, windowId(summary.window))) cant.add("rhythm");
    if (period === "twelveMonths" && !chaptersText(summary, chaptersOf(summary))) cant.add("chapters");
    if (!hasSound(facts)) cant.add("sound");
    return slidesOfToday(summary, pool.filter((x) => !cant.has(x.id)), stories[0]?.kind);
  }, [summary, stories, story, facts, pulse, period, byId, libraryTracks, favorites]);
  const slides = useMemo<StorySlide[]>(() => {
    const list: StorySlide[] = [];
    // The ones with a drawing of their own, by what the pool calls them.
    const charts = new Map<string, StorySlide>();
    // The opening's covers: what the story is about in the middle, then the top albums, then the top songs'.
    const fan: string[] = [];
    const about = lead?.picture;
    const told = about?.song
      ? songCover({ id: about.song.id, name: about.song.title, sub: about.song.artist, thumb: about.song.thumb }, covers)
      : about?.album
        ? covers.art.album({ name: about.album.name, artist: about.album.artist, thumb: "" })[0]
        : about?.artist
          ? photo({ name: about.artist, thumb: "" })
          : "";
    for (const thumb of [told, ...data.albums.map((a) => a.thumb), ...data.tracks.map((t) => t.thumb)]) {
      if (thumb && !fan.includes(thumb)) fan.push(thumb);
      if (fan.length === 3) break;
    }
    list.push({
      key: "open",
      seconds: has ? 9 : 0,
      look: LOOK.open,
      render: () => (
        <OpenSlide k={k} W={W} s={summary} asked={coming ?? asked} source={source} note={note} onPeriod={choose} onStep={step} lead={lead} at={storyAt} stories={stories.length} onStory={() => setTold(stories[(storyAt + 1) % stories.length].kind)} covers={fan} />
      ),
    });
    if (!has) return list;
    const week = period === "week";

    // Four weeks: who went up and came back. Twelve months: how they went by, season by season.
    if (summary.movers) {
      const { movers } = summary;
      charts.set("movers", { key: "movers", seconds: 10, look: LOOK.change, render: () => <MoversSlide k={k} W={W} movers={movers} photo={photo} onOpen={(name) => nav.navigate("Artist", { name })} /> });
    }
    if (period === "twelveMonths") {
      const chapters = chaptersOf(summary);
      const text = chaptersText(summary, chapters);
      if (text) charts.set("chapters", { key: "chapters", seconds: 11, look: LOOK.change, render: () => <ChaptersSlide k={k} W={W} s={summary} chapters={chapters} text={text} cover={(m) => (m.album ? covers.art.album({ name: m.album.name, artist: m.album.artist, thumb: m.album.thumb })[0] : "") || ""} /> });
    }

    if (topAlbum) {
      charts.set("album", {
        key: "album",
        seconds: 7,
        look: LOOK.first,
        render: () => (
          <FirstSlide
            k={k}
            W={W}
            eyebrow={asked.back ? `${T("Album")} · ${periodName}` : periodNames(period).album}
            album={topAlbum}
            favs={albumFavs}
            onPlay={albumHere ? () => usePlayer.getState().playTracks(albumHere.tracks, 0, albumHere.title) : undefined}
            run={story.albumTracks && replayLinesSpoken() ? { heard: story.albumHeard, total: story.albumTracks } : undefined}
            runSay={story.albumHeard < story.albumTracks ? replayLineOf("topAlbum.full", story, { album: topAlbum.name })?.headline : undefined}
          />
        ),
      });
    }

    // A new face: an artist heard for the first time (only with history reaching back far enough).
    if (facts.newFaces.length && period !== "all") {
      const face = facts.newFaces[0];
      const steps = artistSteps(summary, face.key, all, counted.buckets);
      const own = libraryTracks.filter((t) => [t.artist, t.albumArtist].some((a) => a?.toLowerCase() === face.key));
      const plays = summary.artists.find((a) => a.name.toLowerCase() === face.key)?.plays ?? steps.reduce((sum, x) => sum + x.plays, 0);
      charts.set("newFace", {
        key: "newFace",
        seconds: 8,
        look: LOOK.face,
        render: () => (
          <NewFaceSlide k={k} W={W} period={period} range={range} faces={facts.newFaces} steps={steps} plays={plays} say={line("newArtist", { artist: face.name, count: facts.newFaceCount })} photo={photo} onOpen={(name) => nav.navigate("Artist", { name })} onPlay={own.length ? () => usePlayer.getState().playTracks(own, 0, face.name) : undefined} />
        ),
      });
    }

    const five = data.tracks.slice(0, 5);
    const fiveSlide: StorySlide | null = !five.length ? null : { key: "five", seconds: 10, look: LOOK.five, render: () => <FiveSlide k={k} W={W} five={five} pid={pid} say={line("topTrack", { song: five[0]?.name, artist: five[0]?.sub, plays: five[0]?.plays })} onPlay={(at) => playList(five, at)} /> };

    // Back after a long pause (src/lib/replayStories.ts): only with history reaching back past it.
    if (facts.comebacks.length) {
      const back = facts.comebacks.map((c) => ({ ...c, thumb: songCover({ id: c.id, name: c.title, sub: c.artist, thumb: c.thumb }, covers) }));
      const asTop = back.map((c) => ({ id: c.id, name: c.title, sub: c.artist, thumb: c.thumb, ms: c.ms, plays: c.plays }));
      charts.set("comeback", { key: "comeback", seconds: 8, look: LOOK.back, render: () => <ComebackSlide k={k} W={W} pid={pid} songs={back} say={line("comeback", { song: back[0]?.title })} onPlay={(at) => playList(asTop, at)} /> });
    }

    if (data.hours.some((ms) => ms > 0)) charts.set("clock", { key: "clock", seconds: 8, look: LOOK.prime, render: () => <PrimeSlide k={k} W={W} hours={data.hours} say={line("timeOfDay", { time: clock(story.peakHour) })} /> });

    // The seven days said it all on the opening: no pulse of them, no day of the week, no week's rhythm.
    if (pulse.filter((r) => r.ms > 0).length >= 2) {
      const peak = pulse.reduce((best, r) => (r.ms > best.ms ? r : best), pulse[0]);
      const cover = peak.top ? songCover({ id: peak.top.id, name: peak.top.title, sub: peak.top.artist, thumb: peak.top.thumb }, covers) : topAlbum?.thumb;
      charts.set("pulse", { key: "pulse", seconds: 8, look: LOOK.pulse, render: () => <PulseSlide k={k} W={W} rows={pulse} cover={cover} say={line("pulse", { date: story.largestDay ? new Date(`${story.largestDay}T12:00:00`).toLocaleDateString(textLocale(), { day: "numeric", month: "long" }) : undefined })} /> });
    }

    // The week's rhythm (Codex's concept): only when its lines hold.
    const weekSaid = !week && replayHas("weekend", story) ? line("weekend") : null;
    if (!week && data.weekdays.some((ms) => ms > 0)) {
      const best = names[data.weekdays.reduce((b, ms, i) => (ms > data.weekdays[b] ? i : b), 0)]?.long;
      const daySaid = replayLine("weekday", story, pid, { weekday: best });
      charts.set("weekday", { key: "weekday", seconds: 7, look: LOOK.day, render: () => <DaySlide k={k} W={W} weekdays={data.weekdays} names={names} say={daySaid} /> });
    }
    if (weekSaid) charts.set("rhythm", { key: "rhythm", seconds: 7, look: LOOK.week, render: () => <WeekSlide k={k} W={W} say={weekSaid} weekday={story.weekdayMinutes} weekend={story.weekendMinutes} /> });

    if (data.artists.length) {
      charts.set("faces", {
        key: "faces",
        seconds: 9,
        look: LOOK.faces,
        render: () => <FacesSlide k={k} W={W} faces={data.artists} photo={photo} total={data.counts.artists} say={line("topArtist", { artist: data.artists[0]?.name, count: data.counts.artists })} onOpen={(name) => nav.navigate("Artist", { name })} />,
      });
    }

    // New to you; over all of it, every song was, so then there's nothing to tell.
    if (facts.freshCount > 0 && period !== "all") {
      const fresh = [...facts.fresh].sort((a, b) => b.plays - a.plays || b.ms - a.ms).map((t) => ({ ...t, thumb: songCover(t, covers) }));
      charts.set("fresh", { key: "fresh", seconds: 10, look: LOOK.fresh, render: () => <FreshSlide k={k} W={W} total={facts.freshCount} fresh={fresh} say={line("discoveries", { count: facts.freshCount })} onPlay={(at) => playList(fresh, at)} /> });
    }

    const formatTotal = facts.formats.hires + facts.formats.lossless + facts.formats.lossy;
    const sourceTotal = facts.sources.local + facts.sources.jf + facts.sources.ss;
    const hasGenres = enoughGenreCoverage(facts.genreTotal, data.totalMs);
    if (hasGenres || hasSound(facts)) {
      const ink = LOOK.mostly.ink;
      const genres = (hasGenres ? shareParts(facts.genres, facts.genreTotal, T("Other")) : []).map((p, i) => ({ ...p, color: i < 4 ? GENRE_COLORS[i] : alpha(ink, 0.16) }));
      const formats = [
        { label: T("Hi-Res"), share: formatTotal ? facts.formats.hires / formatTotal : 0, color: "#2dd4bf" },
        { label: T("Lossless"), share: formatTotal ? facts.formats.lossless / formatTotal : 0, color: ink },
        { label: T("Lossy"), share: formatTotal ? facts.formats.lossy / formatTotal : 0, color: alpha(ink, 0.25) },
      ].filter((p) => p.share >= 0.005);
      const sources = [
        { label: T("Jellyfin"), share: sourceTotal ? facts.sources.jf / sourceTotal : 0, color: "#8b5cf6" },
        { label: T("Navidrome"), share: sourceTotal ? facts.sources.ss / sourceTotal : 0, color: "#f472b6" },
        { label: T("Your folders"), share: sourceTotal ? facts.sources.local / sourceTotal : 0, color: "#f59e0b" },
      ].filter((p) => p.share >= 0.005);
      if (hasGenres) charts.set("genres", {
        key: "genres",
        seconds: 10,
        look: LOOK.mostly,
        render: () => <MostlySlide k={k} W={W} genre={hasGenres ? facts.genres[0]?.[0] : undefined} genres={genres} formats={formats} sources={sources} say={hasGenres ? line("genre", { genre: facts.genres[0]?.[0], genreA: facts.genres[0]?.[0], genreB: facts.genres[Math.min(facts.genres.length - 1, 4)]?.[0] }) : null} />,
      });
      if (hasSound(facts)) charts.set("sound", { key: "sound", seconds: 8, look: LOOK.mostly, render: () => <MostlySlide k={k} W={W} genres={[]} formats={formats} sources={sources} /> });
    }

    // Today's story in its order, the five songs in the middle of it; the told ones take turns with the fields.
    let turn = 0;
    const add = (id: string, seconds: number, told?: Told): void => {
      const chart = charts.get(id);
      if (!told) return void (chart && list.push(chart));
      const before = list[list.length - 1]?.look.back;
      let look = TOLD_LOOKS[turn++ % TOLD_LOOKS.length];
      if (look.back === before) look = TOLD_LOOKS[turn++ % TOLD_LOOKS.length];
      list.push({
        key: id,
        seconds,
        look,
        render: () => (
          <ToldSlide
            told={told}
            look={look}
            k={k}
            W={W}
            headline={(text, size, body) => <Headline look={look} size={size} width={W} text={text} body={body} />}
            art={(p) =>
              "song" in p
                ? covers.art.song({ ...p.song, thumb: p.song.thumb })
                : "album" in p
                  ? covers.art.album({ name: p.album.name, artist: p.album.artist, thumb: "" })
                  : [photo({ name: p.artist, thumb: summary.artists.find((a) => a.name === p.artist)?.thumb })]
            }
            onPlay={(songs, at) => playList(songs.map((x) => ({ id: x.id, name: x.title, sub: x.artist, thumb: x.thumb, ms: 0, plays: 0 })), at)}
            onOpen={(name) => nav.navigate("Artist", { name })}
          />
        ),
      });
    };
    chosen.story.forEach((x, i) => {
      if (i === chosen.five && fiveSlide) list.push(fiveSlide);
      add(x.id, 8, x.told);
    });
    if (fiveSlide && chosen.five >= chosen.story.length) list.push(fiveSlide);
    const left = chosen.rest.filter((x) => x.told || charts.has(x.id));

    const ticketAt = list.length;
    list.push({
      key: "ticket",
      seconds: 0,
      look: LOOK.ticket,
      render: () => (
        <TicketSlide
          k={k}
          W={W}
          periodName={periodName}
          line={`${unitCount(minutes, "minute")} · ${countText(data.plays, "play")}`}
          headliner={data.artists[0]?.name}
          album={topAlbum?.name}
          cover={topAlbum?.thumb ?? data.tracks[0]?.thumb}
          onTop={() => playList(data.tracks)}
          onKeep={keepTop}
          onHistory={() => setHistoryOpen(true)}
          more={more ? 0 : left.length}
          onMore={() => {
            setMore(true);
            show({ index: ticketAt + 1, fade: true });
          }}
          pid={pid}
          say={line("closing")}
        />
      ),
    });
    if (more) for (const x of left) add(x.id, 8, x.told);
    return list;
    // The slides read everything above; they're built again when what they show changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summary, data, facts, story, pulse, lead, stories, chosen, more, asked, coming, has, source, note, width, height, artistIds, session, albumHere, albumFavs, covers, names, live]);

  // A stretch with fewer slides than the one before keeps the story within them.
  const index = Math.min(scene.index, slides.length - 1);
  const slide = slides[index];
  // The bars count today's story, and what's behind the ticket by itself.
  const ticketAt = slides.findIndex((s) => s.key === "ticket");
  const behind = ticketAt >= 0 && index > ticketAt;
  const [firstBar, bars] = behind ? [ticketAt + 1, slides.slice(ticketAt + 1)] : [0, ticketAt >= 0 ? slides.slice(0, ticketAt + 1) : slides];
  now.current = { scene: { ...scene, index }, slide, last: slides.length - 1 };
  const look: Look = slide.look;
  // The bars and the cross take the new slide's ink once its colour has come up to them.
  const [edge, setEdge] = useState<Look>(look);
  useEffect(() => {
    if (!live || !scene.fade) {
      setEdge(look);
      return;
    }
    const timer = setTimeout(() => setEdge(look), FADE_WAIT);
    return () => clearTimeout(timer);
  }, [look, live, scene.fade]);

  // The clock of the bars on top: it runs on to the next slide, stops while held or with the history open.
  const progress = useRef(new Animated.Value(0)).current;
  const at = useRef(0);
  useEffect(() => {
    at.current = 0;
    progress.setValue(0);
  }, [scene.turn, progress]);
  const seconds = slide.seconds;
  useEffect(() => {
    if (!seconds || held || historyOpen) return;
    const run = Animated.timing(progress, { toValue: 1, duration: Math.max(0, (1 - at.current) * seconds * 1000), easing: Easing.linear, useNativeDriver: false });
    run.start(({ finished }) => {
      if (!finished) return;
      at.current = 0;
      go(1);
    });
    return () => {
      run.stop();
      progress.stopAnimation((v) => (at.current = v));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene.turn, seconds, held, historyOpen, progress]);

  const tap = (e: GestureResponderEvent): void => {
    go(e.nativeEvent.pageX < width * 0.3 ? -1 : 1);
  };

  // The slide that goes lies under the one that comes, still the same one: its movements aren't played again.
  const layers = [...(leaving && leaving.turn !== scene.turn ? [leaving] : []), { turn: scene.turn, slide }];
  return (
    <PullDownToClose onClose={() => nav.goBack()}>
      <View style={[styles.screen, { backgroundColor: look.back }]}>
        <StatusBar style={edge.dark || historyOpen ? "light" : "dark"} />
        {layers.map(({ turn, slide: s }) => {
          const current = turn === scene.turn;
          return (
            <ReplayLayer key={turn} fade={current && scene.fade} color={s.look.back} leaving={!current} live={live}>
              <Pressable
                onPress={tap}
                onPressIn={() => setHeld(true)}
                onPressOut={() => setHeld(false)}
                delayLongPress={250}
                onLongPress={() => undefined}
                style={[styles.stage, { paddingTop: top, paddingBottom: bottom, paddingHorizontal: PAD }]}
                accessibilityHint={T("Tap on the right for the next, on the left for the one before; hold to stop")}
              >
                {s.render()}
              </Pressable>
            </ReplayLayer>
          );
        })}
        {/* The bars: one per slide, the one showing fills as its time runs; in the slide's own ink. */}
        <View style={[styles.bars, { top: insets.top + 10 }]} pointerEvents="none">
          {bars.map((s, i) => (
            <View key={s.key} style={[styles.barTrack, { backgroundColor: alpha(edge.ink, 0.24) }]}>
              {i < index - firstBar ? (
                <View style={[styles.barFill, { width: "100%", backgroundColor: edge.ink }]} />
              ) : i === index - firstBar ? (
                <Animated.View style={[styles.barFill, { backgroundColor: edge.ink, width: seconds ? progress.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }) : "100%" }]} />
              ) : null}
            </View>
          ))}
        </View>
        <Pressable onPress={() => nav.goBack()} accessibilityLabel={T("Close")} hitSlop={10} style={[styles.close, { top: insets.top + 20 }]}>
          <X size={24} color={edge.ink} />
        </Pressable>
        {historyOpen && <HistoryList listens={all} covers={covers} onClose={() => setHistoryOpen(false)} top={insets.top} bottom={insets.bottom} />}
      </View>
    </PullDownToClose>
  );
}

/** The listening history, newest first and by day, over the story; a song still in the library plays from its row. */
function HistoryList({ listens, covers, onClose, top, bottom }: { listens: PhoneListen[]; covers: CoverIndex; onClose: () => void; top: number; bottom: number }) {
  const [shown, setShown] = useState(150);
  const sorted = useMemo(() => [...listens].sort((a, b) => b.at - a.at), [listens]);
  const days = useMemo(() => {
    const out: { title: string; items: PhoneListen[] }[] = [];
    for (const l of sorted.slice(0, shown)) {
      const title = dayTitle(l.at);
      const last = out[out.length - 1];
      if (last?.title === title) last.items.push(l);
      else out.push({ title, items: [l] });
    }
    return out;
  }, [sorted, shown]);
  const play = (l: PhoneListen): void => {
    const song = useLibrary.getState().data.tracks.find((t) => t.id === l.id);
    if (song) usePlayer.getState().playTracks([song], 0, T("Listening history"));
    else toast(T("That song isn't in this phone's library"));
  };
  return (
    <View style={[StyleSheet.absoluteFill, styles.history]}>
      <View style={[styles.historyHead, { paddingTop: top + 14 }]}>
        <PageText style={styles.historyTitle}>{T("Listening history")}</PageText>
        <Pressable onPress={onClose} accessibilityLabel={T("Close")} hitSlop={10}>
          <X size={24} color={colors.ink} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 22, paddingBottom: bottom + 40 }}>
        {!sorted.length && <PageText style={styles.historyEmpty}>{T("Nothing here yet")}</PageText>}
        {days.map((d) => (
          <View key={d.title}>
            <PageText style={styles.historyDay}>{d.title}</PageText>
            {d.items.map((l, i) => (
              <Pressable key={`${l.at}-${l.id}-${i}`} onPress={() => play(l)} style={styles.historyRow}>
                <Cover uri={songCover({ id: l.id, name: l.title, sub: l.artist, thumb: l.thumb ?? "" }, covers)} size={46} radius={6} />
                <View style={styles.freshText}>
                  <PageText numberOfLines={1} style={styles.historySong}>
                    {l.title}
                  </PageText>
                  <PageText numberOfLines={1} style={styles.historySub}>
                    {[l.artist, l.deviceName].filter(Boolean).join(" · ")}
                  </PageText>
                </View>
                <PageText style={styles.historyTime}>{`${String(new Date(l.at).getHours()).padStart(2, "0")}:${String(new Date(l.at).getMinutes()).padStart(2, "0")}`}</PageText>
              </Pressable>
            ))}
          </View>
        ))}
        {shown < sorted.length && (
          <Pressable onPress={() => setShown((n) => n + 300)} style={styles.more}>
            <PageText style={styles.moreText}>{T("Show more")}</PageText>
          </Pressable>
        )}
      </ScrollView>
    </View>
  );
}

// Shadows are drawn around their box only: an elevation's shows through a cover while it fades in.
const styles = StyleSheet.create({
  /** a card's second line under its headline (Codex's lines have one) */
  sayBody: { fontSize: 15, lineHeight: 21, fontWeight: "600", opacity: 0.8, marginTop: 8 },
  screen: { flex: 1, overflow: "hidden" },
  stage: { flex: 1 },
  flex: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  /** the room between a slide's headline and its foot, its content in the middle of it */
  middle: { justifyContent: "center", paddingVertical: 12 },
  foot: { marginTop: 10 },
  bars: { position: "absolute", left: 14, right: 14, flexDirection: "row", gap: 4 },
  barTrack: { flex: 1, height: 3, borderRadius: 2, overflow: "hidden" },
  barFill: { height: 3, borderRadius: 2 },
  close: { position: "absolute", right: 12, width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  // Text is cut at its own box unless it may overflow: a g or p of the last line reaches below it.
  heavy: { fontWeight: "900", includeFontPadding: false, overflow: "visible" },
  eyebrow: { fontSize: 11, fontWeight: "800", letterSpacing: 3.3, textTransform: "uppercase" },
  source: { fontSize: 12.5, fontWeight: "600", opacity: 0.72, marginTop: 6 },
  label: { fontSize: 11, fontWeight: "800", letterSpacing: 1.5, textTransform: "uppercase" },
  note: { fontSize: 13, fontWeight: "600", lineHeight: 18, opacity: 0.72, marginTop: 10 },
  periodRow: { marginTop: 14, marginHorizontal: -22, flexGrow: 0 },
  periods: { paddingHorizontal: 22, gap: 6 },
  chip: { height: 30, paddingHorizontal: 12, borderRadius: 15, justifyContent: "center" },
  chipText: { fontSize: 12.5, fontWeight: "700" },
  rangeRow: { flexDirection: "row", alignItems: "center", gap: 9, marginTop: 12 },
  arrow: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  range: { fontSize: 14, fontWeight: "800", flexShrink: 1 },
  dice: { height: 30, paddingHorizontal: 11, borderRadius: 15, flexDirection: "row", alignItems: "center", gap: 6 },
  compared: { fontSize: 12.5, fontWeight: "600", opacity: 0.72, marginTop: 7 },
  leadBody: { fontSize: 16, lineHeight: 22, fontWeight: "600", opacity: 0.8, marginTop: 6 },
  small: { fontSize: 11, lineHeight: 15, fontWeight: "600", opacity: 0.6, marginTop: 10 },
  barDay: { fontSize: 12.5, fontWeight: "800", textAlign: "center", marginTop: 7 },
  barDate: { fontSize: 11, fontWeight: "600", opacity: 0.7, textAlign: "center" },
  legend: { flexDirection: "row", gap: 14, marginTop: 10 },
  legendDot: { width: 10, height: 10, borderRadius: 3 },
  empty: { fontSize: 15, fontWeight: "600", lineHeight: 21, opacity: 0.8, paddingTop: 22 },
  numbers: { flexDirection: "row", flexWrap: "wrap", rowGap: 14, marginTop: 8 },
  numberCell: { width: "50%", paddingRight: 12 },
  number: { fontWeight: "900", includeFontPadding: false, overflow: "visible" },
  fanCard: { position: "absolute", borderRadius: 12, boxShadow: "0 8px 22px rgba(0, 0, 0, 0.28)" },
  lifted: { boxShadow: "0 10px 26px rgba(0, 0, 0, 0.28)" },
  badge: { position: "absolute", alignItems: "center", justifyContent: "center", boxShadow: "0 11px 29px rgba(0, 0, 0, 0.28)", transform: [{ rotate: "-12deg" }] },
  badgeText: { fontWeight: "900" },
  meta: { fontSize: 15, fontWeight: "600", opacity: 0.75, marginTop: 10 },
  playRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 16, alignSelf: "flex-start" },
  playRound: { alignItems: "center", justifyContent: "center" },
  playLabel: { fontSize: 15, fontWeight: "800" },
  favBox: { borderRadius: 18, padding: 14, marginTop: 16 },
  favRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 9 },
  favTitle: { flex: 1, fontSize: 14.5, fontWeight: "800" },
  favCount: { fontSize: 13, fontWeight: "800" },
  pill: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
  pillText: { fontSize: 15, fontWeight: "800" },
  fiveRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  fiveText: { flex: 1, minWidth: 0 },
  fiveTitle: { fontWeight: "900", letterSpacing: -0.3 },
  fiveSub: { fontSize: 12.5, fontWeight: "600", opacity: 0.75, marginTop: 2 },
  fivePlays: { fontSize: 12.5, fontWeight: "800", marginTop: 4 },
  dayLine: { position: "absolute", left: 36, top: 4, bottom: 4, width: 3, borderRadius: 2 },
  hourRow: { flexDirection: "row", alignItems: "center" },
  hourLabel: { width: 30, fontSize: 11, fontWeight: "800", opacity: 0.6, marginRight: 14 },
  hourPeak: { fontSize: 13, fontWeight: "800", marginLeft: 8 },
  pulseRow: { flexDirection: "row", alignItems: "center" },
  pulseLabel: { width: 52 },
  pulseMid: { flex: 1, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  pulseDisc: { borderWidth: 3, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  pulseValue: { width: 64, textAlign: "right" },
  dayRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  dayBlock: { height: "100%", justifyContent: "center" },
  dayName: { fontWeight: "900", letterSpacing: -0.4 },
  dayValue: { fontSize: 14, fontWeight: "800" },
  footText: { fontSize: 13.5, fontWeight: "700" },
  faceCard: { borderRadius: 22, overflow: "hidden" },
  faceCardText: { position: "absolute", left: 18, right: 18, bottom: 16 },
  faceCardName: { color: "#fff", fontSize: 32, fontWeight: "900", letterSpacing: -1, marginTop: 2 },
  faceCardLine: { color: "#fff", fontSize: 13, fontWeight: "600", opacity: 0.85 },
  faceRow: { flexDirection: "row", alignItems: "center", gap: 14, marginTop: 8 },
  faceText: { flex: 1, minWidth: 0 },
  faceLine: { flexDirection: "row", alignItems: "center", gap: 8 },
  faceName: { flex: 1, fontSize: 17, fontWeight: "900", letterSpacing: -0.2 },
  faceTime: { fontSize: 13, fontWeight: "800" },
  faceBar: { height: 8, borderRadius: 4, marginTop: 5 },
  freshRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  freshText: { flex: 1, minWidth: 0 },
  freshTitle: { fontSize: 15, fontWeight: "800" },
  freshSub: { fontSize: 12, fontWeight: "600", opacity: 0.72 },
  freshCount: { fontSize: 13, fontWeight: "800" },
  genreRow: { flexDirection: "row", alignItems: "center" },
  genreName: { flex: 1, fontSize: 19, fontWeight: "900", letterSpacing: -0.2, paddingLeft: 18 },
  genreShare: { fontSize: 14, fontWeight: "800", opacity: 0.6 },
  shareBlock: { marginTop: 14 },
  shareBar: { flexDirection: "row", height: 14, borderRadius: 7, overflow: "hidden", marginTop: 8 },
  shareLegend: { flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 4, marginTop: 8 },
  shareItem: { flexDirection: "row", alignItems: "center", gap: 5, maxWidth: "100%" },
  shareDot: { width: 9, height: 9, borderRadius: 5 },
  shareLabel: { fontSize: 12, fontWeight: "700", flexShrink: 1 },
  ticket: { borderRadius: 20, overflow: "hidden", backgroundColor: "#f6f1e7" },
  perforation: { position: "absolute", left: 0, right: 0, height: 26, flexDirection: "row", alignItems: "center" },
  notch: { position: "absolute", top: 0, width: 26, height: 26, borderRadius: 13 },
  dashes: { flex: 1, flexDirection: "row", justifyContent: "space-between", marginHorizontal: 20 },
  dash: { width: 6, height: 2, backgroundColor: "rgba(28,25,23,0.3)" },
  stub: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 18 },
  stubBrand: { color: "#1c1917", fontSize: 10, fontWeight: "800", letterSpacing: 2.2 },
  stubPeriod: { color: "#1c1917", fontSize: 32, fontWeight: "900", letterSpacing: -1.3, marginTop: 6 },
  stubLine: { color: "#1c1917", fontSize: 13, fontWeight: "600", lineHeight: 20 },
  barcode: { flexDirection: "row", height: 46, marginTop: 16, overflow: "hidden" },
  actions: { gap: 10 },
  moverRow: { flexDirection: "row", alignItems: "center", gap: 12, height: 52 },
  footBox: { borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11 },
  history: { backgroundColor: "#0b0b0d" },
  historyHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 22, paddingBottom: 10 },
  historyTitle: { color: colors.ink, fontSize: 28, fontWeight: "900", letterSpacing: -1 },
  historyEmpty: { color: colors.dim, fontSize: 15, lineHeight: 21, paddingTop: 26 },
  historyDay: { color: colors.dim, fontSize: 12, fontWeight: "900", letterSpacing: 1.4, textTransform: "uppercase", marginTop: 18, marginBottom: 6 },
  historyRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 7 },
  historySong: { color: colors.ink, fontSize: 13.5, fontWeight: "800" },
  historySub: { color: colors.dim, fontSize: 12 },
  historyTime: { color: colors.dim, fontSize: 12, fontWeight: "700" },
  more: { marginTop: 18, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.12)" },
  moreText: { color: colors.ink, fontSize: 15, fontWeight: "800" },
});
