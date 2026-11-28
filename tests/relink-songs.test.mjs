// Songs follow their files (the user's wish, 2026-11-23): an MP3 swapped for a FLAC of the same song takes
// the FLAC in the lists, a better file of a song still there takes its place, and a deleted song with nothing
// like it is told as gone — unless its folder is just away.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const out = await build({
  entryPoints: [fileURLToPath(new URL("../src/lib/relinkPlan.ts", import.meta.url))],
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});
const { planRelink } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const song = (id, extra = {}) => ({
  id,
  title: "Paper Boats",
  artist: "Lumen Harbor",
  album: "Lanterns",
  duration: 198,
  trackNo: 2,
  thumb: "",
  source: "local",
  localPath: `D:\\Music\\Lumen Harbor\\Lanterns\\02 Paper Boats.${id.endsWith("flac") ? "flac" : "mp3"}`,
  ...extra,
});
const mp3 = song("local:mp3", { codec: "mp3", bitrate: 320000 });
const flac = song("local:flac", { codec: "flac", lossless: true, bitsPerSample: 24, sampleRate: 96000 });
const inMusic = () => true;
const plan = (entries, songs, versions = new Map()) => planRelink(entries, songs, versions, new Map(songs.map((s) => [s.id, s])), inMusic);

test("an MP3 deleted for a FLAC of the same song: the FLAC takes its place", () => {
  const { swaps, gone } = plan([mp3], [flac]);
  assert.equal(swaps.get("local:mp3")?.id, "local:flac");
  assert.deepEqual(gone, []);
});

test("both files there: the better one, first among the merged song's versions, takes the list's place", () => {
  const versions = new Map([
    ["local:flac", [flac, mp3]],
    ["local:mp3", [flac, mp3]],
  ]);
  const { swaps } = planRelink([mp3, flac], [flac], versions, new Map([[flac.id, flac], [mp3.id, mp3]]), inMusic);
  assert.equal(swaps.get("local:mp3")?.id, "local:flac");
  assert.equal(swaps.has("local:flac"), false, "the better one stays as it is");
});

test("a deleted song with nothing like it is gone; a live take of another length doesn't stand in", () => {
  const live = song("local:live", { title: "Paper Boats", album: "Live at the Harbour", duration: 262, trackNo: 7 });
  const { swaps, gone } = plan([mp3], [live]);
  assert.equal(swaps.size, 0);
  assert.deepEqual(gone.map((t) => t.id), ["local:mp3"]);
});

test("a folder that's away isn't a deletion; an unmatched server entry stays intact", () => {
  const away = planRelink([mp3], [], new Map(), new Map(), () => false);
  assert.deepEqual([away.swaps.size, away.gone.length], [0, 0]);
  const server = { ...mp3, id: "jf:123", source: "jellyfin", localPath: undefined };
  const fromServer = plan([server], []);
  assert.deepEqual([fromServer.swaps.size, fromServer.gone.length], [0, 0]);
});

test("server files replaced under a new ID are repaired just like local files", () => {
  for (const source of ["jellyfin", "subsonic"]) {
    const prefix = source === "jellyfin" ? "jf" : "ss";
    const old = { ...mp3, id: `${prefix}:old`, source, localPath: undefined };
    const next = { ...flac, id: `${prefix}:new`, source, localPath: undefined };
    assert.equal(plan([old], [next]).swaps.get(old.id)?.id, next.id);
  }
});

test("a better server copy also replaces an existing local playlist reference", () => {
  const server = { ...flac, id: "jf:flac", source: "jellyfin", localPath: undefined };
  const versions = new Map([[mp3.id, [server, mp3]], [server.id, [server, mp3]]]);
  assert.equal(plan([mp3], [server], versions).swaps.get(mp3.id)?.id, server.id);
});

test("a known replacement can be linked while the old folder is away", () => {
  assert.equal(planRelink([mp3], [flac], new Map(), new Map([[flac.id, flac]]), () => false).swaps.get(mp3.id)?.id, flac.id);
});

test("ambiguous recordings and a different artist must not be substituted", () => {
  const a = song("local:a", { duration: 195 });
  const b = song("local:b", { duration: 201 });
  assert.equal(plan([mp3], [a, b]).swaps.size, 0);
  assert.equal(plan([mp3], [song("local:other", { artist: "Another Band" })]).swaps.size, 0);
});

test("matching uses original tags while replacements keep the user's displayed album and artist", () => {
  const displayed = { ...flac, artist: "My artist spelling", album: "My album title" };
  const result = planRelink([mp3], [displayed], new Map(), new Map([[flac.id, flac]]), inMusic, [flac]);
  assert.equal(result.swaps.get(mp3.id), displayed);
});

test("the stand-in from the same album wins over another album's copy", () => {
  const single = song("local:single", { album: "", duration: 198 });
  const onAlbum = song("local:album", { codec: "flac" });
  const { swaps } = plan([mp3], [single, onAlbum]);
  assert.equal(swaps.get("local:mp3")?.id, "local:album");
});

test("replacement FLACs may correct the album name, switch album to single, or correct track numbers", () => {
  const cases = [
    { title: "Coffin Nails", artist: "MF DOOM", duration: 177, oldAlbum: "Special Herbs, Vols. 5 & 6", newAlbum: "Metal Fingers Presents: Special Herbs Vol. 5 & 6", oldNo: 5, newNo: 5 },
    { title: "Dracula", artist: "Tame Impala", duration: 205, oldAlbum: "Deadbeat", newAlbum: "Dracula", oldNo: 3, newNo: 1 },
    { title: 'Double Life (From "Despicable Me 4")', artist: "Pharrell Williams", duration: 191, oldAlbum: 'Double Life (From "Despicable Me 4")', newAlbum: 'Double Life (From "Despicable Me 4")', oldNo: 86, newNo: 1 },
  ];
  for (const example of cases) {
    const old = song("jf:old", { ...example, album: example.oldAlbum, trackNo: example.oldNo, source: "jellyfin", localPath: undefined, codec: "mp3" });
    const next = song("jf:new", { ...example, album: example.newAlbum, trackNo: example.newNo, source: "jellyfin", localPath: undefined, codec: "flac" });
    assert.equal(plan([old], [next]).swaps.get(old.id)?.id, next.id, example.title);
  }
});

test("soundtrack attributions and comma-versus-ampersand credits do not strand a replaced file", () => {
  const old = song("jf:old", { title: "Rain (from The Suicide Squad)", artist: "grandson, Jessie Reyez", album: "The Suicide Squad (Original Motion Picture Soundtrack)", duration: 236, source: "jellyfin", localPath: undefined });
  const next = { ...old, id: "jf:new", title: "Rain", artist: "grandson & Jessie Reyez", codec: "flac" };
  assert.equal(plan([old], [next]).swaps.get(old.id)?.id, next.id);
});

test("tag corrections need a known matching duration and a unique recording; live albums remain separate", () => {
  const corrected = song("jf:new", { album: "Paper Boats", trackNo: 1 });
  assert.equal(plan([mp3], [corrected, { ...corrected, id: "jf:other", album: "Another release" }]).swaps.size, 0);
  assert.equal(plan([{ ...mp3, duration: 0 }], [corrected]).swaps.size, 0);
  assert.equal(plan([mp3], [{ ...corrected, album: "Live at the Harbour" }]).swaps.size, 0);
  assert.equal(plan([mp3], [{ ...corrected, duration: mp3.duration + 15 }]).swaps.size, 0);
  assert.equal(plan([mp3], [{ ...corrected, title: "Paper Boats (Radio Edit)" }]).swaps.size, 0);
});
