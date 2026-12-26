// The phone app's modules load one after another. Two that import each other work only as long as neither
// uses the other while loading: a store subscribed to at the top of such a file wasn't there yet, and the
// app stopped at its start (2026-12-25, lyrics → player → downloads → lyrics). The type check can't see it.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "mobile", "src");
const files = fs.readdirSync(root, { recursive: true }).filter((f) => /\.tsx?$/.test(f)).map((f) => path.join(root, f));
const text = new Map(files.map((f) => [f, fs.readFileSync(f, "utf8")]));

/** What a file loads: its imports, without those of types only. */
function loads(file) {
  const out = [];
  for (const m of text.get(file).matchAll(/^(?:import|export)\s+(?!type\b)([^;]*?)from\s+"(\.[^"]+)"/gm)) {
    const names = /^\{([\s\S]*)\}\s*$/.exec(m[1].trim())?.[1];
    if (names?.split(",").every((n) => !n.trim() || n.trim().startsWith("type "))) continue;
    const base = path.resolve(path.dirname(file), m[2]);
    const hit = [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")].find((f) => text.has(f));
    if (hit) out.push(hit);
  }
  return out;
}
const graph = new Map(files.map((f) => [f, loads(f)]));

/** Does `from` load itself again by way of others? The way round, or null. */
function circle(from) {
  const seen = new Set();
  const ways = graph.get(from).map((f) => [f]);
  while (ways.length) {
    const way = ways.shift();
    const at = way.at(-1);
    if (at === from) return way;
    if (seen.has(at)) continue;
    seen.add(at);
    for (const next of graph.get(at)) ways.push([...way, next]);
  }
  return null;
}

test("no phone module that listens to a store while loading stands in a circle of imports", () => {
  const listening = files.filter((f) => /^use[A-Z]\w*\.subscribe\(/m.test(text.get(f)));
  assert.ok(listening.length > 3, "the files that listen are found");
  for (const file of listening) {
    const way = circle(file);
    assert.equal(way, null, way && [file, ...way].map((f) => path.relative(root, f)).join(" → "));
  }
});
