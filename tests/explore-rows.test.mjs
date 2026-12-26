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
const { albumFormat, albumOrders, artistOrders, DEFAULT_EXPLORE_SORTS, genreOrders, groupFiling, lengthStretch, nextSort, playlistOrders, playlistRowsOf, sortRows } = await load("../src/lib/exploreRows.ts");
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

/* ------------------------------------------------------------ albums by the format of their files (2026-12-25) */

const files = (title, ...tracks) => ({ album: { key: title, title, artist: "Vesper", tracks: tracks.map((t, i) => ({ ...song(`${title}${i}`), ...t })), duration: 0, addedAt: 0, kind: "album", date: null }, plays: 0 });
const cd = { codec: "FLAC", bitsPerSample: 16, sampleRate: 44100 };
const hiRes = { codec: "FLAC", bitsPerSample: 24, sampleRate: 96000 };
const mp3 = (kbps) => ({ codec: "MPEG 1 Layer 3", bitrate: kbps * 1000, sampleRate: 44100 });

test("albums sort by the format of their worst file, from the ones one might replace on", () => {
  const rows = [
    files("CD", cd, cd),
    files("Studio", hiRes, hiRes),
    files("Unknown", {}),
    files("Old rips", mp3(128), mp3(128)),
    files("One bad apple", cd, mp3(320), cd),
    files("Variable", mp3(230), mp3(250), mp3(270)),
    files("Mixed resolutions", hiRes, cd),
  ];
  const by = (desc) => sortRows(rows, albumOrders, { by: "format", desc }).map((r) => r.album.title);
  assert.deepEqual(by(false), ["Old rips", "Variable", "One bad apple", "CD", "Mixed resolutions", "Studio", "Unknown"]);
  // What the files are isn't known: last, whichever way it runs.
  assert.deepEqual(by(true), ["Studio", "CD", "Mixed resolutions", "One bad apple", "Variable", "Old rips", "Unknown"]);
  // The first click starts from the worst.
  assert.deepEqual(nextSort({ by: "title", desc: false }, albumOrders.find((o) => o.key === "format")), { by: "format", desc: false });
});

test("an album's format says what its files are, and the stretch it stands under", () => {
  const says = (...tracks) => {
    const { text, section } = albumFormat(files("x", ...tracks).album);
    return [text, section];
  };
  assert.deepEqual(says(cd, cd), ["FLAC 16/44.1", "CD quality"]);
  assert.deepEqual(says(hiRes), ["FLAC 24/96", "Hi-Res"]);
  assert.deepEqual(says({ codec: "DSD", bitsPerSample: 1, sampleRate: 2822400 }), ["DSD", "Hi-Res"]);
  assert.deepEqual(says(mp3(320), mp3(320)), ["MP3 320", "320 kbps"]);
  assert.deepEqual(says(mp3(320), cd), ["MP3 320 + FLAC", "320 kbps"]);
  assert.deepEqual(says(mp3(230), mp3(250), mp3(270)), ["MP3 250", "192–255 kbps"]);
  assert.deepEqual(says({ codec: "AAC", bitrate: 96000 }), ["AAC 96", "Under 128 kbps"]);
  assert.deepEqual(says({ codec: "MPEG-4/AAC", bitrate: 256000 }, mp3(256)), ["AAC/MP3 256", "256–319 kbps"]);
  assert.deepEqual(says({ container: "ogg" }), ["Vorbis", "Lossy"]);
  assert.deepEqual(says({}), ["—", "Format unknown"]);
  // Its stretches follow the order, so each heading comes once.
  const order = albumOrders.find((o) => o.key === "format");
  const sorted = sortRows([96, 128, 190, 192, 255, 256, 319, 320, 500].map((k) => files(`k${k}`, mp3(k))), albumOrders, { by: "format", desc: false }).map(order.section);
  assert.deepEqual([...new Set(sorted)].length, sorted.filter((s, i) => s !== sorted[i - 1]).length);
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

test("every order that runs by neither name nor year has headings for the tiles' timeline, each once in its order (2026-12-18)", () => {
  for (const orders of [albumOrders, artistOrders, genreOrders, playlistOrders]) {
    for (const o of orders) assert.equal(!!o.section, !o.textOf && o.key !== "released", `${o.key} has headings`);
  }
  const album = (title, kind, n, duration, addedAt) => ({ album: { title, artist: "Lumen Harbor", kind, tracks: Array.from({ length: n }, (_, i) => song(`${title}${i}`)), duration, addedAt, year: 2020 }, plays: n });
  const rows = [album("A", "album", 12, 2900, Date.UTC(2026, 2, 3)), album("B", "single", 1, 210, Date.UTC(2026, 11, 1)), album("C", "ep", 4, 1100, 0), album("D", "album", 9, 2500, Date.UTC(2026, 2, 20))];
  const heads = (key, desc) => {
    const order = albumOrders.find((o) => o.key === key);
    return sortRows(rows, albumOrders, { by: key, desc }).map(order.section);
  };
  assert.deepEqual(heads("type", false), ["Album", "Album", "EP", "Single"]);
  assert.deepEqual(heads("songs", true), ["11–13 songs", "8–10 songs", "2–4 songs", "1 song"]);
  assert.deepEqual(heads("length", true), ["40–50 minutes", "40–50 minutes", "10–20 minutes", "Under 10 minutes"]);
  // Without a date at the end, whichever way round.
  assert.equal(heads("added", true).at(-1), "No date");
  assert.equal(heads("added", false).at(-1), "No date");
  assert.deepEqual(heads("plays", false), ["1 play", "2–4 plays", "5–9 plays", "10–24 plays"]);
  assert.equal(lengthStretch(80 * 60), "1–1.5 hours");
  assert.equal(lengthStretch(11 * 3600), "Over 10 hours");
  for (const o of albumOrders.filter((o) => o.section)) {
    const seen = sortRows(rows, albumOrders, { by: o.key, desc: true }).map(o.section);
    assert.deepEqual([...new Set(seen)], seen.filter((h, i) => h !== seen[i - 1]), `${o.key}: a heading comes once`);
  }
});
