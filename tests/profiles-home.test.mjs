// Profiles (2026-11-28): each person's documents are their own, and people who share a home see each
// other. On a computer's own service (electron/home-link-server.ts) a device pairs as the computer's
// person's own or as somebody else's, who gets a profile of their own; an older app pairs as before. On
// the sync service (sync-server/server.mjs) a home is made with an invitation code. Others' playlists and
// liked songs are there to look at, never to write.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const out = await build({
  entryPoints: [fileURLToPath(new URL("../electron/home-link-server.ts", import.meta.url))],
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const { createSyncHandler } = await import(new URL("../sync-server/server.mjs", import.meta.url).href);

let dir;
let state;
let link;
let base;
let serviceDir;
let service;
let serviceBase;

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "profiles-home-"));
  state = m.newHomeLinkState();
  link = m.createHomeLink({
    dataDir: dir,
    name: () => "Living room PC",
    read: () => state,
    write: (next) => {
      state = next;
    },
    songCount: () => 72,
  });
  await new Promise((resolve) => link.server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${link.server.address().port}`;

  // The sync service, its logins stood in for: a header names the user.
  serviceDir = await mkdtemp(path.join(tmpdir(), "profiles-service-"));
  service = createServer(
    createSyncHandler({
      dataDir: serviceDir,
      authenticate: (req) => {
        const who = req.headers["x-test-user"];
        return typeof who === "string" ? who : null;
      },
    })
  );
  await new Promise((resolve) => service.listen(0, "127.0.0.1", resolve));
  serviceBase = `http://127.0.0.1:${service.address().port}`;
});

after(async () => {
  for (const s of [link.server, service]) {
    s.closeAllConnections();
    await new Promise((resolve) => s.close(resolve));
  }
  await rm(dir, { recursive: true, force: true });
  await rm(serviceDir, { recursive: true, force: true });
});

const ask = async (method, pathname, body, token) => {
  const res = await fetch(`${base}${pathname}`, {
    method,
    headers: { ...(token ? { Authorization: m.homeLinkAuthorization(token) } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
};
const askService = async (method, pathname, body, user) => {
  const res = await fetch(`${serviceBase}${pathname}`, {
    method,
    headers: { ...(user ? { "X-Test-User": user } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
};
const phone = (id, name) => ({ id, name, kind: "phone" });
const song = (id, title, artist = "Lumen Harbor") => ({ id, title, artist, duration: 200 });
const playlists = (...names) => ({ playlists: names.map((name, i) => ({ id: `p${i}-${name}`, name, tracks: [song(`local:${name}`, name)], createdAt: 1 })), folders: [], deletionSync: { deleted: {} } });

async function pair(offer, body) {
  link.openPairing(offer);
  return ask("POST", "/v1/pair", { code: link.pairing().code, ...body });
}

test("somebody else's phone: a profile of its own, chosen after pairing, with what the computer's holds shown first", async () => {
  const pc = state.ownToken;
  assert.equal((await ask("PUT", "/v1/docs/profile", { doc: { name: "Mara", color: "#a78bfa" } }, pc)).status, 200);
  assert.equal((await ask("PUT", "/v1/docs/playlists", { rev: 0, doc: playlists("Autofahrt") }, pc)).status, 200);
  assert.equal((await ask("PUT", "/v1/docs/likes", { doc: { tracks: [song("local:a", "Paper Boats"), song("jf:1", "Kitchen Radio", "Vela Moss")] } }, pc)).status, 200);

  const paired = await pair({ suggest: "new", name: "Lea" }, { device: phone("phone-lea", "Leas Pixel"), profiles: 1 });
  assert.equal(paired.status, 200);
  assert.deepEqual({ suggest: paired.body.offer.suggest, name: paired.body.offer.name }, { suggest: "new", name: "Lea" });
  const owner = paired.body.offer.owner;
  assert.deepEqual({ name: owner.profile.name, playlists: owner.playlists, likes: owner.likes, songs: owner.songs }, { name: "Mara", playlists: 1, likes: 2, songs: 72 });
  assert.deepEqual(owner.likeKeys, ["lumen harbor|paper boats", "vela moss|kitchen radio"]);

  // Until it chooses, its token opens nothing.
  const lea = paired.body.token;
  assert.equal((await ask("GET", "/v1/docs/playlists", undefined, lea)).status, 401);
  assert.equal(state.devices.find((d) => d.id === "phone-lea").pending, true);

  const chosen = await ask("POST", "/v1/pair/choose", { mode: "new", name: "Lea", color: "#5EEAD4" }, lea);
  assert.equal(chosen.status, 200);
  assert.equal(chosen.body.mode, "new");
  assert.match(chosen.body.profile, /^[a-f0-9]{32}$/);
  assert.notEqual(chosen.body.profile, state.userId);
  // Asked again after a lost answer: the same one, no second profile.
  assert.deepEqual((await ask("POST", "/v1/pair/choose", { mode: "new", name: "Lea" }, lea)).body, chosen.body);
  assert.deepEqual(state.profiles, [chosen.body.profile]);

  // Her documents are her own; the computer's stay as they were.
  assert.deepEqual((await ask("GET", "/v1/docs/playlists", undefined, lea)).body.doc, null);
  assert.equal((await ask("PUT", "/v1/docs/playlists", { rev: 0, doc: playlists("Sonntagmorgen", "Autofahrt") }, lea)).status, 200);
  assert.deepEqual((await ask("GET", "/v1/docs/playlists", undefined, pc)).body.doc.playlists.map((p) => p.name), ["Autofahrt"]);
  assert.deepEqual((await ask("GET", "/v1/docs/profile", undefined, lea)).body.doc.name, "Lea");
  assert.deepEqual((await ask("GET", "/v1/docs/profile", undefined, lea)).body.doc.color, "#5eead4");
});

test("one home: everybody paired here sees the others, their lists to look at and never to write", async () => {
  const pc = state.ownToken;
  const lea = state.devices.find((d) => d.id === "phone-lea");
  const leaProfile = lea.profile;
  const home = await ask("GET", "/v1/home", undefined, pc);
  assert.equal(home.status, 200);
  assert.equal(home.body.id, state.serviceId);
  assert.equal(home.body.invites, false);
  assert.deepEqual(
    home.body.profiles.map((p) => ({ self: p.self, name: p.profile?.name, playlists: p.playlists, likes: p.likes })),
    [
      { self: true, name: "Mara", playlists: 1, likes: 2 },
      { self: false, name: "Lea", playlists: 2, likes: 0 },
    ]
  );
  const leaLists = await ask("GET", `/v1/home/profiles/${leaProfile}/docs/playlists`, undefined, pc);
  assert.deepEqual(leaLists.body.doc.playlists.map((p) => p.name), ["Sonntagmorgen", "Autofahrt"]);
  // Nothing there to write with, and only what's meant to be seen.
  // Not given her password, and she didn't let everybody change them (profile protection, 2026-11-30).
  assert.equal((await ask("PUT", `/v1/home/profiles/${leaProfile}/docs/playlists`, { doc: playlists() }, pc)).status, 403);
  assert.equal((await ask("GET", `/v1/home/profiles/${leaProfile}/docs/order`, undefined, pc)).status, 404);
  assert.equal((await ask("GET", `/v1/home/profiles/${"f".repeat(32)}/docs/playlists`, undefined, pc)).status, 404);

  // The other way: the phone's token sees the computer's person's liked songs, and what they played.
  const token = (await pair({ suggest: "new", name: "Sam" }, { device: phone("phone-sam", "Sams Phone"), profiles: 1 })).body.token;
  await ask("POST", "/v1/pair/choose", { mode: "new", name: "Sam" }, token);
  const likes = await ask("GET", `/v1/home/profiles/${state.userId}/docs/likes`, undefined, token);
  assert.deepEqual(likes.body.doc.tracks.map((t) => t.title), ["Paper Boats", "Kitchen Radio"]);
  const now = Date.now();
  await ask("POST", "/v1/listens", { device: { id: "pc", name: "PC", kind: "computer" }, listens: [{ at: now - 3000, id: "local:a", title: "Paper Boats", artist: "Lumen Harbor" }, { at: now - 2000, id: "jf:1", title: "Kitchen Radio", artist: "Vela Moss" }, { at: now - 1000, id: "local:a", title: "Paper Boats", artist: "Lumen Harbor" }] }, pc);
  const played = await ask("GET", `/v1/home/profiles/${state.userId}/listens?recent=5&top=5`, undefined, token);
  assert.deepEqual(played.body.recent.map((l) => l.id), ["local:a", "jf:1"]);
  assert.deepEqual(played.body.top.map((l) => [l.id, l.plays]), [["local:a", 2], ["jf:1", 1]]);
  // A home of paired people takes no invitation codes.
  assert.equal((await ask("POST", "/v1/home/invite", {}, pc)).status, 404);
});

test("the computer's person's own phone, and an older app: one profile, as always", async () => {
  const pc = state.ownToken;
  const mine = await pair({ suggest: "same" }, { device: phone("phone-mara", "Maras Pixel"), profiles: 1 });
  assert.equal(mine.body.offer.suggest, "same");
  const chosen = await ask("POST", "/v1/pair/choose", { mode: "same" }, mine.body.token);
  assert.deepEqual(chosen.body, { profile: state.userId, mode: "same" });
  assert.deepEqual((await ask("GET", "/v1/docs/playlists", undefined, mine.body.token)).body.doc.playlists.map((p) => p.name), ["Autofahrt"]);

  // An app from before profiles says nothing about them: in at once, with the computer's person.
  const old = await pair(undefined, { device: phone("phone-old", "Old phone") });
  assert.equal(old.body.offer, undefined);
  assert.deepEqual((await ask("GET", "/v1/docs/playlists", undefined, old.body.token)).body.doc.playlists.map((p) => p.name), ["Autofahrt"]);
  assert.equal(state.devices.find((d) => d.id === "phone-old").pending, undefined);
  // Neither made a profile.
  assert.equal(state.profiles.length, 2);
  assert.equal((await ask("GET", "/v1/home", undefined, pc)).body.profiles.length, 3);
});

test("the sync service: a home made with an invitation code, joined once, left again", async () => {
  const [a, b, c] = ["a".repeat(32), "b".repeat(32), "c".repeat(32)];
  const health = await fetch(`${serviceBase}/health`).then((r) => r.json());
  assert.ok(health.features.includes("profiles") && health.features.includes("home-invites"));
  assert.equal((await askService("PUT", "/v1/docs/playlists", { rev: 0, doc: playlists("Roadtrip") }, a)).status, 200);
  assert.deepEqual((await askService("GET", "/v1/home", undefined, a)).body, { id: null, self: a, invites: true, profiles: [{ id: a, self: true, profile: null, devices: [], playlists: 1, likes: 0 }] });
  // Not in a home: nobody else's lists.
  assert.equal((await askService("GET", `/v1/home/profiles/${a}/docs/playlists`, undefined, b)).status, 404);

  const invite = await askService("POST", "/v1/home/invite", {}, a);
  assert.match(invite.body.code, /^\d{6}$/);
  const wrong = String((Number(invite.body.code) + 1) % 1_000_000).padStart(6, "0");
  assert.equal((await askService("POST", "/v1/home/join", { code: wrong }, b)).status, 403);
  const joined = await askService("POST", "/v1/home/join", { code: invite.body.code }, b);
  assert.equal(joined.status, 200);
  assert.deepEqual((await askService("GET", "/v1/home", undefined, b)).body.profiles.map((p) => [p.id, p.self]), [[a, false], [b, true]]);
  assert.deepEqual((await askService("GET", `/v1/home/profiles/${a}/docs/playlists`, undefined, b)).body.doc.playlists.map((p) => p.name), ["Roadtrip"]);
  // One code lets one person in; somebody outside sees nothing.
  assert.equal((await askService("POST", "/v1/home/join", { code: invite.body.code }, c)).status, 403);
  assert.equal((await askService("GET", `/v1/home/profiles/${a}/docs/playlists`, undefined, c)).status, 404);

  // Wrong codes again and again: a pause.
  for (let i = 0; i < 4; i++) await askService("POST", "/v1/home/join", { code: wrong }, c);
  assert.equal((await askService("POST", "/v1/home/join", { code: wrong }, c)).status, 429);

  assert.equal((await askService("POST", "/v1/home/leave", {}, b)).status, 200);
  assert.equal((await askService("GET", `/v1/home/profiles/${a}/docs/playlists`, undefined, b)).status, 404);
  assert.deepEqual((await askService("GET", "/v1/home", undefined, b)).body.profiles.map((p) => p.id), [b]);
});

test("two phones choosing a profile of their own at the same moment: both are in the home", async () => {
  const pc = state.ownToken;
  const before = state.profiles.length;
  const a = (await pair({ suggest: "new", name: "Ana" }, { device: phone("phone-ana", "Anas Phone"), profiles: 1 })).body.token;
  const b = (await pair({ suggest: "new", name: "Ben" }, { device: phone("phone-ben", "Bens Phone"), profiles: 1 })).body.token;
  const [ana, ben] = await Promise.all([ask("POST", "/v1/pair/choose", { mode: "new", name: "Ana" }, a), ask("POST", "/v1/pair/choose", { mode: "new", name: "Ben" }, b)]);
  assert.equal(ana.status, 200);
  assert.equal(ben.status, 200);
  assert.notEqual(ana.body.profile, ben.body.profile);
  assert.equal(state.profiles.length, before + 2);
  assert.ok(state.profiles.includes(ana.body.profile) && state.profiles.includes(ben.body.profile));
  const names = (await ask("GET", "/v1/home", undefined, pc)).body.profiles.map((p) => p.profile?.name);
  assert.ok(names.includes("Ana") && names.includes("Ben"), names.join());
  // Each one's token opens its own documents.
  assert.equal((await ask("GET", "/v1/docs/profile", undefined, a)).body.doc.name, "Ana");
  assert.equal((await ask("GET", "/v1/docs/profile", undefined, b)).body.doc.name, "Ben");
});

test("the same phone paired again: its own profile back, lists and all; joining the computer's leaves none without a device", async () => {
  const pc = state.ownToken;
  const ana = state.devices.find((d) => d.id === "phone-ana").profile;
  const ben = state.devices.find((d) => d.id === "phone-ben").profile;
  const before = state.profiles.length;
  // Ana's phone pairs again (a reinstall, say) and chooses a profile of its own: it's hers, as before.
  const a = (await pair({ suggest: "new", name: "Ana" }, { device: phone("phone-ana", "Anas Phone"), profiles: 1 })).body.token;
  assert.equal(state.devices.find((d) => d.id === "phone-ana").formerProfile, ana);
  const chosen = await ask("POST", "/v1/pair/choose", { mode: "new", name: "Ana", color: "#fb7185" }, a);
  assert.equal(chosen.body.profile, ana);
  assert.equal(state.profiles.length, before);
  assert.equal((await ask("GET", "/v1/docs/profile", undefined, a)).body.doc.color, "#fb7185");
  assert.equal(state.devices.find((d) => d.id === "phone-ana").formerProfile, undefined);
  // Ben's phone pairs again and joins the computer's person: his old profile has no device, and leaves the home.
  const b = (await pair({ suggest: "same" }, { device: phone("phone-ben", "Bens Phone"), profiles: 1 })).body.token;
  assert.deepEqual((await ask("POST", "/v1/pair/choose", { mode: "same" }, b)).body, { profile: state.userId, mode: "same" });
  assert.ok(!state.profiles.includes(ben));
  const names = (await ask("GET", "/v1/home", undefined, pc)).body.profiles.map((p) => p.profile?.name);
  assert.ok(names.includes("Ana") && !names.includes("Ben"), names.join());
});

test("a profile made earlier, arriving late, replaces nothing: the service keeps the newer one and says so", async () => {
  const d = "d".repeat(32);
  assert.equal((await askService("PUT", "/v1/docs/profile", { doc: { name: "Neu", color: "#60a5fa", updatedAt: 2000 } }, d)).status, 200);
  const late = await askService("PUT", "/v1/docs/profile", { doc: { name: "Alt", color: "#fbbf24", updatedAt: 1000 } }, d);
  assert.equal(late.status, 200);
  assert.equal(late.body.kept, true);
  assert.equal(late.body.doc.name, "Neu");
  assert.equal((await askService("GET", "/v1/docs/profile", undefined, d)).body.doc.name, "Neu");
  // Made later: it stands.
  assert.equal((await askService("PUT", "/v1/docs/profile", { doc: { name: "Neuer", color: "#60a5fa", updatedAt: 3000 } }, d)).body.kept, undefined);
  assert.equal((await askService("GET", "/v1/docs/profile", undefined, d)).body.doc.name, "Neuer");
});

test("profile protection: a password lets a device change the lists, and look at them through a read lock; it keeps that until the owner takes it back", async () => {
  const pc = state.ownToken;
  const owner = state.userId;
  const askAs = async (method, pathname, body, token, device) => {
    const res = await fetch(`${base}${pathname}`, {
      method,
      headers: { Authorization: m.homeLinkAuthorization(token), ...(device ? { "X-Songsta-Device": device } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };
  const mia = (await pair({ suggest: "new", name: "Mia" }, { device: phone("phone-mia", "Mias Phone"), profiles: 1 })).body.token;
  await ask("POST", "/v1/pair/choose", { mode: "new", name: "Mia" }, mia);
  const noah = (await pair({ suggest: "new", name: "Noah" }, { device: phone("phone-noah", "Noahs Phone"), profiles: 1 })).body.token;
  await ask("POST", "/v1/pair/choose", { mode: "new", name: "Noah" }, noah);
  const listsOf = () => ask("GET", "/v1/docs/playlists", undefined, pc);

  // No password yet: to look at, never to change.
  assert.equal((await askAs("POST", `/v1/home/profiles/${owner}/unlock`, { password: "x" }, mia)).status, 409);
  assert.equal((await ask("PUT", "/v1/protect", { password: "123" }, pc)).status, 400);
  const set = await askAs("PUT", "/v1/protect", { password: "geheim1" }, pc, "pc-test");
  assert.equal(set.status, 200);
  assert.equal(set.body.password, true);
  assert.equal(JSON.stringify(set.body).includes("hash"), false);

  // Mia's phone: a wrong password counts down, the right one opens; what it says about itself changes nothing.
  const current = await listsOf();
  const changed = { ...current.body.doc, playlists: current.body.doc.playlists.map((p) => ({ ...p, name: `${p.name} (Mia)` })) };
  assert.equal((await askAs("PUT", `/v1/home/profiles/${owner}/docs/playlists`, { rev: current.body.rev, doc: changed }, mia)).status, 403);
  const wrong = await askAs("POST", `/v1/home/profiles/${owner}/unlock`, { password: "falsch" }, mia);
  assert.deepEqual([wrong.status, wrong.body.tries], [403, 4]);
  assert.equal((await askAs("POST", `/v1/home/profiles/${owner}/unlock`, { password: "geheim1", name: "Mias Phone" }, mia, "pretending-to-be-another")).status, 200);
  const put = await askAs("PUT", `/v1/home/profiles/${owner}/docs/playlists`, { rev: current.body.rev, doc: changed }, mia);
  assert.equal(put.status, 200);
  assert.ok((await listsOf()).body.doc.playlists.every((p) => p.name.endsWith("(Mia)")));
  // Written on an old revision: told so, nothing overwritten.
  assert.equal((await askAs("PUT", `/v1/home/profiles/${owner}/docs/playlists`, { rev: current.body.rev, doc: current.body.doc }, mia)).status, 409);

  // The read lock: Noah sees who it is, nothing of the lists or what plays, until he gives the password.
  assert.equal((await askAs("PUT", "/v1/protect", { readLock: true }, pc, "pc-test")).body.readLock, true);
  assert.equal((await askAs("GET", `/v1/home/profiles/${owner}/docs/playlists`, undefined, noah)).status, 403);
  assert.equal((await askAs("GET", `/v1/home/profiles/${owner}/listens?recent=5&top=5`, undefined, noah)).status, 403);
  assert.equal((await askAs("GET", `/v1/home/profiles/${owner}/docs/profile`, undefined, noah)).status, 200);
  const shut = (await askAs("GET", "/v1/home", undefined, noah)).body.profiles.find((p) => p.id === owner);
  assert.deepEqual({ locked: shut.locked, editable: shut.editable, playlists: shut.playlists, protected: shut.protected }, { locked: true, editable: false, playlists: 0, protected: true });
  // Mia's phone was given the password: it looks through the read lock.
  assert.equal((await askAs("GET", `/v1/home/profiles/${owner}/docs/playlists`, undefined, mia)).status, 200);

  // The owner sees who has access, and takes Mia's phone's back.
  const view = await askAs("GET", "/v1/protect", undefined, pc, "pc-test");
  const grant = view.body.grants.find((g) => g.device === "phone-mia");
  assert.equal(grant.name, "Mias Phone");
  assert.equal(grant.profile.name, "Mia");
  assert.equal((await askAs("DELETE", `/v1/protect/grants/${grant.id}`, undefined, pc, "pc-test")).body.grants.length, 0);
  assert.equal((await askAs("GET", `/v1/home/profiles/${owner}/docs/playlists`, undefined, mia)).status, 403);

  // Five wrong passwords: a pause, even for the right one.
  for (let i = 0; i < 5; i++) await askAs("POST", `/v1/home/profiles/${owner}/unlock`, { password: "nein" }, noah);
  assert.equal((await askAs("POST", `/v1/home/profiles/${owner}/unlock`, { password: "geheim1" }, noah)).status, 429);

  // "Others may change my playlists", without the read lock: everybody at home may.
  await askAs("PUT", "/v1/protect", { readLock: false, othersEdit: true }, pc, "pc-test");
  const now = await listsOf();
  assert.equal((await askAs("PUT", `/v1/home/profiles/${owner}/docs/playlists`, { rev: now.body.rev, doc: now.body.doc }, noah)).status, 200);
  // Without a password nothing stays shut.
  const off = await askAs("PUT", "/v1/protect", { password: null }, pc, "pc-test");
  assert.deepEqual([off.body.password, off.body.readLock], [false, false]);
  assert.equal((await askAs("PUT", "/v1/protect", { readLock: true }, pc, "pc-test")).status, 409);
});

test("profile protection on the sync service: what a password opened is that device's, not the person's other ones", async () => {
  const [owner, guest] = ["e".repeat(32), "f".repeat(32)];
  const as = async (method, pathname, body, user, device) => {
    const res = await fetch(`${serviceBase}${pathname}`, { method, headers: { "X-Test-User": user, ...(device ? { "X-Songsta-Device": device } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };
  const code = (await as("POST", "/v1/home/invite", {}, owner)).body.code;
  assert.equal((await as("POST", "/v1/home/join", { code }, guest)).status, 200);
  await as("PUT", "/v1/protect", { password: "geheim2", readLock: true }, owner, "owner-pc");
  assert.equal((await as("POST", `/v1/home/profiles/${owner}/unlock`, { password: "geheim2" }, guest)).status, 400);
  assert.equal((await as("POST", `/v1/home/profiles/${owner}/unlock`, { password: "geheim2", name: "Guest phone" }, guest, "guest-phone")).status, 200);
  assert.equal((await as("GET", `/v1/home/profiles/${owner}/docs/playlists`, undefined, guest, "guest-phone")).status, 200);
  assert.equal((await as("GET", `/v1/home/profiles/${owner}/docs/playlists`, undefined, guest, "guest-laptop")).status, 403);
  // Given back on the phone ("Sperren"): shut again there.
  assert.equal((await as("DELETE", `/v1/home/profiles/${owner}/unlock`, undefined, guest, "guest-phone")).body.read, false);
  assert.equal((await as("GET", `/v1/home/profiles/${owner}/docs/playlists`, undefined, guest, "guest-phone")).status, 403);
});
