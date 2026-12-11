// Explore's lists (src/lib/exploreRows.ts, one copy for both apps): the Playlists tab of 2026-12-05,
// its rows and the orders they go in.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const load = async (path) => {
  const out = await build({ entryPoints: [fileURLToPath(new URL(path, import.meta.url))], bundle: true, platform: "node", format: "esm", write: false });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
};
const { albumOrders, artistOrders, DEFAULT_EXPLORE_SORTS, groupFiling, nextSort, playlistOrders, playlistRowsOf, sortRows } = await load("../src/lib/exploreRows.ts");
const { arrangeGroups } = await load("../src/lib/libraryGroups.ts");

const song = (id, duration = 200) => ({ id, title: id, artist: "Lumen Harbor", album: "Night Ferry", duration });
const list = (key, name, tracks, createdAt = 0, kind = "playlist") => ({ key, id: key, kind, name, tracks, createdAt });
const names = (rows) => rows.map((r) => r.list.name);

test("a playlist's row counts its songs' plays and length", () => {
  const [row] = playlistRowsOf([list("playlist:1", "Evenings", [song("a", 180), song("b", 0), song("c", 240)])], { a: { plays: 3 }, c: { plays: 2 } });
  assert.equal(row.plays, 5);
  assert.equal(row.duration, 420);
  assert.deepEqual(DEFAULT_EXPLORE_SORTS.playlists, { by: "name", desc: false });
});

test("the playlists sort by name, size, length, plays and when they were made", () => {
  const rows = playlistRowsOf(
    [
      list("liked", "Liked Songs", [song("a"), song("b"), song("c")], 0, "liked"),
      list("playlist:1", "Road trip 10", [song("d")], 1_700_000_000_000),
      list("playlist:2", "Road trip 9", [song("e"), song("f")], 1_750_000_000_000),
      list("smart:s", "Fresh this month", [], 1_720_000_000_000, "smart"),
    ],
    { d: { plays: 9 } }
  );
  const by = (key, desc = false) => names(sortRows(rows, playlistOrders, { by: key, desc }));
  // Numbers in names count as numbers: 9 before 10.
  assert.deepEqual(by("name"), ["Fresh this month", "Liked Songs", "Road trip 9", "Road trip 10"]);
  assert.deepEqual(by("songs", true), ["Liked Songs", "Road trip 9", "Road trip 10", "Fresh this month"]);
  assert.deepEqual(by("plays", true)[0], "Road trip 10");
  // Liked Songs has no day it was made: it stays last whichever way the column runs.
  assert.deepEqual(by("created", true), ["Road trip 9", "Fresh this month", "Road trip 10", "Liked Songs"]);
  assert.deepEqual(by("created"), ["Road trip 10", "Fresh this month", "Road trip 9", "Liked Songs"]);
  // A new column starts from the newest, as the other tabs' dates do.
  assert.deepEqual(nextSort(DEFAULT_EXPLORE_SORTS.playlists, playlistOrders.find((o) => o.key === "created")), { by: "created", desc: true });
});

/* ------------------------------------------------------------ groups among the rows (2026-12-11) */

const album = (title, artist, more = {}) => ({
  album: { key: title, title, artist, tracks: [song(title)], duration: 200, addedAt: 0, kind: "album", date: null, ...more },
  plays: more.plays ?? 0,
});
const wall = [
  album("Anthem", "Vesper", { year: 2019, addedAt: 50, plays: 4 }),
  album("Breakwater", "Lumen Harbor", { year: 2021, addedAt: 90, plays: 9, kind: "single" }),
  album("Saltlines", "Aster", { year: 2015, addedAt: 10 }),
  album("Undertow", "Tessel", { addedAt: 70 }),
  album("Verses", "Orrin", { year: 2023, addedAt: 30, kind: "ep" }),
];
const asShown = (rows, orders, sort, groups, keyOf = (r) => r.album.title) =>
  arrangeGroups(groups, sortRows(rows, orders, sort), keyOf, groupFiling(orders, sort)).map((o) => ("group" in o ? `[${o.group.name}]` : keyOf(o.entry)));

test("in an alphabetical order a group goes by its own name, either way round, by title and by artist", () => {
  const touring = [{ id: "g", name: "Touring", items: ["Undertow", "Anthem"] }];
  assert.deepEqual(asShown(wall, albumOrders, { by: "title", desc: false }, touring), ["Breakwater", "Saltlines", "[Touring]", "Verses"]);
  assert.deepEqual(asShown(wall, albumOrders, { by: "title", desc: true }, touring), ["Verses", "[Touring]", "Saltlines", "Breakwater"]);
  // By artist: Aster, Lumen Harbor, Orrin, then T.
  assert.deepEqual(asShown(wall, albumOrders, { by: "artist", desc: false }, touring), ["Saltlines", "Breakwater", "Verses", "[Touring]"]);
  assert.deepEqual(asShown(wall, albumOrders, { by: "artist", desc: true }, touring), ["[Touring]", "Verses", "Breakwater", "Saltlines"]);
  // Named like an artist, it stands ahead of all of that artist's albums, whatever they're called.
  const same = [{ id: "g", name: "Orrin", items: ["Undertow"] }];
  const more = [...wall, album("Almanac", "Orrin")];
  assert.deepEqual(asShown(more, albumOrders, { by: "artist", desc: false }, same), ["Saltlines", "Breakwater", "[Orrin]", "Almanac", "Verses", "Anthem"]);
  // The artists' tab goes by name too.
  const artists = ["Aster", "Orrin", "Vesper"].map((name) => ({ artist: { name, albumCount: 1, trackCount: 1 }, plays: 0, addedAt: 0 }));
  assert.deepEqual(asShown(artists, artistOrders, { by: "name", desc: false }, [{ id: "g", name: "Live", items: ["Vesper"] }], (r) => r.artist.name), ["Aster", "[Live]", "Orrin"]);
});

test("in an order by date, kind or number a group stands where its first one does; level with others, by its own name", () => {
  const touring = [{ id: "g", name: "Touring", items: ["Undertow", "Anthem"] }];
  // Added newest first: Undertow (70) is the group's first.
  assert.deepEqual(asShown(wall, albumOrders, { by: "added", desc: true }, touring), ["Breakwater", "[Touring]", "Verses", "Saltlines"]);
  assert.deepEqual(asShown(wall, albumOrders, { by: "added", desc: false }, touring), ["Saltlines", "Verses", "[Touring]", "Breakwater"]);
  // Undertow has no year: the group goes by Anthem's, and a group of none but such stands at the end.
  assert.deepEqual(asShown(wall, albumOrders, { by: "released", desc: true }, touring), ["Verses", "Breakwater", "[Touring]", "Saltlines"]);
  assert.deepEqual(asShown(wall, albumOrders, { by: "released", desc: true }, [{ id: "g", name: "Aaa", items: ["Undertow"] }]), ["Verses", "Breakwater", "Anthem", "Saltlines", "[Aaa]"]);
  // By kind: albums, then EPs, then singles; among the albums by the group's name.
  assert.deepEqual(asShown(wall, albumOrders, { by: "type", desc: false }, [{ id: "g", name: "Touring", items: ["Anthem", "Breakwater"] }]), ["Saltlines", "[Touring]", "Undertow", "Verses"]);
  // Never played, level with each other: by name.
  assert.deepEqual(asShown(wall, albumOrders, { by: "plays", desc: true }, [{ id: "g", name: "Touring", items: ["Saltlines"] }]), ["Breakwater", "Anthem", "[Touring]", "Undertow", "Verses"]);
});

test("the orders that run by a text say which, for the letters beside the list", () => {
  const texts = (orders, row) => orders.filter((o) => o.textOf).map((o) => [o.key, o.textOf(row)]);
  assert.deepEqual(texts(albumOrders, wall[0]), [["title", "Anthem"], ["artist", "Vesper"]]);
  assert.deepEqual(texts(artistOrders, { artist: { name: "Aster" } }), [["name", "Aster"]]);
  assert.deepEqual(texts(playlistOrders, { list: { name: "Evenings" } }), [["name", "Evenings"]]);
});
