import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";

// The stores themselves, with a file of each kind behind them.
const out = await build({
  stdin: {
    contents: `
      export { savedState, onlySongs, withTexts } from "./src/lib/savedState";
      export { usePlayer } from "./src/stores/player";
      export { useLibrary } from "./src/stores/library";
      export { useSettings } from "./src/stores/settings";
    `,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  write: false,
  logLevel: "silent",
});
const { savedState, onlySongs, usePlayer, useLibrary, useSettings } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const song = (n) => ({ id: `local:${n}`, title: `Song ${n}`, artist: "Band", duration: 100, thumb: "" });
const takenIn = (store, kept) => store.persist.getOptions().merge(kept, store.getInitialState());

test("a field of another kind than the app's own is left out, one that may be empty takes what was kept", () => {
  const own = { list: [1], name: "x", at: 3, on: true, picture: null, box: {} };
  assert.deepEqual(savedState({ list: null, name: 5, at: "7", on: "yes", picture: "data:", box: [], old: 1 }, own), { picture: "data:", old: 1 });
  assert.deepEqual(savedState({ list: [], name: "", at: 0, on: false, picture: null, box: { a: 1 } }, own), { list: [], name: "", at: 0, on: false, picture: null, box: { a: 1 } });
  for (const kept of [null, undefined, [], "x", 5]) assert.deepEqual(savedState(kept, own), {});
});

test("the queue lets go of what isn't a song and stays at the song that was playing", () => {
  const kept = { queue: [null, song(1), "x", { title: "no id" }, song(2), song(3)], index: 4, position: 61, volume: 0.4, repeat: "all", lineEnd: 0, unshuffled: null, branches: [null, { name: "x" }], drawn: [], run: null };
  const s = takenIn(usePlayer, kept);
  assert.deepEqual(s.queue.map((t) => t.id), ["local:1", "local:2", "local:3"]);
  assert.equal(s.queue[s.index].id, "local:2");
  assert.equal(s.position, 61);
  assert.equal(s.repeat, "all");
  assert.deepEqual(s.branches, []);
});

test("nonsense in the player's file becomes a player at rest, never a broken one", () => {
  for (const kept of [{ queue: null, index: null, position: null, volume: null }, { queue: "x", index: "y", volume: "loud", repeat: 5, unshuffled: 3, branches: {}, drawn: null }, { queue: [song(1)], index: 99999, position: -5, volume: 17 }, { queue: [song(1)], index: -3 }]) {
    const s = takenIn(usePlayer, kept);
    assert.ok(Array.isArray(s.queue) && Array.isArray(s.branches) && Array.isArray(s.drawn));
    assert.ok(s.index >= 0 && (s.queue.length === 0 || s.index < s.queue.length), JSON.stringify(kept));
    assert.ok(s.volume >= 0 && s.volume <= 1 && s.position >= 0 && s.repeat === "off");
  }
});

test("a sound player file comes back as it was", () => {
  const queue = [song(1), song(2), song(1)];
  const branches = [{ name: "Album", trackId: "local:2", started: true, ids: ["local:2"] }];
  const kept = { queue, index: 2, position: 12.5, volume: 0.35, muted: true, shuffle: true, repeat: "one", unshuffled: [song(2), song(1)], lineEnd: 2, branches, drawn: ["local:1"], run: null };
  const s = takenIn(usePlayer, JSON.parse(JSON.stringify(kept)));
  for (const [name, value] of Object.entries(kept)) assert.deepEqual(s[name], value, name);
});

test("the library keeps every sound playlist and like beside a broken entry", () => {
  const kept = {
    liked: [null, song(1), 7],
    playlists: [null, { id: "p1", name: "Trip", createdAt: 1, tracks: [song(2), null, {}] }, { id: "p2", name: "Empty", createdAt: 2, tracks: null }, { name: "no id" }],
    folders: [null, { id: "f", name: "Folder", createdAt: 1 }],
    followedArtists: ["x"],
    history: {},
    downloads: { a: null, b: { track: song(3), status: "done", path: "x" } },
    pinnedSingles: { liked: false, downloads: true, local: true },
  };
  const s = takenIn(useLibrary, kept);
  assert.deepEqual(s.liked.map((t) => t.id), ["local:1"]);
  assert.deepEqual(s.playlists.map((p) => [p.name, p.tracks.length]), [["Trip", 1], ["Empty", 0]]);
  assert.deepEqual(s.folders.map((f) => f.id), ["f"]);
  assert.deepEqual([s.followedArtists, s.history], [[], []]);
  assert.deepEqual(Object.keys(s.downloads), ["b"]);
  assert.equal(s.pinnedSingles.liked, false);
});

test("settings of another kind go back to the app's own; the rest stays", () => {
  const s = takenIn(useSettings, { state: 1, crossfadeSeconds: "3", accent: "pink", netOff: null, likedCover: "data:x", exploreSort: null });
  const own = useSettings.getInitialState();
  assert.equal(s.crossfadeSeconds, own.crossfadeSeconds);
  assert.equal(s.accent, "pink");
  assert.deepEqual(s.netOff, own.netOff);
  assert.equal(s.likedCover, "data:x");
  assert.deepEqual(s.exploreSort, own.exploreSort);
});

test("what has an id keeps its place, also without a title or an artist", () => {
  assert.deepEqual(onlySongs([{ id: "a", title: "b" }, { id: "c", title: null }, { title: "b" }]), [{ id: "a", title: "b", artist: "" }, { id: "c", title: "", artist: "" }]);
});
