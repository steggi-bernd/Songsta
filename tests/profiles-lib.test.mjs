// Profiles in the apps (src/lib/profiles.ts, 2026-11-28): a profile read safely, its initial and colour,
// a first name from the device's, the home as the service says it, how a person is doing, what a pairing
// shows first, and the mixes two people make together. Also where a song of another device is
// (src/lib/songPlace.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export * from "./profiles"; export * from "./songPlace";`, resolveDir: fileURLToPath(new URL("../src/lib/", import.meta.url)), loader: "ts" },
  bundle: true,
  format: "esm",
  write: false,
  logLevel: "silent",
  loader: { ".json": "json" },
});
const P = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const song = (id, title, artist = "Lumen Harbor", album = "Night Ferry") => ({ id, title, artist, album, duration: 200 });

test("a profile: read safely, a colour of its own, the initial of its name", () => {
  // The loud teal of before reads as the calmer one of 2026-12-04.
  assert.deepEqual(P.readProfileDoc({ name: "  Lea ", color: "#2DD4BF", updatedAt: 5 }), { name: "Lea", color: "#7fb8ae", updatedAt: 5 });
  assert.equal(P.readProfileDoc({ name: "" }), null);
  assert.equal(P.readProfileDoc(null), null);
  // A colour that isn't one: the name's own, the same each time.
  const odd = P.readProfileDoc({ name: "Sam", color: "red" });
  assert.equal(odd.color, P.colorFor("Sam"));
  assert.ok(P.PROFILE_COLORS.includes(odd.color));
  assert.equal(P.readProfileDoc({ name: "x".repeat(60) }).name.length, P.MAX_PROFILE_NAME);
  assert.equal(P.initialOf("émile"), "É");
  assert.equal(P.initialOf("mara"), "M");
  assert.equal(P.rgbTriplet("#a78bfa"), "167 139 250");
});

test("a first name from the device's: a person's name when it says one, else You", () => {
  assert.equal(P.nameFromDevice("Maras PC"), "Mara");
  assert.equal(P.nameFromDevice("Lea's Pixel"), "Lea");
  assert.equal(P.nameFromDevice("Sams-Laptop"), "Sam");
  for (const plain of ["DESKTOP-4KQ1A2", "Pixel 8", "Atlas-v2", "", "sdk_gphone64_x86_64"]) assert.equal(P.nameFromDevice(plain), "You", plain);
  assert.equal(P.nameFromDevice("Küche"), "Küche");
});

test("the home as the service says it: everybody, a name for a profile without one, devices read", () => {
  const home = P.readHome({
    id: "h1",
    self: "a".repeat(32),
    invites: true,
    profiles: [
      { id: "a".repeat(32), self: true, profile: { name: "Mara", color: "#a78bfa" }, devices: [], playlists: 3, likes: 16 },
      { id: "b".repeat(32), self: false, profile: null, devices: [{ id: "phone-lea", updatedAt: 10, name: "Leas Pixel", kind: "phone", playing: true, track: { id: "jf:1", title: "Citrus", artist: "Mira Kestrel" } }, { name: "no id" }], playlists: 4, likes: 42 },
    ],
  });
  assert.equal(home.invites, true);
  assert.equal(home.profiles[1].profile.name, "Lea");
  assert.equal(home.profiles[1].devices.length, 1);
  assert.equal(home.profiles[1].devices[0].kind, "phone");
  assert.deepEqual(P.othersAtHome(home).map((p) => p.id), ["b".repeat(32)]);
  // Without this person in it, it's no answer to trust.
  assert.equal(P.readHome({ self: "c".repeat(32), profiles: [] }), null);
});

test("how a person is doing: what plays where, a device that's on, or not around", () => {
  const now = 1_000_000;
  const person = (devices) => ({ id: "x", self: false, profile: { name: "Lea", color: "#2dd4bf" }, devices, playlists: 0, likes: 0 });
  assert.deepEqual(P.presenceOf(person([{ id: "p", updatedAt: now - 5000, name: "Leas Pixel", playing: true, track: { id: "1", title: "Citrus", artist: "" } }]), now), { line: "Listening on Leas Pixel", around: true, playing: true });
  assert.deepEqual(P.presenceOf(person([{ id: "p", updatedAt: now - 5000, name: "Leas Pixel", playing: false, track: null }]), now), { line: "Leas Pixel is on", around: true, playing: false });
  assert.deepEqual(P.presenceOf(person([{ id: "p", updatedAt: now - 10 * 60_000, name: "Leas Pixel", playing: true, track: { id: "1", title: "Citrus", artist: "" } }]), now), { line: "Not around right now", around: false, playing: false });
});

test("what a pairing shows first: playlists side by side, liked songs once each, histories added up", () => {
  const owner = P.readOwnerSummary({ profile: { name: "Mara" }, playlists: 3, likes: 3, listens: 2140, songs: 72, likeKeys: ["lumen harbor|paper boats", "vela moss|kitchen radio", "juno ferrar|giverny"] });
  const preview = P.pairingPreview({ playlists: 2, likes: [song("p1", "Paper Boats"), song("p2", "Citrus", "Mira Kestrel")], listens: 620, songs: 41 }, owner);
  assert.deepEqual(preview.playlists, { mine: 2, theirs: 3, together: 5, both: 0 });
  assert.deepEqual(preview.likes, { mine: 2, theirs: 3, together: 4, both: 1 });
  assert.deepEqual(preview.listens, { mine: 620, theirs: 2140, together: 2760, both: 0 });
  assert.equal(preview.songs.together, 113);
  assert.equal(P.readOwnerSummary(null), null);
});

test("listening together: in turn from both, each song once, only what plays here", () => {
  const mine = [song("a", "One"), song("b", "Two"), song("c", "Three")];
  const theirs = [song("x", "Ten", "Vela Moss"), song("b2", "Two"), song("y", "Eleven", "Vela Moss"), song("z", "Twelve", "Vela Moss")];
  // "Two" is the same song on both sides (same artist and title): it comes once.
  assert.deepEqual(P.inTurn(mine, theirs).map((t) => t.id), ["a", "x", "b", "y", "c", "z"]);
  assert.deepEqual(P.inTurn(mine, theirs, (t) => t.id !== "y").map((t) => t.id), ["a", "x", "b", "z", "c"]);
  assert.equal(P.inTurn(mine, theirs, () => true, 3).length, 3);
});

test("songs both like: liked by both, or liked by one and much played by the other", () => {
  const mine = [song("a", "One"), song("b", "Two"), song("c", "Three")];
  const theirs = [song("b9", "Two"), song("q", "Four", "Vela Moss")];
  const theirTop = [song("c", "Three")];
  const myTop = [song("q", "Four", "Vela Moss")];
  assert.deepEqual(P.bothLike(mine, theirs, theirTop, myTop).map((t) => t.id), ["b", "c", "q"]);
  assert.deepEqual(P.bothLike(mine, [], [], []), []);
});

test("a song of another device in a list: from there, only there, or away since when", () => {
  const now = new Date(2026, 10, 28, 15, 0).getTime();
  const device = (around, seenAt) => ({ name: "Pixel 8", around, seenAt });
  assert.equal(P.elsewhereLine(null, false, now), "On another device");
  assert.equal(P.elsewhereLine(device(true, now), true, now), "From Pixel 8");
  assert.equal(P.elsewhereLine(device(true, now), false, now), "Only on Pixel 8");
  // The time as the interface's language writes it: 14:20, or 02:20 PM.
  assert.match(P.elsewhereLine(device(false, new Date(2026, 10, 28, 14, 20).getTime()), false, now), /^Pixel 8 · away since (14.?20|0?2.?20\s?PM)$/i);
  assert.match(P.elsewhereLine(device(false, new Date(2026, 10, 25, 9, 0).getTime()), false, now), /^Pixel 8 · away since .*25/);
  const list = [{ id: 1, here: true }, { id: 2, here: false }, { id: 3, here: true }];
  const playable = (t) => t.here;
  const elsewhere = (t) => !t.here;
  assert.deepEqual(P.byPlace(list, "all", playable, elsewhere).map((t) => t.id), [1, 2, 3]);
  assert.deepEqual(P.byPlace(list, "playable", playable, elsewhere).map((t) => t.id), [1, 3]);
  assert.deepEqual(P.byPlace(list, "elsewhere", playable, elsewhere).map((t) => t.id), [2]);
  assert.deepEqual(P.placeFilterLabels(list, playable, elsewhere, "Pixel 8"), { all: "All · 3", playable: "Playable · 2", elsewhere: "Only on Pixel 8 · 1" });
});

test("Liked Songs with another device's own songs: each after the song it follows, liked here as it stands", () => {
  const key = (id) => id.replace(/^jf:/, "");
  const t = (id) => ({ id });
  const ids = (list) => list.map((x) => x.id);
  const phoneOnly = (x) => x.id.startsWith("phone:");
  // The shared order: a phone song first, one between, one after the last; one song liked here not in it yet.
  const liked = [t("new"), t("a"), t("b"), t("c")];
  const order = [t("phone:1"), t("a"), t("phone:2"), t("b"), t("c"), t("phone:3"), t("phone:3")];
  assert.deepEqual(ids(P.withLikesElsewhere(liked, order, key, phoneOnly)), ["new", "phone:1", "a", "phone:2", "b", "c", "phone:3"]);
  // A song of the order that isn't only elsewhere (unliked here meanwhile) stays out; so do keys liked here.
  assert.deepEqual(ids(P.withLikesElsewhere([t("a")], [t("jf:a"), t("x"), t("phone:9")], key, phoneOnly)), ["a", "phone:9"]);
  // Nothing from elsewhere: the list as it is; nothing liked here: the other device's songs alone.
  assert.deepEqual(ids(P.withLikesElsewhere(liked, [t("a"), t("b")], key, phoneOnly)), ["new", "a", "b", "c"]);
  assert.deepEqual(ids(P.withLikesElsewhere([], order, key, phoneOnly)), ["phone:1", "phone:2", "phone:3"]);
});

test("the home asked afresh: lists kept only for those still in it, a visit to somebody gone ends", () => {
  const home = (...ids) => P.readHome({ self: "a".repeat(32), profiles: [{ id: "a".repeat(32), self: true, profile: { name: "Mara" } }, ...ids.map((id) => ({ id, self: false, profile: { name: id.slice(0, 3) } }))] });
  const [lea, sam] = ["b".repeat(32), "c".repeat(32)];
  const others = { [lea]: { lists: 4 }, [sam]: { lists: 2 } };
  // Lea left: her lists go, and so does the visit to her.
  assert.deepEqual(P.keepAtHome(home(sam), others, lea), { others: { [sam]: { lists: 2 } }, guest: null });
  // Visiting Sam, who stays.
  assert.deepEqual(P.keepAtHome(home(lea, sam), others, sam), { others, guest: sam });
  // In no home with anybody any more: nothing of anybody's.
  assert.deepEqual(P.keepAtHome(home(), others, null), { others: {}, guest: null });
});

test("what a pairing shows of a large collection: the count the answer gives, past the keys it names", () => {
  const keys = Array.from({ length: P.MAX_LIKE_KEYS }, (_, i) => `artist|song ${i}`);
  const owner = P.readOwnerSummary({ profile: { name: "Mara" }, playlists: 0, likes: 6200, listens: 0, likeKeys: keys });
  const preview = P.pairingPreview({ playlists: 0, likes: [], listens: 0, songs: 0 }, owner);
  assert.deepEqual(preview.likes, { mine: 0, theirs: 6200, together: 6200, both: 0 });
  // Fewer than the keys can hold: counted from the keys, a song liked twice once.
  const small = P.readOwnerSummary({ likes: 3, likeKeys: ["a|x", "a|x", "b|y"] });
  assert.equal(P.pairingPreview({ playlists: 0, likes: [], listens: 0, songs: 0 }, small).likes.theirs, 2);
});

test("songs both like, and in turn: a studio take and a concert one of the same title are two songs (Codex, 2026-11-30)", () => {
  const studio = { id: "jf:studio", title: "Paper Boats", artist: "Lumen Harbor", album: "Lanterns", duration: 180 };
  const live = { id: "jf:live", title: "Paper Boats", artist: "Lumen Harbor", album: "Live at the Pier", duration: 320 };
  const again = { id: "local:mine", title: "Paper Boats", artist: "Lumen Harbor", album: "Lanterns", duration: 181 };
  assert.deepEqual(P.bothLike([studio], [live]), []);
  assert.deepEqual(P.bothLike([studio], [again]).map((t) => t.id), ["jf:studio"]);
  assert.deepEqual(P.inTurn([studio], [live]).map((t) => t.id), ["jf:studio", "jf:live"]);
  assert.deepEqual(P.inTurn([studio], [again]).map((t) => t.id), ["jf:studio"]);
});

test("protection as the service says it, and a change to another person's playlist with the versions their devices merge by", async () => {
  assert.equal(P.readProtectView(null), null);
  const view = P.readProtectView({ password: true, setAt: 5, readLock: true, othersEdit: false, grants: [{ id: "a".repeat(16), device: "phone-mia", name: "Mias Phone", at: 9, profile: { name: "Mia", color: "#fbbf24" } }, { nope: 1 }] });
  assert.deepEqual({ password: view.password, readLock: view.readLock, grants: view.grants.map((g) => [g.name, g.profile.name]) }, { password: true, readLock: true, grants: [["Mias Phone", "Mia"]] });
  const home = P.readHome({ self: "a".repeat(32), profiles: [{ id: "a".repeat(32), self: true, profile: { name: "Du" } }, { id: "b".repeat(32), self: false, profile: { name: "Lea" }, protected: true, locked: true, editable: false, granted: false }] });
  assert.deepEqual({ locked: home.profiles[1].locked, editable: home.profiles[1].editable, protected: home.profiles[1].protected }, { locked: true, editable: false, protected: true });
  assert.equal(home.profiles[0].locked, undefined);

  const doc = { playlists: [{ id: "p", name: "Roadtrip", tracks: [song("a", "A"), song("b", "B"), song("c", "C")], createdAt: 1 }], folders: [], deletionSync: undefined };
  const next = P.editPlaylistDoc(doc, "p", { name: "Roadtrip Süd", remove: ["b"], add: [song("d", "D")], order: ["c", "a"] });
  assert.equal(next.playlists[0].name, "Roadtrip Süd");
  assert.deepEqual(next.playlists[0].tracks.map((t) => t.id), ["c", "a", "d"]);
  const edits = Object.keys(next.deletionSync.edits).map((k) => JSON.parse(k)[0]).sort();
  assert.deepEqual(edits, ["order", "playlists"]);
  assert.ok(Object.keys(next.deletionSync.deletes).some((k) => k.includes('"b"')));
  assert.equal(P.editPlaylistDoc(doc, "p", { name: "Roadtrip" }), null);
  assert.equal(P.editPlaylistDoc(doc, "gone", { name: "x" }), null);
});

test("lists shut to this device now (a read lock, or access taken back): what was kept of them goes, the name stays", () => {
  const [me, lea, sam] = ["a".repeat(32), "b".repeat(32), "c".repeat(32)];
  const home = (leaLocked) =>
    P.readHome({ self: me, profiles: [{ id: me, self: true, profile: { name: "Mara" } }, { id: lea, self: false, profile: { name: "Lea" }, protected: true, locked: leaLocked }, { id: sam, self: false, profile: { name: "Sam" } }] });
  const full = (id, name) => ({ id, profile: { name, color: "#5eead4" }, playlists: [{ id: "p", name: "Roadtrip", tracks: [] }], likes: [{ id: "x", title: "X", artist: "Y" }], played: { recent: [{ id: "x" }], top: [] }, at: 1000 });
  const others = { [lea]: full(lea, "Lea"), [sam]: full(sam, "Sam") };
  const shut = P.withoutShut(home(true), others);
  assert.deepEqual(shut[lea], { id: lea, profile: { name: "Lea", color: "#5eead4" }, playlists: [], likes: [], played: { recent: [], top: [] }, at: 0 });
  // Somebody without a lock keeps everything, and nothing changes in what was handed in.
  assert.equal(shut[sam], others[sam]);
  assert.equal(others[lea].playlists.length, 1);
  // Open again: nothing to take away.
  assert.equal(P.withoutShut(home(false), others)[lea], others[lea]);
});

// A profile's own picture and calmer colours (the user's pick A of 2026-12-04).
test("the colours are calmer: the loud ones of before map to their calm ones, the default is the lavender", () => {
  assert.equal(P.DEFAULT_PROFILE_COLOR, "#9d8fd6");
  assert.equal(P.calmer("#F472B6"), "#b597cf", "the pink that stood out");
  assert.equal(P.calmer("#a78bfa"), "#9d8fd6");
  assert.equal(P.calmer("#123ABC"), "#123abc", "a colour of its own stays");
  assert.equal(P.readProfileDoc({ name: "Sam", color: "#fb7185" }).color, "#cf8f8f");
  for (const color of P.PROFILE_COLORS) assert.equal(P.calmer(color), color, `${color} is calm already`);
});

test("a profile's picture: a small image travels with it, anything else stays out", () => {
  const picture = `data:image/jpeg;base64,${"A".repeat(400)}==`;
  assert.deepEqual(P.readProfileDoc({ name: "Lea", color: "#9d8fd6", picture }), { name: "Lea", color: "#9d8fd6", picture });
  for (const odd of ["javascript:alert(1)", "data:text/html;base64,AAAA", "https://example.com/me.jpg", `data:image/jpeg;base64,${"A".repeat(P.MAX_PICTURE_CHARS)}`, "data:image/png;base64,AA AA", 5, null])
    assert.equal("picture" in P.readProfileDoc({ name: "Lea", picture: odd }), false, String(odd).slice(0, 40));
});

test("a square cut for a round picture: covering the circle, held inside the photo", () => {
  // A wide photo, 400 × 200, in a 200 px circle: the middle square, and a move that stops at the edges.
  assert.deepEqual(P.cropSquare(400, 200, 200, 1, 0, 0), { left: 100, top: 0, side: 200, dx: 0, dy: 0 });
  assert.deepEqual(P.cropSquare(400, 200, 200, 1, 500, 40), { left: 0, top: 0, side: 200, dx: 100, dy: 0 });
  assert.deepEqual(P.cropSquare(400, 200, 200, 1, -500, 0), { left: 200, top: 0, side: 200, dx: -100, dy: 0 });
  // Twice as close: half the square, still in the middle; then moved up as far as it goes.
  assert.deepEqual(P.cropSquare(400, 200, 200, 2, 0, 0), { left: 150, top: 50, side: 100, dx: 0, dy: 0 });
  assert.deepEqual(P.cropSquare(400, 200, 200, 2, 0, -999), { left: 150, top: 100, side: 100, dx: 0, dy: -100 });
  // Less than covering isn't offered; an empty photo doesn't divide by nothing.
  assert.deepEqual(P.cropSquare(300, 300, 150, 0.5, 0, 0), { left: 0, top: 0, side: 300, dx: 0, dy: 0 });
  const empty = P.cropSquare(0, 0, 150, 1, 0, 0);
  assert.ok(Object.values(empty).every(Number.isFinite));
});
