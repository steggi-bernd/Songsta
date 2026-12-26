/** The sleep timer's sheet, from the queue's Timer button: the usual times at a press, or any other. */
import { Minus, Plus, TimerOff } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { T, textLocale } from "../shared";
import { minutesLeft, SLEEP_CHOICES, SLEEP_LEAST, SLEEP_MOST, sleepStep, typedMinutes } from "../sleepTimer";
import { usePlayer } from "../stores/player";
import { toast } from "../stores/popups";
import { feel, useSettings } from "../stores/settings";
import { colors } from "../theme";
import { NameDialog } from "./PlaylistSheets";
import { SheetFrame, SheetHead, SheetRows } from "./Sheet";

const LOOK_AGAIN_MS = 5000;

const clock = (at: number): string => new Date(at).toLocaleTimeString(textLocale(), { hour: "2-digit", minute: "2-digit" });

/** Minutes left on the sleep timer, kept up to date; 0 while it's off. */
export function useSleepLeft(): number {
  const sleepAt = usePlayer((s) => s.sleepAt);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    if (!sleepAt) return;
    const timer = setInterval(() => setNow(Date.now()), LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [sleepAt]);
  return minutesLeft(sleepAt, now);
}

export function SleepSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const left = useSleepLeft();
  const sleepAt = usePlayer((s) => s.sleepAt);
  const elsewhere = usePlayer((s) => s.remote?.name ?? null);
  const own = useSettings((s) => s.sleepMinutes);
  const [minutes, setMinutes] = useState(own);
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (visible) setMinutes(own);
  }, [visible, own]);

  const start = (value: number): void => {
    const at = usePlayer.getState().setSleep(value);
    onClose();
    if (at) toast(T("The music stops at {time}", { time: clock(at) }));
  };
  /** Any other time: remembered for the next evening. */
  const startOwn = (value: number): void => {
    feel("press");
    useSettings.getState().change({ sleepMinutes: value });
    start(value);
  };
  const step = (up: boolean): void => {
    feel("tick");
    setMinutes((m) => sleepStep(m, up));
  };

  return (
    <>
      <SheetFrame visible={visible && !typing} onClose={onClose}>
        <SheetHead title={T("Sleep timer")} subtitle={left && sleepAt ? T("Stops at {time}, {left} left", { time: clock(sleepAt), left: T("{minutes} min", { minutes: left }) }) : T("The music fades out at the end, then it pauses.")} />
        <View style={styles.choices}>
          {SLEEP_CHOICES.map((m) => (
            <Pressable
              key={m}
              accessibilityRole="button"
              onPress={() => {
                feel("press");
                start(m);
              }}
              style={styles.choice}
            >
              <Text numberOfLines={1} style={styles.choiceText}>
                {T("{minutes} min", { minutes: m })}
              </Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.own}>
          <Pressable accessibilityRole="button" accessibilityLabel={T("Shorter")} disabled={minutes <= SLEEP_LEAST} onPress={() => step(false)} style={styles.step}>
            <Minus size={24} color={colors.ink} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={T("Type the minutes")} onPress={() => setTyping(true)} style={styles.value}>
            <Text style={styles.number} accessibilityLiveRegion="polite">
              {T("{minutes} min", { minutes })}
            </Text>
            <Text style={styles.until}>{T("until {time}", { time: clock(Date.now() + minutes * 60_000) })}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={T("Longer")} disabled={minutes >= SLEEP_MOST} onPress={() => step(true)} style={styles.step}>
            <Plus size={24} color={colors.ink} />
          </Pressable>
        </View>
        <Pressable accessibilityRole="button" onPress={() => startOwn(minutes)} style={styles.start}>
          <Text style={styles.startText}>{T("Start the timer")}</Text>
        </Pressable>
        {!!elsewhere && <Text style={styles.note}>{T("The music plays on {name}. It's paused from here, so keep Songsta open until then.", { name: elsewhere })}</Text>}
        {!!left && <SheetRows rows={[{ label: T("Turn the timer off"), Icon: TimerOff, run: () => usePlayer.getState().setSleep(null) }]} onClose={onClose} />}
      </SheetFrame>
      <NameDialog
        visible={visible && typing}
        title={T("Sleep timer")}
        message={T("In how many minutes?")}
        placeholder={T("Minutes")}
        initial={String(minutes)}
        digits
        action={T("Start the timer")}
        onCancel={() => setTyping(false)}
        onDone={(text) => {
          const typed = typedMinutes(text);
          setTyping(false);
          if (typed) startOwn(typed);
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  choices: { flexDirection: "row", gap: 7, paddingHorizontal: 18, paddingTop: 6 },
  choice: { flex: 1, height: 40, borderRadius: 20, backgroundColor: colors.button, alignItems: "center", justifyContent: "center" },
  choiceText: { color: colors.ink, fontSize: 13, fontWeight: "600" },
  own: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 18, paddingTop: 18, paddingBottom: 14 },
  step: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.button, alignItems: "center", justifyContent: "center" },
  value: { flex: 1, minHeight: 64, alignItems: "center", justifyContent: "center" },
  number: { color: colors.ink, fontSize: 34, fontWeight: "700", letterSpacing: -0.8, fontVariant: ["tabular-nums"] },
  until: { color: colors.dim, fontSize: 13, marginTop: 2 },
  start: { height: 48, marginHorizontal: 18, marginBottom: 8, borderRadius: 24, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  startText: { color: colors.base, fontSize: 15, fontWeight: "700" },
  note: { color: colors.dim, fontSize: 13, lineHeight: 18, marginHorizontal: 18, marginTop: 4, marginBottom: 6 },
});
