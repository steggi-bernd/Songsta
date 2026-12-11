import assert from "node:assert/strict";
import test from "node:test";
import { vmBundle, state, deferred, settle, plain } from "./qa-analysis-harness.mjs";
const SELF = "a".repeat(32), B = "b".repeat(32), C = "c".repeat(32);
const profile = id => ({ id, self: id === SELF, profile: { name: id[0], color: "#a78bfa", updatedAt: 1 }, devices: [], playlists: 0, likes: 0 });
const home = () => ({ id: "fixture", self: SELF, profiles: [SELF, B, C].map(profile) });
async function profileHarness(request, mobile, options = {}) {
  const calls = [], routes = [], intervals = new Map(), sync = state({ status: "connected", service: { features: ["profiles", "protect"] } }), styles = new Map();
  const window = { bytune: { homeSyncRequest: async (method, url, body) => { calls.push({ method, url }); return request ? request(method, url, body) : { status: 200, body: { doc: url.endsWith("/profile") ? profile(SELF).profile : {} } }; }, homeSyncInfo: async () => ({ deviceName: "QA" }) }, setInterval(fn) { const id = intervals.size + 1; intervals.set(id, fn); return id; }, clearInterval(id) { intervals.delete(id); } };
  const document = { visibilityState: "visible", documentElement: { style: { setProperty: (k, v) => styles.set(k, v), removeProperty: k => styles.delete(k) } } };
  const stubs = { "src/lib/persist.ts": "export const lazyJSONStorage=()=>({getItem:()=>null,setItem(){},removeItem(){}});", "src/lib/i18n.ts": "export const T=(s)=>s;", "src/lib/homeSync.ts": "export const useHomeSync=globalThis.__sync;", "src/stores/catalog.ts": "export const useCatalog={getState:()=>({tracks:[],byId:new Map()})};", "src/stores/library.ts": "export const useLibrary={getState:()=>({playlists:[]})};", "src/stores/ui.ts": "export const useUI={getState:()=>({navigate:globalThis.__navigate,toast(){}})};" };
  if (mobile) Object.assign(stubs, { "mobile/src/shared.ts": 'export {otherFileId,songFinder} from "../../src/lib/playlistSync";export const T=s=>s;', "mobile/src/storage.ts": "export const readJson=globalThis.__readProfile,writeJson=()=>{};", "mobile/src/sync.ts": "export const useSync=globalThis.__sync,askSync=globalThis.__ask;", "mobile/src/stores/library.ts": "export const useLibrary={getState:()=>({tracks:[]})};", "mobile/src/stores/playlists.ts": "export const usePlaylists={getState:()=>({playlists:[]})};", "mobile/src/stores/popups.ts": "export const toast=()=>{};" });
  const api = await vmBundle(`export * from "./${mobile ? "mobile/src" : "src"}/stores/profiles";`, stubs, { window, document, Date: options.Date ?? Date, setInterval: window.setInterval, clearInterval: window.clearInterval, __readProfile: options.readJson ?? (async () => null), __sync: sync, __ask: window.bytune.homeSyncRequest, __navigate: route => routes.push(route) });
  if (mobile) api.visitProfile = api.enterGuest;
  api.useProfiles.setState({ supported: true, protects: true, own: profile(SELF).profile, home: home() });
  await settle(); return { api, sync, calls, routes, intervals };
}
const successfulOther = url => ({ status: 200, body: { doc: url.endsWith("/profile") ? profile(url.includes(B) ? B : C).profile : url.endsWith("/playlists") ? { playlists: [{ id: "private", name: "Private", tracks: [], createdAt: 1 }] } : {} } });

for (const mobile of [false, true]) {
const harness = (request, options) => profileHarness(request, mobile, options);
const check = (name, fn) => test(`${mobile ? "phone" : "desktop"} profile lifecycle: ${name}`, fn);
check("a read lock applied during loading prevents a late private cache entry", async () => {
  const gate = deferred(), h = await harness(async (_method, url) => { await gate.promise; return successfulOther(url); });
  const pending = h.api.loadOther(B), next = home(); next.profiles.find(p => p.id === B).locked = true; h.api.useProfiles.setState({ home: next }); gate.resolve();
  assert.equal(await pending, null); assert.equal(h.api.useProfiles.getState().others[B], undefined);
});

check("disconnecting invalidates an in-flight private profile read", async () => {
  const gate = deferred(), h = await harness(async (_method, url) => { await gate.promise; return successfulOther(url); }), close = h.api.watchProfiles();
  try { const pending = h.api.loadOther(B); h.sync.setState({ status: "disconnected" }); gate.resolve(); await pending; assert.deepEqual(plain(h.api.useProfiles.getState().others), {}); } finally { close(); }
});

check("disconnecting after one profile response arrived invalidates the entire response batch", async () => {
  const gate = deferred(), h = await harness(async (_method, url) => { if (!url.endsWith("/playlists")) await gate.promise; return successfulOther(url); }), close = h.api.watchProfiles();
  try { const pending = h.api.loadOther(B); await settle(); h.sync.setState({ status: "disconnected" }); gate.resolve(); assert.equal(await pending, null); assert.equal(h.api.useProfiles.getState().others[B], undefined); } finally { close(); }
});

check("an explicit read denial removes cached private data and marks the profile locked", async () => {
  let denied = false; const h = await harness((_method, url) => denied && url.endsWith("/playlists") ? { status: 403 } : successfulOther(url));
  await h.api.loadOther(B); h.api.useProfiles.setState({ guest: B }); denied = true; assert.equal(await h.api.loadOther(B), null);
  assert.equal(h.api.useProfiles.getState().others[B], undefined);
  assert.equal(h.api.useProfiles.getState().home.profiles.find(p => p.id === B).locked, true);
  assert.equal(h.api.useProfiles.getState().guest, B, "the visited page can show its password prompt");
});

check("an obsolete denial cannot erase data successfully reloaded after unlocking", async () => {
  const gate = deferred(); let calls = 0;
  const h = await harness(async (_method, url) => { const old = ++calls <= 4; if (old) { await gate.promise; if (url.endsWith("/playlists")) return { status: 403 }; } return successfulOther(url); });
  const first = h.api.loadOther(B); await h.api.loadOther(B); gate.resolve(); await first;
  assert.ok(h.api.useProfiles.getState().others[B]); assert.ok(!h.api.useProfiles.getState().home.profiles.find(p => p.id === B).locked);
});

check("an obsolete successful read cannot restore private data after a newer denial", async () => {
  const gate = deferred(); let calls = 0;
  const h = await harness(async (_method, url) => { const old = ++calls <= 4; if (old) await gate.promise; else if (url.endsWith("/playlists")) return { status: 403 }; return successfulOther(url); });
  const first = h.api.loadOther(B); await h.api.loadOther(B); gate.resolve(); await first;
  assert.equal(h.api.useProfiles.getState().others[B], undefined); assert.equal(h.api.useProfiles.getState().home.profiles.find(p => p.id === B).locked, true);
});

check("a temporary read failure retains the previously authorized cache", async () => {
  let down = false; const h = await harness((_method, url) => down ? { status: 503 } : successfulOther(url));
  await h.api.loadOther(B); down = true; assert.equal(await h.api.loadOther(B), null);
  assert.ok(h.api.useProfiles.getState().others[B]); assert.ok(!h.api.useProfiles.getState().home.profiles.find(p => p.id === B).locked);
});

check("concurrent reads of different people do not invalidate one another", async () => {
  const gate = deferred(), h = await harness(async (_method, url) => { if (url.includes(B)) await gate.promise; return successfulOther(url); });
  const first = h.api.loadOther(B); assert.ok(await h.api.loadOther(C)); gate.resolve(); assert.ok(await first);
  assert.ok(h.api.useProfiles.getState().others[B]); assert.ok(h.api.useProfiles.getState().others[C]);
});

check("closing the watcher rejects a late home snapshot", async () => {
  const gate = deferred(), h = await harness(() => gate.promise), close = h.api.watchProfiles(), pending = h.api.refreshHome(); close(); gate.resolve({ status: 200, body: { ...home(), id: "obsolete" } }); await pending;
  assert.equal(h.api.useProfiles.getState().home.id, "fixture"); assert.equal(h.intervals.size, 0); assert.equal(h.sync.size(), 0);
});

check("a slower first visit cannot replace the profile opened after it", async () => {
  const gate = deferred(), h = await harness(async (_method, url) => { if (url.includes(B)) await gate.promise; return successfulOther(url); });
  const first = h.api.visitProfile(B); assert.equal(await h.api.visitProfile(C), true); gate.resolve(); await first;
  assert.equal(h.api.useProfiles.getState().guest, C); if (!mobile) assert.equal(h.routes.at(-1).param, C);
});

check("leaving while a visit loads prevents that visit reopening", async () => {
  const gate = deferred(), h = await harness(async (_method, url) => { await gate.promise; return successfulOther(url); });
  h.api.useProfiles.setState({ guest: C }); const pending = h.api.visitProfile(B); h.api.leaveGuest(); gate.resolve(); await pending;
  assert.equal(h.api.useProfiles.getState().guest, null); if (!mobile) assert.equal(h.routes.at(-1).name, "home");
});

check("a protection response from a disconnected session cannot restore its permissions", async () => {
  const gate = deferred(), h = await harness(() => gate.promise), close = h.api.watchProfiles();
  try { const pending = h.api.loadProtection(); h.sync.setState({ status: "disconnected" }); gate.resolve({ status: 200, body: { password: true, readLock: true, othersEdit: false, grants: [] } }); await pending; assert.equal(h.api.useProfiles.getState().protection, null); } finally { close(); }
});

check("two saves in the same clock millisecond retain their order", async () => {
  const h = await harness(() => ({ status: 503 }), { Date: class extends Date { static now() { return 100; } } }); h.api.useProfiles.setState({ supported: false });
  await h.api.saveOwnProfile({ name: "First", color: "#a78bfa" }); const first = h.api.useProfiles.getState().own.updatedAt;
  await h.api.saveOwnProfile({ name: "Second", color: "#a78bfa" }); assert.ok(h.api.useProfiles.getState().own.updatedAt > first);
});

check("a backward system clock cannot make a newer local edit look older", async () => {
  const h = await harness(() => ({ status: 503 }), { Date: class extends Date { static now() { return 100; } } }); h.api.useProfiles.setState({ supported: false, own: { ...profile(SELF).profile, updatedAt: 1000 } });
  await h.api.saveOwnProfile({ name: "Newer edit", color: "#a78bfa" }); assert.ok(h.api.useProfiles.getState().own.updatedAt > 1000);
});

check("a delayed protection read cannot undo a confirmed read-lock change", async () => {
  const gate = deferred(), before = { password: true, readLock: false, othersEdit: false, grants: [] }, after = { ...before, readLock: true };
  const h = await harness((method) => method === "GET" ? gate.promise : { status: 200, body: after });
  h.api.useProfiles.setState({ protection: before });
  const pending = h.api.loadProtection();
  assert.equal(await h.api.setProtection({ readLock: true }), true);
  gate.resolve({ status: 200, body: before }); await pending;
  assert.equal(h.api.useProfiles.getState().protection.readLock, true);
});

check("a delayed failed protection read cannot clear a confirmed password change", async () => {
  const gate = deferred(), after = { password: true, readLock: true, othersEdit: false, grants: [] };
  const h = await harness((method) => method === "GET" ? gate.promise : { status: 200, body: after });
  const pending = h.api.loadProtection();
  assert.equal(await h.api.setPassword("fixture-password"), "ok");
  gate.resolve({ status: 503 }); await pending;
  assert.equal(h.api.useProfiles.getState().protection?.password, true);
});

check("a delayed protection read cannot restore a revoked device in the display", async () => {
  const gate = deferred(), before = { password: true, readLock: true, othersEdit: false, grants: [{ id: B, device: "phone", name: "Phone", at: 1 }] }, after = { ...before, grants: [] };
  const h = await harness((method) => method === "GET" ? gate.promise : { status: 200, body: after });
  h.api.useProfiles.setState({ protection: before });
  const pending = h.api.loadProtection();
  assert.equal(await h.api.takeBackAccess(B), true);
  gate.resolve({ status: 200, body: before }); await pending;
  assert.equal(h.api.useProfiles.getState().protection.grants.length, 0);
});

check("a slower protection read cannot replace the snapshot loaded after it", async () => {
  const gate = deferred(), before = { password: true, readLock: false, othersEdit: false, grants: [] }, after = { ...before, readLock: true };
  let reads = 0;
  const h = await harness(() => ++reads === 1 ? gate.promise : { status: 200, body: after });
  const pending = h.api.loadProtection();
  await h.api.loadProtection();
  gate.resolve({ status: 200, body: before }); await pending;
  assert.equal(h.api.useProfiles.getState().protection.readLock, true);
});

check("a failed protection change still allows the pending service snapshot to load", async () => {
  const gate = deferred(), snapshot = { password: true, readLock: true, othersEdit: false, grants: [] };
  const h = await harness((method) => method === "GET" ? gate.promise : { status: 503 });
  const pending = h.api.loadProtection();
  assert.equal(await h.api.setProtection({ readLock: false }), false);
  gate.resolve({ status: 200, body: snapshot }); await pending;
  assert.equal(h.api.useProfiles.getState().protection.readLock, true);
});

check("a fresh read after a confirmed change can adopt a later edit from another device", async () => {
  const snapshot = { password: true, readLock: false, othersEdit: true, grants: [] };
  const h = await harness((method) => ({ status: 200, body: method === "GET" ? snapshot : { ...snapshot, readLock: true, othersEdit: false } }));
  await h.api.setProtection({ readLock: true });
  await h.api.loadProtection();
  assert.equal(h.api.useProfiles.getState().protection.readLock, false);
  assert.equal(h.api.useProfiles.getState().protection.othersEdit, true);
});

check("a read begun during a mutation cannot undo its later confirmation", async () => {
  const write = deferred(), read = deferred(), before = { password: true, readLock: false, othersEdit: false, grants: [] };
  const h = await harness((method) => method === "GET" ? read.promise : write.promise);
  const mutation = h.api.setProtection({ readLock: true }), pending = h.api.loadProtection();
  write.resolve({ status: 200, body: { ...before, readLock: true } }); await mutation;
  read.resolve({ status: 200, body: before }); await pending;
  assert.equal(h.api.useProfiles.getState().protection.readLock, true);
});
}

test("phone profile lifecycle: late file hydration cannot overwrite a profile edited meanwhile", async () => {
  const gate = deferred(), h = await profileHarness(() => ({ status: 503 }), true, { readJson: () => gate.promise }), close = h.api.watchProfiles("QA");
  try { await h.api.saveOwnProfile({ name: "My new name", color: "#a78bfa" }); gate.resolve({ name: "Old saved name", color: "#a78bfa", updatedAt: 1 }); await settle(); assert.equal(h.api.useProfiles.getState().own.name, "My new name"); } finally { close(); }
});
