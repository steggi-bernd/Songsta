import assert from "node:assert/strict";
import { test, beforeEach, afterEach } from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = await build({
  stdin: { contents: `
    export { useCatalog, versionsOf } from "./src/stores/catalog";
    export { useLibrary } from "./src/stores/library";
    export { useSpotifyImport } from "./src/stores/spotifyImport";
    export { useListDatesStore, watchListDates } from "./src/lib/listDates";
    export { watchRelink } from "./src/lib/relinkSongs";
    export { watchRecoveredPlaylists } from "./src/lib/playlistRecovery";
    export { useAvailability, trackAvailable } from "./src/stores/availability";
    export { resolveLibrarySource } from "./src/lib/librarySource";
    export { mergeDuplicates } from "./src/lib/duplicates";
  `, resolveDir: root, loader: "ts" },
  bundle: true, platform: "node", format: "esm", write: false,
  plugins: [{ name: "isolate-io", setup(b) {
    b.onLoad({ filter: /[\\/]lib[\\/]persist\.ts$/ }, () => ({ loader: "ts", contents: `
      const disk = new Map();
      export const storage = { getItem: n => disk.get(n) ?? null, setItem: (n,v) => disk.set(n,v), removeItem: n => disk.delete(n) };
      export const lazyJSONStorage = () => ({ getItem: n => {const v=storage.getItem(n);return v===null?null:JSON.parse(v)}, setItem: (n,v) => storage.setItem(n,JSON.stringify(v)), removeItem: n => storage.removeItem(n) });
    ` }));
    b.onLoad({ filter: /[\\/]stores[\\/]ui\.ts$/ }, () => ({ loader: "ts", contents: `export const useUI = { getState: () => ({ toast: () => {} }) };` }));
    b.onLoad({ filter: /[\\/]lib[\\/]peerSongs\.ts$/ }, () => ({ loader: "ts", contents: `export const phoneAddressOf = () => null;` }));
  } }],
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const mp3 = { id: "local:mp3", title: "Paper Boats", artist: "Lumen Harbor", album: "Lanterns", duration: 198, trackNo: 2, thumb: "", localPath: "D:\\Music\\02.mp3", source: "local", codec: "mp3", bitrate: 320000 };
const flac = { ...mp3, id: "jf:flac", localPath: undefined, source: "jellyfin", codec: "flac", bitsPerSample: 24, sampleRate: 96000, bitrate: undefined };
let stops = [];
const realWindow = globalThis.window;
beforeEach(() => {
  globalThis.window = { setTimeout, clearTimeout, bytune: { localLibrary: async () => ({ tracks: [], folders: [] }) } };
  m.useLibrary.setState({ liked: [], playlists: [], history: [], downloads: {}, deletionSync: undefined });
  m.useSpotifyImport.setState({ entries: [], likedIds: [], recovered: {}, playlist: null, verdicts: {}, picks: {} });
  m.useListDatesStore.setState({ dates: {} });
  m.useAvailability.setState({ offlineFolders: [], jellyfin: true, subsonic: true });
  m.useCatalog.setState({ loaded: false, base: [], tracks: [], byId: new Map(), versions: new Map(), version: 0 });
});
afterEach(() => { stops.forEach(stop => stop()); stops = []; globalThis.window = realWindow; });
function catalog(all) {
  const merged = m.mergeDuplicates(all);
  m.useCatalog.setState(s => ({ loaded: true, base: merged.tracks, tracks: merged.tracks, versions: merged.versions, byId: new Map(all.map(t => [t.id, t])), version: s.version + 1 }));
}
const ids = list => list.map(t => t.id);

test("replaced server MP3 repairs likes, own and Spotify playlists, their order, dates and manual picks", () => {
  const old = { ...mp3, id: "jf:old", source: "jellyfin", localPath: undefined };
  const first = { ...mp3, id: "local:first", title: "First" };
  const last = { ...mp3, id: "local:last", title: "Last" };
  const entries = [{ title: old.title, artists: [old.artist], album: old.album, uri: "spotify:track:boats" }];
  m.useLibrary.setState({ liked: [first, old, last], playlists: [{ id: "own", name: "Own", tracks: [first, old, last], createdAt: 1 }, { id: "spotify", name: "Spotify", tracks: [last, old, first], createdAt: 1 }] });
  m.useListDatesStore.setState({ dates: { liked: { [old.id]: 123 }, own: { [old.id]: 456 }, spotify: { [old.id]: 789 } } });
  m.useSpotifyImport.setState({ likedIds: [old.id], picks: { "spotify:track:boats": old.id }, entries, recovered: { spotify: { name: "Spotify", fileName: "list.csv", entries, added: ["spotify:track:boats"] } } });
  stops.push(m.watchListDates(), m.watchRelink());
  catalog([first, flac, last]);
  assert.deepEqual(ids(m.useLibrary.getState().liked), [first.id, flac.id, last.id]);
  assert.deepEqual(ids(m.useLibrary.getState().playlists[0].tracks), [first.id, flac.id, last.id]);
  assert.deepEqual(ids(m.useLibrary.getState().playlists[1].tracks), [last.id, flac.id, first.id]);
  assert.equal(m.useListDatesStore.getState().dates.liked[flac.id], 123);
  assert.equal(m.useListDatesStore.getState().dates.own[flac.id], 456);
  assert.equal(m.useListDatesStore.getState().dates.spotify[flac.id], 789);
  assert.equal(m.useSpotifyImport.getState().picks["spotify:track:boats"], flac.id);
  assert.deepEqual(m.useSpotifyImport.getState().likedIds, [flac.id]);
  assert.ok(m.useLibrary.getState().deletionSync.deletes[JSON.stringify(["tracks", "own", old.id])], "sync records the old membership deletion");
});

test("stale entries arriving after the catalog loaded are repaired; deleted playlist membership stays deleted", () => {
  catalog([flac]);
  stops.push(m.watchRelink());
  m.useLibrary.setState({ liked: [mp3], playlists: [{ id: "p", name: "P", createdAt: 0, tracks: [mp3] }] });
  assert.deepEqual(ids(m.useLibrary.getState().liked), [flac.id]);
  assert.deepEqual(ids(m.useLibrary.getState().playlists[0].tracks), [flac.id]);
  m.useLibrary.getState().removeFromPlaylist("p", flac.id);
  catalog([flac]);
  assert.deepEqual(m.useLibrary.getState().playlists[0].tracks, []);
});

test("best reachable quality plays; offline or failed server falls back to local MP3, then recovers", async () => {
  catalog([mp3, flac]);
  const tried = [];
  window.bytune.localTrackUrl = async id => { tried.push(id); return "http://test/" + id; };
  assert.equal((await m.resolveLibrarySource(mp3)).version.id, flac.id);
  assert.equal((await m.resolveLibrarySource(flac, new Set([flac.id]))).version.id, mp3.id, "a stream that fails after URL resolution falls back too");
  m.useAvailability.setState({ jellyfin: false });
  tried.length = 0;
  assert.ok(m.trackAvailable(flac));
  assert.equal((await m.resolveLibrarySource(flac)).version.id, mp3.id);
  assert.deepEqual(tried, [mp3.id], "an offline server isn't contacted");
  m.useAvailability.setState({ jellyfin: null });
  window.bytune.localTrackUrl = async id => { tried.push(id); if (id === flac.id) throw new Error("server unavailable"); return "http://local"; };
  assert.equal((await m.resolveLibrarySource(flac)).version.id, mp3.id);
  m.useAvailability.setState({ jellyfin: true });
  window.bytune.localTrackUrl = async id => "http://test/" + id;
  assert.equal((await m.resolveLibrarySource(flac)).version.id, flac.id);
});

test("saved queues with vanished IDs resolve current copies without replaying a stale file", async () => {
  const old = { ...mp3, id: "jf:old", source: "jellyfin", localPath: undefined };
  catalog([mp3, flac]);
  m.useAvailability.setState({ jellyfin: false });
  const tried = [];
  window.bytune.localTrackUrl = async id => { tried.push(id); return "http://local"; };
  assert.deepEqual(ids(m.versionsOf(old)), [flac.id, mp3.id]);
  assert.ok(m.trackAvailable(old));
  assert.equal((await m.resolveLibrarySource(old)).version.id, mp3.id);
  assert.deepEqual(tried, [mp3.id]);
});

test("equal lossless quality prefers local even if compressed FLAC sizes differ", () => {
  const local = { ...flac, id: "local:flac", source: "local", localPath: "D:\\Music\\02.flac", bitrate: 800000 };
  const server = { ...flac, bitrate: 1400000 };
  catalog([server, local]);
  assert.deepEqual(ids(m.versionsOf(server)), [local.id, server.id]);
});

test("Spotify auto-completion notices a replacement with unchanged catalog size", async () => {
  const old = { ...mp3, id: "jf:old", source: "jellyfin", localPath: undefined };
  const entry = { title: old.title, artists: [old.artist], album: old.album, uri: "spotify:track:boats" };
  catalog([old]);
  m.useLibrary.setState({ playlists: [{ id: "p", name: "P", createdAt: 0, tracks: [old] }] });
  m.useSpotifyImport.setState({ recovered: { p: { name: "P", fileName: "P.csv", entries: [entry], added: [entry.uri] } } });
  stops.push(m.watchRecoveredPlaylists());
  await new Promise(resolve => setTimeout(resolve, 1250));
  catalog([flac]);
  await new Promise(resolve => setTimeout(resolve, 1250));
  assert.deepEqual(ids(m.useLibrary.getState().playlists[0].tracks), [flac.id]);
});
