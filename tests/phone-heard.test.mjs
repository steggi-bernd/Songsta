// The phone's songs kept as they were heard: which copy plays (mobile/src/quality.ts, stores/heard.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const stub = {
  name: "stubs",
  setup(b) {
    const give = { "../../modules/media3-player": "export default {};", "./session": "export const useSession = {};", "../jellyfin": 'export const itemIdOf = (t) => t.id.replace(/^jf:/, "");', "./shared": "export const T = (s) => s;" };
    b.onResolve({ filter: /media3-player$|\/session$|\/jellyfin$|\/shared$/ }, (a) => (give[a.path] ? { path: a.path, namespace: "stub" } : undefined));
    b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: give[a.path], loader: "js" }));
  },
};
const load = async (entry) => {
  const { outputFiles } = await build({ entryPoints: [entry], bundle: true, write: false, format: "esm", logLevel: "silent", plugins: [stub] });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);
};
const { withHeard } = await load("mobile/src/quality.ts");
const { heardCopy, heardMark } = await load("mobile/src/stores/heard.ts");

const ORIGINAL = { kind: "original" };
const small = (kbps) => ({ kind: "transcode", kbps });
const song = { id: "jf:abc", duration: 200.4, bitrate: 900000 };
const kept = (kbps, mark = heardMark(song)) => ({ item: "abc", kbps, mark, bytes: 1 });

test("the file itself on the phone always wins", () => {
  assert.deepEqual(withHeard(small(128), ORIGINAL, false), ORIGINAL);
  assert.deepEqual(withHeard(small(256), ORIGINAL, true), ORIGINAL);
});

test("a small copy plays where the line costs or is gone, or when nothing better was wanted", () => {
  assert.deepEqual(withHeard(ORIGINAL, small(192), true), small(192));
  assert.deepEqual(withHeard(ORIGINAL, small(192), false), ORIGINAL);
  assert.deepEqual(withHeard(small(128), small(192), false), small(192));
  assert.deepEqual(withHeard(small(256), small(192), false), small(256));
  assert.deepEqual(withHeard(ORIGINAL, null, true), ORIGINAL);
});

test("the best copy that lies here, and never one of an older file", () => {
  assert.equal(heardCopy(song, {}), null);
  assert.deepEqual(heardCopy(song, { abc: [kept(128), kept(256)] }), small(256));
  assert.deepEqual(heardCopy(song, { abc: [kept(256), kept(0)] }), ORIGINAL);
  assert.equal(heardCopy(song, { abc: [kept(0, "180-900000")] }), null);
});
