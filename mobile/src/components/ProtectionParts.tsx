/**
 * Profile protection on the phone (mockup A's phone column on the canvas page "Profil-Schutz", the user's
 * pick of 2026-11-30, without a time limit: a device that was given the password keeps its access until
 * the owner takes it back). The same as the desktop's src/components/ProtectionParts.tsx:
 * - in this person's profile sheet: their own password, "others may change my playlists", the read lock,
 *   and the devices that were given the password, each to take back;
 * - at somebody else's: their password asked before a change (or before looking, with their read lock),
 *   and the card that says their lists are theirs alone.
 * The service decides who may what (sync-server/server.mjs); these only ask and show.
 */
import { ChevronDown, ChevronRight, Copy, Eye, EyeOff, Lock, Pencil, Search, type LucideIcon } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { MIN_PASSWORD, type ProfileDoc } from "../../../src/lib/profiles";
import { T, textLocale } from "../shared";
import { phonePresence } from "../stores/player";
import { loadProtection, setPassword, setProtection, takeBackAccess, unlockProfile, useProfiles, type UnlockResult } from "../stores/profiles";
import { toast } from "../stores/popups";
import { feel } from "../stores/settings";
import { colors } from "../theme";
import { Avatar } from "./Avatar";
import { SheetFrame } from "./Sheet";

const DANGER = "#FF9D9D";
const NO_SERVICE = (): string => T("The sync service can't be reached right now.");
const fmtDay = (at: number): string => (at ? new Date(at).toLocaleDateString(textLocale(), { day: "numeric", month: "short", year: "numeric" }) : "");

/** Why somebody's password didn't open their lists, in words. */
function problemOf(result: Exclude<UnlockResult, { ok: true }>, name: string): string {
  if (result.why === "wrong") return result.tries ? T("That's not {name}'s password. {count} tries left.", { name, count: result.tries }) : T("That's not {name}'s password.", { name });
  if (result.why === "paused") return T("Too many wrong passwords: try again in a few minutes.");
  if (result.why === "none") return T("{name} hasn't set a password.", { name });
  return NO_SERVICE();
}

/**
 * A password field: dots, with an eye to show what was typed. `theirs`: somebody else's password, which
 * the phone's password manager neither offers nor keeps.
 */
function PasswordInput({ value, onChange, onSubmit, placeholder, autoFocus, theirs }: { value: string; onChange: (v: string) => void; onSubmit?: () => void; placeholder: string; autoFocus?: boolean; theirs?: boolean }) {
  const [shown, setShown] = useState(false);
  return (
    <View style={styles.field}>
      <Lock size={16} color={colors.dim} />
      <TextInput
        value={value}
        onChangeText={onChange}
        onSubmitEditing={onSubmit}
        placeholder={placeholder}
        placeholderTextColor={colors.dim}
        secureTextEntry={!shown}
        autoFocus={autoFocus}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete={theirs ? "off" : "new-password"}
        importantForAutofill={theirs ? "no" : "auto"}
        maxLength={200}
        returnKeyType="done"
        selectionColor={`${colors.accent}66`}
        cursorColor={colors.accent}
        style={styles.fieldInput}
      />
      <Pressable onPress={() => setShown((s) => !s)} hitSlop={10} accessibilityRole="button" accessibilityLabel={shown ? T("Hide") : T("Show")} style={styles.eye}>
        {shown ? <EyeOff size={18} color={colors.dim} /> : <Eye size={18} color={colors.dim} />}
      </Pressable>
    </View>
  );
}

function IconBox({ icon: Icon, tint, back }: { icon: LucideIcon; tint: string; back: string }) {
  return (
    <View style={[styles.iconBox, { backgroundColor: back }]}>
      <Icon size={17} color={tint} />
    </View>
  );
}

/**
 * The protection part of this person's profile sheet: each change counts at once. `onEditor`: where the
 * password fields came out, from this part's top, for the sheet to scroll them into sight above the keyboard.
 */
export function ProtectionSection({ onEditor }: { onEditor?: (y: number) => void }) {
  const view = useProfiles((s) => s.protection);
  const groupY = useRef(0);
  const [open, setOpen] = useState(false);
  const [first, setFirst] = useState("");
  const [again, setAgain] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void loadProtection();
  }, []);
  if (!view) return null;

  const save = async (password: string | null): Promise<void> => {
    if (password !== null && password.length < MIN_PASSWORD) return setProblem(T("At least {count} characters", { count: MIN_PASSWORD }));
    if (password !== null && password !== again) return setProblem(T("The two don't match"));
    setBusy(true);
    const result = await setPassword(password);
    setBusy(false);
    if (result !== "ok") return setProblem(result === "short" ? T("At least {count} characters", { count: MIN_PASSWORD }) : NO_SERVICE());
    toast(password === null ? T("Password taken away") : T("Password saved"));
    setOpen(false);
    setFirst("");
    setAgain("");
  };
  const change = async (next: { readLock?: boolean; othersEdit?: boolean }): Promise<void> => {
    feel("tick");
    setBusy(true);
    const ok = await setProtection(next);
    setBusy(false);
    if (!ok) toast(NO_SERVICE());
  };

  return (
    <View>
      <Text style={styles.label}>{T("Protection")}</Text>
      <View style={styles.group} onLayout={(e) => (groupY.current = e.nativeEvent.layout.y)}>
        <Pressable
          onPress={() => {
            setOpen((o) => !o);
            setProblem("");
          }}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          android_ripple={{ color: "rgba(255,255,255,0.08)" }}
          style={styles.row}
        >
          <IconBox icon={Lock} tint="#fde68a" back="rgba(251,191,36,0.14)" />
          <View style={styles.flex}>
            <Text style={styles.rowTitle}>{T("Password")}</Text>
            <Text style={styles.rowSub}>
              {view.password
                ? T("Set on {date}. Only your own devices can change it.", { date: fmtDay(view.setAt) })
                : view.broken
                  ? T("The sync service couldn't read it: set it again to open your lists.")
                  : T("None yet: others at home look at your playlists and play from them, and change nothing.")}
            </Text>
          </View>
          {open ? <ChevronDown size={18} color={colors.dim} /> : <ChevronRight size={18} color={colors.dim} />}
        </Pressable>
        {open && (
          <View style={styles.editor} onLayout={(e) => onEditor?.(groupY.current + e.nativeEvent.layout.y)}>
            <Text style={styles.editorNote}>{T("Whoever you give it to may change your playlists on their device, and look at them if you shut them, until you take that back here.")}</Text>
            <PasswordInput
              autoFocus
              value={first}
              onChange={(v) => {
                setFirst(v);
                setProblem("");
              }}
              placeholder={view.password ? T("New password") : T("Password")}
            />
            <PasswordInput
              value={again}
              onChange={(v) => {
                setAgain(v);
                setProblem("");
              }}
              onSubmit={() => void save(first)}
              placeholder={T("The same again")}
            />
            {!!problem && <Text style={styles.problem}>{problem}</Text>}
            <View style={styles.editorButtons}>
              {view.password ? (
                <Pressable onPress={() => void save(null)} disabled={busy} hitSlop={6}>
                  <Text style={styles.danger}>{T("Take the password away")}</Text>
                </Pressable>
              ) : null}
              <View style={styles.flex} />
              <Pressable onPress={() => void save(first)} disabled={busy || !first} style={[styles.save, (busy || !first) && styles.off]}>
                <Text style={styles.saveText}>{T("Save")}</Text>
              </Pressable>
            </View>
          </View>
        )}
        <View style={[styles.row, styles.rule]}>
          <IconBox icon={Pencil} tint="#99f6e4" back="rgba(94,234,212,0.14)" />
          <View style={styles.flex}>
            <Text style={styles.rowTitle}>{T("Others may change my playlists without a password")}</Text>
            <Text style={styles.rowSub}>{view.readLock ? T("Not while your lists are shut.") : T("For everybody at home. Off until you switch it on yourself.")}</Text>
          </View>
          <Switch
            accessibilityLabel={T("Others may change my playlists without a password")}
            value={view.othersEdit && !view.readLock}
            disabled={busy || view.readLock}
            onValueChange={(on) => void change({ othersEdit: on })}
            trackColor={{ true: colors.accent }}
            thumbColor={colors.ink}
          />
        </View>
        <View style={[styles.row, styles.rule]}>
          <IconBox icon={EyeOff} tint="#c4b5fd" back="rgba(167,139,250,0.16)" />
          <View style={styles.flex}>
            <Text style={styles.rowTitle}>{T("Show playlists and history only with the password")}</Text>
            <Text style={styles.rowSub}>{view.password ? T("Your songs stay findable for everybody in search.") : T("Needs a password first.")}</Text>
          </View>
          <Switch
            accessibilityLabel={T("Show playlists and history only with the password")}
            value={view.readLock}
            disabled={busy || !view.password}
            onValueChange={(on) => void change({ readLock: on })}
            trackColor={{ true: colors.accent }}
            thumbColor={colors.ink}
          />
        </View>
      </View>
      {view.grants.length > 0 && (
        <>
          <Text style={styles.label}>{T("Devices with access")}</Text>
          <View style={styles.group}>
            {view.grants.map((g, i) => (
              <View key={g.id} style={[styles.row, i > 0 && styles.rule]}>
                <Avatar profile={g.profile ?? { name: g.name, color: "#6b6b70" }} size={34} />
                <View style={styles.flex}>
                  <Text numberOfLines={1} style={styles.rowTitle}>
                    {g.name}
                  </Text>
                  <Text numberOfLines={1} style={styles.rowSub}>
                    {g.profile ? T("{name} · since {date}", { name: g.profile.name, date: fmtDay(g.at) }) : T("Since {date}", { date: fmtDay(g.at) })}
                  </Text>
                </View>
                <Pressable
                  onPress={() =>
                    void takeBackAccess(g.id).then((ok) => toast(ok ? T("{device} has no access any more", { device: g.name }) : NO_SERVICE()))
                  }
                  style={styles.pill}
                >
                  <Text style={styles.pillText}>{T("Take back")}</Text>
                </Pressable>
              </View>
            ))}
          </View>
        </>
      )}
    </View>
  );
}

/** Somebody else's password, asked before a change of theirs: a sheet from the bottom (mockup A, phone 2). */
export function UnlockSheet({ visible, id, owner, purpose, onDone, onClose }: { visible: boolean; id: string; owner: Pick<ProfileDoc, "name" | "color">; purpose: string; onDone: () => void; onClose: () => void }) {
  const [password, setPw] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!visible) return;
    setPw("");
    setProblem("");
  }, [visible]);
  const go = async (): Promise<void> => {
    if (!password || busy) return;
    setBusy(true);
    const result = await unlockProfile(id, password, phonePresence().name);
    setBusy(false);
    if (result.ok) {
      onClose();
      onDone();
      return;
    }
    setPw("");
    setProblem(problemOf(result, owner.name));
  };
  return (
    <SheetFrame visible={visible} onClose={onClose} keyboard>
      <View style={styles.pad}>
        <View style={styles.unlockHead}>
          <Avatar profile={owner} size={46} locked />
          <View style={styles.flex}>
            <Text numberOfLines={1} style={styles.unlockTitle}>
              {T("{name}'s password", { name: owner.name })}
            </Text>
            <Text numberOfLines={1} style={styles.rowSub}>
              {purpose}
            </Text>
          </View>
        </View>
        <Text style={styles.note}>{T("Only {name} changes their lists. With their password this phone may, until {name} takes that back.", { name: owner.name })}</Text>
        <PasswordInput
          theirs
          autoFocus
          value={password}
          onChange={(v) => {
            setPw(v);
            setProblem("");
          }}
          onSubmit={() => void go()}
          placeholder={T("{name}'s password", { name: owner.name })}
        />
        {!!problem && <Text style={styles.problem}>{problem}</Text>}
        <Pressable onPress={() => void go()} disabled={busy || !password} style={[styles.primary, (busy || !password) && styles.off]}>
          <Text style={styles.primaryText}>{T("Unlock")}</Text>
        </Pressable>
        <View style={styles.noteBox}>
          <Copy size={16} color={colors.dim} />
          <Text style={styles.noteBoxText}>{T("No password? Copy the playlist to yours and change it there; theirs stays as it is.")}</Text>
        </View>
      </View>
    </SheetFrame>
  );
}

/** Somebody's lists shut to this phone (their read lock): who it is, and their password to look (mockup A, phone 4). */
export function LockCard({ id, owner }: { id: string; owner: Pick<ProfileDoc, "name" | "color"> }) {
  const [password, setPw] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async (): Promise<void> => {
    if (!password || busy) return;
    setBusy(true);
    const result = await unlockProfile(id, password, phonePresence().name);
    setBusy(false);
    if (result.ok) return;
    setPw("");
    setProblem(problemOf(result, owner.name));
  };
  return (
    <View style={styles.lockWrap}>
      <View style={styles.lockCard}>
        <Avatar profile={owner} size={92} locked />
        <Text style={styles.lockTitle}>{T("{name} keeps their playlists and history to themselves", { name: owner.name })}</Text>
        <Text style={styles.lockText}>{T("With their password this phone may look at them and change them, until {name} takes that back.", { name: owner.name })}</Text>
        <View style={styles.stretch}>
          <PasswordInput
            theirs
            value={password}
            onChange={(v) => {
              setPw(v);
              setProblem("");
            }}
            onSubmit={() => void go()}
            placeholder={T("{name}'s password", { name: owner.name })}
          />
        </View>
        {!!problem && <Text style={styles.problem}>{problem}</Text>}
        <Pressable onPress={() => void go()} disabled={busy || !password} style={[styles.primary, styles.stretch, (busy || !password) && styles.off]}>
          <Text style={styles.primaryText}>{T("Open")}</Text>
        </Pressable>
      </View>
      <View style={styles.noteBox}>
        <Search size={16} color={colors.dim} />
        <Text style={styles.noteBoxText}>{T("Their songs you still find in search and play. Only their lists and what they played are theirs alone.")}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  stretch: { alignSelf: "stretch" },
  off: { opacity: 0.5 },
  pad: { paddingHorizontal: 20, paddingBottom: 12 },
  label: { color: colors.dim, fontSize: 11, fontWeight: "800", letterSpacing: 1.4, textTransform: "uppercase", marginTop: 22, marginBottom: 8 },
  group: { borderRadius: 14, backgroundColor: "rgba(255,255,255,0.05)", overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 11 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  rowTitle: { color: colors.ink, fontSize: 14.5, fontWeight: "700", lineHeight: 19 },
  rowSub: { color: colors.dim, fontSize: 12.5, lineHeight: 17, marginTop: 1 },
  iconBox: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  editor: { paddingHorizontal: 12, paddingBottom: 12, gap: 10 },
  editorNote: { color: colors.dim, fontSize: 12.5, lineHeight: 17 },
  editorButtons: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 2 },
  danger: { color: DANGER, fontSize: 13.5, fontWeight: "700" },
  save: { height: 38, paddingHorizontal: 18, borderRadius: 19, backgroundColor: "#ffffff", alignItems: "center", justifyContent: "center" },
  saveText: { color: "#000000", fontSize: 14, fontWeight: "800" },
  pill: { height: 30, paddingHorizontal: 12, borderRadius: 15, backgroundColor: colors.chip, justifyContent: "center" },
  pillText: { color: colors.ink, fontSize: 12.5, fontWeight: "800" },
  field: { flexDirection: "row", alignItems: "center", gap: 8, height: 48, borderRadius: 12, backgroundColor: "rgba(255,255,255,0.09)", paddingLeft: 14, paddingRight: 8 },
  fieldInput: { flex: 1, color: colors.ink, fontSize: 15.5, paddingVertical: 0 },
  eye: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
  problem: { color: DANGER, fontSize: 13, lineHeight: 18 },
  note: { color: colors.dim, fontSize: 13, lineHeight: 18, marginTop: 12, marginBottom: 12 },
  primary: { marginTop: 14, height: 48, borderRadius: 24, backgroundColor: "#ffffff", alignItems: "center", justifyContent: "center" },
  primaryText: { color: "#000000", fontSize: 15, fontWeight: "800" },
  unlockHead: { flexDirection: "row", alignItems: "center", gap: 14 },
  unlockTitle: { color: colors.ink, fontSize: 18, fontWeight: "900" },
  noteBox: { flexDirection: "row", alignItems: "flex-start", gap: 10, marginTop: 14, padding: 12, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(255,255,255,0.12)", backgroundColor: "rgba(255,255,255,0.04)" },
  noteBoxText: { flex: 1, color: colors.dim, fontSize: 12.5, lineHeight: 17 },
  lockWrap: { paddingHorizontal: 22, paddingTop: 26 },
  lockCard: { alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 26, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(255,255,255,0.12)", backgroundColor: "rgba(255,255,255,0.04)" },
  lockTitle: { color: colors.ink, fontSize: 22, fontWeight: "900", letterSpacing: -0.4, lineHeight: 27, textAlign: "center", marginTop: 6 },
  lockText: { color: colors.dim, fontSize: 13, lineHeight: 18, textAlign: "center", marginBottom: 4 },
});
