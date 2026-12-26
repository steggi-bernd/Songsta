// Long lists have only the rows in sight on the page (src/lib/rowWindow.ts), and shared results are worked out once (keptWhile.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
const { outputFiles } = await build({
  stdin: { contents: 'export { rowsInSight } from "./src/lib/rowWindow"; export { keptWhile } from "./src/lib/keptWhile";', resolveDir: root, loader: "ts" },
  bundle: true, platform: "node", format: "esm", write: false,
  plugins: [{ name: "stubs", setup(b) {
    b.onResolve({ filter: /^react(-dom)?$|stores\/ui$|bringIntoView$/ }, (a) => ({ path: a.path, namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const useLayoutEffect = 0, useState = 0, flushSync = 0, useUI = 0, scrollBoxOf = 0;" }));
  } }],
});
const { rowsInSight, keptWhile } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`);

test("every row in sight is on the page, with some to spare on both sides, wherever the list stands", () => {
  const ROW = 61;
  for (const count of [121, 500, 25_069]) {
    for (let top = -900; top < count * ROW + 900; top += 397) {
      const { from, to } = rowsInSight(top, 740, ROW, count);
      assert.ok(from >= 0 && to <= count && from < to, `${count}/${top}: ${from}–${to}`);
      const first = Math.max(0, Math.floor(top / ROW));
      const last = Math.min(count, Math.ceil((top + 740) / ROW));
      // What can be seen is there (nothing of the list is in sight above its start or below its end).
      if (last > 0 && first < count) assert.ok(from <= first && to >= last, `${count}/${top}: ${from}–${to} for ${first}–${last}`);
      if (first > 24) assert.ok(first - from >= 24);
      if (last > 0 && last < count - 24) assert.ok(to - last >= 24);
      assert.ok(to - from <= 13 + 2 * 24 + 2 * 12, "and not many more");
    }
  }
});

test("scrolled a little, the same rows stay", () => {
  const seen = new Set();
  for (let top = 30_000; top < 30_000 + 12 * 61; top += 10) seen.add(JSON.stringify(rowsInSight(top, 740, 61, 5000)));
  assert.ok(seen.size <= 3, `${seen.size} changes over twelve rows`);
});

test("a shared result is made once for the same things, and again when one of them changes", () => {
  const kept = keptWhile();
  let made = 0;
  const make = () => ({ n: ++made });
  const songs = [];
  const first = kept([songs, 1], make);
  assert.equal(kept([songs, 1], make), first);
  assert.equal(made, 1);
  assert.notEqual(kept([songs, 2], make), first);
  assert.notEqual(kept([[], 2], make), first);
  assert.equal(made, 3);
  kept([NaN], make);
  kept([NaN], make);
  assert.equal(made, 4);
});
