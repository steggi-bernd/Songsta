import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
async function load(entry) {
  const built = await build({ stdin: { contents: `export {otherVersionKind,namedVersions,namesOf,otherVersionLabel} from "./${entry}";`, resolveDir: root, loader: "ts" }, bundle: true, platform: "node", format: "esm", write: false });
  return import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString("base64")}`);
}
const desktop = await load("src/lib/otherVersions"), phone = await load("mobile/src/shared");
const track = (id, title, artist = "QA Artist", duration = 200) => ({ id, title, artist, duration });
const titles = ["Solar Wind", "Solar Wind (Live)", "Solar Wind - 2026 Remaster", "Solar Wind (Radio Edit)", "Solar Wind [Extended Mix]", "Solar Wind (feat. Guest)", "Solar Wind (Instrumental)", "Solar Wind - Acoustic", "Night Ferry (Part II)", "Country Roads (Take Me Home)", "Take Me Home", "Original", "", "  "];
test("desktop and phone classify the same input matrix identically through their public entry points", () => {
  const tracks = titles.flatMap((title, i) => ["QA Artist", "Other Artist", "QA Artist feat. Guest"].map((artist, j) => track(`${i}-${j}`, title, artist)));
  for (const a of tracks) for (const b of tracks) for (const kinship of [undefined, "version", "similar", "transposed"]) assert.equal(phone.otherVersionKind(a, b, kinship), desktop.otherVersionKind(a, b, kinship), `${a.title}/${b.title}/${kinship}`);
  const groups = api => [...api.namesOf(tracks)].map(([key, rows]) => [key, rows.map(row => row.id)]);
  assert.deepEqual(groups(phone), groups(desktop));
});
test("both apps separate remasters, live takes, covers and unrelated songs consistently", () => {
  const seed = track("seed", "Solar Wind");
  for (const api of [desktop, phone]) {
    assert.equal(api.otherVersionKind(seed, track("remaster", "Solar Wind - 2026 Remaster")), "release");
    assert.equal(api.otherVersionKind(seed, track("live", "Solar Wind (Live)")), "take");
    assert.equal(api.otherVersionKind(seed, track("cover", "Solar Wind", "Other Artist")), "cover");
    assert.equal(api.otherVersionKind(seed, track("unrelated", "Night Ferry"), "similar"), null);
    assert.equal(api.otherVersionKind(track("part", "Night Ferry (Part II)"), track("plain", "Night Ferry")), null);
  }
});
test("both apps respect the duration boundary, copies and unknown durations in named alternatives", () => {
  const seed = track("seed", "Solar Wind"), tracks = [seed, { ...seed }, track("edge", "Solar Wind", "QA Artist", 208), track("outside", "Solar Wind", "QA Artist", 208.01), track("unknown", "Solar Wind", "QA Artist", 0), track("live", "Solar Wind (Live)", "QA Artist", 0), track("different", "Solar Wind", "Other Artist", 200)];
  for (const api of [desktop, phone]) assert.deepEqual(api.namedVersions(seed, api.namesOf(tracks), (a, b) => a.id === b.id).map(v => [v.track.id, v.kind]), [["edge", "release"], ["live", "take"]]);
});
test("both apps label original releases and take descriptions identically", () => {
  const seed = { ...track("seed", "Solar Wind"), year: 2020 }, original = { ...track("old", "Solar Wind", "Other Artist"), year: 2024, originalYear: 1980 };
  for (const api of [desktop, phone]) {
    assert.equal(api.otherVersionLabel("cover", original, seed), "Original");
    assert.equal(api.otherVersionLabel("take", track("live", "Solar Wind (Live at the Harbor)"), seed), "Another version · Live at the Harbor");
    assert.equal(api.otherVersionLabel("release", seed, seed, "ep"), "On another EP");
  }
});
