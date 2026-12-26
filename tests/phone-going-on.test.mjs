// The phone's side of going on by itself (mobile/src/stores/player.ts with src/lib/queueAhead.ts): once the
// queue's list is through, Autoplay's songs or the run's stand behind it, in the app and in the native player alike.
import assert from "node:assert/strict";
import { test, beforeEach } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const stores = fileURLToPath(new URL("../mobile/src/stores/", import.meta.url));
const stubs = {
  "stores/connection": `export const useConnection = { getState: () => ({ reach: globalThis.__reach ?? "online", metered: false, check: async () => "online" }), subscribe() {} };`,
  "stores/devices": `const known = { others: [] }; export const useDevices = { getState: () => known, setState(next) { Object.assign(known, next); } }; export const isAround = () => true;`,
  "stores/localMusic": `export const fileOfSong = () => null;`,
  "stores/downloads": `export const useDownloads = { getState: () => ({ kept: globalThis.__kept ?? {}, covers: {} }), subscribe() {} }; export const downloadsLine = () => "";`,
  "stores/heard": `export const heardCopy = () => null; export const heardMark = () => "m";`,
  "stores/library": `export const useLibrary = { getState: () => ({ muted: globalThis.__muted, tracks: globalThis.__library, byId: new Map(globalThis.__library.map((t) => [t.id, t])), loaded: true, data: { tracks: [], counts: globalThis.__counts }, notePlayed(t) { globalThis.__plays.push(t.id); } }), subscribe() {} };`,
  "stores/playlists": `export const findSong = (wire) => ({ thumb: "", ...wire });`,
  "stores/session": `export const useSession = { getState: () => ({ session: null }) }; export const here = (x) => x;`,
  "stores/settings": `const heard = []; export const useSettings = { getState: () => globalThis.__settings, subscribe(fn) { heard.push(fn); } }; globalThis.__set = (next) => { const prev = globalThis.__settings; globalThis.__settings = { ...prev, ...next }; heard.forEach((fn) => fn(globalThis.__settings, prev)); };`,
  "stores/popups": `export const toast = (text) => globalThis.__toasts.push(text);`,
  "stores/soundShare": `export const sharedSoundOf = (t) => ({ bpm: 90 + (t.title.length % 5) * 6, key: t.title.length % 12, minor: false, energy: 0.5 });`,
  "stores/replay": `export const useReplay = { getState: () => ({ record() {} }) }; export const flushReplay = () => undefined;`,
  homeLink: `export const songFromComputer = () => null; export const handOutToComputer = async () => undefined; export const toHandOut = () => false; export const handedOutAddress = () => undefined;`,
  storage: `export const readJson = async (name) => globalThis.__files[name] ?? null; export const writeJson = (name, value) => { globalThis.__files[name] = value === null ? null : JSON.parse(JSON.stringify(value)); }; export const removeJson = () => undefined;`,
  jellyfin: `export const streamUrl = () => "http://test/song";`,
  addresses: `export const withoutServer = (x) => x;`,
  quality: `export const withHeard = (wanted) => wanted; export const ORIGINAL = { kind: "original" }; export const chooseStream = () => ORIGINAL; export const levelGain = () => 0; export const sameChoice = () => true; export const stepDown = () => null;`,
};
/** The native player, as far as its list goes: what the app asks of it happens to it here. */
globalThis.__player = {
  items: [],
  index: 0,
  calls: [],
  setQueue(items, start) {
    this.items = items.map((i) => i.id);
    this.index = start;
  },
  replaceUpcoming(items) {
    this.items = [...this.items.slice(0, this.index + 1), ...items.map((i) => i.id)];
  },
  addItems(items) {
    this.items.push(...items.map((i) => i.id));
  },
  insertItems(at, items) {
    this.items.splice(at, 0, ...items.map((i) => i.id));
  },
  removeItem(at) {
    this.items.splice(at, 1);
    if (at < this.index) this.index -= 1;
  },
  removeFront(count) {
    this.items.splice(0, count);
    this.index -= count;
  },
  moveItem(from, to) {
    const on = this.index;
    const [moved] = this.items.splice(from, 1);
    this.items.splice(to, 0, moved);
    this.index = from === on ? to : from < on && to >= on ? on - 1 : from > on && to <= on ? on + 1 : on;
  },
  skipTo(at) {
    this.index = at;
  },
  next() {
    if (this.index < this.items.length - 1) this.index += 1;
  },
  getState: () => null,
};
const out = await build({
  stdin: { contents: `export { usePlayer, adoptPlayback, hearDevices, linkDevices, listName, playbackNote, runCommand, watchPlayer, setPlayHook } from "./player"; export { AHEAD, FEWEST_AHEAD } from "../../../src/lib/queueAhead";`, resolveDir: stores, loader: "ts" },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
  plugins: [
    {
      name: "stubs",
      setup(b) {
        b.onResolve({ filter: /^react-native$/ }, () => ({ path: "react-native", namespace: "stub" }));
        b.onResolve({ filter: /media3-player$/ }, () => ({ path: "media3", namespace: "stub" }));
        b.onLoad({ filter: /^react-native$/, namespace: "stub" }, () => ({ contents: `export const Platform = { constants: { Model: "Test" } };`, loader: "js" }));
        b.onLoad({ filter: /^media3$/, namespace: "stub" }, () => ({
          contents: `export default new Proxy({}, { get: (_, name) => name === "addListener" ? (event, fn) => { (globalThis.__listeners ??= {})[event] = fn; } : name === "getMediaVolume" ? async () => 50 :
            (...args) => { const p = globalThis.__player; p.calls.push([name, ...args]); return Promise.resolve(typeof p[name] === "function" ? p[name](...args) : undefined); } });`,
          loader: "js",
        }));
        for (const [name, contents] of Object.entries(stubs)) {
          b.onLoad({ filter: new RegExp(`[\\\\/]mobile[\\\\/]src[\\\\/]${name.replace("/", "[\\\\/]")}\\.ts$`) }, () => ({ contents, resolveDir: stores, loader: "ts" }));
        }
      },
    },
  ],
});
globalThis.__settings = { autoplay: true, dontRepeat: false, speed: 1, skipEndsRepeatOne: true, recordListening: true };
globalThis.__library = [];
globalThis.__files = {};
globalThis.__toasts = [];
globalThis.__plays = [];
globalThis.__counts = {};
globalThis.__muted = new Set();
const { usePlayer, adoptPlayback, hearDevices, linkDevices, listName, playbackNote, runCommand, watchPlayer, setPlayHook, AHEAD, FEWEST_AHEAD } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
watchPlayer();

const t = (id, artist = `Artist ${id}`) => ({ id, title: id.toUpperCase(), artist, album: `Album ${id}`, duration: 100, thumb: "" });
const songs = (...names) => names.map((n) => t(n));
const ALBUM = songs("a", "b", "c");
const native = globalThis.__player;
const player = () => usePlayer.getState();
const ids = () => player().queue.map((x) => x.id);
const now = () => player().queue[player().index]?.id;
const coming = () => ids().slice(player().index + 1);

/** The native player's word about where it stands. */
function says(more = {}) {
  globalThis.__listeners.onState({ index: native.index, count: native.items.length, isPlaying: true, playWhenReady: true, isBuffering: false, isEnded: false, positionMs: 0, durationMs: 100000, repeat: player().repeat, audio: "", ...more });
}
/** The song ends and the next one begins. */
function playsOn() {
  native.index += 1;
  says();
}
/** The app and the native player hold the same songs, and the same one is on. */
function alike(why) {
  assert.deepEqual(native.items, ids(), why);
  assert.equal(native.index, player().index, why);
}

let sent;
beforeEach(() => {
  sent = [];
  setPlayHook(null);
  linkDevices({
    self: "phone",
    send: async (id, command) => (sent.push(command), true),
    sendList: async (id, tracks, context, command) => (sent.push({ ...command, tracks }), true),
    handOver: async () => true,
    look: () => undefined,
    presence: () => undefined,
  });
  hearDevices([]);
  globalThis.__library = [...ALBUM, ...Array.from({ length: 60 }, (_, i) => t(`s${i}`, `Artist ${i % 20}`))];
  globalThis.__muted = new Set();
  globalThis.__counts = {};
  globalThis.__reach = "online";
  globalThis.__settings = { autoplay: true, dontRepeat: false, speed: 1, skipEndsRepeatOne: true, recordListening: true };
  player().stop();
  usePlayer.setState({ isPlaying: false, playWhenReady: false, shuffle: false, repeat: "off" });
  globalThis.__files = {};
  globalThis.__toasts = [];
  globalThis.__plays = [];
  native.calls.length = 0;
});

test("an album's last song: songs stand behind it, here and in the native player, and what's asked for goes before them", () => {
  player().playTracks(ALBUM, 0, "Album");
  says();
  assert.deepEqual(coming(), ["b", "c"], "while the album goes on, it's the album");
  playsOn();
  playsOn();
  assert.equal(now(), "c");
  assert.equal(coming().length, AHEAD);
  alike("drawn");
  const drawn = coming();
  assert.equal(player().addToQueue(songs("x")), 1);
  assert.equal(player().addToQueue(songs("y", "z")), 3);
  assert.deepEqual(coming(), ["x", "y", "z", ...drawn]);
  alike("asked for");
  playsOn();
  assert.equal(now(), "x");
});

test("it goes on and on behind them, none twice while there are others, and the next one can be asked for there too", () => {
  player().playTracks(ALBUM, 2, "Album");
  says();
  for (let i = 0; i < 30; i++) {
    playsOn();
    assert.ok(coming().length > FEWEST_AHEAD && coming().length <= AHEAD, `${coming().length} ahead`);
    alike(`after ${i}`);
  }
  assert.equal(new Set(ids()).size, ids().length);
  const before = coming();
  player().addToQueue(songs("x"));
  assert.deepEqual(coming(), ["x", ...before]);
  alike("asked for in between");
});

test("a whole album or playlist from its menu goes before them too, without what's muted or out of reach", () => {
  player().playTracks(ALBUM, 2, "Album");
  says();
  const drawn = coming();
  globalThis.__muted = new Set(["y"]);
  player().addAllToQueue(songs("x", "y", "z"), "Other");
  assert.deepEqual(coming(), ["x", "z", ...drawn]);
  assert.deepEqual(globalThis.__toasts, ["Added “Other” to the queue"]);
  alike("an album asked for");
  player().addAllToQueue(songs("y"), "Muted");
  globalThis.__muted = new Set();
  globalThis.__reach = "offline";
  player().addAllToQueue(songs("y"), "Away");
  player().addAllToQueue([], "Empty");
  assert.deepEqual(coming(), ["x", "z", ...drawn]);
  assert.deepEqual(globalThis.__toasts.slice(1), ["Everything here is muted", "Your server is out of reach, and this isn't downloaded"]);
});

test("skipped faster than the songs load, on the lock screen or on headphones: there are always songs ahead", () => {
  player().shuffleEverything();
  for (let i = 0; i < 40; i++) {
    native.next();
    says({ isPlaying: false, isBuffering: true });
    assert.ok(coming().length > FEWEST_AHEAD, `${coming().length} ahead after ${i + 1}`);
    alike(`skip ${i + 1}`);
  }
  player().playTracks(ALBUM, 1, "Album");
  native.next();
  says({ isPlaying: false, isBuffering: true });
  assert.equal(now(), "c");
  assert.equal(coming().length, AHEAD, "behind an album's last song too");
  // Paused on it, nothing is put behind.
  player().playTracks(ALBUM, 2, "Album");
  says({ isPlaying: false, playWhenReady: false, isBuffering: true });
  assert.deepEqual(coming(), []);
});

test("several quick presses before the app hears of the first don't come to the queue's end", () => {
  player().shuffleEverything();
  says();
  for (let i = 0; i < 40; i++) {
    for (let press = 0; press < 5; press++) {
      const at = native.index;
      native.next();
      assert.equal(native.index, at + 1, `press ${press + 1} of round ${i + 1} went nowhere`);
    }
    says({ isPlaying: false, isBuffering: true });
    alike(`round ${i + 1}`);
  }
});

test("nothing is added while paused, with Autoplay off or with the list on repeat; turned off, what came by itself goes", () => {
  player().playTracks(ALBUM, 2, "Album");
  says({ isPlaying: false, playWhenReady: false });
  assert.deepEqual(coming(), []);
  globalThis.__set({ autoplay: false });
  says();
  assert.deepEqual(coming(), []);
  globalThis.__set({ autoplay: true });
  says();
  assert.equal(coming().length, AHEAD);
  player().addToQueue(songs("x"));
  globalThis.__set({ autoplay: false });
  assert.deepEqual(ids(), ["a", "b", "c", "x"]);
  alike("off");
  globalThis.__set({ autoplay: true });
  playsOn();
  assert.equal(coming().length, AHEAD);
  player().cycleRepeat();
  assert.equal(player().repeat, "all");
  assert.deepEqual(ids(), ["a", "b", "c", "x"]);
  alike("on repeat");
});

test("only what plays and isn't muted comes by itself; away from the server, what's on the phone", () => {
  globalThis.__library = [...ALBUM, ...songs("here", "other", "muted")];
  globalThis.__muted = new Set(["muted"]);
  globalThis.__kept = { c: {}, here: {} };
  globalThis.__reach = "offline";
  player().playTracks(ALBUM, 2, "Album");
  says();
  assert.deepEqual(coming(), ["here"]);
  globalThis.__kept = {};
});

test("shuffle and flowing leave what comes by itself behind the list; Clear leaves it too", () => {
  const list = songs("a", "bb", "ccc", "dddd", "eeeee", "ffffff");
  player().playTracks(list, 5, "List");
  says();
  const drawn = coming();
  player().skipTo(0);
  says();
  player().toggleShuffle();
  assert.deepEqual(coming().slice(5), drawn);
  assert.deepEqual([...coming().slice(0, 5)].sort(), ["bb", "ccc", "dddd", "eeeee", "ffffff"]);
  alike("shuffled");
  player().toggleShuffle();
  assert.deepEqual(coming(), ["bb", "ccc", "dddd", "eeeee", "ffffff", ...drawn]);
  assert.equal(player().flowUpcoming(), true);
  assert.deepEqual(coming().slice(5), drawn);
  alike("flowing");
  player().clearUpcoming();
  assert.deepEqual(coming(), drawn);
  alike("cleared");
});

test("the whole library, shuffled: every song once before any comes again, and the queue doesn't grow for ever", () => {
  globalThis.__settings = { ...globalThis.__settings, autoplay: false };
  usePlayer.setState({ repeat: "one" });
  player().shuffleEverything();
  assert.equal(player().repeat, "off");
  assert.equal(player().context, "Your whole library");
  assert.equal(coming().length, AHEAD);
  says();
  const heard = [now()];
  for (let i = 0; i < 62; i++) {
    playsOn();
    heard.push(now());
  }
  assert.equal(new Set(heard).size, 63);
  for (let i = 0; i < 900; i++) {
    playsOn();
    alike(`song ${i}`);
    assert.ok(ids().length < 420, `${ids().length}`);
  }
  assert.ok(player().run);
});

test("songs heard long ago leave the front without the one playing counting twice, and late news of the old place don't move it", () => {
  player().shuffleEverything();
  says();
  // Up to the song with which the front goes.
  let before = 0;
  let items = [];
  for (let i = 0; i < 500 && player().index >= before; i++) {
    before = native.index + 1;
    items = [...native.items];
    globalThis.__plays.length = 0;
    playsOn();
  }
  assert.ok(player().index < before, "the front went");
  const on = now();
  assert.equal(on, items[before]);
  // Said before the player heard of it: its old place.
  globalThis.__listeners.onState({ index: before, count: items.length, isPlaying: true, playWhenReady: true, isBuffering: false, isEnded: false, positionMs: 500, durationMs: 100000, repeat: "off", audio: "" });
  assert.equal(now(), on);
  // And on to the next right away, by hand.
  native.index += 1;
  says();
  assert.equal(now(), items[before + 1]);
  native.index -= 1;
  says();
  globalThis.__plays.length = 0;
  for (let ms = 1000; ms <= 99_000; ms += 1000) says({ positionMs: ms });
  assert.deepEqual(globalThis.__plays, [on]);
  alike("after");
});

test("the queue ended before anything was put behind it: it draws then, and goes on once", () => {
  globalThis.__library = [];
  player().playTracks(ALBUM, 2, "Album");
  says();
  assert.deepEqual(coming(), []);
  globalThis.__library = songs("a", "b", "c", "d", "e");
  says({ isPlaying: false, isEnded: true, positionMs: 100000 });
  says({ isPlaying: false, isEnded: true, positionMs: 100000 });
  assert.equal(native.calls.filter((c) => c[0] === "skipTo").length, 1);
  says();
  assert.ok(["d", "e"].includes(now()), now());
  alike("went on");
});

test("Next on the last song with nothing behind it: on in the library, or round with Repeat", () => {
  globalThis.__library = [];
  player().playTracks(ALBUM, 2, "Album");
  says();
  globalThis.__library = songs("a", "b", "c", "d", "e");
  player().next();
  says();
  assert.ok(["d", "e"].includes(now()), now());
  globalThis.__settings = { ...globalThis.__settings, autoplay: false };
  player().playTracks(ALBUM, 2, "Album");
  says();
  player().next();
  says();
  assert.equal(now(), "a", "Autoplay off: round to the start, as before");
});

test("another device hears where the songs came by themselves, and about the run; the music coming here goes on with both", () => {
  player().shuffleEverything();
  says();
  playsOn();
  const { note, queue } = playbackNote({ id: "phone", name: "Phone" });
  const doc = JSON.parse(JSON.stringify(queue()));
  assert.equal(doc.drawnFrom, 0);
  assert.deepEqual(doc.run, player().run);
  const run = player().run;
  player().playTracks(ALBUM, 0, "Album");
  assert.equal(player().run, null);
  assert.deepEqual(player().drawn, []);
  const album = playbackNote({ id: "phone", name: "Phone" }).queue();
  assert.equal(album.run, undefined);
  assert.equal(album.drawnFrom, undefined);
  usePlayer.setState({ isPlaying: false, playWhenReady: false });
  adoptPlayback({ ...JSON.parse(JSON.stringify(note)), device: { id: "pc", name: "PC" }, at: Date.now() + 1000 }, doc);
  assert.deepEqual(player().run, run);
  assert.equal(player().drawn.length, doc.tracks.length);
  says();
  for (let i = 0; i < 20; i++) playsOn();
  assert.equal(new Set(ids()).size, ids().length, "on in the same run");
  alike("taken over");
});

test("asked from another device, the run starts here; asked here while following, it starts there, with songs for an app that knows no runs", () => {
  const list = songs("s1", "s2", "s3", "s4");
  runCommand({ action: "playList", start: 0, keepOrder: true, run: { seed: "abc", after: 0.2 }, tracks: list, context: "Your whole library" });
  says();
  assert.ok(player().run);
  assert.equal(now(), "s1");
  assert.ok(coming().length >= 4);
  alike("started from elsewhere");
  runCommand({ action: "playList", start: 0, keepOrder: true, run: { seed: 7 }, tracks: list });
  assert.equal(player().run, null, "nonsense is a list of its own");

  runCommand({ action: "yield", to: "pc" });
  usePlayer.setState({ isPlaying: false, playWhenReady: false });
  hearDevices([{ id: "pc", ageMs: 0, lastSeen: Date.now(), presence: { name: "PC", kind: "computer", playing: true, positionMs: 40000, durationMs: 100000, track: t("a"), queueId: "q1" } }]);
  assert.equal(player().remote?.id, "pc");
  sent.length = 0;
  player().shuffleEverything();
  const asked = sent.find((c) => c.action === "playList");
  assert.equal(asked.tracks.length, 63, "this small library as a whole, up to 200 songs");
  assert.equal(asked.keepOrder, true);
  assert.equal(typeof asked.run.seed, "string");
  assert.equal(native.items.length, 0, "nothing plays here");
});

test("the run says what it plays from in this app's own words, whoever started it; a branch in it by its own name", () => {
  // The computer sends no name along.
  runCommand({ action: "playList", start: 0, keepOrder: true, run: { seed: "abc", after: 0.2 }, tracks: songs("s1", "s2", "s3", "s4"), context: "" });
  says();
  assert.equal(player().context, "");
  assert.equal(listName(player()), "Your whole library");
  player().branchOff(songs("x", "y"), 0, "Other");
  playsOn();
  assert.equal(now(), "x");
  assert.equal(listName(player()), "Other");
  playsOn();
  playsOn();
  assert.equal(listName(player()), "Your whole library");
  player().playTracks(ALBUM, 0, "Album");
  assert.equal(listName(player()), "Album");
});

test("music being chosen for another device goes there", () => {
  let chosen = null;
  setPlayHook((tracks, start) => {
    chosen = { tracks, start };
    return true;
  });
  player().shuffleEverything();
  assert.equal(chosen.tracks.length, 63);
  assert.deepEqual(ids(), []);
});

test("kept for the next start: the run, and which songs came by themselves", async () => {
  player().shuffleEverything();
  says();
  playsOn();
  const { run, drawn } = player();
  const kept = globalThis.__files["player-queue.json"];
  assert.deepEqual(kept.run, run);
  assert.deepEqual(kept.drawn, drawn);
  usePlayer.setState({ queue: [], index: 0, run: null, drawn: [] });
  await player().restore();
  assert.deepEqual(player().run, run);
  assert.deepEqual(player().drawn, drawn);
  kept.run = { seed: 1 };
  kept.drawn = "x";
  await player().restore();
  assert.equal(player().run, null);
  assert.deepEqual(player().drawn, []);
});

test("nothing to play: it says why and starts nothing", () => {
  globalThis.__library = songs("muted");
  globalThis.__muted = new Set(["muted"]);
  player().shuffleEverything();
  assert.equal(globalThis.__toasts.length, 1);
  assert.deepEqual(ids(), []);
});
