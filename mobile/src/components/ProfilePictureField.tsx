/**
 * A profile's own round picture on the phone (the user's pick A of 2026-12-04, canvas page "Feinschliff"):
 * a photo from Android's picker, placed in the circle by dragging it and zooming, cut natively to a small
 * JPEG that travels with the profile (PickedImage.kt cropped, lib/profiles.ts PICTURE_SIZE). The colour
 * stays for the ring around it. The computer does the same: src/components/ProfilePicture.tsx.
 */
import { ImageIcon, Trash2 } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Image, PanResponder, Pressable, StyleSheet, Text, View } from "react-native";
import Player from "../../modules/media3-player";
import { cropSquare, MAX_PICTURE_CHARS, PICTURE_SIZE } from "../../../src/lib/profiles";
import { T } from "../shared";
import { colors } from "../theme";

/** A picture being cut: the picked photo, and the square of it the circle shows (in its own pixels). */
export interface PictureDraft {
  source: string;
  left: number;
  top: number;
  side: number;
}

const BOX = 220;
const MAX_ZOOM = 3;

/** The cut as the JPEG that goes into the profile; null when it can't be made. */
export function pictureFrom(draft: PictureDraft): Promise<string | null> {
  return Player.cropImage(draft.source, draft.left, draft.top, draft.side, PICTURE_SIZE, MAX_PICTURE_CHARS).catch(() => null);
}

/** A live preview of a cut, at any size. */
export function DraftPicture({ draft, size, ring, width, height }: { draft: PictureDraft; size: number; ring: string; width: number; height: number }) {
  const k = size / draft.side;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, overflow: "hidden", borderWidth: 2, borderColor: ring, backgroundColor: "#000" }}>
      <Image source={{ uri: draft.source }} style={{ position: "absolute", width: width * k, height: height * k, left: -draft.left * k, top: -draft.top * k }} />
    </View>
  );
}

/**
 * The picture part of the profile sheet. `current`: the profile's picture now. `onDraft`: a new cut (with
 * the photo's size, for the preview), "remove", or null for no change.
 */
export function ProfilePictureField({
  current,
  onDraft,
  onHold,
}: {
  current?: string;
  onDraft: (draft: (PictureDraft & { width: number; height: number }) | "remove" | null) => void;
  /** the photo or the zoom is held: the sheet around it doesn't scroll meanwhile */
  onHold?: (holding: boolean) => void;
}) {
  const hold = useRef(onHold);
  hold.current = onHold;
  const [source, setSource] = useState<{ uri: string; width: number; height: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [move, setMove] = useState({ dx: 0, dy: 0 });
  const [removed, setRemoved] = useState(false);
  const [problem, setProblem] = useState("");
  const now = useRef({ source, zoom, move });
  now.current = { source, zoom, move };
  const from = useRef({ dx: 0, dy: 0 });
  const track = useRef(1);

  const cut = source ? cropSquare(source.width, source.height, BOX, zoom, move.dx, move.dy) : null;
  useEffect(() => {
    if (source && cut) onDraft({ source: source.uri, left: cut.left, top: cut.top, side: cut.side, width: source.width, height: source.height });
    // The cut is worked out from these; the callback stays the sheet's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, zoom, move.dx, move.dy]);

  const drag = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          from.current = { ...now.current.move };
          hold.current?.(true);
        },
        onPanResponderMove: (_, g) => {
          const s = now.current.source;
          if (!s) return;
          const held = cropSquare(s.width, s.height, BOX, now.current.zoom, from.current.dx + g.dx, from.current.dy + g.dy);
          setMove({ dx: held.dx, dy: held.dy });
        },
        onPanResponderRelease: () => hold.current?.(false),
        onPanResponderTerminate: () => hold.current?.(false),
      }),
    []
  );
  const setZoomAt = (x: number): void => {
    const s = now.current.source;
    if (!s) return;
    const z = 1 + Math.min(1, Math.max(0, x / track.current)) * (MAX_ZOOM - 1);
    const held = cropSquare(s.width, s.height, BOX, z, now.current.move.dx, now.current.move.dy);
    setZoom(z);
    setMove({ dx: held.dx, dy: held.dy });
  };
  /** where the zoom's line begins on the page */
  const begins = useRef(0);
  const slide = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          hold.current?.(true);
          // A move's own place is measured within whatever lies under the finger by then (AzBar.tsx): the page's stays.
          begins.current = e.nativeEvent.pageX - e.nativeEvent.locationX;
          setZoomAt(e.nativeEvent.locationX);
        },
        onPanResponderMove: (e) => setZoomAt(e.nativeEvent.pageX - begins.current),
        onPanResponderRelease: () => hold.current?.(false),
        onPanResponderTerminate: () => hold.current?.(false),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const choose = async (): Promise<void> => {
    const uri = await Player.pickImage().catch(() => null);
    if (!uri) return;
    Image.getSize(
      uri,
      (width, height) => {
        setSource({ uri, width, height });
        setZoom(1);
        setMove({ dx: 0, dy: 0 });
        setRemoved(false);
        setProblem("");
      },
      () => setProblem(T("That picture can't be read"))
    );
  };
  const remove = (): void => {
    setSource(null);
    setRemoved(true);
    onDraft(current ? "remove" : null);
  };
  const scale = cut ? BOX / cut.side : 1;
  const has = !!source || (!!current && !removed);

  return (
    <View>
      <Text style={styles.label}>{T("Picture")}</Text>
      {source && cut ? (
        <>
          <View style={styles.box} {...drag.panHandlers} accessibilityLabel={T("Drag the photo to place it in the circle")}>
            <Image
              source={{ uri: source.uri }}
              style={{ position: "absolute", width: source.width * scale, height: source.height * scale, left: (BOX - source.width * scale) / 2 + cut.dx, top: (BOX - source.height * scale) / 2 + cut.dy }}
            />
            {/* The circle: everything outside it dimmed, a white edge round it. */}
            <View pointerEvents="none" style={styles.hole} />
            <View pointerEvents="none" style={styles.edge} />
          </View>
          <View style={styles.zoomRow}>
            <ImageIcon size={14} color={colors.dim} />
            <View pointerEvents="box-only" style={styles.track} onLayout={(e) => (track.current = Math.max(1, e.nativeEvent.layout.width))} {...slide.panHandlers} accessibilityRole="adjustable" accessibilityLabel={T("Zoom")}>
              <View style={styles.line} />
              <View style={[styles.fill, { width: `${((zoom - 1) / (MAX_ZOOM - 1)) * 100}%` }]} />
              <View style={[styles.knob, { left: `${((zoom - 1) / (MAX_ZOOM - 1)) * 100}%` }]} />
            </View>
            <ImageIcon size={20} color={colors.dim} />
          </View>
        </>
      ) : null}
      <View style={styles.buttons}>
        <Pressable onPress={() => void choose()} style={styles.pill} accessibilityRole="button">
          <ImageIcon size={15} color={colors.ink} />
          <Text style={styles.pillText}>{has ? T("Another photo …") : T("Choose a photo …")}</Text>
        </Pressable>
        {has ? (
          <Pressable onPress={remove} style={styles.pill} accessibilityRole="button">
            <Trash2 size={15} color={colors.ink} />
            <Text style={styles.pillText}>{T("Remove")}</Text>
          </Pressable>
        ) : null}
      </View>
      {!!problem && <Text style={styles.problem}>{problem}</Text>}
    </View>
  );
}

const HOLE = 400;
const styles = StyleSheet.create({
  label: { color: colors.dim, fontSize: 11, fontWeight: "800", letterSpacing: 1.4, textTransform: "uppercase", marginTop: 18, marginBottom: 8 },
  box: { width: BOX, height: BOX, alignSelf: "center", borderRadius: 18, overflow: "hidden", backgroundColor: "#000" },
  hole: { position: "absolute", left: -HOLE, top: -HOLE, width: BOX + HOLE * 2, height: BOX + HOLE * 2, borderRadius: BOX / 2 + HOLE, borderWidth: HOLE, borderColor: "rgba(0,0,0,0.58)" },
  edge: { position: "absolute", left: 0, top: 0, width: BOX, height: BOX, borderRadius: BOX / 2, borderWidth: 2, borderColor: "rgba(255,255,255,0.9)" },
  zoomRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 14, paddingHorizontal: 6 },
  track: { flex: 1, height: 28, justifyContent: "center" },
  line: { height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.2)" },
  fill: { position: "absolute", left: 0, height: 4, borderRadius: 2, backgroundColor: colors.ink },
  knob: { position: "absolute", width: 18, height: 18, marginLeft: -9, borderRadius: 9, backgroundColor: colors.ink },
  buttons: { flexDirection: "row", gap: 8, marginTop: 14 },
  pill: { flexDirection: "row", alignItems: "center", gap: 7, height: 34, paddingHorizontal: 13, borderRadius: 17, backgroundColor: colors.chip },
  pillText: { color: colors.ink, fontSize: 13, fontWeight: "700" },
  problem: { color: "#FF9D9D", fontSize: 13, marginTop: 8 },
});
