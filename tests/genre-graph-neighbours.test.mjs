// The genre graph for looking around (2026-11-27): a genre page shows the library's genres under it and the
// ones close to it; songs keep their own genres.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const out = await build({
  entryPoints: [fileURLToPath(new URL("../src/lib/genreGraph.ts", import.meta.url))],
  bundle: true,
  format: "esm",
  write: false,
  logLevel: "silent",
  loader: { ".json": "json" },
});
const { genreNeighbours } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

test("under a genre: the library's genres below it in the graph, as the library spells them", () => {
  const { under } = genreNeighbours("Hip-Hop", ["Hip Hop", "Boom Bap", "trip-hop", "Jazz", "Abstract Hip-Hop"]);
  const names = under.map((g) => g.name);
  assert.ok(names.includes("Boom Bap"));
  assert.ok(names.includes("trip-hop"));
  assert.ok(names.includes("Abstract Hip-Hop"), "two steps down still counts");
  assert.ok(!names.includes("Jazz"));
  assert.ok(!names.includes("Hip Hop"), "not the genre itself");
});

test("close to a genre: related ones either way round and its family, closest first, only what the library has", () => {
  const { near, under } = genreNeighbours("Ambient", ["Drone", "Downtempo", "Electronic", "Polka", "Post-Rock"]);
  const names = near.map((g) => g.name);
  assert.deepEqual(names.slice(0, 2), ["Drone", "Downtempo"]);
  assert.ok(names.includes("Electronic"), "its parent");
  assert.ok(!names.includes("Polka"));
  assert.ok(near.every((g, i) => i === 0 || near[i - 1].weight >= g.weight));
  assert.ok(!under.some((g) => names.includes(g.name)), "nothing both under it and beside it");
});

test("a genre the graph doesn't know has no neighbours", () => {
  assert.deepEqual(genreNeighbours("Kitchen Radio Core", ["Ambient"]), { under: [], near: [] });
});
