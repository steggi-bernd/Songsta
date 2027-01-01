// The shell in narrow windows (issue 2): which arrangement a width gets, and what the library, the queue
// and the devices do in each (src/lib/windowStage.ts, src/stores/ui.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const bundle = async (code) => {
  const out = await build({
    stdin: { contents: code, resolveDir: process.cwd(), loader: "ts" },
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    jsx: "automatic",
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(process.cwd() + "/package.json");' },
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
};

globalThis.window = { innerWidth: 1280, setTimeout, clearTimeout, addEventListener() {}, removeEventListener() {} };
globalThis.document ??= { getElementById: () => null, querySelector: () => null };
const { stageOf, windowStage, useUI } = await bundle(`
  export { stageOf, windowStage } from "./src/lib/windowStage.ts";
  export { useUI } from "./src/stores/ui.ts";
`);
const at = (width, state = {}) => {
  window.innerWidth = width;
  useUI.setState({ rightPanel: "details", pane: null, lyricsCenter: false, nowPlayingOpen: false, navPast: [], navFuture: [], view: { name: "home" }, ...state });
  return useUI.getState();
};
const now = () => {
  const { rightPanel, pane } = useUI.getState();
  return [rightPanel, pane];
};

test("a width gets its arrangement: three columns, the library as covers, tabs", () => {
  assert.equal(stageOf(1920), "wide");
  assert.equal(stageOf(1000), "wide", "the smallest window Songsta had until now looks as it did");
  assert.equal(stageOf(999), "medium");
  assert.equal(stageOf(900), "medium", "the tile of issue 2");
  assert.equal(stageOf(750), "medium");
  assert.equal(stageOf(749), "small");
  assert.equal(stageOf(400), "small");
  window.innerWidth = 640;
  assert.equal(windowStage(), "small");
});

test("the page is never narrower beside the panels than it was in the smallest window before", () => {
  const before = 1000 - 2 * 8 - 2 * 8 - 328 - 328;
  const medium = 750 - 2 * 8 - 2 * 8 - 72 - 328;
  assert.ok(medium >= before, `${medium} < ${before}`);
});

test("the window may get small enough for a tile on a tiling desktop", () => {
  const main = readFileSync("electron/main.ts", "utf8");
  const [, width] = main.match(/minWidth: (\d+)/);
  const [, height] = main.match(/minHeight: (\d+)/);
  assert.ok(Number(width) <= 450, width);
  assert.ok(Number(height) <= 500, height);
});

test("wide: the queue and the devices change the song panel, as before", () => {
  at(1280).toggleQueue();
  assert.deepEqual(now(), ["queue", null]);
  useUI.getState().togglePanel("devices");
  assert.deepEqual(now(), ["devices", null]);
  useUI.getState().togglePanel("devices");
  assert.deepEqual(now(), ["details", null]);
});

test("medium: the queue takes its place back from the unfolded library", () => {
  at(900, { pane: "library" }).toggleQueue();
  assert.deepEqual(now(), ["queue", null]);
  // It was the queue already, only the library stood in front of it: one press shows it, the next closes it.
  at(900, { pane: "library", rightPanel: "queue" }).toggleQueue();
  assert.deepEqual(now(), ["queue", null]);
  useUI.getState().toggleQueue();
  assert.deepEqual(now(), ["details", null]);
});

test("small: the queue and the devices are pages over the page, and go again", () => {
  at(640).toggleQueue();
  assert.deepEqual(now(), ["queue", "panel"]);
  useUI.getState().togglePanel("devices");
  assert.deepEqual(now(), ["devices", "panel"]);
  useUI.getState().togglePanel("devices");
  assert.deepEqual(now(), ["details", null]);
  // Left open in a wide window, the queue isn't on screen here yet: the first press shows it.
  at(640, { rightPanel: "queue" }).toggleQueue();
  assert.deepEqual(now(), ["queue", "panel"]);
  useUI.getState().closePanel();
  assert.deepEqual(now(), ["details", null]);
});

test("small: going somewhere uncovers the page, also where it already is", () => {
  at(640, { pane: "library" }).navigate({ name: "explore" });
  assert.equal(useUI.getState().pane, null);
  assert.equal(useUI.getState().view.name, "explore");
  useUI.getState().showPane("details");
  useUI.getState().navigate({ name: "explore" });
  assert.equal(useUI.getState().pane, null);
  assert.equal(useUI.getState().navPast.length, 1, "the same page again is no step to go back to");
});

test("small: Back leaves what lies over the page first, then the page", () => {
  at(640).navigate({ name: "explore" });
  useUI.getState().showPane("queue");
  useUI.getState().goBack();
  assert.equal(useUI.getState().pane, null);
  assert.equal(useUI.getState().view.name, "explore");
  useUI.getState().goBack();
  assert.equal(useUI.getState().view.name, "home");
});

test("medium: an album picked in the unfolded library leaves it unfolded", () => {
  at(900, { pane: "library" }).navigate({ name: "explore" });
  assert.equal(useUI.getState().pane, "library");
});

test("small: the lyrics come out from under the library and don't close there", () => {
  at(640, { pane: "library", lyricsCenter: true }).toggleLyrics();
  assert.equal(useUI.getState().lyricsCenter, true);
  assert.equal(useUI.getState().pane, null);
  useUI.getState().toggleLyrics();
  assert.equal(useUI.getState().lyricsCenter, false);
});
