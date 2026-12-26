// Songs into the queue at a position (player store insertInQueue), and Branch off
// (src/lib/trackActions.ts): the song next — or where it was dropped — then the rest of the
// list it came from; what was coming goes on afterwards, without the songs the branch brings.
import assert from "node:assert/strict";
import { test, beforeEach } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const lib = fileURLToPath(new URL("../src/lib/", import.meta.url));
const stub = (contents) => ({ contents, resolveDir: lib, loader: "ts" });
const out = await build({
  stdin: {
    contents: `export { usePlayer } from "../stores/player"; export { branchOff, branchOffAfterDrop, trackMenuItems } from "./trackActions";`,
    resolveDir: lib,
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
          stub(`export const storage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined }; export const lazyJSONStorage = () => ({ getItem: () => null, setItem: () => undefined, removeItem: () => undefined });`)
        );
        b.onLoad({ filter: /[\\/]stores[\\/]catalog\.ts$/ }, () => stub(`export const songKey = (id) => id; export const versionsOf = (t) => [t]; export const useCatalog = { getState: () => ({ tracks: [], loaded: false }), subscribe: () => () => undefined };`));
        b.onLoad({ filter: /[\\/]stores[\\/]ui\.ts$/ }, () =>
          stub(`export const useUI = { getState: () => ({ toast: (m) => globalThis.__toasts.push(m), openDialog() {}, navigate() {} }) };`)
        );
        b.onLoad({ filter: /[\\/]stores[\\/]library\.ts$/ }, () =>
          stub(`export const useLibrary = { getState: () => ({ isLiked: () => false, playlists: [], toggleLike() {}, addToPlaylist() {} }) };`)
        );
        b.onLoad({ filter: /[\\/]lib[\\/]downloads\.ts$/ }, () =>
          stub(`export const SERVER_SONG = /^(jf|ss):/; export const downloadForOffline = () => 0; export const startDownload = async () => {}; export const getDownload = () => undefined;
            export const downloadsReconciled = async () => undefined; export const removeOfflineCopy = async () => undefined;`)
        );
        // The "Play on" submenu: no devices around in this test.
        b.onLoad({ filter: /[\\/]lib[\\/]cast\.ts$/ }, () => stub(`export const useCast = { getState: () => ({ devices: [] }) };`));
        b.onLoad({ filter: /[\\/]lib[\\/]zones\.ts$/ }, () => stub(`export const startZone = async () => "";`));
      },
    },
  ],
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const { usePlayer } = m;

const t = (id) => ({ id, title: id.toUpperCase(), artist: "Band", duration: 100, thumb: "" });
const ids = () => usePlayer.getState().queue.map((x) => x.id);
const LIST = { name: "Mixtape", tracks: [t("x1"), t("x2"), t("x3"), t("b")], index: 1 };

beforeEach(() => {
  globalThis.__toasts = [];
  usePlayer.getState().clearUpcoming();
  usePlayer.setState({ queue: [t("a"), t("b"), t("c")], index: 0, playing: true, position: 0, lineEnd: 0, branches: [], shuffle: false, unshuffled: null });
});

test("a song goes in where it is put — never before the playing one", () => {
  usePlayer.getState().insertInQueue([t("n")], 2);
  assert.deepEqual(ids(), ["a", "b", "n", "c"]);
  usePlayer.getState().insertInQueue([t("m")], 0);
  assert.deepEqual(ids(), ["a", "m", "b", "n", "c"]);
  usePlayer.getState().insertInQueue([t("z")], 99);
  assert.deepEqual(ids(), ["a", "m", "b", "n", "c", "z"]);
  // An empty queue simply becomes the song, waiting to play.
  usePlayer.setState({ queue: [], index: 0, playing: false });
  usePlayer.getState().insertInQueue([t("solo")], 5);
  assert.deepEqual(ids(), ["solo"]);
  assert.equal(usePlayer.getState().playing, false);
});

test("Branch off: the song next, then the rest of its list, then what was coming — once each", () => {
  m.branchOff(LIST);
  // b comes with the branch, so it isn't played a second time afterwards.
  assert.deepEqual(ids(), ["a", "x2", "x3", "b", "c"]);
  assert.equal(usePlayer.getState().index, 0);
  assert.match(globalThis.__toasts.at(-1), /Branching off into “Mixtape” — 3 songs/);
});

test("Branch off with nothing queued plays the branch", () => {
  usePlayer.setState({ queue: [], index: 0, playing: false });
  m.branchOff(LIST);
  assert.deepEqual(ids(), ["x2", "x3", "b"]);
  assert.equal(usePlayer.getState().playing, true);
});

test("after a drop, Branch off continues the list behind the dropped song, wherever it is now", () => {
  usePlayer.getState().insertInQueue([t("x2")], 2); // dropped between b and c
  assert.deepEqual(ids(), ["a", "b", "x2", "c"]);
  m.branchOffAfterDrop(LIST);
  // b comes with the branch now: it plays there, once, not also before x2.
  assert.deepEqual(ids(), ["a", "x2", "x3", "b", "c"]);
  assert.match(globalThis.__toasts.at(-1), /Then the rest of “Mixtape” — 2 songs/);
  // The queue moved on meanwhile: the rest still lands right behind the dropped song.
  usePlayer.setState({ queue: [t("a"), t("x2"), t("c")], index: 1 });
  m.branchOffAfterDrop(LIST);
  assert.deepEqual(ids(), ["a", "x2", "c"], "the dropped song is playing already — nothing to attach to");
  usePlayer.setState({ queue: [t("a"), t("c"), t("x2")], index: 1 });
  m.branchOffAfterDrop(LIST);
  assert.deepEqual(ids(), ["a", "c", "x2", "x3", "b"]);
  // The dropped song already played: nothing to attach to.
  usePlayer.setState({ index: 3 });
  const before = ids();
  m.branchOffAfterDrop(LIST);
  assert.deepEqual(ids(), before);
});

test("the menu has one way to queue, Branch off right under it — only when the list goes on", () => {
  const labels = (items) => items.map((i) => i.label);
  const withList = labels(m.trackMenuItems(t("x2"), LIST));
  assert.equal(withList.includes("Play next"), false);
  assert.equal(withList[withList.indexOf("Add to queue") + 1], "Branch off into “Mixtape”");
  assert.equal(labels(m.trackMenuItems(t("x2"))).some((l) => l?.startsWith("Branch off")), false);
  assert.equal(labels(m.trackMenuItems(t("b"), { ...LIST, index: 3 })).some((l) => l?.startsWith("Branch off")), false);
});

test("on the chosen song the menu takes the branch back", () => {
  const labels = (items) => items.map((i) => i.label);
  m.branchOff(LIST);
  const onChosen = m.trackMenuItems(t("x2"), LIST);
  const undo = onChosen.find((i) => i.label === "Undo branch");
  assert.ok(undo, "the chosen song offers it");
  assert.equal(labels(m.trackMenuItems(t("x3"), { ...LIST, index: 2 })).includes("Undo branch"), false, "another song of the list branches from there instead");
  undo.action();
  assert.deepEqual(ids(), ["a", "b", "c"]);
  assert.deepEqual(usePlayer.getState().branches, []);
  assert.equal(globalThis.__toasts.at(-1), "Branch taken back");
});

/* Shuffle and a branch (the user, 2026-12-25): the branch, the song chosen and its place in the queue stay; its
   other songs are mixed too, and a button puts one branch back in its own order. */
const MIX = { name: "Mixtape", tracks: Array.from({ length: 8 }, (_, i) => t(`x${i + 1}`)), index: 0 };
const MIXED = MIX.tracks.map((x) => x.id);
const player = () => usePlayer.getState();

test("shuffle switched on while a branch waits: the song chosen comes next, then the branch's others, mixed, then the list", () => {
  m.branchOff(MIX);
  assert.deepEqual(ids(), ["a", ...MIXED, "b", "c"]);
  // Eight songs come out in the very same order once in 5,040 times: again until they don't.
  for (let i = 0; i < 5 && (i === 0 || ids().slice(1, 9).join() === MIXED.join()); i++) {
    if (player().shuffle) player().toggleShuffle();
    player().toggleShuffle();
  }
  assert.equal(ids()[1], "x1", "the song it was chosen by");
  assert.deepEqual(ids().slice(1, 9).sort(), MIXED, "all of the branch before anything else");
  assert.notDeepEqual(ids().slice(1, 9), MIXED, "and mixed");
  assert.deepEqual(ids().slice(9).sort(), ["b", "c"]);
  assert.equal(player().branches[0].mixed, true);
  // Its button: this branch in its own order, the rest shuffled as it was.
  const rest = ids().slice(9);
  player().mixBranch("Mixtape", false);
  assert.deepEqual(ids(), ["a", ...MIXED, ...rest]);
  assert.equal(player().shuffle, true, "shuffle itself stays on");
  assert.equal(!!player().branches[0].mixed, false);
  player().mixBranch("Mixtape", true);
  assert.equal(ids()[1], "x1");
  assert.deepEqual(ids().slice(1, 9).sort(), MIXED);
  player().toggleShuffle();
  assert.deepEqual(ids(), ["a", ...MIXED, "b", "c"], "off: everything in its own order");
});

test("branched off while shuffle is on: mixed behind the song chosen, and taken back whole", () => {
  player().toggleShuffle();
  const list = ids();
  m.branchOff(MIX);
  assert.equal(ids()[1], "x1");
  assert.deepEqual(ids().slice(1, 9).sort(), MIXED);
  assert.equal(player().branches[0].mixed, true);
  player().cancelBranch("Mixtape");
  assert.deepEqual(ids(), list);
});

test("shuffled, a song picked in a branch that plays in its own order: it goes on from there", () => {
  m.branchOff(MIX);
  player().toggleShuffle();
  player().mixBranch("Mixtape", false);
  player().jumpTo(ids().indexOf("x4"));
  assert.equal(player().queue[player().index].id, "x4");
  assert.deepEqual(ids().slice(player().index + 1, player().index + 5), ["x5", "x6", "x7", "x8"]);
  // Mixed, it comes up and what it jumped stays to come.
  player().mixBranch("Mixtape", true);
  const at = player().index;
  const third = ids()[at + 3];
  const between = ids().slice(at + 1, at + 3);
  player().jumpTo(at + 3);
  assert.equal(player().index, at + 1);
  assert.equal(ids()[at + 1], third);
  assert.deepEqual(ids().slice(at + 2, at + 4), between);
});

test("a branch that's through doesn't come again when shuffle goes off, wherever the list goes on", () => {
  usePlayer.setState({ queue: ["a", "b", "c", "d", "e"].map(t), index: 0 });
  player().toggleShuffle();
  m.branchOff(MIX);
  player().jumpTo(ids().length - 1);
  const on = player().queue[player().index].id;
  while (player().branches.length) usePlayer.setState({ index: player().index + 1 });
  player().toggleShuffle();
  const coming = ids().slice(player().index + 1);
  assert.deepEqual(coming.filter((id) => MIXED.includes(id)), [], `after ${on}`);
});

test("dropped into the queue and branched off there: a branch like any other, with its undo", () => {
  player().insertInQueue([t("x2")], 2);
  m.branchOffAfterDrop(LIST);
  assert.deepEqual(player().branches.map((b) => [b.name, b.trackId]), [["Mixtape", "x2"]]);
  player().cancelBranch("Mixtape");
  assert.deepEqual(ids(), ["a", "b", "x2", "c"], "the dropped song stays where it was put");
});

test("the note says what comes before a branch when something was asked for already", () => {
  player().addToQueue([t("q")]);
  m.branchOff(LIST);
  assert.equal(globalThis.__toasts.at(-1), "Branching off into “Mixtape” after 1 other song");
  assert.deepEqual(ids().slice(0, 3), ["a", "q", "x2"]);
});

test("Clear on what was asked for by hand leaves a branch dropped further down", () => {
  player().addToQueue([t("q")]);
  player().insertInQueue([t("x2")], 3);
  m.branchOffAfterDrop({ ...LIST, tracks: LIST.tracks.slice(0, 3) });
  assert.deepEqual(ids(), ["a", "q", "b", "x2", "x3", "c"]);
  player().clearLine();
  assert.deepEqual(ids(), ["a", "b", "x2", "x3", "c"]);
  assert.deepEqual(player().branches.map((b) => b.name), ["Mixtape"]);
});

test("round again with repeat: a branch heard on the way is the list's from then on, not one waiting", () => {
  usePlayer.setState({ repeat: "all" });
  m.branchOff(LIST);
  assert.deepEqual(ids(), ["a", "x2", "x3", "b", "c"]);
  for (let i = 0; i < 5; i++) player().next();
  assert.equal(player().index, 0);
  assert.deepEqual(ids(), ["a", "x2", "x3", "b", "c"]);
  assert.equal(player().lineEnd, 0);
  assert.deepEqual(player().branches, []);
  usePlayer.setState({ repeat: "off" });
});
