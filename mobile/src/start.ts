/**
 * What the app does whether or not its screens are there: it remembers, watches and syncs. It runs once a
 * process, for whoever comes first: the screens (App.tsx), or a car or a widget asking while they're closed
 * (asks.ts). Everything the phone remembers comes first; the server tells what's new when it can.
 */
import { Platform } from "react-native";
import { listenForAsks } from "./asks";
import { homeLink } from "./homeLink";
import { insideNow } from "./inside";
import { watchNewVersion } from "./newVersion";
import { watchConnection } from "./stores/connection";
import { useDownloads } from "./stores/downloads";
import { watchHeard } from "./stores/heard";
import { watchKeptLists } from "./stores/keptLists";
import { useLibrary } from "./stores/library";
import { useLocalMusic } from "./stores/localMusic";
import { watchPlayed } from "./stores/played";
import { usePlayer, watchPlayer } from "./stores/player";
import { usePlaylists } from "./stores/playlists";
import { watchProfiles } from "./stores/profiles";
import { useSession } from "./stores/session";
import { watchZones } from "./stores/zones";
import { startSync, stopSync } from "./sync";

let inside: string | null = null;
let signedIn: string | null = null;
let queueRestored = false;
let started = false;

function settle(): void {
  const nowIn = insideNow();
  const nowSigned = useSession.getState().session?.token ?? null;
  if (nowIn !== inside || nowSigned !== signedIn) {
    // Signed out: the sync with that server ends; one with a computer at home goes on.
    if (signedIn && !nowSigned && !homeLink()) stopSync();
    inside = nowIn;
    signedIn = nowSigned;
    queueRestored = false;
    if (inside) {
      void useLibrary.getState().restore();
      void usePlaylists.getState().restore();
      void useDownloads.getState().restore();
    }
    if (signedIn) useLocalMusic.getState().setAddingServer(false);
  }
  if (!inside) {
    // Nobody set it up yet: that's what a car hears then.
    if (useSession.getState().ready && useLocalMusic.getState().restored) listenForAsks();
    return;
  }
  // Where playback stopped comes back once the library can say what the songs are.
  if (!useLibrary.getState().loaded || queueRestored) return;
  queueRestored = true;
  // The sync comes after: it decides from what the phone remembers whether another device is newer.
  void usePlayer
    .getState()
    .restore()
    .finally(listenForAsks)
    .then(startSync);
}

/** Several stores change in one go when somebody signs in or out: looked at once they all have. */
let due = false;
function settleSoon(): void {
  if (due) return;
  due = true;
  queueMicrotask(() => {
    due = false;
    settle();
  });
}

export function startApp(): void {
  if (started) return;
  started = true;
  watchPlayer();
  watchZones();
  watchConnection();
  watchHeard();
  watchNewVersion();
  watchKeptLists();
  watchPlayed();
  // This phone's person, and the others at home once the sync service keeps profiles (stores/profiles.ts).
  watchProfiles(String((Platform.constants as { Model?: string }).Model ?? ""));
  useSession.subscribe(settleSoon);
  useLocalMusic.subscribe(settleSoon);
  useLibrary.subscribe((s, prev) => {
    if (s.loaded !== prev.loaded) settleSoon();
  });
  void useSession.getState().restore();
  void useLocalMusic.getState().restore();
}
