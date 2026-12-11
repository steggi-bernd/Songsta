// The computer's side of going on by itself (src/lib/goingOn.ts with src/stores/player.ts): once the queue's list
// is through, Autoplay's songs or the run's stand behind it, so something can always be put next.
import assert from "node:assert/strict";
import { test, beforeEach } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const stores = fileURLToPath(new URL("../src/stores/", import.meta.url));
const stub = (contents) => ({ contents, resolveDir: stores, loader: "ts" });
const out = await build({
  stdin: {
    contents: `export { usePlayer, setSteering, setPlayHook, setQueueRanOut } from "./player"; export { useSettings } from "./settings";
      export { tendAhead, shuffleEverything, watchAhead, goesOnNow } from "../lib/goingOn"; export { AHEAD, FEWEST_AHEAD } from "../lib/queueAhead";`,
    resolveDir: stores,
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
  plugins: [
    {
      name: "stubs",
      setup(b) {
        b.onLoad({ filter: /[\\/]lib[\\/]persist\.ts$/ }, () =>
          stub(`const kept = (globalThis.__kept ??= {}); export const storage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
            export const lazyJSONStorage = () => ({ getItem: (name) => kept[name] ?? null, setItem: (name, value) => { kept[name] = JSON.parse(JSON.stringify(value)); }, removeItem: () => undefined });`)
        );
        b.onLoad({ filter: /[\\/]stores[\\/]catalog\.ts$/ }, () =>
          stub(`export const songKey = (id) => id.replace(/^(local|jf):/, ""); export const versionsOf = (t) => [t];
            const heard = new Set(); export const useCatalog = { getState: () => ({ loaded: globalThis.__loaded !== false, tracks: globalThis.__library }), subscribe(fn) { heard.add(fn); return () => heard.delete(fn); } };
            globalThis.__catalogSays = (s, prev) => heard.forEach((fn) => fn(s, prev));`)
        );
        b.onLoad({ filter: /[\\/]stores[\\/]availability\.ts$/ }, () => stub(`export const trackAvailable = (t) => !globalThis.__away?.has(t.id);`));
        b.onLoad({ filter: /[\\/]stores[\\/]library\.ts$/ }, () => stub(`export const useLibrary = { getState: () => ({ history: globalThis.__history ?? [] }) };`));
        b.onLoad({ filter: /[\\/]stores[\\/]muted\.ts$/ }, () => stub(`export const isMuted = (id) => !!globalThis.__muted?.has(id); export const useMuted = { getState: () => ({ tracks: [] }) };`));
        b.onLoad({ filter: /[\\/]stores[\\/]ui\.ts$/ }, () => stub(`export const useUI = { getState: () => ({ toast: (text) => (globalThis.__toasts ??= []).push(text) }) };`));
      },
    },
  ],
});
const { usePlayer, setSteering, setPlayHook, setQueueRanOut, useSettings, tendAhead, shuffleEverything, watchAhead, goesOnNow, AHEAD, FEWEST_AHEAD } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const t = (id, artist = `Artist ${id}`) => ({ id, title: id.toUpperCase(), artist, album: `Album ${id}`, duration: 100, thumb: "" });
const songs = (...names) => names.map((n) => t(n));
const player = () => usePlayer.getState();
const ids = () => player().queue.map((x) => x.id);
const now = () => player().queue[player().index]?.id;
const coming = () => ids().slice(player().index + 1);
const ALBUM = songs("a", "b", "c");

beforeEach(() => {
  setSteering(null);
  setPlayHook(null);
  globalThis.__library = [...ALBUM, ...Array.from({ length: 60 }, (_, i) => t(`s${i}`, `Artist ${i % 20}`))];
  globalThis.__away = new Set();
  globalThis.__muted = new Set();
  globalThis.__history = [];
  globalThis.__loaded = true;
  globalThis.__toasts = [];
  useSettings.setState({ autoplay: true, dontRepeatSuggestions: false, skipEndsRepeatOne: true });
  player().clearUpcoming();
  usePlayer.setState({ queue: [], index: 0, shuffle: false, repeat: "off", playing: false, position: 0, unshuffled: null, lineEnd: 0, branches: [], drawn: [], run: null });
});

test("an album's last song: the songs that come after it stand in the queue, and what's asked for next goes before them", () => {
  player().playQueue(ALBUM, 0);
  tendAhead();
  assert.deepEqual(ids(), ["a", "b", "c"], "while the album goes on, it's the album");
  player().jumpTo(2);
  tendAhead();
  assert.equal(now(), "c");
  assert.equal(coming().length, AHEAD);
  const drawn = coming();
  player().addToQueue(t("x"));
  player().addToQueue(songs("y", "z"));
  assert.deepEqual(coming(), ["x", "y", "z", ...drawn]);
  player().next(false);
  assert.equal(now(), "x");
});

test("in the random songs after an album the next one can be asked for as well, and they go on behind it", () => {
  player().playQueue(ALBUM, 2);
  tendAhead();
  for (let i = 0; i < 25; i++) {
    player().next(false);
    tendAhead();
    assert.ok(coming().length > FEWEST_AHEAD && coming().length <= AHEAD, `${coming().length} ahead`);
  }
  assert.equal(new Set(ids()).size, ids().length, "none twice while there are others");
  const before = coming();
  player().addToQueue(t("x"));
  assert.deepEqual(coming(), ["x", ...before]);
  player().insertInQueue([t("y")], player().index + 1);
  assert.deepEqual(coming(), ["y", "x", ...before]);
});

test("nothing comes by itself with Autoplay off, while the list repeats, paused, or with the library not read yet", () => {
  player().playQueue(ALBUM, 2);
  useSettings.setState({ autoplay: false });
  tendAhead();
  assert.deepEqual(coming(), []);
  useSettings.setState({ autoplay: true });
  usePlayer.setState({ repeat: "all" });
  tendAhead();
  assert.deepEqual(coming(), []);
  usePlayer.setState({ repeat: "off", playing: false });
  tendAhead();
  assert.deepEqual(coming(), [], "paused: the other devices would take it for news");
  usePlayer.setState({ playing: true });
  globalThis.__loaded = false;
  tendAhead();
  assert.deepEqual(coming(), []);
  globalThis.__loaded = true;
  tendAhead();
  assert.equal(coming().length, AHEAD);
});

test("Autoplay turned off, or the list on repeat: what came by itself goes, what was asked for stays", () => {
  player().playQueue(ALBUM, 2);
  tendAhead();
  player().addToQueue(t("x"));
  useSettings.setState({ autoplay: false });
  tendAhead();
  assert.deepEqual(ids(), ["a", "b", "c", "x"]);
  useSettings.setState({ autoplay: true });
  player().next(false);
  tendAhead();
  assert.equal(now(), "x");
  assert.equal(coming().length, AHEAD);
  player().cycleRepeat();
  assert.equal(player().repeat, "all");
  tendAhead();
  assert.deepEqual(ids(), ["a", "b", "c", "x"], "round and round the list as it was");
});

test("only what can be reached and isn't muted comes by itself, and nothing heard lately when that's asked for", () => {
  globalThis.__library = [...ALBUM, ...songs("here", "away", "muted", "heard")];
  globalThis.__away = new Set(["away"]);
  globalThis.__muted = new Set(["muted"]);
  globalThis.__history = songs("heard");
  useSettings.setState({ dontRepeatSuggestions: true });
  player().playQueue(ALBUM, 2);
  tendAhead();
  assert.equal(coming()[0] === "here" || coming().includes("here"), true);
  assert.ok(!coming().includes("away") && !coming().includes("muted"), coming().join(" "));
});

test("shuffle mixes the list, not what comes by itself after it; off, both stand as before", () => {
  const list = songs("a", "b", "c", "d", "e", "f");
  player().playQueue(list, 5);
  tendAhead();
  const drawn = coming();
  player().jumpTo(0);
  player().toggleShuffle();
  assert.deepEqual(coming().slice(5), drawn);
  assert.deepEqual(coming().slice(0, 5).sort(), ["b", "c", "d", "e", "f"]);
  player().toggleShuffle();
  assert.deepEqual(coming(), ["b", "c", "d", "e", "f", ...drawn]);
});

test("Clear takes what was asked for and the rest of the list; what comes by itself stays", () => {
  player().playQueue(ALBUM, 2);
  tendAhead();
  const drawn = coming();
  player().addToQueue(songs("x", "y"));
  player().clearUpcoming();
  assert.deepEqual(coming(), drawn);
  assert.equal(now(), "c");
});

test("a new list is a new list: nothing of the old one's going on is left", () => {
  shuffleEverything();
  assert.ok(player().run);
  player().playQueue(ALBUM, 0);
  assert.equal(player().run, null);
  assert.deepEqual(player().drawn, []);
  assert.deepEqual(ids(), ["a", "b", "c"]);
});

test("the whole library, shuffled: every song once before any comes again, Autoplay on or off, and on without an end", () => {
  useSettings.setState({ autoplay: false });
  usePlayer.setState({ repeat: "one" });
  shuffleEverything();
  assert.equal(player().playing, true);
  assert.equal(player().repeat, "off", "one song over and over isn't the whole library");
  assert.equal(coming().length, AHEAD);
  const heard = [now()];
  for (let i = 0; i < 62; i++) {
    tendAhead();
    player().next(false);
    heard.push(now());
  }
  assert.equal(new Set(heard).size, 63, "all 63 of the library");
  for (let i = 0; i < 900; i++) {
    tendAhead();
    player().next(false);
    assert.ok(player().playing && now());
    assert.ok(ids().length < 420, "the queue doesn't grow for ever");
  }
});

test("during a run an album asked for next plays, and the run goes on after it", () => {
  shuffleEverything();
  const run = coming();
  player().addToQueue(ALBUM);
  const left = run.filter((id) => !["a", "b", "c"].includes(id));
  assert.deepEqual(coming(), ["a", "b", "c", ...left]);
  for (let i = 0; i < 4; i++) {
    player().next(false);
    tendAhead();
  }
  assert.equal(now(), left[0]);
  assert.ok(player().run);
});

test("a run is kept for the next start, and goes on from there", async () => {
  shuffleEverything();
  const { run } = player();
  const kept = globalThis.__kept.player.state;
  assert.deepEqual(kept.run, run);
  assert.deepEqual(kept.drawn, ids());
  usePlayer.setState({ run: null, drawn: [] });
  globalThis.__kept.player = { state: kept, version: 2 };
  await usePlayer.persist.rehydrate();
  assert.deepEqual(player().run, run);
  globalThis.__kept.player = { state: { ...kept, run: { seed: 5 }, drawn: "x" }, version: 2 };
  await usePlayer.persist.rehydrate();
  assert.equal(player().run, null, "nonsense isn't taken");
  assert.deepEqual(player().drawn, []);
});

test("while another device is followed, the run starts there, with songs along for an app that knows no runs; nothing is added here", () => {
  const asked = [];
  setSteering({ play: (tracks, start, keepOrder, run) => asked.push({ tracks, start, keepOrder, run }), upcoming: () => undefined });
  usePlayer.setState({ queue: ALBUM, index: 2, playing: true });
  tendAhead();
  assert.deepEqual(ids(), ["a", "b", "c"]);
  shuffleEverything();
  assert.equal(asked.length, 1);
  assert.equal(asked[0].tracks.length, 63, "the whole small library, up to 200");
  assert.equal(asked[0].keepOrder, true);
  assert.equal(typeof asked[0].run.seed, "string");
  assert.deepEqual(ids(), ["a", "b", "c"], "here it shows with that device's next word");
});

test("music being chosen for another device goes there, the whole library too", () => {
  let chosen = null;
  setPlayHook((tracks, start) => {
    chosen = { tracks, start };
    return true;
  });
  shuffleEverything();
  assert.equal(chosen.tracks.length, 63);
  assert.equal(chosen.start, 0);
  assert.deepEqual(ids(), []);
});

test("skipping past the last song in a run asks for more, also with Autoplay off", () => {
  useSettings.setState({ autoplay: false });
  let ranOut = 0;
  setQueueRanOut(() => (ranOut += 1));
  shuffleEverything();
  usePlayer.setState({ index: ids().length - 1 });
  player().next(true);
  assert.equal(ranOut, 1);
  assert.equal(goesOnNow(), true);
  setQueueRanOut(null);
});

test("it looks after itself: the songs come a moment after the list's last song came on, and go when Autoplay does", async () => {
  const stop = watchAhead();
  try {
    player().playQueue(ALBUM, 1);
    await new Promise((r) => setTimeout(r, 120));
    assert.deepEqual(coming(), ["c"]);
    player().next(false);
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(coming().length, AHEAD);
    useSettings.setState({ autoplay: false });
    await new Promise((r) => setTimeout(r, 120));
    assert.deepEqual(coming(), []);
  } finally {
    stop();
  }
});

test("nothing to play: it says so and starts nothing", () => {
  globalThis.__away = new Set(globalThis.__library.map((x) => x.id));
  shuffleEverything();
  assert.equal(globalThis.__toasts.length, 1);
  assert.deepEqual(ids(), []);
});
