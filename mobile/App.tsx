import { StatusBar } from "expo-status-bar";
import { LinearGradient } from "expo-linear-gradient";
import { useRef } from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { PutOnAlbumSheet } from "./src/components/AlbumEditSheets";
import { AddToPlaylistSheet } from "./src/components/PlaylistSheets";
import { PopupHost } from "./src/components/PopupHost";
import { SongMenu } from "./src/components/SongMenu";
import { TileMenu } from "./src/components/TileMenu";
import { CoverKeeper } from "./src/components/ui";
import { AppNavigation } from "./src/navigation";
import { ConnectScreen } from "./src/screens/ConnectScreen";
import { SetupScreen } from "./src/screens/SetupScreen";
import { startApp } from "./src/start";
import { useLocalMusic } from "./src/stores/localMusic";
import { useSession } from "./src/stores/session";
import { useSettings } from "./src/stores/settings";
import { useStatusScrim } from "./src/stores/statusScrim";
import { colors } from "./src/theme";

startApp();

/** Keeps the clock and icons readable while a page scrolls under them; away while a screen with its own colour up there shows. */
function StatusScrim() {
  const insets = useSafeAreaInsets();
  const away = useStatusScrim((s) => s.away > 0);
  if (away) return null;
  return (
    <LinearGradient
      pointerEvents="none"
      colors={["rgba(0,0,0,0.72)", "rgba(0,0,0,0)"]}
      style={[styles.scrim, { height: insets.top + 14 }]}
    />
  );
}

export default function App() {
  const ready = useSession((s) => s.ready);
  // Who, not where: the address can move while the same person listens on.
  const signedIn = useSession((s) => s.session?.token ?? null);
  const localReady = useLocalMusic((s) => s.restored);
  const noServer = useLocalMusic((s) => s.withoutServer && !s.addingServer);
  // In the app with a server, or with just the music on this phone. A new login is somebody else's library.
  const inside = signedIn ?? (noServer ? "this phone" : null);
  const adding = useLocalMusic((s) => s.addingServer);
  const setupDone = useSettings((s) => s.setupDone);
  // Music from before these pages existed: nothing to set up. Checked once, at the start, so the pages don't vanish halfway through.
  const checked = useRef(false);
  if (ready && localReady && !checked.current) {
    checked.current = true;
    if (inside && !setupDone) useSettings.getState().change({ setupDone: true });
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <View style={styles.root}>
        {ready && localReady && (!inside && adding ? <ConnectScreen /> : inside && setupDone ? <AppNavigation /> : <SetupScreen />)}
        <AddToPlaylistSheet />
        <PutOnAlbumSheet />
        <SongMenu />
        <TileMenu />
        {!!inside && <CoverKeeper />}
        <StatusScrim />
        <PopupHost />
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.base },
  scrim: { position: "absolute", left: 0, right: 0, top: 0 },
});
