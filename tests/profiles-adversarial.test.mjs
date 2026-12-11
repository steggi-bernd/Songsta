import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createServer } from "node:http";
import { build } from "esbuild";
import { createSyncHandler } from "../sync-server/server.mjs";
import { root } from "./qa-replay-harness.mjs";

const OWNER = "a".repeat(32), GUEST = "b".repeat(32), OUTSIDE = "c".repeat(32);
async function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "songsta-qa-profiles-"));
  let server, base;
  async function start() {
    server = createServer(createSyncHandler({ dataDir: dir, authenticate: (req) => req.headers["x-test-user"], home: (user) => [OWNER, GUEST].includes(user) ? { id: "qa-home", members: [OWNER, GUEST] } : null }));
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve)); base = `http://127.0.0.1:${server.address().port}`;
  }
  async function stop() { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); }
  await start();
  const ask = async (user, method, url, body, device = "qa-device", session = "fixture-session") => {
    const res = await fetch(base + url, { method, headers: { "X-Test-User": user, "X-Songsta-Device": device, Authorization: `Bearer ${session}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  return { dir, ask, restart: async () => { await stop(); await start(); }, close: async () => { await stop(); assert.equal(path.dirname(path.resolve(dir)), path.resolve(os.tmpdir())); fs.rmSync(dir, { recursive: true, force: true }); } };
}

test("profiles: every private document and Replay stays with its owner across a two-profile access matrix", async () => {
  const h = await fixture();
  try {
    const names = ["playlists", "likes", "queue", "position", "muted", "order", "groups", "albumedits", "albumpictures", "sounds", "keys", "dna", "replay", "profile"];
    for (const name of names) {
      assert.equal((await h.ask(OWNER, "PUT", `/v1/docs/${name}`, { rev: 0, doc: { owner: OWNER, name, ...(name === "profile" ? { updatedAt: 1 } : {}) } })).status, 200);
      assert.equal((await h.ask(GUEST, "GET", `/v1/docs/${name}`)).body.doc, null, name);
      assert.equal((await h.ask(GUEST, "PUT", `/v1/docs/${name}`, { rev: 0, doc: { owner: GUEST, name, ...(name === "profile" ? { updatedAt: 1 } : {}) } })).status, 200);
      assert.equal((await h.ask(OWNER, "GET", `/v1/docs/${name}`)).body.doc.owner, OWNER);
    }
    await h.ask(OWNER, "PUT", "/v1/protect", { password: "fixture-password", readLock: true });
    for (const name of names) {
      const read = await h.ask(GUEST, "GET", `/v1/home/profiles/${OWNER}/docs/${name}`);
      assert.equal(read.status, name === "profile" ? 200 : ["playlists", "likes"].includes(name) ? 403 : 404, name);
      const write = await h.ask(GUEST, "PUT", `/v1/home/profiles/${OWNER}/docs/${name}`, { rev: 1, doc: { owner: GUEST } });
      assert.equal(write.status, name === "playlists" ? 403 : 405, `write ${name}`);
    }
    assert.equal((await h.ask(OUTSIDE, "GET", `/v1/home/profiles/${OWNER}/docs/profile`)).status, 404);
    assert.equal((await h.ask(GUEST, "GET", `/v1/home/profiles/${OWNER}/listens`)).status, 403);
  } finally { await h.close(); }
});

test("profiles: 12 simultaneous successful unlocks all survive persistence and service restart", async () => {
  const h = await fixture();
  try {
    await h.ask(OWNER, "PUT", "/v1/protect", { password: "fixture-password", readLock: true });
    const replies = await Promise.all(Array.from({ length: 12 }, (_, i) => h.ask(GUEST, "POST", `/v1/home/profiles/${OWNER}/unlock`, { password: "fixture-password", name: `Device ${i}` }, `guest-${i}`, `session-${i}`)));
    assert.ok(replies.every((r) => r.status === 200));
    assert.equal((await h.ask(OWNER, "GET", "/v1/protect")).body.grants.length, 12, "no concurrent grant is overwritten");
    await h.restart();
    for (let i = 0; i < 12; i++) assert.equal((await h.ask(GUEST, "GET", `/v1/home/profiles/${OWNER}/docs/playlists`, undefined, `guest-${i}`, `session-${i}`)).status, 200);
    const view = (await h.ask(OWNER, "GET", "/v1/protect")).body;
    await Promise.all(view.grants.map((g) => h.ask(OWNER, "DELETE", `/v1/protect/grants/${g.id}`)));
    assert.equal((await h.ask(OWNER, "GET", "/v1/protect")).body.grants.length, 0, "concurrent revocations all remain revoked");
  } finally { await h.close(); }
});

test("profiles: an unapproved login cannot borrow another device's permission by copying its device header", async () => {
  const h = await fixture();
  try {
    await h.ask(OWNER, "PUT", "/v1/protect", { password: "fixture-password", readLock: true });
    assert.equal((await h.ask(GUEST, "POST", `/v1/home/profiles/${OWNER}/unlock`, { password: "fixture-password" }, "phone", "approved-login")).status, 200);
    assert.equal((await h.ask(GUEST, "GET", `/v1/home/profiles/${OWNER}/docs/playlists`, undefined, "phone", "approved-login")).status, 200);
    assert.equal((await h.ask(GUEST, "GET", `/v1/home/profiles/${OWNER}/docs/playlists`, undefined, "phone", "different-login")).status, 403);
    assert.equal((await h.ask(GUEST, "PUT", `/v1/home/profiles/${OWNER}/docs/playlists`, { rev: 0, doc: { playlists: [] } }, "phone", "different-login")).status, 403);
    await h.ask(GUEST, "DELETE", `/v1/home/profiles/${OWNER}/unlock`, undefined, "phone", "different-login");
    assert.equal((await h.ask(GUEST, "GET", `/v1/home/profiles/${OWNER}/docs/playlists`, undefined, "phone", "approved-login")).status, 200, "an unapproved login cannot revoke another login's grant either");
    await h.restart();
    assert.equal((await h.ask(GUEST, "GET", `/v1/home/profiles/${OWNER}/docs/playlists`, undefined, "phone", "approved-login")).status, 200);
    const view = (await h.ask(OWNER, "GET", "/v1/protect")).body;
    assert.ok(!JSON.stringify(view).includes("approved-login"));
    await h.ask(OWNER, "DELETE", `/v1/protect/grants/${view.grants[0].id}`);
    assert.equal((await h.ask(GUEST, "GET", `/v1/home/profiles/${OWNER}/docs/playlists`, undefined, "phone", "approved-login")).status, 403);
  } finally { await h.close(); }
});

test("profiles: parallel wrong passwords engage the pause even when a login changes its device header", async () => {
  const h = await fixture();
  try {
    await h.ask(OWNER, "PUT", "/v1/protect", { password: "fixture-password", readLock: true });
    const wrong = await Promise.all(Array.from({ length: 10 }, (_, i) => h.ask(GUEST, "POST", `/v1/home/profiles/${OWNER}/unlock`, { password: "wrong" }, `rotated-${i}`, "same-login")));
    assert.ok(wrong.every((r) => r.status === 403 || r.status === 429));
    assert.equal((await h.ask(GUEST, "POST", `/v1/home/profiles/${OWNER}/unlock`, { password: "fixture-password" }, "yet-another-device", "same-login")).status, 429);
    assert.equal((await h.ask(OWNER, "GET", "/v1/protect")).body.grants.length, 0);
  } finally { await h.close(); }
});

test("profiles: a login's grant survives MediaBrowser client version changes", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "songsta-qa-profiles-"));
  const handler = createSyncHandler({ dataDir: dir, authenticate: (req) => req.headers["x-test-user"], home: () => ({ id: "qa-home", members: [OWNER, GUEST] }) });
  const server = createServer(handler); await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const ask = async (user, method, url, body, version) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers: { "X-Test-User": user, "X-Songsta-Device": "phone", Authorization: `MediaBrowser Client="Songsta", Version="${version}", Token="fixed-fixture-token-${user}"`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }); return res.status;
  };
  try {
    await ask(OWNER, "PUT", "/v1/protect", { password: "fixture-password", readLock: true }, "2.0");
    assert.equal(await ask(GUEST, "POST", `/v1/home/profiles/${OWNER}/unlock`, { password: "fixture-password" }, "2.0"), 200);
    assert.equal(await ask(GUEST, "GET", `/v1/home/profiles/${OWNER}/docs/playlists`, undefined, "2.1"), 200);
  } finally { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); assert.equal(path.dirname(path.resolve(dir)), path.resolve(os.tmpdir())); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("profiles: a locked profile clears cached listening history even without cached playlists or a load timestamp", async () => {
  const built = await build({ stdin: { contents: `export {withoutShut} from "./src/lib/profiles";`, resolveDir: root, loader: "ts" }, bundle: true, platform: "node", format: "cjs", write: false });
  const module = { exports: {} }; vm.runInNewContext(built.outputFiles[0].text, { module, exports: module.exports }, { filename: "qa-profiles.cjs" });
  const cache = { [OWNER]: { playlists: [], likes: [], at: 0, played: { recent: [{ id: "private-history" }], top: [{ id: "private-favourite" }] } } };
  const next = module.exports.withoutShut({ self: GUEST, profiles: [{ id: OWNER, self: false, locked: true }] }, cache);
  assert.equal(next[OWNER].played.recent.length, 0); assert.equal(next[OWNER].played.top.length, 0);
  assert.equal(cache[OWNER].played.recent.length, 1, "input state is not mutated");
});

// Stale grants (the user's wish, 2026-12-04): a device of the same person that signed in anew and gives the
// password again keeps one grant, not the old login's beside it in the owner's "Devices with access".
test("profiles: a device signed in anew that unlocks again leaves one grant; its old login's goes, other devices' stay", async () => {
  const h = await fixture();
  try {
    await h.ask(OWNER, "PUT", "/v1/protect", { password: "fixture-password", readLock: true });
    const unlock = (device, session, name) => h.ask(GUEST, "POST", `/v1/home/profiles/${OWNER}/unlock`, { password: "fixture-password", ...(name ? { name } : {}) }, device, session);
    const read = async (device, session) => (await h.ask(GUEST, "GET", `/v1/home/profiles/${OWNER}/docs/playlists`, undefined, device, session)).status;
    assert.equal((await unlock("phone", "first-login", "Lea's phone")).status, 200);
    assert.equal((await unlock("tablet", "tablet-login", "Lea's tablet")).status, 200);
    // Signed in anew on the phone: the old grant opens nothing for the new login.
    assert.equal(await read("phone", "second-login"), 403);
    assert.equal((await unlock("phone", "second-login", "Lea's phone")).status, 200);
    const view = (await h.ask(OWNER, "GET", "/v1/protect")).body;
    assert.deepEqual(view.grants.map((g) => g.device).sort(), ["phone", "tablet"], "one grant per device, the stale one gone");
    assert.equal(await read("phone", "second-login"), 200);
    assert.equal(await read("phone", "first-login"), 403, "the old login's grant went with it");
    assert.equal(await read("tablet", "tablet-login"), 200, "another device of the same person keeps its own");
    // The same login unlocking once more keeps its one grant, under the same id.
    const id = view.grants.find((g) => g.device === "phone").id;
    assert.equal((await unlock("phone", "second-login")).status, 200);
    const again = (await h.ask(OWNER, "GET", "/v1/protect")).body.grants;
    assert.equal(again.length, 2);
    assert.equal(again.find((g) => g.device === "phone").id, id);
    // A wrong password from the new login takes nothing away.
    assert.equal((await h.ask(GUEST, "POST", `/v1/home/profiles/${OWNER}/unlock`, { password: "wrong" }, "phone", "third-login")).status, 403);
    assert.equal((await h.ask(OWNER, "GET", "/v1/protect")).body.grants.length, 2);
    assert.equal(await read("phone", "second-login"), 200);
  } finally { await h.close(); }
});

test("profiles: a grant from before grants knew their login goes once that device gives the password again", async () => {
  const h = await fixture();
  try {
    await h.ask(OWNER, "PUT", "/v1/protect", { password: "fixture-password", readLock: true });
    // As kept by 2.0.0: a grant without its login, which no signed-in request can use any more.
    const file = path.join(h.dir, "users", OWNER, "protect.json");
    const kept = JSON.parse(fs.readFileSync(file, "utf8"));
    kept.grants = { "0123456789abcdef": { id: "0123456789abcdef", user: GUEST, device: "phone", name: "Lea's phone", at: 1 } };
    fs.writeFileSync(file, JSON.stringify(kept));
    await h.restart();
    assert.equal((await h.ask(OWNER, "GET", "/v1/protect")).body.grants.length, 1, "listed until the device comes back");
    assert.equal((await h.ask(GUEST, "GET", `/v1/home/profiles/${OWNER}/docs/playlists`, undefined, "phone", "new-login")).status, 403, "the password is asked again, as Codex said");
    assert.equal((await h.ask(GUEST, "POST", `/v1/home/profiles/${OWNER}/unlock`, { password: "fixture-password", name: "Lea's phone" }, "phone", "new-login")).status, 200);
    const grants = (await h.ask(OWNER, "GET", "/v1/protect")).body.grants;
    assert.equal(grants.length, 1, "the old one replaced, not listed beside the new");
    assert.notEqual(grants[0].id, "0123456789abcdef");
    assert.equal((await h.ask(GUEST, "GET", `/v1/home/profiles/${OWNER}/docs/playlists`, undefined, "phone", "new-login")).status, 200);
  } finally { await h.close(); }
});
