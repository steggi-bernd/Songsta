// The real catalog's versionsOf, with what it loads replaced: another device's local file that has this
// computer's id (the same path there) is another song, never played as this computer's file (Codex's second
// review of 2026-11-30).
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const stubs = {
  "lib/libraryTracks": "export const loadAllLibraryTracks = async () => [];",
  "lib/serverRelist": "export const relistOnce = () => () => undefined;",
  "lib/albumEdits": "export const applyAlbumLooks = (t) => t; export const applyAlbumMerges = (t) => t; export const applyArtistAliases = (t) => t; export const applySongEdits = (t) => t;",
  "stores/albumEdits": "export const useAlbumEdits = { getState: () => ({}), subscribe: () => () => undefined };",
  "stores/settings": "export const useSettings = { getState: () => ({}) };",
};
const out = await build({
  entryPoints: [fileURLToPath(new URL("../src/stores/catalog.ts", import.meta.url))],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  logLevel: "silent",
  plugins: [
    {
      name: "stubs",
      setup(b) {
        b.onLoad({ filter: /\.(ts|tsx)$/ }, (args) => {
          const path = args.path.replace(/\\/g, "/");
          const hit = Object.entries(stubs).find(([part]) => path.endsWith(`/src/${part}.ts`));
          return hit ? { contents: hit[1], loader: "ts" } : undefined;
        });
      },
    },
  ],
});
const { useCatalog, versionsOf } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const id = "local:00112233aabbccdd";
const mine = { id, title: "Track 01", artist: "Mixtape", album: "Tape", duration: 200, thumb: "", localPath: "D:\\Music\\Track01.mp3" };

test("another device's song under this computer's local id is found by what it is or not at all, never as this computer's file", () => {
  useCatalog.setState({ base: [mine], tracks: [mine], byId: new Map([[id, mine]]), versions: new Map() });
  // This computer's own song, and a saved copy of it: its file.
  assert.deepEqual(versionsOf(mine).map((t) => t.title), ["Track 01"]);
  assert.deepEqual(versionsOf({ ...mine, thumb: "x" }).map((t) => t.title), ["Track 01"]);
  // Another computer's song at the same path: nothing here to play.
  const theirs = { id, title: "Harbour Lights", artist: "Lumen Harbor", album: "Night Ferry", duration: 245, thumb: "" };
  assert.deepEqual(versionsOf(theirs), []);
  // Under an id of its own (as the merge gives it), this computer's song finds its file by what it is.
  assert.deepEqual(versionsOf({ ...mine, id: `${id}-1a2b3c4d`, localPath: undefined }).map((t) => t.id), [id]);
});
