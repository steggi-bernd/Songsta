/**
 * What the apps' Home Assistant page shows besides the rooms: Home Assistant's version and its areas, the starts
 * that came from Home Assistant (a voice, an automation), what each room played last, and the mix of the moment
 * found by a part of the day ("den Morgen-Mix"). Real service and HTTP, an isolated Jellyfin fixture.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { ENTITY, haHarness, track } from "./qa-ha-harness.mjs";

const SPEAKER = { entity: ENTITY, name: "QA speaker", state: "idle", volume: 0.2 };

async function seedMixes(h) {
  const put = await h.request("PUT", "/v1/docs/mixes", {
    rev: 0,
    doc: {
      at: Date.now(),
      mixes: [
        { id: "moment", title: "Samstag Abend", subtitle: "2 songs", tracks: [track(1), track(2)] },
        { id: "genre:pop", title: "Abend Mix", subtitle: "1 song", tracks: [track(2)] },
      ],
    },
  });
  assert.equal(put.status, 200, JSON.stringify(put.body));
}

const status = async (h, token = "owner") => (await h.request("GET", "/v1/ha", undefined, { token })).body;
const play = (h, what, via) => h.integration("POST", "/v1/ha/play", { room: ENTITY, what, ...(via === undefined ? {} : { via }) });
const hello = (h, extra) => h.integration("POST", "/v1/ha/link/hello", { base: "http://192.168.1.50:8196", players: [SPEAKER], ...extra });

test("Home Assistant's version and areas reach the owner and admins, not other people", async (t) => {
  const h = await haHarness(t);
  await h.pair();
  const areas = ["Küche", "Wohnzimmer", "Küche", "  ", 7, ...Array.from({ length: 60 }, (_, i) => `Raum ${i}`)];
  assert.equal((await hello(h, { version: "1.0.0", haVersion: "2026.9.1", areas })).status, 200);

  const mine = await status(h);
  assert.equal(mine.version, "1.0.0");
  assert.equal(mine.haVersion, "2026.9.1");
  assert.deepEqual(mine.areas.slice(0, 3), ["Küche", "Wohnzimmer", "Raum 0"], "doubles and blanks are dropped");
  assert.equal(mine.areas.length, 50, "at most 50 areas");
  assert.deepEqual(mine.recent, []);

  assert.equal((await status(h, "other")).areas.length, 50, "an administrator sees them too");
  const guest = await status(h, "guest");
  assert.equal(guest.areas, undefined);
  assert.equal(guest.recent, undefined);
  assert.deepEqual(guest.players, []);

  // A hello without areas keeps the ones Home Assistant gave before.
  assert.equal((await hello(h, {})).status, 200);
  assert.equal((await status(h)).areas.length, 50);
});

test("starts from Home Assistant are listed with how they came; the apps' own starts aren't", async (t) => {
  const h = await haHarness(t);
  await h.pair();
  await seedMixes(h);

  const said = "spiel den Morgen-Mix in der Küche";
  const voice = await play(h, "Morgen-Mix", { kind: "voice", said, name: "Assist", extra: "dropped" });
  assert.equal(voice.status, 200, JSON.stringify(voice.body));
  assert.equal(voice.body.what, "Samstag Abend");
  let seen = await status(h);
  assert.equal(seen.recent.length, 1);
  const [first] = seen.recent;
  assert.equal(first.entity, ENTITY);
  assert.equal(first.what, "Samstag Abend");
  assert.deepEqual(first.via, { kind: "voice", name: "Assist", said });
  assert.ok(typeof first.room === "string" && first.room.length > 0);
  assert.ok(Math.abs(first.at - Date.now()) < 10_000);
  let room = seen.players.find((p) => p.entity === ENTITY);
  assert.deepEqual({ ...room.last, at: 0 }, { what: "Samstag Abend", at: 0, by: "voice", via: { kind: "voice", name: "Assist", said } });

  // The Songsta app plays something there itself: the room's "Last" changes, the Home Assistant list doesn't.
  await h.command({ action: "playList", tracks: [track(2)], start: 0, context: "Pop Mix" });
  seen = await status(h);
  assert.equal(seen.recent.length, 1);
  room = seen.players.find((p) => p.entity === ENTITY);
  assert.equal(room.last.what, "Pop Mix");
  assert.equal(room.last.via, undefined);

  // An automation through Home Assistant's player (play_media → /commands): listed with its name.
  const automation = await h.integration("POST", "/v1/ha/commands", {
    room: ENTITY,
    command: { action: "playList", tracks: [track(1)], start: 0, context: "Gute Nacht" },
    via: { kind: "automation", name: "Gute Nacht um zehn" },
  });
  assert.equal(automation.status, 200, JSON.stringify(automation.body));
  // An unknown kind is "other"; a start without any word of how it came, too.
  assert.equal((await play(h, "Abend Mix", { kind: "robot", name: "Taster" })).status, 200);
  assert.equal((await play(h, "Abend Mix")).status, 200);
  seen = await status(h);
  assert.deepEqual(
    seen.recent.map((r) => [r.what, r.via]),
    [
      ["Abend Mix", { kind: "other" }],
      ["Abend Mix", { kind: "other", name: "Taster" }],
      ["Gute Nacht", { kind: "automation", name: "Gute Nacht um zehn" }],
      ["Samstag Abend", { kind: "voice", name: "Assist", said }],
    ],
    "newest first",
  );

  // Kept over a restart of the service.
  await h.restart();
  assert.equal((await status(h)).recent.length, 4);
});

test("the recent list shows the ten newest, and unlinking forgets it", async (t) => {
  const h = await haHarness(t);
  await h.pair();
  await seedMixes(h);
  for (let i = 0; i < 12; i++) {
    const started = await play(h, "Abend Mix", { kind: "automation", name: `A${i}` });
    assert.equal(started.status, 200, JSON.stringify(started.body));
  }
  const recent = (await status(h)).recent;
  assert.equal(recent.length, 10);
  assert.equal(recent[0].via.name, "A11");
  assert.equal(recent[9].via.name, "A2");

  assert.equal((await h.request("DELETE", "/v1/ha/link")).status, 200);
  await h.pair();
  assert.deepEqual((await status(h)).recent, []);
  assert.equal((await status(h)).players.find((p) => p.entity === ENTITY).last, undefined, "the rooms start afresh");
});

test("another person linking Home Assistant starts with an empty list", async (t) => {
  const h = await haHarness(t);
  await h.pair();
  await seedMixes(h);
  assert.equal((await play(h, "Abend Mix", { kind: "voice", said: "Abend-Mix" })).status, 200);
  assert.equal((await status(h)).recent.length, 1);
  await h.pair("other");
  assert.deepEqual((await status(h, "other")).recent, []);
});

test("a part of the day finds the mix of the moment; a mix's own name comes first", async (t) => {
  const h = await haHarness(t);
  await h.pair();
  await seedMixes(h);
  const what = async (asked) => {
    const r = await play(h, asked);
    return r.status === 200 ? r.body.what : r.status;
  };
  assert.equal(await what("Morgen-Mix"), "Samstag Abend");
  assert.equal(await what("den Mittagsmix"), "Samstag Abend");
  assert.equal(await what("Sonntag Morgen"), "Samstag Abend");
  assert.equal(await what("evening mix"), "Samstag Abend");
  assert.equal(await what("Abend-Mix"), "Abend Mix", "the mix called so, not the mix of the moment");
  assert.equal(await what("den Abendmix"), "Abend Mix");
  assert.notEqual(await what("Frühstücksmix"), "Samstag Abend");

  // No mix of the moment on the server yet: a part of the day finds nothing of its own.
  const put = await h.request("PUT", "/v1/docs/mixes", { rev: 1, doc: { at: Date.now(), mixes: [{ id: "genre:pop", title: "Abend Mix", tracks: [track(2)] }] } });
  assert.equal(put.status, 200, JSON.stringify(put.body));
  assert.notEqual(await what("Morgen-Mix"), "Samstag Abend");
});
