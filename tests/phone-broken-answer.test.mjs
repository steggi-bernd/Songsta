// A connection that breaks off after the server's first words: Expo's fetch hands that over as a finished,
// often empty answer. It must never pass for "no songs", which would take Liked Songs and everything downloaded
// out of the phone's own copy (the user, 2026-12-24: offline, both were empty).
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const src = fileURLToPath(new URL("../mobile/src/", import.meta.url));
const stubs = {
  color: `export const blurhashColor = () => null;`,
  storage: `export const readJson = async (name) => globalThis.__files?.[name] ?? null;
    export const writeJson = (name, value) => { (globalThis.__files ??= {})[name] = structuredClone(value); };
    export const removeJson = (name) => { if (globalThis.__files) delete globalThis.__files[name]; };`,
  "stores/listens": `export const useListens = { getState: () => ({ note() {} }) };`,
  "stores/albumEdits": `export const albumEditsNow = () => ({ songs: {}, aliases: {}, mergedInto: {}, titles: {}, covers: {}, artists: {} });
    export const useAlbumEdits = { getState: () => ({ restore: async () => undefined, clear() {} }), subscribe() {} };`,
  "stores/connection": `export const useConnection = { getState: () => ({ reach: "online", check: async () => "online" }), subscribe() {} };`,
  "stores/librarySync": `export const useLibrarySync = { getState: () => ({ clear() {} }) };`,
  "stores/localMusic": `export const localSongs = () => []; export const setServerSongFiles = () => {}; export const useLocalMusic = { subscribe() {} };`,
  "stores/session": `export const useSession = { getState: () => ({ session: globalThis.__session }) };`,
  "stores/settings": `export const useSettings = { getState: () => ({ recordListening: true, serverPlays: true, filterNonMusic: false }), subscribe() {} };`,
  "stores/soundShare": `export const sharedEnergyOf = () => undefined; export const sharedSoundOf = () => undefined; export const useSoundShare = { getState: () => ({ clear() {} }), subscribe() {} };`,
};
const out = await build({
  stdin: { contents: `export { useLibrary } from "./stores/library"; export { fetchLibrary, isNoAnswer, setFavorite } from "./jellyfin";`, resolveDir: src, loader: "ts" },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
  plugins: [
    {
      name: "stubs",
      setup(b) {
        b.onResolve({ filter: /^react-native$/ }, () => ({ path: "react-native", namespace: "stub" }));
        b.onLoad({ filter: /^react-native$/, namespace: "stub" }, () => ({ contents: `export const Platform = { OS: "android", constants: {} };`, loader: "js" }));
        b.onResolve({ filter: /^expo-crypto$/ }, () => ({ path: "expo-crypto", namespace: "stub" }));
        b.onLoad({ filter: /^expo-crypto$/, namespace: "stub" }, () => ({ contents: `export const randomUUID = () => "id";`, loader: "js" }));
        for (const [name, contents] of Object.entries(stubs)) {
          const filter = new RegExp(`[\\\\/]mobile[\\\\/]src[\\\\/]${name.replace("/", "[\\\\/]")}\\.ts$`);
          b.onLoad({ filter }, () => ({ contents, resolveDir: src, loader: "js" }));
        }
      },
    },
  ],
});
const { useLibrary, fetchLibrary, isNoAnswer, setFavorite } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const session = { server: "http://pi", home: "http://pi", serverId: "srv", token: "t", userId: "anna", deviceId: "phone" };
const song = (n) => ({ Id: `s${n}`, Name: `Song ${n}`, Artists: ["Band"], AlbumArtist: "Band", Album: "LP", RunTimeTicks: 2_000_000_000, UserData: { IsFavorite: n === 1, PlayCount: 0 } });
const answers = (...texts) => {
  const left = [...texts];
  globalThis.fetch = async () => {
    const next = left.length > 1 ? left.shift() : left[0];
    return new Response(next.status === 204 ? null : next.text, { status: next.status ?? 200 });
  };
};
const list = (n, from = 0) => JSON.stringify({ Items: Array.from({ length: n }, (_, i) => song(from + i + 1)), TotalRecordCount: n });

async function filled() {
  globalThis.__session = session;
  globalThis.__files = {};
  answers({ text: list(3) });
  await useLibrary.getState().refresh();
  assert.equal(useLibrary.getState().tracks.length, 3);
  assert.equal(useLibrary.getState().favorites.size, 1);
}

test("an answer that broke off, empty or in the middle, is no answer", async () => {
  for (const text of ["", list(3).slice(0, 200), "{}", "null"]) {
    answers({ text });
    await assert.rejects(fetchLibrary(session), (err) => isNoAnswer(err), JSON.stringify(text.slice(0, 20)));
  }
});

test("a list that breaks off on its second page isn't half a library", async () => {
  answers({ text: list(500) }, { text: "" });
  await assert.rejects(fetchLibrary(session), (err) => isNoAnswer(err));
  answers({ text: list(500) }, { text: list(2, 500) });
  assert.equal((await fetchLibrary(session)).tracks.length, 502);
});

test("what's on the phone stays when the answer breaks off", async () => {
  await filled();
  answers({ text: "" });
  await useLibrary.getState().refresh();
  const now = useLibrary.getState();
  assert.equal(now.tracks.length, 3);
  assert.equal(now.favorites.size, 1);
  assert.ok(now.error, "it says the refresh didn't work");
  assert.equal(globalThis.__files["library.json"].tracks.length, 3);
});

test("a server that lists nothing is believed after a day, not at once", async () => {
  await filled();
  answers({ text: list(0) });
  await useLibrary.getState().refresh();
  assert.equal(useLibrary.getState().tracks.length, 3);
  assert.equal(globalThis.__files["library.json"].tracks.length, 3);
  assert.ok(useLibrary.getState().error);
  const real = Date.now;
  Date.now = () => real() + 25 * 3_600_000;
  try {
    await useLibrary.getState().refresh();
  } finally {
    Date.now = real;
  }
  assert.equal(useLibrary.getState().tracks.length, 0);
  assert.equal(globalThis.__files["library.json"].emptySince, undefined);
  // Songs again in between: the day starts anew.
  await filled();
  answers({ text: list(0) });
  await useLibrary.getState().refresh();
  answers({ text: list(2) });
  await useLibrary.getState().refresh();
  assert.equal(useLibrary.getState().tracks.length, 2);
  assert.equal(globalThis.__files["library.json"].emptySince, undefined);
});

test("a like is taken without a word in the answer, whatever that is", async () => {
  for (const answer of [{ status: 204 }, { text: "" }, { text: "OK" }]) {
    answers(answer);
    await setFavorite(session, { id: "jf:s1" }, true);
  }
});
