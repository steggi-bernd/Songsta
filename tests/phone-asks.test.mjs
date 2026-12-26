// What a car, the widget and the notification ask of the phone app (mobile/src/asks.ts): the car's lists
// (carList.ts), what a spoken name means (askedFor.ts), and that what's asked goes the app's usual way.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const phone = fileURLToPath(new URL("../mobile/src/", import.meta.url));
const store = (name) => `const make = (state) => { const subs = new Set(); return { getState: () => state, setState(next) { const before = { ...state }; Object.assign(state, next); for (const f of [...subs]) f(state, before); }, subscribe(f) { subs.add(f); return () => subs.delete(f); } }; };
  export const ${name} = (globalThis.__stores ??= {}).${name} ??= make({});`;
const stubs = {
  "stores/library": `${store("useLibrary")} export const likedSongIds = (favorites) => favorites;`,
  "stores/playlists": `${store("usePlaylists")} export const playlistTracks = (p) => p.tracks;`,
  "stores/played": `${store("usePlayed")} export const playedSince = (at, since) => Object.keys(at).filter((k) => at[k] >= since).sort((a, b) => at[b] - at[a]);`,
  "stores/downloads": store("useDownloads"),
  "stores/connection": store("useConnection"),
  "stores/albumEdits": store("useAlbumEdits"),
  "stores/settings": store("useSettings"),
  "stores/session": `${store("useSession")} export const here = (x) => x.replace("http://home", "http://now");`,
  "stores/localMusic": store("useLocalMusic"),
  "stores/player": `${store("usePlayer")}
    export const canPlayNow = () => globalThis.__stores.useConnection.getState().reach === "offline" ? (t) => !!globalThis.__stores.useDownloads.getState().kept[t.id] : () => true;
    export const switchOutput = (...a) => { globalThis.__did.push(["switchOutput", ...a]); globalThis.__stores.usePlayer.setState({ remote: null, device: null }); };`,
  "stores/rooms": `export const leaveAllRooms = () => globalThis.__did.push(["leaveAllRooms"]);`,
  "stores/zones": `export const leaveSpeakers = () => { globalThis.__did.push(["leaveSpeakers"]); globalThis.__stores.usePlayer.setState({ device: null }); };`,
  jellyfin: `export const artistPhotoUrl = (s, id) => "http://home/Items/" + id + "/Images/Primary?maxWidth=600";`,
  addresses: `export const withoutServer = (x) => x.replace(/^http:\\/\\/[^/]+/, "");`,
};
const out = await build({
  stdin: { contents: `export * from "./asks"; export * from "./carList"; export { whatWasAskedFor } from "./askedFor"; export { setLanguage } from "../../src/lib/i18n";`, resolveDir: phone, loader: "ts" },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
  plugins: [
    {
      name: "stubs",
      setup(b) {
        b.onResolve({ filter: /media3-player$/ }, () => ({ path: "media3", namespace: "stub" }));
        b.onLoad({ filter: /^media3$/, namespace: "stub" }, () => ({
          contents: `export default new Proxy({}, { get: (_, name) => name === "addListener" ? (event, fn) => { (globalThis.__listeners ??= {})[event] = fn; } : async (...args) => { globalThis.__native.push([name, ...args]); } });`,
          loader: "js",
        }));
        for (const [name, contents] of Object.entries(stubs)) {
          b.onLoad({ filter: new RegExp(`[\\\\/]mobile[\\\\/]src[\\\\/]${name.replace("/", "[\\\\/]")}\\.ts$`) }, () => ({ contents, resolveDir: phone, loader: "ts" }));
        }
      },
    },
  ],
});
globalThis.__native = [];
globalThis.__did = [];
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const stores = globalThis.__stores;
const native = (name) => globalThis.__native.filter(([n]) => n === name).map(([, ...args]) => args);

const song = (id, title, artist, album) => ({ id, title, artist, album, duration: 200, thumb: `http://home/Items/${album.replace(/\W/g, "")}/Images/Primary?maxWidth=600` });
const FERRY = [song("f1", "Night Ferry", "Lumen Harbor", "Night Ferry"), song("f2", "Undertow", "Lumen Harbor", "Night Ferry"), song("f3", "Lanterns", "Lumen Harbor", "Night Ferry")];
const GLASS = [song("g1", "Glasshouse", "Mira Kestrel", "Glasshouse Summer"), song("g2", "Undertow", "Mira Kestrel", "Glasshouse Summer")];
const albumOf = (tracks, addedAt) => ({ key: `${tracks[0].artist}|${tracks[0].album}`.toLowerCase(), title: tracks[0].album, artist: tracks[0].artist, thumb: tracks[0].thumb, tracks, addedAt });
const artistOf = (name, tracks) => ({ name, trackCount: tracks.length, albumCount: 1, thumb: tracks[0].thumb });

function library(albums, more = {}) {
  const tracks = albums.flatMap((a) => a.tracks);
  const names = [...new Set(tracks.map((t) => t.artist))];
  stores.useLibrary.setState({
    loaded: true,
    tracks,
    byId: new Map(tracks.map((t) => [t.id, t])),
    albums,
    artists: names.map((n) => artistOf(n, tracks.filter((t) => t.artist === n))),
    mixes: [{ id: "onrepeat", title: "On repeat", tracks: tracks.slice(0, 2) }],
    favorites: new Set(["f2"]),
    data: { counts: { f2: { plays: 9 }, g2: { plays: 2 } }, favorites: ["f2"], artistIds: { "mira kestrel": "77" }, hashes: {} },
    toggleFavorite: (t) => globalThis.__did.push(["toggleFavorite", t.id]),
    ...more,
  });
}

function fresh() {
  globalThis.__native.length = 0;
  globalThis.__did.length = 0;
  library([albumOf(FERRY, 5), albumOf(GLASS, 9)]);
  stores.usePlaylists.setState({ playlists: [{ id: "p1", name: "Tape Deck", tracks: [FERRY[2], GLASS[0]] }, { id: "p2", name: "Empty", tracks: [] }], folders: [] });
  stores.usePlayed.setState({ at: { "playlist:p1": 20, "album:lumen harbor|night ferry": 30, "artist:mira kestrel": 10 }, homeSince: 1 });
  stores.useDownloads.setState({ kept: {}, covers: {} });
  stores.useConnection.setState({ reach: "home" });
  stores.useAlbumEdits.setState({ covers: {} });
  stores.useSettings.setState({ libraryGroups: [] });
  stores.useSession.setState({ session: { token: "x", server: "http://now" }, ready: true });
  stores.useLocalMusic.setState({ withoutServer: false, addingServer: false, restored: true });
  const did = (name) => (...a) => globalThis.__did.push([name, ...a]);
  stores.usePlayer.setState({
    queue: [],
    index: 0,
    playWhenReady: false,
    remote: null,
    device: null,
    shuffle: false,
    repeat: "off",
    playAll: (tracks, title, shuffle, source) => globalThis.__did.push(["playAll", tracks.map((t) => t.id).join(" "), title, shuffle, source]),
    playTracks: (tracks, at, title, shuffle, source) => globalThis.__did.push(["playTracks", tracks.map((t) => t.id).join(" "), at, title, shuffle, source]),
    shuffleEverything: did("shuffleEverything"),
    toggle: did("toggle"),
    takeHere: did("takeHere"),
    toggleShuffle: did("toggleShuffle"),
    cycleRepeat: did("cycleRepeat"),
    next: did("next"),
    previous: did("previous"),
  });
}
beforeEach(fresh);

fresh();
m.listenForAsks();
/** Asked as Android passes it on; what came back. */
function ask(kind, value = "") {
  globalThis.__listeners.onAsk({ id: 7, kind, value });
  const [id, text] = native("askAnswer").pop();
  assert.equal(id, 7);
  return JSON.parse(text);
}
const titles = (rows) => rows.map((r) => r.title);

/* ----------------------------------------------------------------- names */

const NAMES = [
  { kind: "liked", name: "Liked Songs", it: "liked" },
  { kind: "playlist", name: "Tape Deck", it: "playlist tape deck" },
  { kind: "playlist", name: "Die Besten", it: "playlist die besten" },
  { kind: "artist", name: "Lumen Harbor", it: "artist lumen harbor" },
  { kind: "artist", name: "Die Ärzte", it: "artist die aerzte" },
  { kind: "artist", name: "Björk", it: "artist bjoerk" },
  { kind: "album", name: "Night Ferry", by: "Lumen Harbor", it: "album night ferry" },
  { kind: "album", name: "Glasshouse Summer", by: "Mira Kestrel", it: "album glasshouse summer" },
  { kind: "album", name: "Lumen Harbor", by: "Lumen Harbor", it: "album lumen harbor" },
  { kind: "song", name: "Night Ferry", by: "Lumen Harbor", it: "song night ferry" },
  { kind: "song", name: "Undertow", by: "Lumen Harbor", plays: 9, it: "song undertow lumen" },
  { kind: "song", name: "Undertow", by: "Mira Kestrel", plays: 2, it: "song undertow mira" },
  { kind: "song", name: "Simon & Friends", by: "Mira Kestrel", it: "song simon" },
];
const means = (words) => m.whatWasAskedFor(words, NAMES)?.it ?? null;

test("a name said in the car finds what's called that, whatever stands around it", () => {
  assert.equal(means("Tape Deck"), "playlist tape deck");
  assert.equal(means("spiel Tape Deck bitte"), "playlist tape deck");
  assert.equal(means("Spiele die Playlist Tape Deck auf Songsta"), "playlist tape deck");
  assert.equal(means("play my Tape Deck playlist"), "playlist tape deck");
  assert.equal(means("Musik von Lumen Harbor"), "artist lumen harbor");
  assert.equal(means("glasshouse summer"), "album glasshouse summer");
  assert.equal(means("glass house summer"), "album glasshouse summer", "said in one word or two");
  assert.equal(means("Simon and Friends"), "song simon");
});

test("names that begin like the words around them, and ones with accents", () => {
  assert.equal(means("Die Ärzte"), "artist die aerzte");
  assert.equal(means("spiel die ärzte"), "artist die aerzte");
  assert.equal(means("spiel die besten"), "playlist die besten");
  assert.equal(means("bjork"), "artist bjoerk");
});

test("an album and a song of one name: the album, unless the song was asked for; an artist before the album of that name", () => {
  assert.equal(means("Night Ferry"), "album night ferry");
  assert.equal(means("den Song Night Ferry"), "song night ferry");
  assert.equal(means("das Album Night Ferry von Lumen Harbor"), "album night ferry");
  assert.equal(means("Lumen Harbor"), "artist lumen harbor");
  assert.equal(means("das Album Lumen Harbor"), "album lumen harbor");
});

test("two songs of one name: the one by the artist said, else the one heard more", () => {
  assert.equal(means("Undertow"), "song undertow lumen");
  assert.equal(means("Undertow von Mira Kestrel"), "song undertow mira");
  assert.equal(means("undertow by mira kestrel"), "song undertow mira");
  assert.equal(means("Mira Kestrel Undertow"), "song undertow mira");
});

test("liked songs in either language; and nothing for a name nobody has", () => {
  assert.equal(means("meine Lieblingssongs"), "liked");
  assert.equal(means("play my liked songs"), "liked");
  assert.equal(means("Helene Fischer"), null);
  assert.equal(means(""), null);
});

/* ----------------------------------------------------------------- lists */

test("the car's pages: Home plays at a tap, the others open, and every id comes back to the same thing", () => {
  assert.deepEqual(ask("list", "root").map((r) => [r.id, r.opens]), [["home", true], ["playlists", true], ["albums", true], ["artists", true]]);
  const home = ask("list", "home");
  assert.equal(home[0].id, "everything");
  assert.deepEqual(home.filter((r) => r.group === "Recently played").map((r) => r.title), ["Night Ferry", "Tape Deck", "Mira Kestrel", "On repeat", "Glasshouse Summer"], "played last first, then filled up");
  assert.ok(home.every((r) => r.plays && !r.opens));
  const [ferry] = ask("list", "albums").filter((r) => r.title === "Night Ferry");
  assert.ok(ferry.opens && !ferry.plays);
  assert.deepEqual(titles(ask("list", ferry.id)), ["Shuffle", "Night Ferry", "Undertow", "Lanterns"]);
  for (const row of [...home, ferry]) assert.equal(ask("row", row.id)[0]?.id, row.id);
  assert.deepEqual(ask("row", "play/album%3Agone"), []);
});

test("a playlist with nothing in it stays out, a group is a folder, and what's in the group doesn't stand beside it", () => {
  stores.useSettings.setState({ libraryGroups: [{ id: "g", name: "Road", items: ["playlist:p1", "album:lumen harbor|night ferry"] }] });
  const rows = ask("list", "playlists");
  assert.deepEqual(titles(rows), ["Liked Songs", "Road", "On repeat"]);
  assert.deepEqual(titles(ask("list", rows[1].id)), ["Tape Deck", "Night Ferry"]);
});

test("pictures: where the server answers now and small, a kept one from the phone, a photo of the artist, a drawn heart", () => {
  const [ferry] = ask("list", "albums").filter((r) => r.title === "Night Ferry");
  assert.deepEqual(ferry.pictures, ["http://now/Items/NightFerry/Images/Primary?maxWidth=320"]);
  stores.useDownloads.setState({ covers: { "/Items/NightFerry/Images/Primary?maxWidth=600": "file:///covers/1.jpg" } });
  assert.deepEqual(ask("list", "albums").find((r) => r.title === "Night Ferry").pictures, ["file:///covers/1.jpg"]);
  assert.deepEqual(ask("list", "artists").find((r) => r.title === "Mira Kestrel").pictures, ["http://now/Items/77/Images/Primary?maxWidth=320"]);
  assert.deepEqual(ask("list", "playlists")[0].pictures, ["heart"]);
});

test("many albums stand behind their letters, the new ones before them", () => {
  const many = Array.from({ length: 60 }, (_, i) => albumOf([song(`s${i}`, `T${i}`, `Artist ${i}`, `${String.fromCharCode(65 + (i % 20))} album ${i}`)], i));
  library(many);
  const rows = ask("list", "albums");
  assert.equal(rows.filter((r) => r.group === "Recently added").length, 10);
  assert.equal(rows[0].title, "T album 59");
  const letters = rows.filter((r) => r.group === "A–Z");
  assert.equal(letters.length, 20);
  assert.deepEqual([letters[0].title, letters[0].line, letters[0].pictures], ["A", "3 albums", ["letter:A"]]);
  assert.deepEqual(titles(ask("list", letters[0].id)), ["A album 0", "A album 20", "A album 40"]);
});

test("without a way to the server only what's on the phone stands there, and the car says why when nothing is", () => {
  stores.useConnection.setState({ reach: "offline" });
  assert.deepEqual(titles(ask("list", "albums")), ["Your server is out of reach, and this isn't downloaded"]);
  stores.useDownloads.setState({ kept: { f2: { file: "x" } } });
  const [album] = ask("list", "albums");
  assert.equal(album.title, "Night Ferry");
  assert.deepEqual(titles(ask("list", album.id)), ["Shuffle", "Undertow"]);
  assert.ok(ask("list", "playlists").some((r) => r.title === "Downloads"));
});

test("nobody signed in yet: the car hears that the phone comes first", () => {
  library([]);
  stores.useSession.setState({ session: null });
  assert.deepEqual(titles(ask("list", "home")), ["Set up Songsta on your phone first"]);
});

/* ----------------------------------------------------------------- playing */

test("a tap plays by the app's own rules: a list as a whole, a song with its list, everything", () => {
  ask("play", "play/album%3Alumen%20harbor%7Cnight%20ferry");
  ask("play", "shuffle/playlist%3Ap1");
  ask("play", "song/liked/f2");
  ask("play", "everything");
  assert.deepEqual(globalThis.__did.filter(([n]) => n !== "leaveAllRooms"), [
    ["playAll", "f1 f2 f3", "Night Ferry", undefined, "album:lumen harbor|night ferry"],
    ["playAll", "f3 g1", "Tape Deck", true, "playlist:p1"],
    ["playTracks", "f2", 0, "Liked Songs", false, "liked"],
    ["shuffleEverything"],
  ]);
});

test("a song found by searching plays with the other finds behind it", () => {
  const finds = ask("find", "undertow");
  const songs = finds.filter((r) => r.kind === "song");
  assert.deepEqual(songs.map((r) => r.line), ["Lumen Harbor", "Mira Kestrel"]);
  ask("play", songs[1].id);
  assert.deepEqual(globalThis.__did.pop(), ["playTracks", "f2 g2", 1, "Search", false, null]);
});

test("from the car it plays on this phone: another device pauses first, speakers at home are let go", () => {
  stores.usePlayer.setState({ remote: { id: "pc" } });
  ask("play", "everything");
  assert.deepEqual(globalThis.__did, [["leaveAllRooms"], ["switchOutput", null, false], ["shuffleEverything"]]);
  globalThis.__did.length = 0;
  stores.usePlayer.setState({ device: { id: "denon" } });
  ask("play", "everything");
  assert.deepEqual(globalThis.__did, [["leaveAllRooms"], ["leaveSpeakers"], ["shuffleEverything"]]);
});

test("said to the car: a name plays, just play goes on, and an unknown name is answered in words", () => {
  assert.equal(ask("say", "Undertow von Mira Kestrel"), null);
  assert.deepEqual(globalThis.__did.pop(), ["playTracks", "g2", 0, "Undertow", false, undefined]);
  stores.usePlayer.setState({ queue: FERRY });
  ask("say", "");
  assert.deepEqual(globalThis.__did.pop(), ["toggle"]);
  globalThis.__did.length = 0;
  assert.deepEqual(ask("say", " Helene Fischer "), { problem: "Nothing in your library is called “Helene Fischer”" });
  assert.deepEqual(globalThis.__did, [], "and what plays goes on, wherever it is");
});

test("play with nothing in the queue starts the library, and brings another device's music here", () => {
  ask("resume");
  assert.deepEqual(globalThis.__did.pop(), ["shuffleEverything"]);
  stores.usePlayer.setState({ remote: { id: "pc" }, queue: FERRY });
  ask("resume");
  assert.deepEqual(globalThis.__did.pop(), ["takeHere"]);
  // Playing already: another play doesn't pause it.
  stores.usePlayer.setState({ remote: null, playWhenReady: true });
  globalThis.__did.length = 0;
  ask("resume");
  assert.deepEqual(globalThis.__did, []);
});

test("the widget's buttons: play and pause, the heart for the song on now, a tile where the music is", () => {
  stores.usePlayer.setState({ queue: FERRY, index: 1, playWhenReady: true });
  ask("button", "toggle");
  ask("button", "like");
  ask("button", "next");
  stores.usePlayer.setState({ device: { id: "denon" } });
  ask("tile", "playlist:p1");
  assert.deepEqual(globalThis.__did, [["toggle"], ["toggleFavorite", "f2"], ["next"], ["playAll", "f3 g1", "Tape Deck", undefined, "playlist:p1"]], "on a speaker at home a tile plays there");
  stores.usePlayer.setState({ device: null, remote: { id: "pc" }, playWhenReady: true });
  globalThis.__did.length = 0;
  ask("button", "toggle");
  ask("tile", "playlist:p1");
  assert.deepEqual(globalThis.__did.map(([n]) => n), ["takeHere", "switchOutput", "playAll"], "another device's music comes here");
});

test("something wrong inside still gets an answer: a car waits for one", () => {
  const warn = console.warn;
  console.warn = () => undefined;
  stores.useLibrary.setState({ artists: null });
  assert.equal(ask("list", "artists"), null);
  console.warn = warn;
});

/* ----------------------------------------------------------------- what shows outside */

test("what's on now is said when it changes, once, and another device's music stands still", async () => {
  await null;
  globalThis.__native.length = 0;
  stores.usePlayer.setState({ queue: FERRY, index: 1 });
  stores.usePlayer.setState({ playWhenReady: true });
  await null;
  stores.usePlayer.setState({ positionMs: 500 });
  await null;
  let said = native("outsideNow").map(([text]) => JSON.parse(text));
  assert.equal(said.length, 1);
  assert.deepEqual([said[0].song.title, said[0].playing, said[0].own, said[0].liked], ["Undertow", true, true, true]);
  stores.usePlayer.setState({ remote: { id: "pc" } });
  await null;
  said = native("outsideNow").map(([text]) => JSON.parse(text));
  assert.deepEqual([said.at(-1).playing, said.at(-1).own], [false, false]);
  assert.equal(said.at(-1).empty, false);
  // Signed out: nothing to play, so the widget opens the app instead.
  stores.usePlayer.setState({ remote: null, queue: [] });
  library([]);
  await null;
  said = native("outsideNow").map(([text]) => JSON.parse(text));
  assert.deepEqual([said.at(-1).song, said.at(-1).empty], [null, true]);
});

test("the widget's tiles follow what was played last", async () => {
  stores.usePlayed.setState({ at: { ...stores.usePlayed.getState().at, "artist:mira kestrel": 99 } });
  await null;
  const tiles = JSON.parse(native("outsideTiles").at(-1)[0]);
  assert.deepEqual(tiles.map((t) => t.key), ["artist:mira kestrel", "album:lumen harbor|night ferry", "playlist:p1", "mix:onrepeat"]);
});
