// The echo mix in its store (src/stores/songDna.ts) with the real queue: at its change it goes over into the
// song it planned for, at that song's passage; paused, it waits for the music to go on; and a song put in as
// next meanwhile is never started at the other one's passage: the mix lets go (Codex's review, 2026-11-30).
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const lib = fileURLToPath(new URL("../src/lib/", import.meta.url));
const stub = (contents) => ({ contents, resolveDir: lib, loader: "ts" });
const out = await build({
  stdin: { contents: `export { playEchoMix, stopEchoMix, useSongDna } from "../stores/songDna"; export { usePlayer } from "../stores/player";`, resolveDir: lib, loader: "ts" },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
  logLevel: "silent",
  plugins: [
    {
      name: "stubs",
      setup(b) {
        b.onLoad({ filter: /[\\/]lib[\\/]persist\.ts$/ }, () =>
          stub(`const none = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined }; export const storage = none; export const lazyJSONStorage = () => none;`)
        );
        b.onLoad({ filter: /[\\/]stores[\\/]catalog\.ts$/ }, () =>
          stub(`export const useCatalog = { getState: () => globalThis.__catalog, subscribe: () => () => undefined }; export const songKey = (id) => id;`)
        );
        b.onLoad({ filter: /[\\/]stores[\\/]muted\.ts$/ }, () => stub(`export const isMuted = () => false; export const useMuted = { getState: () => ({ at: 0, tracks: [] }), subscribe: () => () => undefined };`));
        // The audio clock, as the test sets it.
        b.onLoad({ filter: /[\\/]lib[\\/]audio\.ts$/ }, () => stub(`export const getPlaybackPosition = () => globalThis.__position;`));
      },
    },
  ],
});
const { playEchoMix, stopEchoMix, useSongDna, usePlayer } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const song = (id) => ({ id, title: id, artist: "Lumen Harbor", duration: 240, thumb: "" });
const [a, b, c] = [song("local:aaaaaaaaaaaaaaaa"), song("local:bbbbbbbbbbbbbbbb"), song("local:cccccccccccccccc")];
globalThis.__catalog = { byId: new Map([a, b, c].map((t) => [t.id, t])) };
// A changes over into B at its second 80, where their passage begins; in B it begins at second 30.
const legs = [
  { id: a.id, enter: 0, leave: 80 },
  { id: b.id, enter: 30, leave: null },
];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const on = () => usePlayer.getState().queue[usePlayer.getState().index]?.id;

beforeEach(() => {
  stopEchoMix();
  usePlayer.setState({ queue: [], index: 0, playing: false, position: 0, lineEnd: 0, branches: [], shuffle: false });
  globalThis.__position = 0;
});

/** The mix playing A, a second before the change. */
function nearTheChange() {
  playEchoMix(legs.map((l) => ({ ...l })));
  globalThis.__position = 79;
  usePlayer.setState({ position: 79, playing: true });
}

test("at its change the mix goes over into the song it planned for, at that song's passage", async () => {
  nearTheChange();
  await wait(80);
  assert.equal(on(), a.id);
  globalThis.__position = 80;
  await wait(80);
  assert.equal(on(), b.id);
  assert.equal(usePlayer.getState().position, 30);
  assert.equal(useSongDna.getState().mix?.at, 1);
});

test("paused at the change, or moved there while paused, the mix waits for the music to go on", async () => {
  nearTheChange();
  await wait(60);
  usePlayer.setState({ playing: false });
  globalThis.__position = 80;
  await wait(120);
  assert.equal(on(), a.id);
  assert.equal(usePlayer.getState().playing, false);
  // Moved to the change while paused: still nothing.
  usePlayer.setState({ position: 80 });
  await wait(120);
  assert.equal(on(), a.id);
  assert.equal(usePlayer.getState().playing, false);
  // Playing again: over into B.
  usePlayer.setState({ playing: true });
  await wait(80);
  assert.equal(on(), b.id);
  assert.equal(usePlayer.getState().position, 30);
});

test("a song put in as next meanwhile isn't started at the other one's passage: the mix lets go", async () => {
  nearTheChange();
  usePlayer.getState().addToQueue(c);
  assert.deepEqual(usePlayer.getState().queue.map((t) => t.id), [a.id, c.id, b.id]);
  globalThis.__position = 80;
  await wait(120);
  // A plays on; C follows it as asked, from its start.
  assert.equal(on(), a.id);
  assert.equal(useSongDna.getState().mix, null);
  assert.equal(usePlayer.getState().playing, true);
});
