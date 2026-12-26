// "Playing from" over the cover (src/lib/recentlyPlayed.ts): the queue is back before the library when the app starts, and
// the library comes in parts. An album not known yet passed for its artist's page, or for a playlist with the same songs,
// and stayed that.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const STORES = {
  catalog: `export const useCatalog = globalThis.__catalog; export const songKey = (id) => id;`,
  library: `export const useLibrary = globalThis.__library;`,
  libraryOrder: `export const useLibraryOrder = globalThis.__order;`,
  player: `export const usePlayer = globalThis.__player;`,
  settings: `export const useSettings = globalThis.__settings;`,
};
const store = (state) => {
  const heard = new Set();
  return {
    getState: () => state,
    setState(next) {
      const prev = state;
      state = { ...state, ...next };
      for (const f of [...heard]) f(state, prev);
    },
    subscribe(f) {
      heard.add(f);
      return () => heard.delete(f);
    },
  };
};
globalThis.__catalog = store({ tracks: [], versions: {} });
globalThis.__library = store({ playlists: [], liked: [] });
globalThis.__order = Object.assign(store({ homeSince: 1, touch() {} }), { persist: { hasHydrated: () => true, onFinishHydration: () => () => undefined } });
globalThis.__player = store({ queue: [], drawn: [], index: 0, playing: false, seekNonce: 0 });
globalThis.__settings = store({ recordListening: true });

const out = await build({
  entryPoints: [fileURLToPath(new URL("../src/lib/recentlyPlayed.ts", import.meta.url))],
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
  logLevel: "silent",
  plugins: [
    {
      name: "stores",
      setup(b) {
        b.onResolve({ filter: /\.\.\/stores\/\w+$/ }, (a) => ({ path: a.path.split("/").pop(), namespace: "store" }));
        b.onLoad({ filter: /.*/, namespace: "store" }, (a) => ({ contents: STORES[a.path] ?? "export {};", loader: "js" }));
      },
    },
  ],
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const song = (album, n) => ({ id: `${album}${n}`, title: `${album} ${n}`, artist: "Lumen Harbor", album, albumId: `lib:album:${album}`, duration: 200 });
const ferry = Array.from({ length: 7 }, (_, n) => song("ferry", n));
const lanterns = Array.from({ length: 4 }, (_, n) => song("lanterns", n));
const from = () => m.usePlayingFrom.getState().from;

test("the queue the app comes back with names its album, though the library comes after it and in parts", (t) => {
  // A playlist made of the whole album lies in the way too.
  globalThis.__library.setState({ playlists: [{ id: "pl_same", name: "Same songs", tracks: ferry }] });
  const off = m.watchRecentlyPlayed();
  t.after(off);
  globalThis.__player.setState({ queue: ferry });
  assert.notEqual(from(), "lib:artist:Lumen%20Harbor", "nothing is said about the artist");
  globalThis.__catalog.setState({ tracks: lanterns });
  globalThis.__catalog.setState({ tracks: [...lanterns, ...ferry] });
  assert.equal(from(), "lib:album:ferry");
  // Later changes to the library leave it as it is.
  globalThis.__catalog.setState({ tracks: [...lanterns] });
  assert.equal(from(), "lib:album:ferry");
  // A song added to the queue doesn't change where it comes from, another list does.
  globalThis.__player.setState({ queue: [...ferry, { ...song("other", 1), artist: "Vela Moss" }] });
  assert.equal(from(), "lib:album:ferry");
  globalThis.__catalog.setState({ tracks: [...lanterns, ...ferry] });
  globalThis.__player.setState({ queue: lanterns });
  assert.equal(from(), "lib:album:lanterns");
});
