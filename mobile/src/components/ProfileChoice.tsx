/**
 * After pairing with a computer (mockup D, phone 1 and 2: A's two cards, then B's breakdown): how this
 * phone and the computer go together. "One profile": what's on the phone comes together with the
 * computer's person's, and the numbers say what that makes. "Two profiles": a profile of this phone's own,
 * with a name and colour; the playlists stay apart, and each sees the other's. The computer suggested one
 * when it showed the code; this phone decides, and nothing syncs until it has (homeLink.ts).
 */
import { Check } from "lucide-react-native";
import { useEffect, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle } from "react-native-svg";
import { colorFor, pairingPreview, PROFILE_COLORS, readOwnerSummary } from "../../../src/lib/profiles";
import { T, textLocale } from "../shared";
import { chooseProfile, homeLink } from "../homeLink";
import { likedSongIds, useLibrary } from "../stores/library";
import { useListens } from "../stores/listens";
import { usePlaylists } from "../stores/playlists";
import { becameOwn, ownProfile } from "../stores/profiles";
import { colors } from "../theme";
import { Avatar } from "./ProfileParts";

function Venn({ apart }: { apart: boolean }) {
  return (
    <Svg width={64} height={40} viewBox="0 0 64 40">
      {apart ? (
        <>
          <Circle cx={15} cy={20} r={13} fill="rgba(167,139,250,0.6)" />
          <Circle cx={49} cy={20} r={13} fill="rgba(94,234,212,0.55)" />
        </>
      ) : (
        <>
          <Circle cx={24} cy={20} r={16} fill="rgba(167,139,250,0.6)" />
          <Circle cx={40} cy={20} r={16} fill="rgba(94,234,212,0.55)" />
        </>
      )}
    </Svg>
  );
}

/**
 * `onDone` gets the profile the computer took, and the one asked for: after a lost answer the computer
 * keeps its first one, and the phone goes by that.
 */
export function ProfileChoice({ visible, onDone, onCancel }: { visible: boolean; onDone: (mode: "same" | "new", asked: "same" | "new") => void; onCancel: () => void }) {
  const insets = useSafeAreaInsets();
  const link = homeLink();
  const offer = link?.offer;
  const owner = readOwnerSummary(offer?.owner);
  const [mode, setMode] = useState<"same" | "new">(offer?.suggest ?? "same");
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState(offer?.name ?? ownProfile().name);
  const [color, setColor] = useState(colorFor(offer?.name ?? ownProfile().name));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // Opened for a pairing: what the computer suggested, afresh. Mounted before any pairing (Settings keeps
  // it), the first values were from no offer at all (Codex's review, 2026-11-30: "One profile" stood
  // chosen though the computer suggested two).
  useEffect(() => {
    if (!visible) return;
    const now = homeLink()?.offer;
    setMode(now?.suggest ?? "same");
    setStep(1);
    setName(now?.name ?? ownProfile().name);
    setColor(colorFor(now?.name ?? ownProfile().name));
    setBusy(false);
    setFailed(false);
  }, [visible, link?.token]);
  const favorites = useLibrary((s) => s.data.favorites);
  const byId = useLibrary((s) => s.byId);
  const songs = useLibrary((s) => s.data.tracks.length);
  const playlists = usePlaylists((s) => s.playlists.length);
  const listens = useListens((s) => s.listens.length);
  const preview = useMemo(() => {
    if (!owner) return null;
    const likes = likedSongIds(favorites, byId)
      .map((id) => byId.get(id))
      .filter((t): t is NonNullable<typeof t> => !!t);
    return pairingPreview({ playlists, likes, listens, songs }, owner);
  }, [owner, favorites, byId, playlists, listens, songs]);
  const computer = link?.name ?? T("Computer");
  const ownerName = owner?.profile?.name ?? computer;

  const connect = async (): Promise<void> => {
    setBusy(true);
    setFailed(false);
    const asked = mode;
    const result = await chooseProfile(asked, asked === "new" ? { name: name.trim() || ownProfile().name, color } : undefined);
    setBusy(false);
    // Unlinked while asking: nothing more to do here.
    if (result === "gone") return;
    if (result === "failed") return setFailed(true);
    // The name and colour given here only when it's the profile asked for now.
    if (result.mode === "new" && asked === "new") becameOwn({ name: name.trim() || ownProfile().name, color });
    onDone(result.mode, asked);
  };

  const card = (m: "same" | "new") => (
    <Pressable onPress={() => setMode(m)} accessibilityRole="button" accessibilityState={{ selected: mode === m }} style={[styles.card, mode === m && styles.cardOn]}>
      <Venn apart={m === "new"} />
      <View style={[styles.radio, mode === m && styles.radioOn]}>{mode === m ? <Check size={13} color={colors.onAccent} /> : null}</View>
      <Text style={styles.cardTitle}>{m === "same" ? T("One profile") : T("Two profiles")}</Text>
      <Text style={styles.cardText}>{m === "same" ? T("Playlists, liked songs and history come together; a song both like counts once.") : T("Each device stays its own. You play each other's music without anything mixing.")}</Text>
    </Pressable>
  );
  const row = (label: string, mine: number, theirs: number, total: number | null, note: string) => (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.flex}>
        <Text style={styles.rowNumbers}>
          {T("{mine} here + {theirs} there", { mine: mine.toLocaleString(textLocale()), theirs: theirs.toLocaleString(textLocale()) })}
          {total !== null ? <Text style={styles.rowTotal}>{`  →  ${total.toLocaleString(textLocale())}`}</Text> : null}
        </Text>
        <Text style={styles.rowNote}>{note}</Text>
      </View>
    </View>
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onCancel}>
      <View style={[styles.root, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
        <Text style={styles.top}>{T("Connect to a computer")}</Text>
        <Text style={styles.ok}>{T("✓ Connected to {name}", { name: computer })}</Text>
        <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
          <Text style={styles.title}>{step === 1 ? T("How should the computer and this phone go together?") : T("What it looks like afterwards")}</Text>
          {step === 1 ? (
            <View style={{ gap: 12 }}>
              {card("same")}
              {card("new")}
              <Text style={styles.note}>{T("Every song stays playable. To change it later, connect the phone again.")}</Text>
            </View>
          ) : (
            <View>
              <View style={styles.seg}>
                {(["same", "new"] as const).map((m) => (
                  <Pressable key={m} onPress={() => setMode(m)} style={[styles.segButton, mode === m && styles.segOn]}>
                    <Text style={[styles.segText, mode === m && styles.segTextOn]}>{m === "same" ? T("One profile") : T("Two profiles")}</Text>
                  </Pressable>
                ))}
              </View>
              {mode === "same" ? (
                <View style={styles.box}>
                  <Text style={styles.boxHead}>{T("Everything comes together in {name}'s profile", { name: ownerName })}</Text>
                  {preview ? (
                    <>
                      {row(T("Songs"), preview.songs.mine, preview.songs.theirs, null, T("Stay where they are; each device plays the other's"))}
                      {row(T("Playlists"), preview.playlists.mine, preview.playlists.theirs, preview.playlists.together, T("Two of the same name stay two"))}
                      {row(T("Liked songs"), preview.likes.mine, preview.likes.theirs, preview.likes.together, preview.likes.both ? T("{count} on both count once", { count: preview.likes.both }) : T("Each song once"))}
                      {row(T("History"), preview.listens.mine, preview.listens.theirs, preview.listens.together, T("Replay counts all of them"))}
                    </>
                  ) : (
                    <Text style={styles.rowNote}>{T("The computer didn't say what it holds; it all comes together all the same.")}</Text>
                  )}
                </View>
              ) : (
                <View style={styles.box}>
                  <View style={styles.newRow}>
                    <Avatar profile={{ name: name || "?", color }} size={52} />
                    <TextInput value={name} onChangeText={setName} maxLength={40} placeholder={T("Your name")} placeholderTextColor={colors.dim} style={styles.input} />
                  </View>
                  <View style={styles.swatches}>
                    {PROFILE_COLORS.map((c) => (
                      <Pressable key={c} onPress={() => setColor(c)} style={[styles.swatch, { backgroundColor: c }, c === color && styles.swatchOn]} />
                    ))}
                  </View>
                  <Text style={styles.rowNote}>{T("Your liked songs, playlists and history stay yours. You see each other at home, and each other's playlists to play and copy.")}</Text>
                </View>
              )}
              {failed && <Text style={styles.problem}>{T("{name} didn't answer. Is Songsta open there?", { name: computer })}</Text>}
            </View>
          )}
        </ScrollView>
        <View style={styles.foot}>
          <Pressable onPress={step === 1 ? onCancel : () => setStep(1)} style={styles.secondary}>
            <Text style={styles.secondaryText}>{step === 1 ? T("Cancel") : T("Back")}</Text>
          </Pressable>
          <Pressable onPress={step === 1 ? () => setStep(2) : () => void connect()} disabled={busy} style={[styles.primary, busy && { opacity: 0.5 }]}>
            <Text style={styles.primaryText}>{step === 1 ? T("Next") : T("Connect")}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.base, paddingHorizontal: 20 },
  flex: { flex: 1, minWidth: 0 },
  top: { color: colors.ink, fontSize: 17, fontWeight: "800", textAlign: "center" },
  ok: { color: "#4ade80", fontSize: 13.5, fontWeight: "700", marginTop: 16 },
  title: { color: colors.ink, fontSize: 26, fontWeight: "900", letterSpacing: -0.5, marginTop: 8, marginBottom: 16 },
  card: { borderRadius: 16, padding: 18, gap: 8, backgroundColor: "rgba(255,255,255,0.04)", borderWidth: 1.5, borderColor: "rgba(255,255,255,0.1)" },
  cardOn: { borderColor: colors.accent, backgroundColor: "rgba(167,139,250,0.1)" },
  radio: { position: "absolute", right: 14, top: 14, width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: "#6b6b70", alignItems: "center", justifyContent: "center" },
  radioOn: { borderColor: colors.accent, backgroundColor: colors.accent },
  cardTitle: { color: colors.ink, fontSize: 18, fontWeight: "800" },
  cardText: { color: colors.soft, fontSize: 13.5, lineHeight: 19 },
  note: { color: colors.dim, fontSize: 13, lineHeight: 18, marginTop: 4 },
  seg: { flexDirection: "row", padding: 4, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.07)", marginBottom: 14 },
  segButton: { flex: 1, height: 38, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  segOn: { backgroundColor: "#ffffff" },
  segText: { color: colors.dim, fontSize: 13.5, fontWeight: "700" },
  segTextOn: { color: "#000000" },
  box: { borderRadius: 16, padding: 14, backgroundColor: "rgba(255,255,255,0.05)", borderWidth: 1, borderColor: "rgba(255,255,255,0.08)" },
  boxHead: { color: colors.soft, fontSize: 13.5, marginBottom: 6 },
  row: { flexDirection: "row", gap: 10, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  rowLabel: { width: 92, color: colors.dim, fontSize: 13 },
  rowNumbers: { color: colors.ink, fontSize: 14, fontWeight: "700" },
  rowTotal: { color: colors.ink, fontSize: 17, fontWeight: "900" },
  rowNote: { color: colors.dim, fontSize: 12, lineHeight: 17, marginTop: 3 },
  newRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  input: { flex: 1, height: 46, borderRadius: 12, backgroundColor: colors.tile, color: colors.ink, paddingHorizontal: 14, fontSize: 16 },
  swatches: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginVertical: 14 },
  swatch: { width: 34, height: 34, borderRadius: 17 },
  swatchOn: { borderWidth: 3, borderColor: "#ffffff" },
  problem: { color: "#FF9D9D", fontSize: 13, marginTop: 10 },
  foot: { flexDirection: "row", gap: 10 },
  secondary: { flex: 1, height: 50, borderRadius: 25, backgroundColor: colors.chip, alignItems: "center", justifyContent: "center" },
  secondaryText: { color: colors.ink, fontSize: 15, fontWeight: "800" },
  primary: { flex: 1, height: 50, borderRadius: 25, backgroundColor: "#ffffff", alignItems: "center", justifyContent: "center" },
  primaryText: { color: "#000000", fontSize: 15, fontWeight: "800" },
});
