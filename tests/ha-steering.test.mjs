/** A room steered while its speaker holds the song, and songs found by a name that a playlist has a part in. */
import assert from "node:assert/strict";
import test from "node:test";
import { ENTITY, haHarness, track } from "./qa-ha-harness.mjs";

const list = [track(1, { duration: 200 }), track(2, { duration: 200 })];
const last = async (h) => (await h.words()).commands.filter((c) => c.type !== "volume").at(-1);

test("sought while paused, the music goes on from there and not from where the speaker holds it", async (t) => {
  const h = await haHarness(t);
  await h.pair();
  await h.command({ action: "playList", tracks: list });
  await h.report("playing", 12);
  await h.command({ action: "pause" });
  await h.report("paused", 12);
  await h.command({ action: "seek", positionMs: 90_000 });
  await h.command({ action: "play" });
  const word = await last(h);
  assert.equal(word.type, "play");
  assert.equal(word.positionMs, 90_000);
  await h.report("playing", 0);

  // Only held and let go: the speaker goes on by itself, from where it is.
  await h.command({ action: "pause" });
  await h.report("paused", 5);
  await h.command({ action: "play" });
  assert.equal((await last(h)).type, "resume");
});

test("sought while paused and then started on the speaker itself: its place counts", async (t) => {
  const h = await haHarness(t);
  await h.pair();
  await h.command({ action: "playList", tracks: list });
  await h.report("playing", 30);
  await h.command({ action: "pause" });
  await h.report("paused", 30);
  await h.command({ action: "seek", positionMs: 90_000 });
  await h.report("playing", 30);
  const now = (await h.integration("GET", "/v1/ha/now")).body.rooms.find((r) => r.entity === ENTITY);
  assert.ok(now.playing && now.positionMs >= 30_000 && now.positionMs < 35_000, `${now.positionMs}`);
  await h.command({ action: "pause" });
  await h.report("paused", 31);
  await h.command({ action: "play" });
  assert.equal((await last(h)).type, "resume");
});

test("a playlist called like a part of a song's title doesn't play instead of the song", async (t) => {
  const h = await haHarness(t);
  await h.pair();
  const playlists = ["song 2", "Evenings", "Guten Morgen"].map((name, n) => ({ id: `p${n}`, name, tracks: [track(1)], createdAt: 1 }));
  assert.equal((await h.request("PUT", "/v1/docs/playlists", { rev: 0, doc: { playlists, folders: [], deletionSync: {} } })).status, 200);
  const mixes = [{ id: "moment", title: "Samstag Abend", tracks: [track(1), track(2)] }];
  assert.equal((await h.request("PUT", "/v1/docs/mixes", { rev: 0, doc: { at: Date.now(), mixes } })).status, 200);
  const found = async (what) => {
    const { status, body } = await h.integration("POST", "/v1/ha/play", { room: ENTITY, what });
    return status === 200 ? [body.kind, body.what] : status;
  };
  assert.deepEqual(await found("QA song 2"), ["song", "QA song 2"]);
  // Called so, or nearly so with nothing better on the server: the playlist.
  assert.deepEqual(await found("song 2"), ["playlist", "song 2"]);
  assert.deepEqual(await found("evenings playlist"), ["playlist", "Evenings"]);
  assert.deepEqual(await found("Evenings at home"), ["playlist", "Evenings"]);
  // "Guten Morgen" holds the word, but a part of the day is the mix of the moment.
  assert.deepEqual(await found("den Morgen-Mix"), ["mix", "Samstag Abend"]);
});
