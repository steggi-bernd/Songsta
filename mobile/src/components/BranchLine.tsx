/**
 * The line over a branch's songs, in the queue and in the player's "Next up" card: the list they're from, how many
 * are to come, and taking the branch back. While the queue is shuffled it has a shuffle of its own (the user,
 * 2026-12-25): lit, the branch comes mixed; off, it plays in its list's own order, and what comes after it stays shuffled.
 */
import { ChevronDown, ChevronUp, Shuffle, Split, X } from "lucide-react-native";
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { T, type BranchRow } from "../shared";
import { usePlayer } from "../stores/player";
import { feel } from "../stores/settings";
import { colors } from "../theme";

export function BranchLine({ row, open, onFold, beforeChange, style }: { row: BranchRow; open?: boolean; onFold?: () => void; beforeChange?: () => void; style?: StyleProp<ViewStyle> }) {
  const shuffled = usePlayer((s) => s.shuffle);
  const folds = row.folds && !!onFold;
  return (
    <View style={[styles.line, style]}>
      <Pressable disabled={!folds} onPress={onFold} accessibilityLabel={folds ? `${row.branch}, ${open ? T("Show less") : T("Show all")}` : undefined} style={styles.name}>
        <Split size={14} color={colors.accent} strokeWidth={2.4} />
        <Text numberOfLines={1} style={styles.text}>
          {row.branch}
        </Text>
        <Text style={styles.count}>{row.count}</Text>
        {folds && (open ? <ChevronUp size={15} color={colors.dim} /> : <ChevronDown size={15} color={colors.dim} />)}
      </Pressable>
      {row.mixes && (shuffled || row.mixed) && (
        <Pressable
          onPress={() => {
            feel("press");
            beforeChange?.();
            usePlayer.getState().mixBranch(row.branch, !row.mixed);
          }}
          hitSlop={6}
          accessibilityRole="switch"
          accessibilityState={{ checked: row.mixed }}
          accessibilityLabel={T("Shuffle this branch")}
          style={styles.button}
        >
          <View style={[styles.mix, row.mixed && styles.mixed]}>
            <Shuffle size={15} color={row.mixed ? colors.accent : colors.dim} strokeWidth={2.4} />
          </View>
        </Pressable>
      )}
      <Pressable
        onPress={() => {
          feel("press");
          beforeChange?.();
          usePlayer.getState().cancelBranch(row.branch);
        }}
        hitSlop={6}
        accessibilityLabel={T("Undo branch")}
        style={styles.button}
      >
        <X size={17} color={colors.dim} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center" },
  name: { flex: 1, minWidth: 0, height: "100%", flexDirection: "row", alignItems: "center", gap: 7 },
  text: { flexShrink: 1, color: colors.ink, fontSize: 13, fontWeight: "600" },
  count: { color: colors.dim, fontSize: 12.5 },
  button: { width: 34, height: 38, alignItems: "center", justifyContent: "center" },
  mix: { width: 26, height: 26, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  mixed: { backgroundColor: "rgba(255,255,255,0.1)" },
});
