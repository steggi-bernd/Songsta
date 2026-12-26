/**
 * Klingt wie on the phone. The head as the user picked it from the mockups (2026-11-16, "wheel and list"):
 * the song on top with its tempo, key and energy; under it half of the Camelot wheel DJs use, the key aimed
 * at in the middle — a swipe turns it to another key, a tap picks one. Then Song DNA E, the user's pick of
 * 2026-12-04, in the phone's own look: where the song is like others (a cover over each passage it shares);
 * four ways to match (same tempo, same key, both, same energy), each saying how many it finds; "Mix from
 * these" or "As a playlist"; "<song> sounds like", the songs it shares passages with; and "Song DNA", the
 * songs that fit by tempo and key, each with why. The phone measures and compares nothing itself: tempo and
 * key come from the computer's media analysis (stores/soundShare.ts), the shared passages from its Song DNA
 * (stores/dnaShare.ts), both through the sync service; matching is the desktop's (src/lib/soundMatch.ts).
 */
import { useNavigation, useRoute } from "@react-navigation/native";
import { AudioWaveform, ChevronDown, ChevronLeft, ChevronRight, ListPlus, Play } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { PanResponder, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Svg, { Path, Text as SvgText } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PullDownToClose } from "../components/PullDownToClose";
import { Cover } from "../components/ui";
import {
  albumOfTrack,
  camelotLabel,
  camelotOf,
  DEFAULT_MATCH,
  DNA_COLORS,
  fmtTime,
  keyLabel,
  keyOfCamelot,
  matchSong,
  namedVersions,
  namesOf,
  otherVersionKind,
  otherVersionLabel,
  ringSlice,
  sameSong,
  songsInKey,
  type Camelot,
  type MatchMode,
  type MatchResult,
  type OtherVersionKind,
  type SharedRelative,
  type SoundFacts,
  type Track, textLocale,
} from "../shared";
import { sharedRelativesFor, useDnaShare } from "../stores/dnaShare";
import { useLibrary } from "../stores/library";
import { usePlayer } from "../stores/player";
import { usePlaylists } from "../stores/playlists";
import { toast } from "../stores/popups";
import { feel } from "../stores/settings";
import { sharedSoundOf, useSoundShare } from "../stores/soundShare";
import { colors, PAGE_END } from "../theme";
import { T } from "../shared";

interface Found {
  track: Track;
  facts: SoundFacts;
  result: MatchResult;
}
type Relative = SharedRelative<Track>;

const MODES: MatchMode[] = ["tempo", "key", "both", "energy"];
/** How many of the songs that fit the list shows, and a mix or a playlist takes. */
const SHOWN = 40;
const FAINT = "rgba(255,255,255,0.45)";

const ringColor = (n: number, ring: "A" | "B"): string => `hsl(${(n * 30 + 150) % 360}, 70%, ${ring === "B" ? 62 : 52}%)`;
const energyWord = (e: number): string => (e < 0.35 ? T("calm") : e < 0.65 ? T("lively") : T("driving"));

/**
 * A song as the card on top shows it: cover, name, who sings it, and its tempo, key and energy. The
 * song itself, or (the wheel turned to another key) one of yours in that key, shown the same way.
 */
function SongFace({ track, facts, eyebrow, playing }: { track: Track; facts: SoundFacts | undefined; eyebrow: string; playing: boolean }) {
  const key = facts && facts.key >= 0 ? camelotOf(facts.key, facts.minor) : null;
  return (
    <>
      <Cover uri={track.thumb} size={62} radius={8} />
      <View style={styles.songText}>
        <Text numberOfLines={1} style={styles.eyebrow}>
          {eyebrow}
        </Text>
        <Text numberOfLines={1} style={styles.songTitle}>
          {track.title}
        </Text>
        <Text numberOfLines={1} style={styles.songSub}>
          {playing ? `${track.artist} · ${T("playing")}` : track.artist}
        </Text>
        {facts && (
          <View style={styles.tags}>
            {facts.bpm > 0 && <Text style={styles.tag}>{T("{n} bpm", { n: Math.round(facts.bpm) })}</Text>}
            {key && <Text style={[styles.tag, styles.tagKey]}>{camelotLabel(key)}</Text>}
            <Text style={[styles.tag, styles.tagGold]}>{energyWord(facts.energy)}</Text>
          </View>
        )}
      </View>
    </>
  );
}

/** Why a song fits: the key's step on the wheel, and the tempo next to the aimed song's. */
function reasons(seed: Camelot | null, other: SoundFacts, result: MatchResult | null): string[] {
  const out: string[] = [];
  const c = camelotOf(other.key, other.minor);
  if (seed && c) {
    if (c.n === seed.n && c.ring === seed.ring) out.push(T("Same key"));
    else if (c.n === seed.n) out.push(T("Partner {key}", { key: camelotLabel(c) }));
    else if (result?.keyStep === 1) out.push(T("Neighbour {key}", { key: camelotLabel(c) }));
    else out.push(camelotLabel(c));
  }
  if (result?.tempoNote) out.push(result.tempoNote === "½" ? T("half time") : result.tempoNote === "2×" ? T("double time") : T("{n} bpm", { n: result.tempoNote }));
  return out;
}

/** What two songs that share passages are to each other, in the desktop's words (src/views/SongDnaView.tsx). */
function kinshipText(r: Relative): string {
  switch (r.kinship) {
    case "version":
      return T("Probably another take");
    case "transposed": {
      const n = Math.abs(r.shift);
      if (r.shift > 0) return n === 1 ? T("Same melody, 1 semitone higher") : T("Same melody, {count} semitones higher", { count: n });
      return n === 1 ? T("Same melody, 1 semitone lower") : T("Same melody, {count} semitones lower", { count: n });
    }
    case "album":
      return T("A motif that returns on the same album");
    case "long":
      return T("One long shared passage");
    default:
      return T("A similar run of notes");
  }
}

const passagesText = (r: Relative): string => `${r.passages.length === 1 ? T("1 passage") : T("{count} passages", { count: r.passages.length })} · ${Math.round(r.shared)} s`;

/** How much two songs share, five bars in the song's colour. */
function Meter({ level, color }: { level: number; color: string }) {
  return (
    <View style={styles.meter}>
      {[0, 1, 2, 3, 4].map((i) => (
        <View key={i} style={[styles.meterBar, { height: 6 + i * 3, backgroundColor: i < level ? color : "rgba(255,255,255,0.14)" }]} />
      ))}
    </View>
  );
}

/** A song this one shares passages with, as a panel like the song card: its cover ringed in its colour. */
function RelativePanel({ r, color, onPress }: { r: Relative; color: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityLabel={T("Play {title}", { title: r.track.title })} style={styles.card}>
      <View style={[styles.cardRing, { borderColor: color }]}>
        <Cover uri={r.track.thumb} size={46} radius={6} />
      </View>
      <View style={styles.cardText}>
        <Text numberOfLines={1} style={styles.matchTitle}>
          {r.track.title}
        </Text>
        <Text numberOfLines={1} style={styles.cardSub}>
          {[r.track.artist, r.track.album].filter(Boolean).join(" · ")}
        </Text>
        <View style={styles.why}>
          <Text numberOfLines={2} style={[styles.whyChip, styles.whyKin, { color, backgroundColor: `${color}24` }]}>
            {kinshipText(r)}
          </Text>
        </View>
      </View>
      <View style={styles.cardSide}>
        <Text style={styles.cardPlaces}>{passagesText(r)}</Text>
        <Meter level={r.level} color={color} />
      </View>
    </Pressable>
  );
}

/**
 * Where the song is like others, plain like the rest of the app (the user, 2026-12-04: no wash behind it): the song as a line, each passage it shares in its
 * song's colour, that song's cover over it (a tap plays it), the minutes under it.
 */
function PassageBand({ seed, relatives, colorOf, width, onPlay }: { seed: Track; relatives: Relative[]; colorOf: (r: Relative) => string; width: number; onPlay: (r: Relative) => void }) {
  const ends = relatives.flatMap((r) => r.passages.map((p) => p.a + p.length));
  const seconds = seed.duration > 0 ? seed.duration : Math.max(1, ...ends);
  const strip = width - 32;
  const x = (s: number): number => Math.max(0, Math.min(strip, (s / seconds) * strip));
  const every = seconds > 960 ? 300 : seconds > 480 ? 120 : 60;
  const ticks: number[] = [];
  for (let t = 0; t < seconds - every * 0.4; t += every) ticks.push(t);
  return (
    <View style={styles.band}>
      <Text numberOfLines={1} style={styles.bandTitle}>
        {T("Where “{title}” is like other songs", { title: seed.title })}
      </Text>
      <View style={styles.strand}>
        <View style={styles.strandLine} />
        {relatives.flatMap((r) =>
          r.passages.map((p, i) => (
            <View key={`s${r.track.id}:${i}`} style={[styles.strandSpan, { left: x(p.a), width: Math.max(3, x(p.a + p.length) - x(p.a)), backgroundColor: colorOf(r) }]} />
          ))
        )}
        {relatives.flatMap((r) =>
          r.passages.map((p, i) => (
            <Pressable
              key={`c${r.track.id}:${i}`}
              onPress={() => onPlay(r)}
              accessibilityLabel={`${T("Play {title}", { title: r.track.title })} · ${fmtTime(p.a)}`}
              hitSlop={6}
              style={[styles.strandCover, { left: Math.max(0, Math.min(strip - 24, x(p.a + p.length / 2) - 12)), borderColor: colorOf(r) }]}
            >
              <Cover uri={r.track.thumb} size={20} radius={5} />
            </Pressable>
          ))
        )}
      </View>
      <View style={styles.ticks}>
        {ticks.map((t, i) => (
          <Text key={t} style={[styles.tick, i === 0 ? styles.tickFirst : { left: x(t) - 20 }]}>
            {fmtTime(t)}
          </Text>
        ))}
        <Text style={[styles.tick, styles.tickEnd]}>{fmtTime(seconds)}</Text>
      </View>
    </View>
  );
}

export function SoundsLikeScreen() {
  const nav = useNavigation<any>();
  const { params } = useRoute<any>();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const tracks = useLibrary((s) => s.tracks);
  const byId = useLibrary((s) => s.byId);
  const albums = useLibrary((s) => s.albums);
  const current = usePlayer((s) => s.queue[s.index] ?? null);
  const counts = useLibrary((s) => s.data.counts);
  // Re-read when the computer's measurements, its keys or its Song DNA come in.
  const sounds = useSoundShare((s) => s.sounds);
  const keys = useSoundShare((s) => s.keys);
  const dna = useDnaShare((s) => s.dna);
  // Opened for the song playing, the page keeps it once a song is played to hear another key by.
  const [pinned, setPinned] = useState<string | null>(null);
  const fixed = params?.id ?? pinned;
  const seed: Track | null = (fixed ? byId.get(fixed) : null) ?? current;
  const seedFacts = seed ? sharedSoundOf(seed) : undefined;
  const seedKey = seedFacts && seedFacts.key >= 0 ? camelotOf(seedFacts.key, seedFacts.minor) : null;
  const [aim, setAim] = useState<Camelot | null>(null);
  const target = aim ?? seedKey;
  // A way of matching picked by hand; till then, as on the desktop, one that finds some.
  const [picked, setPicked] = useState<MatchMode | null>(null);
  const [faint, setFaint] = useState(false);
  useEffect(() => {
    setPicked(null);
    setFaint(false);
  }, [seed?.id]);

  // Swiped sideways the wheel turns a key a step at a time; let go, the key stays aimed at.
  const [turn, setTurn] = useState(0);
  const turnRef = useRef(0);
  const targetRef = useRef<Camelot | null>(null);
  targetRef.current = target;
  const stepped = (c: Camelot, steps: number): Camelot => ({ n: ((((c.n - 1 + steps) % 12) + 12) % 12) + 1, ring: c.ring });
  const shown: Camelot | null = target ? stepped(target, turn) : null;
  const away = !!shown && !!seedKey && !(shown.n === seedKey.n && shown.ring === seedKey.ring);
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
        onPanResponderMove: (_e, g) => {
          const steps = -Math.round(g.dx / 38);
          if (steps === turnRef.current) return;
          turnRef.current = steps;
          feel("tick");
          setTurn(steps);
        },
        onPanResponderRelease: () => {
          const steps = turnRef.current;
          const base = targetRef.current;
          turnRef.current = 0;
          setTurn(0);
          if (steps && base) setAim(stepped(base, steps));
        },
        onPanResponderTerminate: () => {
          turnRef.current = 0;
          setTurn(0);
        },
      }),
    []
  );

  // The songs the computer measured, once per library and measurements: turning the wheel only matches.
  const measured = useMemo(() => {
    const out: { track: Track; facts: SoundFacts }[] = [];
    for (const t of tracks) {
      const f = sharedSoundOf(t);
      if (f) out.push({ track: t, facts: f });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracks, sounds, keys]);

  // The songs it shares passages with, as the computer found them. The song found again (on another
  // release, in another take, as a cover: src/lib/otherVersions.ts) is no "sounds like" (the user,
  // 2026-12-04): it gets rows of its own under Other takes; the band, the panels and the matches leave it out.
  const shared = useMemo<Relative[]>(
    () => (seed ? (sharedRelativesFor(seed, tracks, dna) ?? []) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [seed?.id, tracks, dna]
  );
  const byName = useMemo(() => namesOf(tracks), [tracks]);
  const versions = useMemo(() => {
    const out: { track: Track; kind: OtherVersionKind }[] = [];
    if (!seed) return out;
    const seen = new Set<string>([seed.id]);
    for (const r of shared) {
      const kind = otherVersionKind(seed, r.track, r.kinship);
      if (kind && !seen.has(r.track.id)) {
        seen.add(r.track.id);
        out.push({ track: r.track, kind });
      }
    }
    // By name too, where the computer hasn't compared them (yet).
    for (const v of namedVersions(seed, byName, (a, b) => a.id === b.id || sameSong(a, b))) {
      if (!seen.has(v.track.id)) {
        seen.add(v.track.id);
        out.push(v);
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed?.id, shared, byName]);
  const versionIds = useMemo(() => new Set(versions.map((v) => v.track.id)), [versions]);
  const albumByKey = useMemo(() => new Map(albums.map((a) => [a.key, a])), [albums]);

  const aimed: SoundFacts | null = seedFacts && shown ? { ...seedFacts, ...keyOf(shown) } : (seedFacts ?? null);
  // Every way of matching at once: the chips say how many each finds.
  const byMode = useMemo((): Record<MatchMode, Found[]> => {
    const out: Record<MatchMode, Found[]> = { tempo: [], key: [], both: [], energy: [] };
    if (!seed || !aimed) return out;
    for (const m of measured) {
      if (m.track.id === seed.id || versionIds.has(m.track.id)) continue;
      for (const mode of MODES) {
        const result = matchSong(aimed, m.facts, { ...DEFAULT_MATCH, mode });
        if (result) out[mode].push({ ...m, result });
      }
    }
    for (const mode of MODES) out[mode].sort((a, b) => b.result.score - a.result.score);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed?.id, measured, aimed?.key, aimed?.minor, aimed?.bpm, aimed?.energy, versionIds]);
  // Both when they give enough, else the stricter of key and tempo that does, else energy (the desktop's rule).
  const autoMode: MatchMode =
    byMode.both.length >= 5 ? "both" : Math.max(byMode.key.length, byMode.tempo.length) >= 5 ? (byMode.key.length >= byMode.tempo.length ? "key" : "tempo") : byMode.energy.length ? "energy" : "both";
  const mode = picked ?? autoMode;
  const found = byMode[mode];
  const fits = found.slice(0, SHOWN);

  // The ones that sound like it; the strong ones in their colours.
  const relatives = useMemo(() => shared.filter((r) => !versionIds.has(r.track.id)), [shared, versionIds]);
  const strong = useMemo(() => relatives.filter((r) => !r.weak), [relatives]);
  const weak = useMemo(() => relatives.filter((r) => r.weak), [relatives]);
  const colorOf = (r: Relative): string => {
    const i = strong.indexOf(r);
    return i < 0 ? colors.dim : DNA_COLORS[i % DNA_COLORS.length];
  };

  // What the key the wheel shows sounds like: the song of yours in it you play most, in the song's place.
  const keyRef = useMemo<Track | null>(
    () => (shown ? (songsInKey(tracks, (t) => sharedSoundOf(t), shown, (t) => counts[t.id]?.plays ?? 0, 1, (t) => t.id === seed?.id)[0] ?? null) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shown?.n, shown?.ring, tracks, counts, sounds, seed?.id]
  );

  const close = (): void => nav.goBack();
  // Asked for another song while the page is open (from the player over it), it starts at its top again.
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  useEffect(() => page.current?.scrollTo({ y: 0, animated: false }), [params?.id]);
  const wheelH = 176;
  const scale = width / 390;
  const cx = width / 2;
  const cy = 196 * scale;
  const segments = shown
    ? Array.from({ length: 12 }, (_, i) => i + 1).flatMap((n) =>
        (["B", "A"] as const).map((ring) => {
          // The rings meet; ringSlice leaves the room between slices and rounds their corners (no outlines).
          const r1 = (ring === "B" ? 190 : 136) * scale;
          const r0 = (ring === "B" ? 136 : 82) * scale;
          const mid = (((n - shown.n + 18) % 12) - 6) * 30 - 90;
          const rad = (a: number): number => (a * Math.PI) / 180;
          const at = (r: number, a: number): [number, number] => [cx + r * Math.cos(rad(a)), cy + r * Math.sin(rad(a))];
          const [lx, ly] = at((r1 + r0) / 2, mid);
          const hot = n === shown.n && ring === shown.ring;
          const near = !hot && ((n === shown.n && ring !== shown.ring) || (ring === shown.ring && (Math.abs(n - shown.n) === 1 || Math.abs(n - shown.n) === 11)));
          return {
            key: `${n}${ring}`,
            n,
            ring,
            d: ringSlice(cx, cy, r0, r1, rad(mid - 15), rad(mid + 15), 6 * scale, 4.5 * scale),
            lx,
            ly: ly + 4,
            fill: ringColor(n, ring),
            opacity: hot ? 1 : near ? 0.75 : 0.22,
            ink: hot || near ? "#0B0B0D" : "rgba(255,255,255,0.55)",
          };
        })
      )
    : [];

  /** The songs that go with it by tempo, key and energy: Song DNA. "Sounds like" is for shared passages (the user, 2026-12-04). */
  const dnaOf = (t: Track): string => `${T("Song DNA")} · ${t.title}`;
  const playFound = (): void => {
    if (!fits.length || !seed) return;
    feel("press");
    usePlayer.getState().playAll([seed, ...fits.map((f) => f.track)], dnaOf(seed), false);
  };
  const keepFound = (): void => {
    if (!fits.length || !seed) return;
    const lists = usePlaylists.getState();
    const id = lists.create(dnaOf(seed));
    for (const f of [seed, ...fits.map((x) => x.track)]) lists.addTrack(id, f);
    toast(T("Saved as “{name}”", { name: dnaOf(seed) }));
  };
  /** A song it shares passages with, played; the others it shares them with come after it. */
  const playRelative = (r: Relative): void => {
    if (!seed) return;
    feel("press");
    const list = faint ? [...strong, ...weak] : strong.includes(r) ? strong : [r];
    usePlayer.getState().playTracks(
      list.map((x) => x.track),
      Math.max(0, list.indexOf(r)),
      T("Sounds like {title}", { title: seed.title })
    );
  };

  const head = (
    <View style={[styles.top, { paddingTop: insets.top + 6 }]}>
      <Pressable onPress={close} accessibilityLabel={T("Go back")} style={styles.topButton}>
        <ChevronLeft size={28} color={colors.ink} />
      </Pressable>
      <Text style={styles.topTitle}>{T("Sounds like")}</Text>
      <View style={styles.topButton} />
    </View>
  );

  if (!seed || !seedFacts) {
    return (
      <PullDownToClose onClose={close}>
        <View style={styles.root}>
          {head}
          <View style={styles.empty}>
            <AudioWaveform size={34} color={colors.dim} />
            <Text style={styles.emptyTitle}>{seed ? T("“{title}” isn't measured yet", { title: seed.title }) : T("Play a song first")}</Text>
            <Text style={styles.emptyBody}>
              {seed
                ? T("Songsta measures tempo and key on your computer (Settings → Media analysis) and shares them with this phone through your sync service.")
                : T("Songs that share a passage with the one playing show up here, and songs that go with it by tempo, key and energy.")}
            </Text>
          </View>
        </View>
      </PullDownToClose>
    );
  }

  const modes: { key: MatchMode; label: string; count: number }[] = [
    { key: "tempo", label: T("Same tempo"), count: byMode.tempo.length },
    { key: "key", label: T("Same key"), count: byMode.key.length },
    { key: "both", label: T("Both"), count: byMode.both.length },
    { key: "energy", label: T("Same energy"), count: byMode.energy.length },
  ];
  const bpmText = aimed && aimed.bpm > 0 ? T("{n} bpm", { n: Math.round(aimed.bpm) }) : "";
  const keyText = shown ? T("{key} and its neighbours", { key: camelotLabel(shown) }) : "";
  const countSub = mode === "tempo" ? bpmText : mode === "key" ? keyText : mode === "both" ? [bpmText, keyText].filter(Boolean).join(" · ") : aimed ? energyWord(aimed.energy) : "";

  return (
    <PullDownToClose onClose={close}>
      <ScrollView ref={page} style={styles.root} contentContainerStyle={{ paddingBottom: PAGE_END + insets.bottom }}>
        {head}
        {/* The song, or (the wheel turned to another key) one song of yours in that key, shown the same
            way in its place, to hear the key by; the card keeps its height either way. */}
        {away && shown ? (
          keyRef ? (
            <Pressable
              onPress={() => {
                feel("press");
                if (!params?.id) setPinned(seed.id);
                usePlayer.getState().playTracks([keyRef], 0, dnaOf(seed));
              }}
              accessibilityLabel={T("Play {title}", { title: keyRef.title })}
              style={styles.song}
            >
              <SongFace
                track={keyRef}
                facts={sharedSoundOf(keyRef)}
                eyebrow={T("This is how {key} sounds", { key: `${camelotLabel(shown)} · ${keyLabel(keyOf(shown).key, keyOf(shown).minor)}` })}
                playing={current?.id === keyRef.id}
              />
              <View style={styles.songPlay}>
                <Play size={18} color={colors.onAccent} fill={colors.onAccent} />
              </View>
            </Pressable>
          ) : (
            <View style={styles.song}>
              <View style={styles.keyStandIn}>
                <Text style={styles.keyStandInText}>{camelotLabel(shown)}</Text>
              </View>
              <View style={styles.songText}>
                <Text numberOfLines={1} style={styles.eyebrow}>
                  {T("This is how {key} sounds", { key: `${camelotLabel(shown)} · ${keyLabel(keyOf(shown).key, keyOf(shown).minor)}` })}
                </Text>
                <Text style={styles.refsNone}>{T("No song of yours in {key} is measured yet", { key: camelotLabel(shown) })}</Text>
              </View>
            </View>
          )
        ) : (
          <View style={styles.song}>
            <SongFace track={seed} facts={seedFacts} eyebrow={T("Sounds like")} playing={current?.id === seed.id} />
          </View>
        )}

        {shown && (
          <View style={{ height: wheelH, marginTop: 6, overflow: "hidden" }} {...pan.panHandlers}>
            <Svg width={width} height={wheelH}>
              {segments.map((s) => (
                <Path
                  key={s.key}
                  d={s.d}
                  fill={s.fill}
                  fillOpacity={s.opacity}
                  onPress={() => {
                    feel("tick");
                    setAim({ n: s.n, ring: s.ring });
                  }}
                />
              ))}
              {segments.map((s) => (
                <SvgText key={`l${s.key}`} x={s.lx} y={s.ly} textAnchor="middle" fontSize={12} fontWeight="800" fill={s.ink}>
                  {s.key}
                </SvgText>
              ))}
              <Path d={`M${cx} 8 l-7 -8 h14 z`} fill={colors.ink} />
            </Svg>
            <View pointerEvents="none" style={styles.wheelMiddle}>
              <Text style={[styles.wheelKey, { color: ringColor(shown.n, shown.ring) }]}>{camelotLabel(shown)}</Text>
              <Text style={styles.wheelHint}>{`${keyLabel(keyOf(shown).key, keyOf(shown).minor)} · ${T("swipe to turn")}`}</Text>
            </View>
          </View>
        )}

        {strong.length > 0 && <PassageBand seed={seed} relatives={strong} colorOf={colorOf} width={width} onPlay={playRelative} />}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {modes.map((c) => {
            const on = mode === c.key;
            return (
              <Pressable
                key={c.key}
                onPress={() => {
                  feel("tick");
                  setPicked(c.key);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                style={[styles.chip, on && styles.chipOn]}
              >
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{c.label}</Text>
                <Text style={[styles.chipCount, on && styles.chipCountOn]}>{c.count.toLocaleString(textLocale())}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.countRow}>
          <Text style={styles.count}>{found.length === 1 ? T("1 fits") : T("{count} fit", { count: found.length.toLocaleString(textLocale()) })}</Text>
          <Text numberOfLines={1} style={styles.countSub}>
            {countSub}
          </Text>
        </View>
        {fits.length > 0 && (
          <View style={styles.actions}>
            <Pressable onPress={playFound} style={[styles.action, styles.actionMain]}>
              <Play size={16} color={colors.onAccent} fill={colors.onAccent} />
              <Text style={styles.actionMainText}>{T("Mix from these")}</Text>
            </Pressable>
            <Pressable onPress={keepFound} style={styles.action}>
              <ListPlus size={17} color={colors.ink} />
              <Text style={styles.actionText}>{T("As a playlist")}</Text>
            </Pressable>
          </View>
        )}

        {/* The songs it shares passages with (Song DNA's cards), the faint ones on asking. */}
        {strong.length > 0 && (
          <>
            <Text style={styles.section}>{T("{title} sounds like", { title: seed.title })}</Text>
            <View style={styles.cards}>
              {strong.map((r) => (
                <RelativePanel key={r.track.id} r={r} color={colorOf(r)} onPress={() => playRelative(r)} />
              ))}
            </View>
            {weak.length > 0 && (
              <Pressable onPress={() => setFaint(!faint)} hitSlop={6} accessibilityRole="button" accessibilityState={{ expanded: faint }} style={styles.faint}>
                {faint ? <ChevronDown size={14} color={FAINT} /> : <ChevronRight size={14} color={FAINT} />}
                <Text style={styles.faintText}>
                  {faint ? T("Hide the faint ones") : weak.length === 1 ? T("1 more with a faint likeness") : T("{count} more with a faint likeness", { count: weak.length })}
                </Text>
              </Pressable>
            )}
            {faint && weak.length > 0 && (
              <View style={[styles.cards, styles.faintCards]}>
                {weak.map((r) => (
                  <RelativePanel key={r.track.id} r={r} color={colors.dim} onPress={() => playRelative(r)} />
                ))}
              </View>
            )}
          </>
        )}

        {/* The song found again: on another album, EP or single, in another take, or as a cover. */}
        {versions.length > 0 && (
          <>
            <Text style={styles.section}>{T("Other takes")}</Text>
            {versions.map((v, i) => {
              const album = albumByKey.get(albumOfTrack(v.track) ?? "");
              return (
                <Pressable
                  key={v.track.id}
                  onPress={() => usePlayer.getState().playTracks(versions.map((x) => x.track), i, T("Other takes"))}
                  accessibilityLabel={T("Play {title}", { title: v.track.title })}
                  style={styles.match}
                >
                  <Cover uri={v.track.thumb} size={46} radius={6} />
                  <View style={styles.matchText}>
                    <Text numberOfLines={1} style={styles.matchTitle}>
                      {v.track.title}
                    </Text>
                    <Text numberOfLines={1} style={styles.cardSub}>
                      {[v.track.artist, v.track.album].filter(Boolean).join(" · ")}
                    </Text>
                    <View style={styles.why}>
                      <Text numberOfLines={1} style={[styles.whyChip, styles.whyKin, styles.versionChip]}>
                        {otherVersionLabel(v.kind, v.track, seed, album?.kind)}
                      </Text>
                    </View>
                  </View>
                  {album ? (
                    <Pressable onPress={() => nav.navigate("Album", { albumKey: album.key })} hitSlop={8} accessibilityLabel={T("Go to album")} style={styles.versionAlbum}>
                      {album.year ? <Text style={styles.versionYear}>{String(album.year)}</Text> : null}
                      <ChevronRight size={16} color={colors.dim} />
                    </Pressable>
                  ) : null}
                </Pressable>
              );
            })}
          </>
        )}

        <Text style={styles.section}>{T("Song DNA")}</Text>
        {fits.length === 0 && <Text style={styles.none}>{T("Nothing in your library fits this closely. Turn the wheel to a neighbour, or try another way to match.")}</Text>}
        {fits.map((f, i) => (
          <Pressable
            key={f.track.id}
            onPress={() => usePlayer.getState().playTracks(fits.map((x) => x.track), i, dnaOf(seed))}
            style={styles.match}
          >
            <Cover uri={f.track.thumb} size={46} radius={6} />
            <View style={styles.matchText}>
              <Text numberOfLines={1} style={styles.matchTitle}>
                {f.track.title}
              </Text>
              <View style={styles.why}>
                {reasons(shown, f.facts, f.result).map((w) => (
                  <Text key={w} style={[styles.whyChip, styles.whyAccent]}>
                    {w}
                  </Text>
                ))}
              </View>
            </View>
            <Text style={styles.percent}>{T("{n}%", { n: Math.round(f.result.score * 100) })}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </PullDownToClose>
  );
}

/** A place on the wheel as a key: 8A is A minor (A minor, B major), as the desktop counts it. */
const keyOf = (c: Camelot): { key: number; minor: boolean } => keyOfCamelot(c);

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.base },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 6, paddingBottom: 6 },
  topButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  topTitle: { color: colors.ink, fontSize: 16, fontWeight: "700" },
  // One height for the song and for the one in another key, so turning the wheel moves nothing below.
  song: { flexDirection: "row", alignItems: "center", gap: 12, marginHorizontal: 16, padding: 10, height: 104, borderRadius: 16, backgroundColor: colors.panel },
  songText: { flex: 1, minWidth: 0 },
  eyebrow: { color: colors.accent, fontSize: 10.5, fontWeight: "800", letterSpacing: 1.1, textTransform: "uppercase", marginBottom: 1 },
  songTitle: { color: colors.ink, fontSize: 16, fontWeight: "800" },
  songSub: { color: colors.dim, fontSize: 12.5, marginTop: 2 },
  songPlay: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.accent },
  keyStandIn: { width: 62, height: 62, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.06)" },
  keyStandInText: { color: "rgba(255,255,255,0.4)", fontSize: 20, fontWeight: "900", letterSpacing: -0.5 },
  tags: { flexDirection: "row", gap: 5, marginTop: 6 },
  tag: { overflow: "hidden", paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, fontSize: 11, fontWeight: "800", color: "#E5E5EA", backgroundColor: "rgba(255,255,255,0.08)" },
  tagKey: { color: "#5EEAD4", backgroundColor: "rgba(94,234,212,0.14)" },
  tagGold: { color: "#FBBF24", backgroundColor: "rgba(251,191,36,0.14)" },
  wheelMiddle: { position: "absolute", left: 0, right: 0, bottom: 0, alignItems: "center" },
  wheelKey: { fontSize: 40, fontWeight: "900", letterSpacing: -1, lineHeight: 42 },
  wheelHint: { color: colors.dim, fontSize: 11.5, fontWeight: "700", marginBottom: 2 },
  refsNone: { color: colors.dim, fontSize: 13, paddingTop: 4 },
  // The band: room above the line for the covers, all of it inside the strand so a tap on one lands.
  band: { marginTop: 10, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  bandTitle: { color: colors.dim, fontSize: 12, fontWeight: "800", letterSpacing: 1.2, textTransform: "uppercase" },
  strand: { height: 80 },
  strandLine: { position: "absolute", left: 0, right: 0, top: 56, height: 2, borderRadius: 1, backgroundColor: "rgba(255,255,255,0.2)" },
  strandSpan: { position: "absolute", top: 55, height: 4, borderRadius: 2 },
  strandCover: { position: "absolute", top: 2, width: 24, height: 24, borderRadius: 7, borderWidth: 2, overflow: "hidden" },
  ticks: { height: 20, marginTop: 6 },
  tick: { position: "absolute", top: 0, width: 40, textAlign: "center", color: "rgba(255,255,255,0.4)", fontSize: 11, fontVariant: ["tabular-nums"] },
  tickFirst: { left: 0, textAlign: "left" },
  tickEnd: { right: 0, textAlign: "right" },
  chips: { gap: 6, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, height: 32, paddingHorizontal: 13, borderRadius: 16, backgroundColor: colors.chip },
  chipOn: { backgroundColor: `${colors.accent}33` },
  chipText: { color: colors.ink, fontSize: 13, fontWeight: "600" },
  chipTextOn: { color: colors.accent },
  chipCount: { color: colors.ink, opacity: 0.5, fontSize: 12, fontWeight: "600", fontVariant: ["tabular-nums"] },
  chipCountOn: { color: colors.accent, opacity: 0.8 },
  countRow: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 10, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 2 },
  count: { color: colors.ink, fontSize: 15, fontWeight: "800" },
  countSub: { flexShrink: 1, color: colors.dim, fontSize: 12 },
  actions: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6 },
  action: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, height: 42, paddingHorizontal: 16, borderRadius: 21, backgroundColor: colors.chip },
  actionMain: { flex: 1, backgroundColor: colors.accent },
  actionText: { color: colors.ink, fontSize: 14, fontWeight: "700" },
  actionMainText: { color: colors.onAccent, fontSize: 14, fontWeight: "800" },
  section: { color: colors.ink, fontSize: 20, fontWeight: "700", letterSpacing: -0.3, marginHorizontal: 16, marginTop: 18, marginBottom: 10 },
  cards: { gap: 8, paddingHorizontal: 16 },
  faintCards: { marginTop: 8 },
  card: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, paddingLeft: 10, paddingRight: 12, borderRadius: 16, backgroundColor: colors.panel },
  cardRing: { borderWidth: 2, borderRadius: 8 },
  cardText: { flex: 1, minWidth: 0 },
  cardSub: { color: colors.dim, fontSize: 12.5, marginTop: 1 },
  cardSide: { alignItems: "flex-end", gap: 7 },
  cardPlaces: { color: colors.dim, fontSize: 12, fontVariant: ["tabular-nums"] },
  meter: { flexDirection: "row", alignItems: "flex-end", gap: 2 },
  meterBar: { width: 4, borderRadius: 1 },
  faint: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", paddingHorizontal: 20, paddingTop: 10 },
  faintText: { color: FAINT, fontSize: 12.5 },
  none: { color: colors.dim, fontSize: 14, lineHeight: 20, marginHorizontal: 16 },
  match: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 7 },
  matchText: { flex: 1, minWidth: 0 },
  matchTitle: { color: colors.ink, fontSize: 14, fontWeight: "700" },
  why: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 4 },
  whyChip: { overflow: "hidden", paddingHorizontal: 6, paddingVertical: 2, borderRadius: 999, fontSize: 10, fontWeight: "800" },
  whyAccent: { color: colors.accent, backgroundColor: `${colors.accent}24` },
  // What two songs are to each other is said in full: on a second line where it's long, with corners to match.
  whyKin: { flexShrink: 1, borderRadius: 8 },
  percent: { width: 46, textAlign: "right", color: "#34D399", fontSize: 13, fontWeight: "800" },
  // Another version: a plain chip, its year and the way to its album at the end.
  versionChip: { color: "rgba(255,255,255,0.8)", backgroundColor: "rgba(255,255,255,0.08)" },
  versionAlbum: { flexDirection: "row", alignItems: "center", gap: 2, paddingLeft: 6 },
  versionYear: { color: colors.dim, fontSize: 12, fontVariant: ["tabular-nums"] },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32, paddingBottom: 120, gap: 10 },
  emptyTitle: { color: colors.ink, fontSize: 17, fontWeight: "800", textAlign: "center" },
  emptyBody: { color: colors.dim, fontSize: 14, lineHeight: 20, textAlign: "center" },
});
