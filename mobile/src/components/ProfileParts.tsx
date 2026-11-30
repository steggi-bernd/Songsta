/**
 * The phone's profile pieces (mockup D, the phone column): the round picture at the top right of Home and
 * Your Library, where Settings was; its menu as a sheet (this person and "Edit", the others at home with
 * what they play, listening together, connecting to a computer, joining a home, Settings); and the small
 * sheets for editing the profile and joining a home. While visiting somebody the button says "At Lea's".
 */
import { useNavigation } from "@react-navigation/native";
import { Check, ChevronRight, Link2, Lock, LogIn, Settings, Undo2 } from "lucide-react-native";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { othersAtHome, presenceOf, PROFILE_COLORS } from "../../../src/lib/profiles";
import { T } from "../shared";
import { leaveGuest, ownProfile, refreshHome, saveOwnProfile, useProfiles } from "../stores/profiles";
import { toast } from "../stores/popups";
import { askSync } from "../sync";
import { colors } from "../theme";
import { Avatar } from "./Avatar";
import { ProtectionSection } from "./ProtectionParts";
import { SheetFrame } from "./Sheet";

export { Avatar };

function EditSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const own = ownProfile();
  const protects = useProfiles((s) => s.protects);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const protectionY = useRef(0);
  const [name, setName] = useState(own.name);
  const [color, setColor] = useState(own.color);
  useEffect(() => {
    if (!visible) return;
    setName(ownProfile().name);
    setColor(ownProfile().color);
  }, [visible]);
  return (
    <SheetFrame visible={visible} onClose={onClose} keyboard>
      <ScrollView ref={scroll} bounces={false} overScrollMode="never" keyboardShouldPersistTaps="handled" contentContainerStyle={styles.pad}>
        <Text style={styles.sheetTitle}>{T("Your profile")}</Text>
        <View style={styles.editRow}>
          <Avatar profile={{ name: name || own.name, color }} size={58} />
          <TextInput value={name} onChangeText={setName} maxLength={40} placeholder={T("Name")} placeholderTextColor={colors.dim} style={styles.input} />
        </View>
        <Text style={styles.label}>{T("Colour")}</Text>
        <View style={styles.swatches}>
          {PROFILE_COLORS.map((c) => (
            <Pressable key={c} onPress={() => setColor(c)} accessibilityRole="button" accessibilityState={{ selected: c === color }} style={[styles.swatch, { backgroundColor: c }, c === color && styles.swatchOn]}>
              {c === color ? <Check size={18} color="#0b0b0d" /> : null}
            </Pressable>
          ))}
        </View>
        <Text style={styles.note}>{T("Your other devices show the same name and colour.")}</Text>
        <Pressable
          onPress={() => {
            void saveOwnProfile({ name, color });
            onClose();
          }}
          disabled={!name.trim()}
          style={[styles.primary, !name.trim() && { opacity: 0.5 }]}
        >
          <Text style={styles.primaryText}>{T("Save")}</Text>
        </Pressable>
        {/* The password, the read lock and who may change this person's lists take effect at once, without "Save". */}
        {protects && visible ? (
          <View onLayout={(e) => (protectionY.current = e.nativeEvent.layout.y)}>
            {/* The password fields opened: up to them, so they and their Save sit above the keyboard. */}
            <ProtectionSection onEditor={(y) => setTimeout(() => scroll.current?.scrollTo({ y: Math.max(0, protectionY.current + y - 24), animated: true }), 250)} />
          </View>
        ) : null}
      </ScrollView>
    </SheetFrame>
  );
}

function JoinSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const join = async (): Promise<void> => {
    setBusy(true);
    const res = await askSync("POST", "/v1/home/join", { code: code.replace(/\s+/g, "") });
    setBusy(false);
    if (res?.status === 200) {
      await refreshHome();
      toast(T("You're in the home now"));
      setCode("");
      onClose();
    } else setProblem(res?.status === 403 ? T("That code isn't right, or it ran out.") : res?.status === 429 ? T("Too many wrong codes: try again in a few minutes.") : T("The sync service can't be reached right now."));
  };
  return (
    <SheetFrame visible={visible} onClose={onClose}>
      <View style={styles.pad}>
        <Text style={styles.sheetTitle}>{T("Join a home")}</Text>
        <Text style={styles.note}>{T("Somebody at home chose “Pair a device …” and “Somebody else”: type the code their screen shows.")}</Text>
        <TextInput
          value={code}
          onChangeText={(v) => {
            setCode(v.replace(/[^\d ]/g, ""));
            setProblem("");
          }}
          keyboardType="number-pad"
          maxLength={7}
          placeholder="000000"
          placeholderTextColor={colors.dim}
          style={styles.code}
        />
        {!!problem && <Text style={styles.problem}>{problem}</Text>}
        <Pressable onPress={() => void join()} disabled={busy || code.replace(/\s/g, "").length !== 6} style={[styles.primary, (busy || code.replace(/\s/g, "").length !== 6) && { opacity: 0.5 }]}>
          <Text style={styles.primaryText}>{T("Join")}</Text>
        </Pressable>
      </View>
    </SheetFrame>
  );
}

/** The menu behind the round picture. */
function ProfileSheet({ visible, onClose, onEdit, onJoin }: { visible: boolean; onClose: () => void; onEdit: () => void; onJoin: () => void }) {
  const nav = useNavigation<any>();
  const own = useProfiles((s) => s.own) ?? ownProfile();
  const home = useProfiles((s) => s.home);
  const supported = useProfiles((s) => s.supported);
  const guest = useProfiles((s) => s.guest);
  const others = othersAtHome(home);
  useEffect(() => {
    if (visible) void refreshHome();
  }, [visible]);
  const go = (fn: () => void): void => {
    onClose();
    fn();
  };
  return (
    <SheetFrame visible={visible} onClose={onClose}>
      <View style={styles.pad}>
        <View style={styles.meRow}>
          <Avatar profile={own} size={48} />
          <View style={styles.flex}>
            <Text numberOfLines={1} style={styles.meName}>
              {own.name}
            </Text>
            <Text style={styles.small}>{T("This device")}</Text>
          </View>
          <Pressable onPress={() => go(onEdit)} style={styles.chip}>
            <Text style={styles.chipText}>{T("Edit")}</Text>
          </Pressable>
        </View>
        {guest && (
          <Pressable onPress={() => go(leaveGuest)} style={styles.menuRow}>
            <Undo2 size={20} color={colors.ink} />
            <Text style={styles.menuText}>{T("Back to you")}</Text>
          </Pressable>
        )}
        {others.length > 0 && <Text style={styles.label}>{T("At home")}</Text>}
        {others.map((p) => {
          const presence = presenceOf(p);
          return (
            <Pressable key={p.id} onPress={() => go(() => nav.navigate("Profile", { id: p.id }))} style={styles.menuRow}>
              <Avatar profile={p.profile} size={40} locked={p.locked} />
              <View style={styles.flex}>
                <Text numberOfLines={1} style={styles.menuText}>
                  {p.profile.name}
                </Text>
                <View style={styles.presence}>
                  <View style={[styles.dot, { backgroundColor: presence.playing ? "#4ade80" : presence.around ? "rgba(255,255,255,0.4)" : "rgba(255,255,255,0.15)" }]} />
                  {p.locked ? <Lock size={11} color={colors.dim} /> : null}
                  <Text numberOfLines={1} style={[styles.small, styles.flex]}>
                    {p.locked ? T("{line} · shut", { line: presence.line }) : presence.line}
                  </Text>
                </View>
              </View>
              <ChevronRight size={18} color={colors.dim} />
            </Pressable>
          );
        })}
        {others.map((p) => (
          <Pressable key={`t-${p.id}`} onPress={() => go(() => nav.navigate("Together", { id: p.id }))} style={styles.menuRow}>
            <View style={styles.pair}>
              <Avatar profile={own} size={26} />
              <View style={{ marginLeft: -8 }}>
                <Avatar profile={p.profile} size={26} ring={colors.sheet} />
              </View>
            </View>
            <View style={styles.flex}>
              <Text numberOfLines={1} style={styles.menuText}>
                {others.length > 1 ? T("Listen with {name}", { name: p.profile.name }) : T("Listen together")}
              </Text>
              <Text style={styles.small}>{T("Your mixes together")}</Text>
            </View>
            <ChevronRight size={18} color={colors.dim} />
          </Pressable>
        ))}
        <View style={styles.rule} />
        <Pressable onPress={() => go(() => nav.navigate("Settings", { section: "sync" }))} style={styles.menuRow}>
          <Link2 size={20} color={colors.ink} />
          <Text style={styles.menuText}>{T("Connect to a computer")}</Text>
        </Pressable>
        {supported && home?.invites && (
          <Pressable onPress={() => go(onJoin)} style={styles.menuRow}>
            <LogIn size={20} color={colors.ink} />
            <Text style={styles.menuText}>{T("Join a home …")}</Text>
          </Pressable>
        )}
        <Pressable onPress={() => go(() => nav.navigate("Settings"))} style={styles.menuRow}>
          <Settings size={20} color={colors.ink} />
          <Text style={styles.menuText}>{T("Settings")}</Text>
        </Pressable>
      </View>
    </SheetFrame>
  );
}

/** The round picture at the top right; `dot`: something's new in Settings (a newer version). */
export function ProfileButton({ dot = false }: { dot?: boolean }) {
  const own = useProfiles((s) => s.own) ?? ownProfile();
  const visited = useProfiles((s) => (s.guest ? s.others[s.guest]?.profile : undefined));
  const [sheet, setSheet] = useState<"menu" | "edit" | "join" | null>(null);
  return (
    <>
      <Pressable
        onPress={() => setSheet("menu")}
        accessibilityRole="button"
        accessibilityLabel={visited ? T("At {name}'s", { name: visited.name }) : T("Your profile: {name}", { name: own.name })}
        style={[styles.button, visited && { backgroundColor: `${visited.color}33`, paddingRight: 12 }]}
      >
        <Avatar profile={visited ?? own} size={30} />
        {visited ? <Text style={styles.buttonText}>{T("At {name}'s", { name: visited.name })}</Text> : null}
        {dot ? <View style={styles.newDot} /> : null}
      </Pressable>
      <ProfileSheet visible={sheet === "menu"} onClose={() => setSheet(null)} onEdit={() => setSheet("edit")} onJoin={() => setSheet("join")} />
      <EditSheet visible={sheet === "edit"} onClose={() => setSheet(null)} />
      <JoinSheet visible={sheet === "join"} onClose={() => setSheet(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  pad: { paddingHorizontal: 20, paddingBottom: 12 },
  flex: { flex: 1, minWidth: 0 },
  sheetTitle: { color: colors.ink, fontSize: 19, fontWeight: "800", marginBottom: 14 },
  editRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  input: { flex: 1, height: 46, borderRadius: 12, backgroundColor: colors.tile, color: colors.ink, paddingHorizontal: 14, fontSize: 16 },
  label: { color: colors.dim, fontSize: 11, fontWeight: "800", letterSpacing: 1.4, textTransform: "uppercase", marginTop: 18, marginBottom: 8 },
  swatches: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  swatch: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  swatchOn: { borderWidth: 3, borderColor: "#ffffff" },
  note: { color: colors.dim, fontSize: 13, lineHeight: 18, marginTop: 14 },
  primary: { marginTop: 18, height: 48, borderRadius: 24, backgroundColor: "#ffffff", alignItems: "center", justifyContent: "center" },
  primaryText: { color: "#000000", fontSize: 15, fontWeight: "800" },
  code: { marginTop: 16, height: 62, borderRadius: 14, backgroundColor: colors.tile, color: colors.ink, textAlign: "center", fontSize: 30, letterSpacing: 8, fontWeight: "800" },
  problem: { color: "#FF9D9D", fontSize: 13, marginTop: 8 },
  meRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 6 },
  meName: { color: colors.ink, fontSize: 17, fontWeight: "800" },
  small: { color: colors.dim, fontSize: 12.5 },
  chip: { height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: colors.chip, justifyContent: "center" },
  chipText: { color: colors.ink, fontSize: 13, fontWeight: "700" },
  menuRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 },
  menuText: { color: colors.ink, fontSize: 15, fontWeight: "700" },
  presence: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pair: { flexDirection: "row", width: 40 },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.hairline, marginVertical: 8 },
  button: { flexDirection: "row", alignItems: "center", gap: 8, height: 38, borderRadius: 19, paddingLeft: 4, paddingRight: 4 },
  buttonText: { color: colors.ink, fontSize: 13.5, fontWeight: "800" },
  newDot: { position: "absolute", top: 4, right: 2, width: 9, height: 9, borderRadius: 5, backgroundColor: colors.accent, borderWidth: 2, borderColor: colors.base },
});
