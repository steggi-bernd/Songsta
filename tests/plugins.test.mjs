// Plugins (Settings → Extensions): what plugin.json may say, the rights, where they come from, that what runs
// is what was agreed to, and that a plugin gets nothing past its rights (src/lib/plugins.ts,
// electron/plugin-store.ts, plugin-host.ts, plugins.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
const require = createRequire(import.meta.url);
const ROOT = fileURLToPath(new URL("..", import.meta.url));

const bundled = build({
  stdin: {
    contents: `export * as rules from "./src/lib/plugins"; export * as store from "./electron/plugin-store"; export * as host from "./electron/plugin-host";
      export * as ipc from "./electron/plugins"; export * as listens from "./electron/listens"; export * as persist from "./electron/persist"; export * as gate from "./electron/net-gate";`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["electron"],
  write: false,
}).then((r) => r.outputFiles[0].text);

/** The main process' part with a pretend Electron: its own data folder, and pages that only remember what they're sent. */
async function load({ fetch = async () => assert.fail("nothing should be fetched"), args = [], seals = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "songsta-plugins-"));
  const here = path.join(root, "app");
  fs.mkdirSync(here);
  fs.cpSync(path.join(ROOT, "plugins"), path.join(here, "plugins"), { recursive: true });
  fs.writeFileSync(path.join(here, "plugin-worker.js"), "/* worker */");
  const main = new EventEmitter();
  const handled = new Map();
  const ipcMain = { handle: (name, fn) => handled.set(name, fn), on: (name, fn) => main.on(name, fn) };
  const views = [];
  const sessions = new Map();
  class WebContentsView {
    constructor(options) {
      this.options = options;
      const contents = new EventEmitter();
      Object.assign(contents, {
        sent: [],
        closed: false,
        mainFrame: { url: "" },
        setAudioMuted() {},
        setWebRTCIPHandlingPolicy() {},
        setWindowOpenHandler(fn) { contents.opens = fn; },
        async loadURL(url) { contents.mainFrame.url = url; },
        send: (...message) => contents.sent.push(JSON.parse(JSON.stringify(message))),
        isDestroyed: () => contents.closed,
        close: () => { contents.closed = true; },
        forcefullyCrashRenderer: () => contents.emit("render-process-gone"),
      });
      this.webContents = contents;
      views.push(this);
    }
  }
  const session = {
    fromPartition: (name) => {
      const own = {
        handlers: new Map(),
        protocol: { handle: (scheme, fn) => own.handlers.set(scheme, fn) },
        webRequest: { onBeforeRequest: (fn) => { own.before = fn; } },
        setPermissionRequestHandler: (fn) => { own.permission = fn; },
        setPermissionCheckHandler: (fn) => { own.check = fn; },
        setDevicePermissionHandler() {},
        on: (name, fn) => { own[name] = fn; },
        setProxy: async (p) => { own.proxy = p; },
      };
      if (!sessions.has(name)) sessions.set(name, own);
      return sessions.get(name);
    },
  };
  const picked = [];
  const electron = {
    app: { getPath: () => root, getVersion: () => "9.9.9", commandLine: { hasSwitch: (s) => args.includes(`--${s}`) } },
    dialog: { showOpenDialog: async () => ({ canceled: !picked.length, filePaths: picked.splice(0, 1) }) },
    ipcMain,
    session,
    WebContentsView,
    safeStorage: { isEncryptionAvailable: () => seals, getSelectedStorageBackend: () => "gnome_libsecret", encryptString: (s) => Buffer.from([...s].reverse().join("")), decryptString: (b) => [...b.toString()].reverse().join("") },
  };
  const page = { sent: [], isDestroyed: () => false, webContents: { send: (...m) => page.sent.push(JSON.parse(JSON.stringify(m))) } };
  const module = { exports: {} };
  vm.runInNewContext(await bundled, {
    module, exports: module.exports, console, Buffer, URL, URLSearchParams, Headers, Response, AbortSignal, setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask, TextEncoder, TextDecoder,
    process: { ...process, argv: ["electron", ...args], platform: process.platform, env: process.env, on() {}, nextTick: process.nextTick },
    __dirname: here,
    fetch: (...a) => fetch(...a),
    require: (name) => (name === "electron" ? electron : require(name)),
  });
  const api = module.exports;
  return {
    ...api, root, here, views, sessions, page, picked, handled,
    /** one call out of a plugin's page */
    call: (view, what, ...given) => handled.get("plugin:call")({ sender: view.webContents, senderFrame: view.webContents.mainFrame }, what, given),
    say: (view, what, text) => main.emit("plugin:say", { sender: view.webContents, senderFrame: view.webContents.mainFrame }, what, text),
    folder: (name, manifest, code = "songsta.log('hi')", more = {}) => {
      const at = path.join(root, "src", name);
      fs.mkdirSync(at, { recursive: true });
      fs.writeFileSync(path.join(at, "plugin.json"), JSON.stringify(manifest));
      fs.writeFileSync(path.join(at, "main.js"), code);
      for (const [file, content] of Object.entries(more)) fs.writeFileSync(path.join(at, file), content);
      return at;
    },
    install: async (at) => api.store.installPlugin((await api.store.lookAtPlugin({ kind: "folder", path: at })).ticket),
    async close() {
      api.host.stopPlugins();
      api.host.dropPluginNotes();
      await new Promise((r) => setTimeout(r, 20));
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}
/** Things made in the module's own realm, as plain ones of ours. */
const plain = (v) => JSON.parse(JSON.stringify(v ?? null));
const soon = (ms = 5) => new Promise((r) => setTimeout(r, ms));

const MANIFEST = {
  api: 1, id: "lamp", name: "Lamp", version: "1.0.0", author: "Ada", description: "Light with the music",
  about: "What it does", source: "https://github.com/ada/lamp", icon: "icon.svg", color: "#FFAA00",
  rights: { playing: true, internet: ["api.example.org"] },
  setup: [
    { text: "Copy the key", link: "https://example.org/key" },
    { text: "Paste it", hint: "It stays here", field: { key: "token", type: "secret", label: "Key" } },
    { text: "Name", field: { key: "name", type: "text", label: "Name" } },
    { text: "Bright", field: { key: "bright", type: "switch", label: "Bright", start: true } },
    { text: "Colour", field: { key: "colour", type: "choice", label: "Colour", options: [{ value: "red", label: "Red" }, { value: "blue", label: "Blue" }], start: "blue" } },
    { text: "Older", button: { key: "older", label: "Send", plays: 30 } },
  ],
  howto: ["In a song's menu"], menu: [{ key: "light", label: "Light it" }], changes: [{ version: "1.0.0", text: "First" }],
  texts: { de: { "Light it": "Beleuchten" }, pt: { "Light it": "Iluminar" } },
};

test("plugin.json: a whole one is read, and anything it can't be is said", async () => {
  const h = await load();
  try {
    const { readManifest } = h.rules;
    const read = plain(readManifest(MANIFEST));
    assert.equal(read.manifest.color, "#ffaa00");
    assert.equal(read.manifest.main, "main.js");
    assert.deepEqual(read.manifest.rights, { playing: true, internet: ["api.example.org"] });
    assert.equal(read.manifest.setup[4].field.start, "blue");
    const wrong = [
      [{ id: "La" }, /“id”/], [{ id: "discord" }, /Songsta's own name/], [{ id: "songsta-plus" }, /Songsta's own name/],
      [{ version: "1.0" }, /“version”/], [{ api: 0 }, /“api”/], [{ name: "" }, /“name” is empty/], [{ name: 5 }, /“name” must be text/], [{ name: "x".repeat(41) }, /longer than 40/],
      [{ main: "../main.js" }, /“main”/], [{ main: "main.exe" }, /“main”/], [{ icon: "a/b.svg" }, /“icon”/], [{ icon: "icon.gif" }, /“icon”/], [{ color: "red" }, /“color”/],
      [{ source: "http://example.org" }, /“source” must be an https address/], [{ source: "https://me:pw@example.org" }, /https address/], [{ source: "javascript:alert(1)" }, /https address/],
      [{ rights: { files: true } }, /no right called “files”/], [{ rights: { playing: "yes" } }, /true or false/], [{ rights: [] }, /must be an object/],
      [{ rights: { internet: ["*"] } }, /must be a name like/], [{ rights: { internet: ["192.168.1.1"] } }, /must be a name like/], [{ rights: { internet: ["localhost"] } }, /must be a name like/], [{ rights: { internet: ["nas.local"] } }, /must be a name like/], [{ rights: { internet: ["https://example.org"] } }, /must be a name like/],
      [{ setup: [{ text: "x", link: "file:///c:/x" }] }, /https address/], [{ setup: [{ text: "x", field: { key: "a", type: "file", label: "A" } }] }, /must be text, secret, switch or choice/],
      [{ setup: [{ text: "x", field: { key: "a b", type: "text", label: "A" } }] }, /short name/], [{ setup: [{ text: "x", field: { key: "a", type: "choice", label: "A", options: [{ value: "1", label: "1" }] } }] }, /two at least/],
      [{ setup: [{ text: "x", field: { key: "a", type: "text", label: "A" } }, { text: "y", button: { key: "a", label: "B" } }] }, /same key/],
      [{ setup: [{ text: "x", button: { key: "a", label: "A", plays: 0 } }] }, /number of days/], [{ menu: [1, 2, 3, 4] }, /more than 3 entries/], [{ texts: { "../x": {} } }, /no language/],
    ];
    for (const [change, said] of wrong) assert.match(readManifest({ ...MANIFEST, ...change }).problem ?? "read", said, JSON.stringify(change));
    for (const raw of [null, [], "x", 3]) assert.match(readManifest(raw).problem, /must be an object/);
    // A name can't hide signs that turn it around or don't show.
    assert.equal(readManifest({ ...MANIFEST, name: "La\u202emp\u200b" }).manifest.name, "Lamp");
  } finally {
    await h.close();
  }
});

test("the rights: what they say, what's new in a newer version, and which addresses they cover", async () => {
  const h = await load();
  try {
    const { rightLines, moreRights, hostAllowed, newerVersion, noRights, stepsDone, pluginWords } = h.rules;
    const lines = plain(rightLines({ internet: ["*.example.org"], history: true, playing: true }, true));
    assert.deepEqual(lines.map((l) => l.text), ["Sees what's playing", "Reads your listening history", "Talks to {host}", "Adds to a song's menu"]);
    assert.deepEqual(lines.map((l) => l.careful), [false, true, false, false]);
    assert.equal(lines[2].host, "example.org");
    assert.deepEqual(plain(moreRights({ playing: true, internet: ["*.example.org"] }, { playing: true, home: true, internet: ["api.example.org", "example.com"] })), { home: true, internet: ["example.com"] });
    assert.ok(noRights(moreRights({ playing: true }, {})));
    // One under it is no right to all of them.
    assert.deepEqual(plain(moreRights({ internet: ["api.example.org"] }, { internet: ["*.example.org"] })), { internet: ["*.example.org"] });
    assert.ok(hostAllowed("API.example.org.", ["api.example.org"]));
    assert.ok(hostAllowed("a.b.example.org", ["*.example.org"]));
    for (const host of ["example.org", "badexample.org", "example.org.evil.com", ""]) assert.equal(hostAllowed(host, ["*.example.org"]), false, host);
    assert.equal(hostAllowed("sub.api.example.org", ["api.example.org"]), false);
    assert.ok(newerVersion("1.10.0", "1.9.3"));
    assert.equal(newerVersion("1.9.3", "1.9.3"), false);
    assert.equal(newerVersion("0.9.9", "1.0.0"), false);
    assert.deepEqual(plain(stepsDone(MANIFEST.setup, { token: true, bright: true, name: "" })), [true, true, false, false, false, false]);
    assert.equal(pluginWords(MANIFEST.texts, "de")("Light it"), "Beleuchten");
    assert.equal(pluginWords(MANIFEST.texts, "pt-BR")("Light it"), "Iluminar");
    assert.equal(pluginWords(MANIFEST.texts, "fr")("Light it"), "Light it");
    assert.equal(pluginWords(MANIFEST.texts, "de")("constructor"), "constructor");
  } finally {
    await h.close();
  }
});

test("an address on GitHub, however it's written", async () => {
  const h = await load();
  try {
    const { readGitHub, gitHubFile, gitHubPage } = h.rules;
    for (const [said, place] of [
      ["ada/lamp", { repo: "ada/lamp", ref: "HEAD", path: "" }],
      [" https://github.com/ada/lamp/ ", { repo: "ada/lamp", ref: "HEAD", path: "" }],
      ["github.com/ada/lamp.git", { repo: "ada/lamp", ref: "HEAD", path: "" }],
      ["https://www.github.com/ada/lamp/tree/main/plugins/my lamp?tab=x#readme", { repo: "ada/lamp", ref: "main", path: "plugins/my lamp" }],
      ["https://github.com/ada/lamp/blob/main/a/plugin.json", { repo: "ada/lamp", ref: "main", path: "a" }],
    ]) assert.deepEqual(plain(readGitHub(said)), place, said);
    for (const said of ["", "ada", "https://evil.com/ada/lamp", "ada/..", "ada/lamp/issues/3", "ada/lamp/tree/main/../../x", "https://github.com.evil.com/a/b/c", "-ada/lamp"]) assert.equal(readGitHub(said), null, said);
    const place = readGitHub("https://github.com/ada/lamp/tree/main/my lamp");
    assert.equal(gitHubFile(place, "plugin.json"), "https://raw.githubusercontent.com/ada/lamp/main/my%20lamp/plugin.json");
    assert.equal(gitHubPage(place), "https://github.com/ada/lamp/tree/main/my%20lamp");
    assert.equal(gitHubPage(readGitHub("ada/lamp")), "https://github.com/ada/lamp");
  } finally {
    await h.close();
  }
});

test("Songsta's own list fits its plugins, and they speak every language Songsta does", async () => {
  execFileSync(process.execPath, [path.join(ROOT, "scripts", "plugin-index.mjs"), "--check"], { stdio: "pipe" });
  const h = await load();
  try {
    const known = plain(h.store.knownPlugins());
    assert.ok(known.some((p) => p.id === "listenbrainz" && p.icon.startsWith("data:image/svg+xml;base64,")));
    for (const { id } of known) {
      const at = path.join(ROOT, "plugins", id);
      const { manifest, problem } = h.rules.readManifest(JSON.parse(fs.readFileSync(path.join(at, "plugin.json"), "utf8")));
      assert.equal(problem, undefined);
      const m = plain(manifest);
      const code = fs.readFileSync(path.join(at, m.main), "utf8");
      const picture = m.icon ? fs.readFileSync(path.join(at, m.icon)) : null;
      assert.equal(h.store.sumOf({ manifest: fs.readFileSync(path.join(at, "plugin.json"), "utf8"), code, icon: m.icon, picture }), known.find((p) => p.id === id).sum, "the list's sum and the app's are the same");
      const said = new Set([m.description, m.about, ...m.howto, ...m.menu.map((e) => e.label), ...m.changes.map((c) => c.text), ...[...code.matchAll(/\bt\("((?:[^"\\]|\\.)*)"/g)].map((c) => c[1])]);
      for (const s of m.setup) for (const text of [s.text, s.hint, s.field?.label, s.field?.placeholder, s.button?.label, ...(s.field?.options ?? []).map((o) => o.label)]) if (text) said.add(text);
      for (const language of ["de", "es", "fr", "it", "ja", "pt-BR", "ru", "zh"]) for (const text of said) assert.ok(m.texts[language]?.[text], `${id}, ${language}: ${text}`);
      for (const language of Object.keys(m.texts)) for (const text of Object.keys(m.texts[language])) assert.ok(said.has(text), `${id}, ${language} has a text nobody says: ${text}`);
    }
    // Anything odd in a list from the internet is left out, the rest stays.
    const good = known[0];
    const list = plain(h.rules.readPluginList({ plugins: [good, { ...good, id: "x" }, { ...good, sum: "1" }, { ...good, source: "https://evil.com/a/b" }, { ...good, icon: "https://evil.com/a.svg" }, null] }));
    assert.equal(list.length, 2);
    assert.equal(list[1].icon, "");
  } finally {
    await h.close();
  }
});

test("what's installed is what was looked at, and files changed since are not run", async () => {
  const h = await load();
  try {
    const at = h.folder("lamp", MANIFEST, "songsta.log('one')", { "icon.svg": "<svg xmlns='http://www.w3.org/2000/svg'/>" });
    const offer = plain(await h.store.lookAtPlugin({ kind: "folder", path: at }));
    assert.equal(offer.checked, false);
    assert.equal(offer.installed, "");
    assert.equal(offer.page, "https://github.com/ada/lamp");
    assert.match(offer.icon, /^data:image\/svg\+xml;base64,/);
    // Written over between the look and the yes: what was shown is what's installed.
    fs.writeFileSync(path.join(at, "main.js"), "songsta.log('another')");
    const one = await h.store.installPlugin(offer.ticket);
    assert.equal(one.code, "songsta.log('one')");
    assert.equal(fs.readFileSync(path.join(h.root, "plugins", "lamp", "main.js"), "utf8"), "songsta.log('one')");
    await assert.rejects(h.store.installPlugin(offer.ticket), /again first/);
    h.store.reloadPlugins();
    assert.equal(h.store.pluginHere("lamp").manifest.name, "Lamp");
    // Line ends of a checkout change nothing; anything else does.
    fs.writeFileSync(path.join(h.root, "plugins", "lamp", "plugin.json"), JSON.stringify({ ...MANIFEST, rights: { ...MANIFEST.rights, history: true } }));
    h.store.reloadPlugins();
    assert.equal(h.store.pluginHere("lamp").manifest, null);
    h.host.wirePlugins({ window: () => h.page, without: false });
    h.host.startPlugins();
    assert.equal(h.views.length, 0);
    assert.equal(h.host.stateOf("lamp").state, "missing");
    // Rights written into the list by hand don't count either: the files say which ones there are.
    const file = path.join(h.root, "data", "plugins.json");
    await h.install(h.folder("lamp", MANIFEST));
    const kept = JSON.parse(fs.readFileSync(file, "utf8"));
    kept.plugins[0].rights = { history: true, home: true };
    fs.writeFileSync(file, JSON.stringify(kept));
    h.store.reloadPlugins();
    assert.deepEqual(plain(h.store.pluginHere("lamp").kept.rights), MANIFEST.rights);
  } finally {
    await h.close();
  }
});

test("what's filled in: by its kind, a secret sealed and never shown", async () => {
  const h = await load();
  try {
    await h.install(h.folder("lamp", MANIFEST));
    const { store } = h;
    assert.deepEqual(plain(store.valuesFor(store.pluginHere("lamp"))), { token: "", name: "", bright: true, colour: "blue" });
    await store.setPluginValue("lamp", "token", "  s3cret  ");
    await store.setPluginValue("lamp", "name", "Desk");
    await store.setPluginValue("lamp", "bright", false);
    await store.setPluginValue("lamp", "colour", "red");
    await assert.rejects(store.setPluginValue("lamp", "colour", "green"), /No such choice/);
    await assert.rejects(store.setPluginValue("lamp", "other", "x"), /No such field/);
    await assert.rejects(store.setPluginValue("nobody", "name", "x"), /No such field/);
    assert.deepEqual(plain(store.valuesFor(store.pluginHere("lamp"))), { token: "s3cret", name: "Desk", bright: false, colour: "red" });
    assert.deepEqual(plain(store.valuesShown(store.pluginHere("lamp"))), { token: true, name: "Desk", bright: false, colour: "red" });
    assert.doesNotMatch(fs.readFileSync(path.join(h.root, "data", "plugins.json"), "utf8"), /s3cret/);
    // In a backup neither the secret nor the code, and no path of this computer.
    const backup = plain(store.pluginsForBackup());
    assert.deepEqual(backup.plugins[0].values, { name: "Desk", bright: false, colour: "red" });
    assert.doesNotMatch(JSON.stringify(backup), /songsta-plugins|enc:/);
  } finally {
    await h.close();
  }
});

test("a newer version: asked for, more rights told, its switch and what was filled in kept", async () => {
  const h = await load();
  try {
    const { store } = h;
    const at = h.folder("lamp", MANIFEST);
    await h.install(at);
    await store.setPluginValue("lamp", "name", "Desk");
    await store.setPluginValue("lamp", "bright", false);
    await store.setPluginOn("lamp", false);
    assert.equal(await store.lookForUpdate("lamp"), null);
    const setup = MANIFEST.setup.filter((s) => s.field?.key !== "bright");
    h.folder("lamp", { ...MANIFEST, version: "1.1.0", setup, rights: { ...MANIFEST.rights, home: true } }, "songsta.log('new')");
    const offer = await store.lookForUpdate("lamp");
    assert.equal(offer.installed, "1.0.0");
    assert.deepEqual(plain(offer.more), { home: true });
    const { kept } = await store.installPlugin(offer.ticket);
    assert.equal(kept.version, "1.1.0");
    assert.equal(kept.on, false, "it was off");
    assert.deepEqual(plain(kept.values), { name: "Desk" });
    // Gone for good: its files, what was filled in, and what it kept.
    await store.writeOwn("lamp", { a: 1 });
    await store.removePlugin("lamp");
    assert.equal(fs.existsSync(path.join(h.root, "plugins", "lamp")), false);
    assert.deepEqual(plain(store.readOwn("lamp")), {});
    assert.equal(store.installedPlugins().length, 0);
  } finally {
    await h.close();
  }
});

test("from GitHub: its files are fetched, too large ones and strangers refused, checked by its sum", async () => {
  const files = new Map();
  const asked = [];
  const h = await load({
    fetch: async (address) => {
      asked.push(String(address));
      const body = files.get(String(address));
      return new Response(body ?? "", { status: body === undefined ? 404 : 200 });
    },
  });
  try {
    const raw = "https://raw.githubusercontent.com/ada/lamp/HEAD";
    await assert.rejects(h.store.lookAtPlugin({ kind: "github", place: "https://evil.com/ada/lamp" }), /isn't an address on GitHub/);
    assert.equal(asked.length, 0);
    await assert.rejects(h.store.lookAtPlugin({ kind: "github", place: "ada/lamp" }), /no plugin\.json/);
    files.set(`${raw}/plugin.json`, "{");
    await assert.rejects(h.store.lookAtPlugin({ kind: "github", place: "ada/lamp" }), /isn't valid JSON/);
    files.set(`${raw}/plugin.json`, JSON.stringify({ ...MANIFEST, api: 2 }));
    await assert.rejects(h.store.lookAtPlugin({ kind: "github", place: "ada/lamp" }), /needs a newer Songsta/);
    files.set(`${raw}/plugin.json`, JSON.stringify({ ...MANIFEST, icon: undefined, source: undefined }));
    await assert.rejects(h.store.lookAtPlugin({ kind: "github", place: "ada/lamp" }), /main\.js is missing/);
    files.set(`${raw}/main.js`, "x".repeat(1024 * 1024 + 1));
    await assert.rejects(h.store.lookAtPlugin({ kind: "github", place: "ada/lamp" }), /too large/);
    files.set(`${raw}/main.js`, "songsta.log('hi')");
    const offer = plain(await h.store.lookAtPlugin({ kind: "github", place: "ada/lamp" }));
    assert.equal(offer.page, "https://github.com/ada/lamp");
    assert.equal(offer.checked, false);
    // The same files, named in Songsta's list as they are, count as looked through; another version doesn't.
    const sum = h.store.sumOf({ manifest: files.get(`${raw}/plugin.json`), code: files.get(`${raw}/main.js`), icon: "", picture: null });
    const { id, name, author, description, version, color } = MANIFEST;
    files.set("https://raw.githubusercontent.com/steggi-bernd/Songsta/HEAD/plugins/index.json", JSON.stringify({ plugins: [{ id, name, author, description, version, color, source: "ada/lamp", sum }] }));
    const list = plain(await h.store.refreshList());
    assert.deepEqual(list.map((p) => p.id), ["lamp", "listenbrainz"], "what came with the app stays listed");
    assert.equal((await h.store.lookAtPlugin({ kind: "listed", id: "lamp" })).checked, true);
    files.set(`${raw}/main.js`, "songsta.log('changed')");
    assert.equal((await h.store.lookAtPlugin({ kind: "listed", id: "lamp" })).checked, false);
    // The one that came with the app needs no internet.
    const before = asked.length;
    assert.equal((await h.store.lookAtPlugin({ kind: "listed", id: "listenbrainz" })).from, "songsta");
    assert.equal(asked.length, before);
  } finally {
    await h.close();
  }
});

test("a backup brings plugins back as entries to install again, and leaves the ones here alone", async () => {
  const h = await load();
  try {
    await h.install(h.folder("lamp", MANIFEST));
    await h.store.setPluginValue("lamp", "name", "Here");
    const other = { id: "fan", version: "2.0.0", from: { kind: "github", place: "ada/fan" }, on: true, rights: { playing: true }, sum: "", checked: false, at: 5, values: { speed: "3", __proto__: { x: 1 } } };
    const text = h.store.pluginsFromBackup({ plugins: [{ ...other, id: "lamp", values: { name: "Backup" } }, other, { ...other, id: "local", from: { kind: "folder", path: "C:/x" } }, { ...other, id: "../x" }, { ...other, id: "bad", rights: { all: true } }] });
    const { plugins } = JSON.parse(text);
    assert.deepEqual(plugins.map((p) => p.id), ["lamp", "fan"]);
    assert.equal(plugins[0].values.name, "Here");
    fs.writeFileSync(path.join(h.root, "data", "plugins.json"), text);
    h.store.reloadPlugins();
    assert.equal(h.store.pluginHere("fan").manifest, null);
    assert.equal(h.host.stateOf("fan").state, "missing");
    assert.equal(h.store.pluginsFromBackup({ plugins: [{ ...other, id: "lamp" }] }), null);
    assert.equal(h.store.pluginsFromBackup("nonsense"), null);
  } finally {
    await h.close();
  }
});

test("a request goes only where the rights reach, looked at again after every redirect", async () => {
  const seen = [];
  let answers = [];
  const h = await load({
    fetch: async (at, init) => {
      seen.push({ at: String(at), method: init.method, auth: init.headers.get("authorization"), cookie: init.headers.get("cookie"), agent: init.headers.get("user-agent"), body: init.body, redirect: init.redirect });
      return answers.shift() ?? new Response("{}", { status: 200 });
    },
  });
  try {
    const rights = { internet: ["api.example.org", "cdn.example.org"] };
    const find = async (host) => (host === "cdn.example.org" ? ["192.168.1.9"] : ["93.184.216.34"]);
    const go = (address, options = {}, r = rights) => h.host.fetchWith(r, address, options, "Songsta/test", find);
    const to = (location, status = 302) => new Response(null, { status, headers: { location } });
    assert.equal((await go("https://api.example.org/a")).ok, true);
    assert.equal(seen[0].redirect, "manual");
    for (const [address, said] of [
      ["https://example.org/", /no right to talk to example\.org/], ["http://api.example.org/", /need https/], ["https://me:pw@api.example.org/", /No login/], ["file:///c:/x", /Only http/], ["ftp://api.example.org/", /Only http/],
      ["http://localhost:8096/", /this computer itself/], ["http://127.0.0.1/", /this computer itself/], ["http://2130706433/", /this computer itself/], ["http://0x7f.1/", /this computer itself/], ["http://[::1]/", /this computer itself/], ["http://a.localhost/", /this computer itself/], ["http://0.0.0.0/", /this computer itself/],
      ["http://192.168.1.1/", /home network/], ["http://nas.local/", /home network/], ["http://[fe80::1]/", /home network/], ["https://cdn.example.org/", /leads into the home network/],
    ]) await assert.rejects(go(address), said, address);
    assert.equal(seen.length, 1, "none of them left the house");
    for (const [location, said] of [["http://192.168.1.1/", /home network/], ["http://127.0.0.1:9/", /this computer/], ["https://evil.com/", /no right to talk to evil\.com/], ["http://api.example.org/", /need https/]]) {
      answers = [to(location)];
      await assert.rejects(go("https://api.example.org/r"), said, location);
    }
    // Another house gets no login, and a 303 turns into a plain question.
    seen.length = 0;
    answers = [to("https://other.example.com/x", 303)];
    await go("https://api.example.org/p", { method: "POST", json: { a: 1 }, headers: { Authorization: "Token t", Cookie: "c", Host: "evil.com", "User-Agent": "me" } }, { internet: ["api.example.org", "other.example.com"] });
    assert.deepEqual(seen.map((s) => [s.method, s.auth, s.cookie, s.agent, s.body]), [["POST", "Token t", null, "Songsta/test", '{"a":1}'], ["GET", null, null, "Songsta/test", undefined]]);
    answers = Array.from({ length: 9 }, () => to("https://api.example.org/again"));
    await assert.rejects(go("https://api.example.org/"), /Too many redirects/);
    answers = [];
    await assert.rejects(go("https://api.example.org/", { body: "x".repeat(5 * 1024 * 1024 + 1) }), /too much to send/);
    await assert.rejects(go("https://api.example.org/", { method: "CONNECT" }), /No such method/);
    answers = [new Response(new ReadableStream({ pull: (c) => c.enqueue(new Uint8Array(1024 * 1024)) }))];
    await assert.rejects(go("https://api.example.org/"), /too large/);
    // The home network with its right, but never this computer.
    assert.equal((await go("http://192.168.1.1/", {}, { home: true })).ok, true);
    await assert.rejects(go("http://127.0.0.1/", {}, { home: true }), /this computer/);
  } finally {
    await h.close();
  }
});

test("a plugin is told what its rights allow, and nothing else answers it", async () => {
  const h = await load();
  try {
    h.host.wirePlugins({ window: () => h.page, without: false });
    await h.install(h.folder("lamp", MANIFEST));
    await h.install(h.folder("blind", { ...MANIFEST, id: "blind", name: "Blind", rights: {} }));
    const started = Date.now();
    // Counted before it was up (a phone's plays at the start of the app): it hears them once it is.
    h.listens.noteListen({ id: "a", title: "Early", artist: "Band", album: "LP", duration: 200, thumb: "x" }, started);
    h.listens.noteListen({ id: "b", title: "Before it was installed", artist: "Band", album: "LP", duration: 200, thumb: "" }, started - 60_000);
    h.host.startPlugins();
    const [lamp, blind] = ["lamp", "blind"].map((id) => h.views.find((v) => v.webContents.mainFrame.url === `songsta-plugin://${id}/`));
    assert.equal(h.host.stateOf("lamp").state, "starting");
    h.host.nowPlaying({ song: { id: "a", title: "One" }, playing: true, position: 0, at: 1 });
    h.host.nowPlaying({ song: { id: "a", title: "Two" }, playing: true, position: 0, at: 2 });
    assert.equal(lamp.webContents.sent.length, 0);
    h.say(lamp, "ready");
    h.say(blind, "ready");
    assert.equal(h.host.stateOf("lamp").state, "running");
    assert.deepEqual(lamp.webContents.sent.map(([channel, name, payload]) => [channel, name, payload.song.title]), [["plugin:event", "played", "Early"], ["plugin:event", "playing", "Two"]]);
    assert.equal(lamp.webContents.sent[0][2].song.thumb, undefined, "no picture's address goes along");
    assert.equal(blind.webContents.sent.length, 0);
    // Its rights are looked at on every call.
    assert.equal(plain(await h.call(lamp, "player.now")).value.song.title, "Two");
    assert.match((await h.call(blind, "player.now")).error, /needs the right “playing”/);
    for (const what of ["player.do", "library.songs", "library.liked", "playlists.create", "likes.set", "history.plays"]) assert.match((await h.call(lamp, what, "play")).error, /needs the right/, what);
    for (const what of ["__proto__", "constructor", "toString", "", null, 5]) assert.match((await h.call(lamp, what)).error, /No such call/);
    // Whose call it is, is seen by the page it comes from.
    const strange = { webContents: { mainFrame: { url: "songsta-plugin://lamp/" } } };
    assert.equal((await h.call(strange, "player.now")).error, "Not a plugin");
    lamp.webContents.mainFrame = { url: "https://evil.com/" };
    assert.equal((await h.call(lamp, "player.now")).error, "Not a plugin");
    lamp.webContents.mainFrame = { url: "songsta-plugin://lamp/" };
    // What it keeps is its own.
    assert.equal(plain(await h.call(lamp, "storage.write", "k", { n: 1 })).error, undefined);
    assert.deepEqual(plain(await h.call(lamp, "storage.read", "k")), { value: { n: 1 } });
    assert.deepEqual(plain(await h.call(blind, "storage.read", "k")), { value: null });
    assert.match((await h.call(lamp, "storage.write", "big", "x".repeat(1024 * 1024))).error, /1 MB/);
    assert.match((await h.call(lamp, "storage.write", "__proto__", {})).error, /needs a name/);
    // Settings, a menu's entry and a button go to it alone.
    lamp.webContents.sent.length = 0;
    h.host.valuesChanged("lamp");
    h.host.menuChosen("lamp", "light", { id: "a" });
    h.host.menuChosen("lamp", "nothing", { id: "a" });
    h.host.buttonPressed("lamp", "older");
    assert.throws(() => h.host.buttonPressed("lamp", "nothing"), /No such button/);
    assert.deepEqual(lamp.webContents.sent.map((m) => m[1]), ["settings", "menu", "button"]);
    assert.equal(lamp.webContents.sent[2][2].plays.length, 2, "the last thirty days, once, by a press");
    assert.equal(blind.webContents.sent.length, 0);
  } finally {
    await h.close();
  }
});

test("its page can do nothing: no other address, no window, no permission, no download", async () => {
  const h = await load();
  try {
    h.host.wirePlugins({ window: () => h.page, without: false });
    await h.install(h.folder("lamp", MANIFEST));
    h.host.startPlugins();
    const own = h.sessions.get("plugin-lamp");
    const { webPreferences } = h.views[0].options;
    assert.equal(webPreferences.sandbox && webPreferences.contextIsolation && !webPreferences.nodeIntegration, true);
    const allowed = (url) => { let answer; own.before({ url }, (a) => { answer = a; }); return !answer.cancel; };
    assert.equal(allowed("songsta-plugin://lamp/main.js"), true);
    for (const url of ["https://api.example.org/", "http://127.0.0.1/", "songsta-plugin://blind/main.js", "songsta-plugin://lampx/", "file:///c:/x", "ws://x/", "data:text/html,x"]) assert.equal(allowed(url), false, url);
    let granted;
    own.permission(null, "media", (yes) => { granted = yes; });
    assert.equal(granted, false);
    assert.equal(own.check(), false);
    assert.deepEqual(plain(h.views[0].webContents.opens()), { action: "deny" });
    const serve = own.handlers.get("songsta-plugin");
    const page = serve({ url: "songsta-plugin://lamp/" });
    assert.match(page.headers.get("content-security-policy"), /default-src 'none'; worker-src 'self'/);
    const worker = serve({ url: "songsta-plugin://lamp/songsta.js" });
    assert.match(await worker.text(), /^const PLUGIN = \{"api":1,"id":"lamp"/);
    assert.doesNotMatch(worker.headers.get("content-security-policy"), /unsafe|connect-src/);
    for (const url of ["songsta-plugin://lamp/plugin.json", "songsta-plugin://lamp/../blind/main.js", "songsta-plugin://blind/main.js"]) assert.equal(serve({ url }).status, 404, url);
  } finally {
    await h.close();
  }
});

test("one that crashes starts again, and is switched off after the third time", async () => {
  const h = await load();
  try {
    h.host.wirePlugins({ window: () => h.page, without: false });
    await h.install(h.folder("lamp", MANIFEST));
    h.host.startPlugins();
    for (let i = 0; i < 3; i++) {
      assert.equal(h.views.length, i + 1);
      h.say(h.views[i], "stuck");
      if (i < 2) {
        assert.equal(h.host.stateOf("lamp").state, "starting");
        h.host.startPlugins(); // as its timer would, five seconds later
      }
    }
    await soon(30);
    assert.equal(h.host.stateOf("lamp").state, "off");
    assert.match(h.host.stateOf("lamp").problem, /three times/);
    assert.equal(h.store.pluginHere("lamp").kept.on, false);
    assert.deepEqual(plain(h.host.pluginNotes()).map((n) => [n.what, n.count ?? 1]), [["stopped", 1], ["crashed", 2]]);
  } finally {
    await h.close();
  }
});

test("an update that can't be put in place leaves the version that's here, and leftovers go at the next start", async (t) => {
  const h = await load();
  try {
    await h.install(h.folder("lamp", MANIFEST, "songsta.log('one')"));
    const at = path.join(h.root, "plugins", "lamp");
    const next = await h.store.lookAtPlugin({ kind: "folder", path: h.folder("lamp", { ...MANIFEST, version: "2.0.0" }, "songsta.log('two')") });
    const rename = fs.promises.rename;
    // The new files are held by something, for good.
    t.mock.method(fs.promises, "rename", async (from, to) => {
      if (path.basename(from).startsWith(".new-")) throw Object.assign(new Error("held"), { code: "EIO" });
      return rename(from, to);
    });
    await assert.rejects(h.store.installPlugin(next.ticket), /held/);
    assert.match(fs.readFileSync(path.join(at, "main.js"), "utf8"), /one/);
    assert.deepEqual(fs.readdirSync(path.join(h.root, "plugins")), ["lamp"]);
    // Held for a moment only: tried again.
    let held = 2;
    fs.promises.rename.mock.mockImplementation(async (from, to) => {
      if (held-- > 0) throw Object.assign(new Error("busy"), { code: "EPERM" });
      return rename(from, to);
    });
    await h.store.installPlugin(next.ticket);
    assert.match(fs.readFileSync(path.join(at, "main.js"), "utf8"), /two/);
    fs.promises.rename.mock.restore();
    for (const name of [".new-x", ".old-y"]) fs.mkdirSync(path.join(h.root, "plugins", name));
    await h.store.updateBundled();
    assert.deepEqual(fs.readdirSync(path.join(h.root, "plugins")), ["lamp"]);
  } finally {
    await h.close();
  }
});

test("a plugin stuck in a loop is noticed also while nothing happens; one that listens is left alone", async () => {
  const built = await build({ entryPoints: ["electron/plugin-preload.ts", "electron/plugin-worker.ts"], bundle: true, platform: "node", format: "cjs", external: ["electron"], write: false, outdir: "out", logLevel: "silent" });
  const code = (name) => built.outputFiles.find((f) => f.path.endsWith(name)).text;
  const run = (listens) => {
    const timers = [];
    const said = [];
    const worker = { postMessage: (m) => { if (listens) inside.onmessage({ data: structuredClone(m) }); } };
    // The worker's own script, with a plugin that does nothing.
    const inside = { postMessage: (m) => worker.onmessage({ data: structuredClone(m) }), addEventListener() {}, structuredClone };
    const page = {
      addEventListener: (_name, fn) => { page.loaded = fn; },
      setTimeout: (fn, ms) => timers.push({ fn, at: page.now + ms }),
      setInterval: (fn, every) => timers.push({ fn, at: page.now + every, every }),
      now: 0,
    };
    vm.runInNewContext(code("plugin-preload.js"), {
      window: page, Worker: function () { return worker; }, module: { exports: {} }, exports: {},
      require: () => ({ ipcRenderer: { on() {}, send: (...m) => said.push(m[1]), invoke: async () => ({}) } }),
    });
    page.loaded();
    vm.runInNewContext(`const PLUGIN = {"api":1,"id":"x","version":"1","songsta":"2","language":"en","texts":{}};\n${code("plugin-worker.js").replace(/import\(/g, "load(")}`, Object.assign(inside, { load: () => new Promise(() => {}), module: { exports: {} }, exports: {} }));
    for (let i = 0; i < 40 && timers.length; i++) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers.shift();
      page.now = next.at;
      if (page.now > 300_000) break;
      if (next.every) timers.push({ ...next, at: next.at + next.every });
      next.fn();
    }
    return said;
  };
  assert.deepEqual(run(true), []);
  assert.equal(run(false)[0], "stuck");
});

test("a plugin in a hurry waits for its turn instead of losing calls", async () => {
  const h = await load();
  try {
    h.host.wirePlugins({ window: () => h.page, without: false });
    await h.install(h.folder("lamp", MANIFEST));
    h.host.startPlugins();
    h.say(h.views[0], "ready");
    const at = Date.now();
    const answers = await Promise.all(Array.from({ length: 130 }, () => h.call(h.views[0], "settings.get")));
    assert.ok(answers.every((a) => !a.error));
    assert.ok(Date.now() - at >= 200, "the ones beyond a second's worth took their time");
    const flood = await Promise.all([...Array.from({ length: 2300 }, () => h.call(h.views[0], "settings.get")).slice(2250), Promise.resolve().then(() => h.host.stopPlugin("lamp"))].slice(0, 50));
    assert.ok(flood.every((a) => /Too many calls|stopped/.test(a.error)));
  } finally {
    await h.close();
  }
});

test("started with --no-plugins nothing runs, and the pages say so", async () => {
  const h = await load({ args: ["--no-plugins"] });
  try {
    const channels = [];
    h.ipc.registerPluginIpc({ handle: (name, fn) => { channels.push(name); h.handled.set(name, fn); }, on: (name) => channels.push(name) }, () => h.page);
    const said = [...fs.readFileSync(path.join(ROOT, "electron", "preload.ts"), "utf8").matchAll(/ipcRenderer\.(?:invoke|send)\("(plugins:[a-zA-Z]+)"/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(said)].sort(), [...channels].sort(), "every channel the page uses is there, and no other");
    await h.install(h.folder("lamp", MANIFEST));
    h.host.wirePlugins({ window: () => h.page, without: true });
    h.host.startPlugins();
    assert.equal(h.views.length, 0);
    const list = plain(await h.handled.get("plugins:list")());
    assert.equal(list.without, true);
    assert.equal(list.installed[0].state.state, "stopped");
    for (const id of ["../x", "", null, "Lamp", "a".repeat(60)]) await assert.rejects(async () => h.handled.get("plugins:remove")(null, id), /No such plugin/);
    // A folder is read only when it was picked here.
    await assert.rejects(async () => h.handled.get("plugins:look")(null, { folder: h.root }), /No such plugin/);
    assert.equal(await h.handled.get("plugins:pick")(), null);
    h.picked.push(h.folder("fan", { ...MANIFEST, id: "fan" }));
    assert.equal((await h.handled.get("plugins:pick")()).manifest.id, "fan");
  } finally {
    await h.close();
  }
});
