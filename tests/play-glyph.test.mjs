// The small triangle in a round play button stands in the middle of its circle (src/components/PlayGlyph.tsx).
// The icons are drawn that way already; a margin on top pushed them to the right, seen by the user twice.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));

function* sources(dir) {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) yield* sources(path);
    else if (/\.tsx$/.test(entry.name)) yield path;
  }
}
const files = [...sources("src"), ...sources("mobile/src")].map((path) => [path, readFileSync(join(root, path), "utf8")]);

test("no play triangle is pushed sideways by a margin, on the computer or on the phone", () => {
  assert.ok(files.length > 100, `${files.length} files read`);
  const pushed = files.flatMap(([path, text]) =>
    [...text.matchAll(/<(?:Play|SpPlay|PlayGlyph)\b[^>]*>/g)].filter(([tag]) => /\b(?:ml|pl|mr|pr|translate-x|left)-|margin|padding|translateX|style=\{styles\./.test(tag)).map(([tag]) => `${path}: ${tag}`)
  );
  assert.deepEqual(pushed, []);
});

test("the triangle is drawn in one place, not by hand somewhere else", () => {
  const drawn = files.filter(([path, text]) => !/PlayGlyph\.tsx$|SpotifyIcons\.tsx$/.test(path) && /5\.14v13\.72|l11-6\.86|M8 5v14l11-7/.test(text)).map(([path]) => path);
  assert.deepEqual(drawn, []);
});
