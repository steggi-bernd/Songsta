/**
 * Replay's told slides on the phone (src/lib/replayPool.ts): one thing the stretch has to say, on a field of
 * colour like the others, with a picture, a number, two to four things side by side or a few bars. The
 * computer's are src/components/ReplayTold.tsx.
 */
import { Play } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { dayLabel } from "../../../src/lib/replayLead";
import type { DayMark, Drawing, Picture, Told } from "../../../src/lib/replayPool";
import type { SongRef } from "../../../src/lib/replayMoments";
import { T, textLocale } from "../shared";
import { alpha, CountUp, Grow, Rise, Text, useRoom } from "./ReplayMotion";
import { Cover } from "./ui";

/** A slide's field of colour, the ink on it, and the second colour some of them pick things out with. */
export interface Look {
  back: string;
  ink: string;
  pick?: string;
  /** light ink on a dark field: the status bar goes light too */
  dark?: boolean;
}

const shortDay = (day: string): string => new Date(`${day}T12:00:00`).toLocaleDateString(textLocale(), { day: "numeric", month: "short" });

/** The stretch's days as small bars, the ones it's about in full ink. */
function Days({ days, look, k }: { days: DayMark[]; look: Look; k: number }) {
  const most = Math.max(1, ...days.map((d) => d.ms));
  const tall = Math.round(64 * k);
  const week = days.length <= 7;
  return (
    <Rise delay={620} style={{ marginTop: Math.round(18 * k) }}>
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: week ? 8 : 3, height: tall }}>
        {days.map((d) => (
          <View key={d.date} style={{ flex: 1, height: d.ms > 0 ? Math.max(6, Math.round((d.ms / most) * tall)) : 3, borderRadius: week ? 6 : 3, backgroundColor: alpha(look.ink, d.on ? 1 : 0.2) }} />
        ))}
      </View>
      <View style={{ flexDirection: "row", gap: week ? 8 : 0, marginTop: 6, justifyContent: "space-between" }}>
        {(week ? days : [days[0], days[days.length - 1]]).map((d) => (
          <Text key={d.date} numberOfLines={1} style={[styles.day, { color: look.ink, opacity: week && d.on ? 1 : 0.65 }, week && { flex: 1, textAlign: "center" }]}>
            {week ? dayLabel(d).weekday : shortDay(d.date)}
          </Text>
        ))}
      </View>
    </Rise>
  );
}

export function ToldSlide({ told, look, k, W, headline, art, onPlay, onOpen }: {
  told: Told;
  look: Look;
  k: number;
  W: number;
  headline: (text: string, size: number, body?: string) => ReactNode;
  /** a picture's addresses, the best first */
  art: (p: Picture) => string[];
  onPlay: (songs: SongRef[], at: number) => void;
  onOpen: (artist: string) => void;
}) {
  const [room, onLayout] = useRoom();
  const { drawing } = told;
  const picture = (p: Picture, size: number, radius: number): ReactNode => {
    const [uri = "", ...fallbacks] = art(p);
    const face = <Cover uri={uri} fallbacks={fallbacks} size={size} radius={"artist" in p ? size / 2 : radius} />;
    if ("album" in p) return face;
    const songs = told.play ?? ("song" in p ? [p.song] : []);
    return (
      <Pressable
        onPress={() => ("song" in p ? onPlay(songs, Math.max(0, songs.findIndex((x) => x.id === p.song.id))) : onOpen(p.artist))}
        accessibilityRole="button"
        accessibilityLabel={"song" in p ? T("Play {title}", { title: p.song.title }) : T("Open {name}", { name: p.artist })}
      >
        {face}
      </Pressable>
    );
  };
  return (
    <>
      {headline(told.headline, 52 * k, told.body)}
      <View style={[styles.room, { marginTop: Math.round(14 * k) }]} onLayout={onLayout}>
        {room > 0 && <Drawn drawing={drawing} look={look} k={k} W={W} room={room} picture={picture} />}
      </View>
      {told.play && (
        <Rise delay={760} style={{ marginTop: Math.round(14 * k) }}>
          <Pressable onPress={() => onPlay(told.play!, 0)} accessibilityRole="button" style={({ pressed }) => [styles.pill, { height: Math.round(Math.max(46, 52 * k)), backgroundColor: look.ink, opacity: pressed ? 0.85 : 1 }]}>
            <Play size={18} color={look.back} fill={look.back} />
            <Text style={[styles.pillText, { color: look.back }]}>{T("Play")}</Text>
          </Pressable>
        </Rise>
      )}
    </>
  );
}

function Drawn({ drawing, look, k, W, room, picture }: { drawing: Drawing; look: Look; k: number; W: number; room: number; picture: (p: Picture, size: number, radius: number) => ReactNode }) {
  const { ink } = look;
  if (drawing.kind === "sides") {
    // Two one over the other where the room is tall, each with its words beside it; more in two columns.
    const n = drawing.items.length;
    if (n === 2) {
      const size = Math.round(Math.min(W * 0.46, (room - 20) / 2));
      return (
        <View style={{ gap: 20 }}>
          {drawing.items.map((x, i) => (
            <Rise key={x.label} delay={260 + i * 200} style={{ flexDirection: "row", alignItems: "center", gap: 18 }}>
              {picture(x.picture, size, 14)}
              <View style={styles.flex}>
                <Text numberOfLines={2} adjustsFontSizeToFit style={[styles.side, { color: ink, fontSize: Math.round(27 * k) }]}>
                  {x.label}
                </Text>
                {!!x.note && (
                  <Text numberOfLines={3} style={[styles.note, { color: ink }]}>
                    {x.note}
                  </Text>
                )}
              </View>
            </Rise>
          ))}
        </View>
      );
    }
    const size = Math.round(Math.min((W - 18) / 2, (room - 18) / 2 - 58));
    return (
      <View style={styles.grid}>
        {drawing.items.map((x, i) => (
          <Rise key={x.label} delay={260 + i * 140} style={{ width: (W - 18) / 2 }}>
            <Text numberOfLines={1} style={[styles.side, { color: ink, fontSize: Math.round(17 * k), marginBottom: 6 }]}>
              {x.label}
            </Text>
            {picture(x.picture, size, 14)}
            {!!x.note && (
              <Text numberOfLines={1} style={[styles.note, { color: ink }]}>
                {x.note}
              </Text>
            )}
          </Rise>
        ))}
      </View>
    );
  }
  if (drawing.kind === "bars") {
    return (
      <View style={{ gap: Math.round(24 * k) }}>
        {drawing.rows.map((row, i) => (
          <Rise key={row.label} delay={300 + i * 160}>
            <View style={styles.barHead}>
              <Text numberOfLines={1} style={[styles.barName, { color: ink }]}>
                {row.label}
              </Text>
              <Text style={[styles.barText, { color: ink }]}>{row.text}</Text>
            </View>
            <View style={[styles.bar, { height: Math.round(26 * k), backgroundColor: alpha(ink, 0.1) }]}>
              <Grow delay={420 + i * 160} style={{ width: `${Math.max(2, row.share * 100)}%`, height: "100%", borderRadius: 8, backgroundColor: alpha(ink, row.strong ? 1 : 0.38) }} />
            </View>
          </Rise>
        ))}
      </View>
    );
  }
  const { figure, days, covers, share } = drawing;
  const number = figure ? Math.round(Math.min(96 * k, (W * 0.9) / (Math.max(2, figure.format(figure.value).length) * 0.6))) : 0;
  const under = (figure ? number * 1.05 + 40 * k : 0) + (days ? 110 * k : 0);
  const side = Math.round(Math.min(W * 0.72, room - under - 16));
  const ring = share !== undefined ? 7 : 0;
  // The picture lies a little askew, as the other slides' do; a portrait in its ring stands straight.
  const flat = !!drawing.picture && "artist" in drawing.picture;
  return (
    <>
      {drawing.picture && side > 70 && (
        <View style={styles.center}>
          <Rise delay={80} tilt={flat ? 0 : -3}>
            <View style={{ width: side, height: side, alignItems: "center", justifyContent: "center" }}>
              {picture(drawing.picture, ring ? side - (ring + 6) * 2 : side, 14)}
              {ring > 0 && (
                <Svg width={side} height={side} style={styles.ring} pointerEvents="none">
                  <Circle cx={side / 2} cy={side / 2} r={side / 2 - ring / 2} stroke={alpha(ink, 0.16)} strokeWidth={ring} fill="none" />
                  <Circle cx={side / 2} cy={side / 2} r={side / 2 - ring / 2} stroke={ink} strokeWidth={ring} strokeLinecap="round" fill="none" strokeDasharray={`${Math.PI * (side - ring) * Math.min(1, share!)} ${Math.PI * (side - ring)}`} />
                </Svg>
              )}
            </View>
          </Rise>
        </View>
      )}
      {covers && (
        <View style={styles.covers}>
          {covers.slice(0, 9).map((song, i) => (
            <Rise key={song.id} delay={120 + i * 60}>
              {picture({ song }, Math.round(Math.min((W - 20) / 3, (room - under - 40) / 3)), 10)}
            </Rise>
          ))}
        </View>
      )}
      {figure && (
        <Rise delay={420} style={{ marginTop: Math.round(16 * k) }}>
          <CountUp value={figure.value} format={figure.format} delay={420} style={[styles.figure, { color: ink, fontSize: number, lineHeight: Math.round(number * 1.05), letterSpacing: -number * 0.045 }]} />
          <Text style={[styles.label, { color: ink }]}>{figure.label}</Text>
        </Rise>
      )}
      {days && <Days days={days} look={look} k={k} />}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  room: { flex: 1, justifyContent: "center" },
  center: { alignItems: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 18 },
  covers: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  ring: { position: "absolute", transform: [{ rotate: "-90deg" }] },
  side: { fontWeight: "900", letterSpacing: -0.6, includeFontPadding: false },
  note: { fontSize: 15, lineHeight: 20, fontWeight: "700", opacity: 0.8, marginTop: 5 },
  figure: { fontWeight: "900", includeFontPadding: false, overflow: "visible" },
  label: { fontSize: 11, fontWeight: "800", letterSpacing: 1.5, textTransform: "uppercase", marginTop: 4, opacity: 0.75 },
  day: { fontSize: 11.5, fontWeight: "800" },
  barHead: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12, marginBottom: 7 },
  barName: { fontSize: 16, fontWeight: "900", flexShrink: 1 },
  barText: { fontSize: 14, fontWeight: "800", opacity: 0.8 },
  bar: { borderRadius: 8, overflow: "hidden" },
  pill: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, borderRadius: 40 },
  pillText: { fontSize: 15, fontWeight: "800" },
});
