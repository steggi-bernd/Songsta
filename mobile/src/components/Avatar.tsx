/** A person's round picture: their initial on their colour (mockup D). `locked`: a small lock at its corner (profile protection). */
import { Lock } from "lucide-react-native";
import { StyleSheet, Text, View } from "react-native";
import { initialOf, type ProfileDoc } from "../../../src/lib/profiles";
import { colors } from "../theme";

export function Avatar({ profile, size, ring, locked }: { profile: Pick<ProfileDoc, "name" | "color">; size: number; ring?: string; locked?: boolean }) {
  const badge = Math.max(18, Math.round(size * 0.38));
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: profile.color }, ring ? { borderWidth: 2, borderColor: ring } : null]}>
      <Text style={[styles.avatarText, { fontSize: Math.round(size * 0.44) }]}>{initialOf(profile.name)}</Text>
      {locked ? (
        <View style={[styles.lock, { width: badge, height: badge, borderRadius: badge / 2, right: -badge * 0.18, bottom: -badge * 0.18 }]}>
          <Lock size={Math.round(badge * 0.5)} color="#fcd34d" strokeWidth={2.4} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: { alignItems: "center", justifyContent: "center" },
  avatarText: { color: "#0b0b0d", fontWeight: "900" },
  lock: { position: "absolute", alignItems: "center", justifyContent: "center", backgroundColor: colors.sheet, borderWidth: 2, borderColor: colors.base },
});
