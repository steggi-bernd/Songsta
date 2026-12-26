// Variety in mixes and shuffle (src/lib/variety.ts, mixes.ts, flowOrder.ts; the user, 2026-12-05: "intelligente
// mixes mit abwechselung … mixes sollen keine wände des gleichen albums sein"): a few songs of one album and one
// artist at most, liked and often played songs a little more often, songs heard the day before less, a mix that
// holds when the pool changes by a song, and orders that spread artists and albums over the whole list.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const lib = fileURLToPath(new URL("../src/lib/", import.meta.url));
const out = await build({
  stdin: { contents: `export * from "./variety"; export * from "./mixes"; export { flowOrder } from "./flowOrder";`, resolveDir: lib, loader: "ts" },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const v = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const song = (id, artist, album, extra = {}) => ({ id, title: id, artist, album, duration: 200, thumb: "", genre: "Indie", ...extra });
/** One big album of `n` songs by one artist, and `singles` songs each by its own artist on its own album. */
const wallPool = (n = 30, singles = 40, genre = "Indie") => [
  ...Array.from({ length: n }, (_, i) => song(`big${i}`, "Juno Ferrar", "Slow Bridges", { genre })),
  ...Array.from({ length: singles }, (_, i) => song(`one${i}`, `Artist ${i}`, `Album ${i}`, { genre })),
];
const countBy = (list, key) => list.reduce((m, t) => m.set(key(t), (m.get(key(t)) ?? 0) + 1), new Map());
const longestRun = (list, key) => {
  let best = 0;
  let run = 0;
  for (let i = 0; i < list.length; i++) {
    run = i > 0 && key(list[i]) === key(list[i - 1]) ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return best;
};

test("a mix takes at most four songs of one album and six of one artist", () => {
  const picked = v.pickVaried(wallPool(), 50, "genre:indie|2026-12-5");
  assert.equal(picked.length, 44, "four of the big album and the forty others");
  assert.equal(picked.filter((t) => t.album === "Slow Bridges").length, 4);
  const many = [...Array.from({ length: 12 }, (_, i) => song(`a${i}`, "Juno Ferrar", `Album ${i % 6}`)), ...wallPool(0, 60)];
  assert.ok(Math.max(...countBy(v.pickVaried(many, 50, "x"), (t) => t.artist).values()) <= 6, "six of one artist, however many albums");
  // "feat." is the same artist.
  const feat = Array.from({ length: 12 }, (_, i) => song(`f${i}`, i % 2 ? "Juno Ferrar feat. Mira" : "Juno Ferrar", `Album ${i}`));
  assert.equal(v.pickVaried([...feat, ...wallPool(0, 50)], 50, "y").filter((t) => t.artist.startsWith("Juno")).length, 6);
});

test("a song more or less in the pool leaves the rest of the day's mix as it was", () => {
  const pool = wallPool(10, 120);
  const before = v.pickVaried(pool, 50, "mix|day");
  const gone = before[7];
  const after = v.pickVaried(pool.filter((t) => t !== gone), 50, "mix|day");
  const kept = before.filter((t) => t !== gone).filter((t) => after.includes(t));
  assert.equal(kept.length, 49, "only the song taken away is missing");
  assert.notDeepEqual(v.pickVaried(pool, 50, "mix|other day").map((t) => t.id), before.map((t) => t.id), "another day, another mix");
});

test("liked and often played songs come more often, songs heard yesterday and skipped ones less", () => {
  const pool = wallPool(0, 200);
  const dayStart = Date.UTC(2026, 11, 5);
  const liked = new Set(pool.slice(0, 50).map((t) => t.id));
  const yesterday = new Set(pool.slice(50, 100).map((t) => t.id));
  const skipped = new Set(pool.slice(100, 150).map((t) => t.id));
  const counts = Object.fromEntries([...yesterday].map((id) => [id, { plays: 1, lastAt: dayStart - 3_600_000 }]));
  const live = { counts, dayStart, liked: (t) => liked.has(t.id), skips: (t) => (skipped.has(t.id) ? 2 : 0) };
  const tally = { liked: 0, yesterday: 0, skipped: 0, rest: 0 };
  for (let day = 0; day < 40; day++) {
    for (const t of v.pickVaried(pool, 50, `mix|${day}`, live)) {
      tally[liked.has(t.id) ? "liked" : yesterday.has(t.id) ? "yesterday" : skipped.has(t.id) ? "skipped" : "rest"]++;
    }
  }
  assert.ok(tally.liked > tally.rest * 1.2, `liked ${tally.liked} vs ${tally.rest}`);
  assert.ok(tally.yesterday < tally.rest * 0.75, `heard yesterday ${tally.yesterday} vs ${tally.rest}`);
  assert.ok(tally.skipped < tally.rest * 0.6, `skipped ${tally.skipped} vs ${tally.rest}`);
  // What was heard today doesn't count yet: the mix holds through the day.
  const today = Object.fromEntries(pool.map((t) => [t.id, { plays: 1, lastAt: dayStart + 3_600_000 }]));
  const fresh = Object.fromEntries(pool.map((t) => [t.id, { plays: 1, lastAt: dayStart - 9 * 86_400_000 }]));
  assert.deepEqual(v.pickVaried(pool, 50, "m", { counts: today, dayStart }).map((t) => t.id), v.pickVaried(pool, 50, "m", { counts: fresh, dayStart }).map((t) => t.id));
});

test("the spread shuffle shares an artist out over the whole list, and an artist's albums take turns", () => {
  const list = [...Array.from({ length: 20 }, (_, i) => song(`a${i}`, "Juno Ferrar", `Album ${i % 2}`)), ...wallPool(0, 20)];
  for (let seed = 0; seed < 30; seed++) {
    const order = v.spreadTracks(list, v.seededRandom(`s${seed}`));
    assert.equal(order.length, 40);
    assert.equal(new Set(order).size, 40, "every song once");
    const at = order.map((t, i) => (t.artist === "Juno Ferrar" ? i : -1)).filter((i) => i >= 0);
    assert.ok(at[0] <= 3 && at[at.length - 1] >= 36, `from the start to the end: ${at.join(",")}`);
    assert.ok(longestRun(order, (t) => t.artist) <= 3, `no long run of one artist (seed ${seed})`);
    const juno = order.filter((t) => t.artist === "Juno Ferrar");
    assert.ok(longestRun(juno, (t) => t.album) <= 1, "her two albums take turns");
  }
  // One album: a plain shuffle, every song once.
  const album = Array.from({ length: 9 }, (_, i) => song(`t${i}`, "Juno Ferrar", "Slow Bridges"));
  assert.deepEqual(v.spreadTracks(album, v.seededRandom("x")).map((t) => t.id).sort(), album.map((t) => t.id).sort());
});

test("a genre that is mostly one big album fills up from close genres instead of becoming a wall", () => {
  // Shoegaze: one big album and a few small ones; Dream Pop is close to it in the genre graph.
  const tracks = [
    ...Array.from({ length: 40 }, (_, i) => song(`sg${i}`, "Juno Ferrar", "Slow Bridges", { genre: "Shoegaze" })),
    ...Array.from({ length: 6 }, (_, i) => song(`sgo${i}`, `Haze ${i}`, `Haze ${i}`, { genre: "Shoegaze" })),
    ...Array.from({ length: 30 }, (_, i) => song(`dp${i}`, `Dreamer ${i}`, `Dream ${i}`, { genre: "Dream Pop" })),
  ];
  const mix = v.genreMixes(tracks, 8, (t) => [t.genre]).find((m) => m.id === "genre:shoegaze");
  assert.ok(mix, "the mix is there");
  assert.ok(mix.tracks.filter((t) => t.album === "Slow Bridges").length <= 4, "four of the big album at most");
  assert.ok(mix.tracks.some((t) => t.genre === "Dream Pop"), "Dream Pop fills it up");
  assert.match(mix.subtitle, /Dream Pop/);
  assert.equal(longestRun(mix.tracks, (t) => t.album), 1, "never two of one album in a row");
  // And a genre that is nothing but one album makes no mix at all: that would be the album again.
  const lonely = Array.from({ length: 14 }, (_, i) => song(`p${i}`, "Polka Pete", "Polka Party", { genre: "Polka" }));
  assert.equal(v.genreMixes(lonely, 8, (t) => [t.genre]).length, 0);
});

test("every mix keeps albums to their share, and the order that flows spreads them out", () => {
  const facts = (i) => ({ bpm: 90 + ((i * 37) % 60), key: i % 12, minor: i % 2 === 0, energy: ((i * 53) % 100) / 100, loudness: -12, introSilence: 0, outroSilence: 0, headDb: -12, tailDb: -12 });
  const tracks = [...wallPool(40, 60), ...Array.from({ length: 30 }, (_, i) => song(`old${i}`, "Old Band", `Old ${i % 2}`, { year: 1975 }))].map((t, i) => ({ ...t, year: t.year ?? 2005 }));
  const sound = (t) => facts(Number(t.id.replace(/\D/g, "")) || 1);
  const counts = Object.fromEntries(tracks.slice(0, 50).map((t, i) => [t.id, { plays: 3 + (i % 4), lastAt: 1 }]));
  for (const mix of v.allMixes(tracks, counts, { sound, genres: (t) => [t.genre], energyOf: (t) => sound(t).energy })) {
    if (mix.id === "onrepeat") continue;
    const albumOf = (t) => `${t.artist}|${t.album}`;
    const most = Math.max(...countBy(mix.tracks, albumOf).values());
    assert.ok(most <= 4, `${mix.id}: ${most} of one album`);
    const side = mix.tracks.filter((t, i) => i > 0 && albumOf(t) === albumOf(mix.tracks[i - 1])).length;
    assert.equal(side, 0, `${mix.id}: two of one album side by side`);
  }
});

test("the order that flows puts two songs of one album side by side only where nothing else fits", () => {
  const facts = (i) => ({ bpm: 96 + (i % 5), key: i % 12, minor: false, energy: 0.4 + (i % 6) / 20, loudness: -12, introSilence: 0, outroSilence: 0, headDb: -12, tailDb: -12 });
  // Four albums of four close songs each, by four artists, and eight songs of their own: room enough to keep them apart.
  const songs = [
    ...Array.from({ length: 16 }, (_, i) => ({ item: `a${i}`, artist: `Band ${i % 4}`, album: `album ${i % 4}`, facts: facts(i % 4) })),
    ...Array.from({ length: 8 }, (_, i) => ({ item: `s${i}`, artist: `Solo ${i}`, album: `solo ${i}`, facts: facts(i + 40) })),
  ];
  const albumOf = (id) => (id.startsWith("a") ? `album ${Number(id.slice(1)) % 4}` : id);
  const order = v.flowOrder(songs, { arc: true });
  assert.equal(order.length, songs.length);
  assert.equal(longestRun(order, albumOf), 1, order.map(albumOf).join(" "));
  // One album and nothing else: side by side, as it must be.
  const one = Array.from({ length: 5 }, (_, i) => ({ item: `o${i}`, artist: "Band", album: "only", facts: facts(i) }));
  assert.equal(v.flowOrder(one).length, 5);
});

test("a list that is half one artist has that artist spread over it, not left over for the end", () => {
  const facts = (i) => ({ bpm: 100 + (i % 7), key: i % 12, minor: false, energy: 0.3 + (i % 10) / 20, loudness: -12, introSilence: 0, outroSilence: 0, headDb: -12, tailDb: -12 });
  const songs = [
    ...Array.from({ length: 15 }, (_, i) => ({ item: `j${i}`, artist: i % 3 ? "Juno Ferrar" : "Juno Ferrar feat. Mira", album: `juno|album ${i % 3}`, facts: facts(i) })),
    ...Array.from({ length: 15 }, (_, i) => ({ item: `o${i}`, artist: `Other ${i}`, album: `other ${i}`, facts: facts(i + 20) })),
  ];
  const order = v.flowOrder(songs, { arc: true });
  const isJuno = (id) => id.startsWith("j");
  assert.ok(longestRun(order, isJuno) <= 2, `no run of her: ${order.map((id) => (isJuno(id) ? "J" : "o")).join("")}`);
  assert.ok(order.slice(-6).filter(isJuno).length <= 4, "the end isn't hers alone");
  assert.ok(order.slice(0, 8).filter(isJuno).length >= 2, "she's there from the start");
});

test("fifty picked out of thousands are the first fifty of the whole draw, whatever order the pool comes in", () => {
  const pool = Array.from({ length: 4000 }, (_, i) => song(`s${i}`, `Artist ${i % 700}`, `Album ${i % 1500}`));
  const free = { perAlbum: Infinity, perArtist: Infinity };
  const ids = (list) => list.map((t) => t.id);
  const whole = ids(v.pickVaried(pool, pool.length, "seed", {}, free));
  assert.equal(new Set(whole).size, pool.length, "each song once");
  assert.deepEqual(ids(v.pickVaried(pool, 50, "seed", {}, free)), whole.slice(0, 50));
  assert.deepEqual(ids(v.pickVaried([...pool].reverse(), pool.length, "seed", {}, free)), whole, "by the lots alone");
  assert.deepEqual(ids(v.pickVaried(pool.slice(0, 1), 5, "seed")), ["s0"]);
  assert.deepEqual(v.pickVaried([], 5, "seed"), []);
});
