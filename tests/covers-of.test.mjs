// The four covers a genre, a mix or a playlist shows itself by (src/lib/coversOf.ts), the same on the PC and the phone.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const out = await build({ entryPoints: [fileURLToPath(new URL("../src/lib/coversOf.ts", import.meta.url))], bundle: true, platform: "node", format: "esm", write: false, logLevel: "silent" });
const { coversOf } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const song = (n, album, more = {}) => ({ id: `local:${n}`, title: `Song ${n}`, album, thumb: `localart://${n}.jpg`, ...more });

test("four songs of one album are one picture, though each has it at an address of its own", () => {
  assert.deepEqual(coversOf([song(1, "Abyssal"), song(2, "Abyssal"), song(3, "Aurora"), song(4, "Abyssal"), song(5, "Blue"), song(6, "Carina"), song(7, "Dune")]), [
    "localart://1.jpg",
    "localart://3.jpg",
    "localart://5.jpg",
    "localart://6.jpg",
  ]);
  assert.deepEqual(coversOf([song(1, "Abyssal"), song(2, "abyssal")]), ["localart://1.jpg"], "however the tag writes it");
});

test("albums of one name by two artists are two, a picture shared by two albums is one, songs without an album count by themselves", () => {
  assert.equal(coversOf([song(1, "Greatest Hits", { albumArtist: "A" }), song(2, "Greatest Hits", { albumArtist: "B" })]).length, 2);
  assert.equal(coversOf([song(1, "One", { thumb: "same" }), song(2, "Two", { thumb: "same" })]).length, 1);
  assert.equal(coversOf([song(1), song(2)]).length, 2);
  assert.deepEqual(coversOf([song(1, "One", { thumb: "" }), song(2, "One"), song(3, "Two", { thumb: undefined })]), ["localart://2.jpg"], "without a picture the next song of the album has it");
  assert.deepEqual(coversOf([song(1, "One"), song(2, "Two"), song(3, "Three")], 2).length, 2);
  assert.deepEqual(coversOf([]), []);
});
