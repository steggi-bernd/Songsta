/**
 * What's asked of the app from outside its screens: by a car's lists (Android Auto), by the widget, by the
 * buttons beside play in the notification. Android passes it on (AppAsks.kt), starts the app without its screens
 * for it when need be, and gets an answer; the song on now and the widget's tiles go the other way. The app does
 * it all itself, so a song from the car counts, goes on and shows on the other devices like any other.
 */
import Player, { type OutsideAsk } from "../modules/media3-player";
import { carFinds, carMeans, carRow, carRows, foundInCar, partsOf, pictureNow } from "./carList";
import { blurhashColor } from "./color";
import { T, type Track } from "./shared";
import { useAlbumEdits } from "./stores/albumEdits";
import { useDownloads } from "./stores/downloads";
import { useLibrary } from "./stores/library";
import { usePlayed } from "./stores/played";
import { switchOutput, usePlayer } from "./stores/player";
import { usePlaylists } from "./stores/playlists";
import { leaveAllRooms } from "./stores/rooms";
import { leaveSpeakers } from "./stores/zones";
import { factsOf, keyOfSubject, picturesOf, quickSubjects, subjectOfKey, type Subject } from "./subjects";
import { colors } from "./theme";

/** The widget's row of what was played last. */
const TILES = 4;
/** Its cover, which may fill it. */
const COVER_WIDTH = 480;

const songOn = (): Track | undefined => {
  const { queue, index } = usePlayer.getState();
  return queue[index];
};

/* ----------------------------------------------------------------- what's asked */

/** Asked for in the car, it plays on this phone, wherever the music was: at home it stops, and no speaker plays along from afar. */
function comeAlong(): void {
  const { remote, device } = usePlayer.getState();
  leaveAllRooms();
  if (device) leaveSpeakers();
  else if (remote) switchOutput(null, false);
}

function playList(subject: Subject, shuffle?: boolean): boolean {
  const facts = factsOf(subject);
  if (!facts?.tracks.length) return false;
  usePlayer.getState().playAll(facts.tracks, facts.title, shuffle, facts.source);
  return true;
}

/** A tap on a row (carList.ts says what its id means). */
function playRow(id: string): boolean {
  const [what, key, songId] = partsOf(id);
  const subject = key ? subjectOfKey(key) : null;
  switch (what) {
    case "everything":
      usePlayer.getState().shuffleEverything();
      return true;
    case "play":
      return !!subject && playList(subject);
    case "shuffle":
      return !!subject && playList(subject, true);
    case "song": {
      const song = useLibrary.getState().byId.get(songId);
      if (!song) return false;
      const facts = subject && factsOf(subject);
      const list = facts?.tracks ?? foundInCar();
      const at = list.findIndex((t) => t.id === songId);
      if (at < 0) usePlayer.getState().playTracks([song], 0, song.title, false);
      else usePlayer.getState().playTracks(list, at, facts?.title ?? T("Search"), false, facts?.source ?? null);
      return true;
    }
    default:
      return false;
  }
}

/** Play, with nothing said about what: the music goes on here, or with none, the library starts. */
function goOn(): void {
  const { remote, queue, playWhenReady, toggle, takeHere, shuffleEverything } = usePlayer.getState();
  if (remote) takeHere();
  else if (!queue.length) shuffleEverything();
  else if (!playWhenReady) toggle();
}

/** Something said to the car: a name, or just "play music". Answers with what's shown when there's no such thing. */
function playSaid(words: string): { problem: string } | null {
  if (!words.trim()) {
    comeAlong();
    goOn();
    return null;
  }
  const meant = carMeans(words);
  if (!meant) return { problem: T("Nothing in your library is called “{name}”", { name: words.trim() }) };
  comeAlong();
  if ("list" in meant) playList(meant.list);
  else usePlayer.getState().playTracks([meant.song], 0, meant.song.title, false);
  return null;
}

/** The buttons beside play in the notification, on the lock screen and in the car, and the widget's own. */
function press(button: string): void {
  const player = usePlayer.getState();
  switch (button) {
    case "like": {
      const song = songOn();
      if (song) useLibrary.getState().toggleFavorite(song);
      return;
    }
    case "shuffle":
      return player.toggleShuffle();
    case "repeat":
      return player.cycleRepeat();
    case "next":
      return player.next();
    case "previous":
      return player.previous();
    case "toggle":
      // On a speaker in the network it's steered; another device's music comes here.
      if (player.playWhenReady && !player.remote) player.toggle();
      else goOn();
  }
}

function answerTo({ kind, value }: OutsideAsk): unknown {
  switch (kind) {
    case "list":
      return carRows(value);
    case "row":
      return [carRow(value)].filter(Boolean);
    case "find":
      return carFinds(value);
    case "say":
      return playSaid(value);
    case "play":
      comeAlong();
      return playRow(value);
    case "resume":
      if (usePlayer.getState().device) comeAlong();
      return goOn();
    case "tile": {
      const subject = subjectOfKey(value);
      // Another device's music makes way; on a speaker in the network it stays there.
      if (usePlayer.getState().remote) switchOutput(null, false);
      return !!subject && playList(subject);
    }
    case "button":
      return press(value);
    default:
      return null;
  }
}

/** When something was last asked: the app stays awake for a while after (index.ts). */
let askedAt = 0;
export const lastAsked = (): number => askedAt;

function hear(ask: OutsideAsk): void {
  askedAt = Date.now();
  let answer: unknown = null;
  try {
    answer = answerTo(ask);
  } catch (err) {
    console.warn("Asked from outside:", ask.kind, err);
  }
  void Player.askAnswer(ask.id, JSON.stringify(answer ?? null));
}

/* ----------------------------------------------------------------- what shows there */

let told = "";
/** The song on now for the widget, and how the buttons stand; said when it changed. */
function tellNow(): void {
  const { playWhenReady, remote, device, shuffle, repeat } = usePlayer.getState();
  const { favorites, data, tracks } = useLibrary.getState();
  const song = songOn();
  const liked = !!song && favorites.has(song.id);
  const now = {
    song: song ? { title: song.title, artist: song.artist, pictures: song.thumb ? [pictureNow(song.thumb, COVER_WIDTH)] : [], color: blurhashColor(data.hashes[song.thumb]) } : null,
    // Another device's music stands still here: play brings it over.
    playing: playWhenReady && !remote,
    // This phone's own player knows by itself when it pauses.
    own: !remote && !device,
    onSpeaker: !!device,
    empty: !tracks.length,
    liked,
    shuffle,
    repeat,
    accent: colors.accent,
    words: { like: T("Add to Liked Songs"), unlike: T("Remove from Liked Songs"), shuffle: T("Shuffle"), repeat: T("Repeat") },
  };
  const text = JSON.stringify(now);
  if (text === told) return;
  told = text;
  void Player.outsideNow(text).catch(() => undefined);
}

let tilesTold = "";
function tellTiles(): void {
  const tiles = quickSubjects(TILES).flatMap((subject) => {
    const facts = factsOf(subject);
    if (!facts) return [];
    const pictures = picturesOf(subject, facts.tracks).map((p) => pictureNow(p));
    return [{ key: keyOfSubject(subject), title: facts.title, pictures: pictures.length || subject.kind !== "liked" ? pictures : ["heart"] }];
  });
  const text = JSON.stringify(tiles);
  if (text === tilesTold) return;
  tilesTold = text;
  void Player.outsideTiles(text).catch(() => undefined);
}

/** Several stores change in one go: looked at once they all have. No timer: those stand still in the background. */
function soon(task: () => void): () => void {
  let due = false;
  return () => {
    if (due) return;
    due = true;
    queueMicrotask(() => {
      due = false;
      task();
    });
  };
}

let listening = false;
/** From when the app knows its library: before that a car would hear of an empty one. */
export function listenForAsks(): void {
  if (listening) return;
  listening = true;
  const nowSoon = soon(tellNow);
  const tilesSoon = soon(tellTiles);
  usePlayer.subscribe((s, prev) => {
    if (s.queue !== prev.queue || s.index !== prev.index || s.playWhenReady !== prev.playWhenReady || s.remote !== prev.remote || s.device !== prev.device || s.shuffle !== prev.shuffle || s.repeat !== prev.repeat) nowSoon();
  });
  useLibrary.subscribe((s, prev) => {
    if (s.favorites !== prev.favorites || s.tracks !== prev.tracks) nowSoon();
    if (s.albums !== prev.albums || s.mixes !== prev.mixes) tilesSoon();
  });
  usePlayed.subscribe(tilesSoon);
  usePlaylists.subscribe((s, prev) => {
    if (s.playlists !== prev.playlists) tilesSoon();
  });
  useAlbumEdits.subscribe((s, prev) => {
    if (s.covers !== prev.covers) tilesSoon();
  });
  useDownloads.subscribe((s, prev) => {
    if (s.covers !== prev.covers) tilesSoon();
  });
  tellNow();
  tellTiles();
  Player.addListener("onAsk", hear);
  void Player.asksHeard();
}
