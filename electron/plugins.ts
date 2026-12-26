/**
 * What the pages under Settings → Extensions ask for (src/views/ExtensionsView.tsx, PluginView.tsx), and the
 * start and end of the plugins. main.ts registers these channels behind the check of who's asking.
 */
import { app, dialog, type BrowserWindow, type IpcMain } from "electron";
import { gitHubPage, readGitHub, type ListedPlugin, type PluginManifest, type PluginRights, type PluginValues } from "../src/lib/plugins";
import * as host from "./plugin-host";
import * as store from "./plugin-store";

/** An installed plugin as its page shows it. */
export interface PluginShown {
  id: string;
  version: string;
  from: store.PluginFrom["kind"];
  /** the page to read its code on */
  page: string;
  on: boolean;
  checked: boolean;
  /** null: its files are gone, it has to be installed again */
  manifest: PluginManifest | null;
  icon: string;
  /** of a secret only whether there is one */
  values: PluginValues;
  rights: PluginRights;
  state: host.PluginState;
  /** a newer version that waits for a yes */
  update: store.PluginOffer | null;
}

export interface PluginsShown {
  installed: PluginShown[];
  known: ListedPlugin[];
  /** Songsta was started without them (--no-plugins) */
  without: boolean;
  /** one of them wants to know what plays */
  listening: boolean;
}

/** Looked for by itself at most this often while Songsta runs. */
const UPDATES_EVERY_MS = 6 * 60 * 60_000;
/** After the page shows: the start of the app comes first. */
const START_AFTER_MS = 4000;

const updates = new Map<string, store.PluginOffer>();
let updatesAt = 0;

function pageOf(one: store.Installed): string {
  const { from, id } = one.kept;
  const place = readGitHub(from.kind === "github" ? from.place : (store.knownPlugins().find((p) => p.id === id)?.source ?? ""));
  return one.manifest?.source || (place && from.kind !== "folder" ? gitHubPage(place) : "");
}

const shown = (one: store.Installed): PluginShown => ({
  id: one.kept.id,
  version: one.kept.version,
  from: one.kept.from.kind,
  page: pageOf(one),
  on: one.kept.on,
  checked: one.kept.checked,
  manifest: one.manifest,
  icon: one.icon,
  values: one.manifest ? store.valuesShown(one) : {},
  rights: one.kept.rights,
  state: host.stateOf(one.kept.id),
  update: updates.get(one.kept.id) ?? null,
});

function listed(): PluginsShown {
  return { installed: store.installedPlugins().map(shown), known: store.knownPlugins(), without: host.startedWithoutPlugins(), listening: host.wantsPlaying() };
}

const idOf = (raw: unknown): string => {
  if (typeof raw !== "string" || !/^[a-z][a-z0-9-]{2,39}$/.test(raw)) throw new Error("No such plugin");
  return raw;
};

/** Newer versions of what's installed; the pages show them, nothing installs itself. */
async function lookForUpdates(force = false): Promise<void> {
  if (!force && Date.now() - updatesAt < UPDATES_EVERY_MS) return;
  updatesAt = Date.now();
  await store.refreshList();
  await Promise.all(
    store.installedPlugins().map(async (one) => {
      try {
        const offer = one.manifest && one.kept.from.kind !== "folder" ? await store.lookForUpdate(one.kept.id) : null;
        if (offer) updates.set(one.kept.id, offer);
        else updates.delete(one.kept.id);
      } catch {
        /* its place can't be reached now */
      }
    })
  );
  host.changed();
}

async function install(ticket: unknown): Promise<PluginShown> {
  if (typeof ticket !== "string") throw new Error("Look at the plugin again first");
  const before = new Map(store.installedPlugins().map((p) => [p.kept.id, p.kept.version]));
  const one = await store.installPlugin(ticket);
  const { id, version } = one.kept;
  updates.delete(id);
  host.notePlugin(id, before.has(id) ? "updated" : "installed", undefined, version);
  host.restartPlugin(id);
  host.changed();
  return shown(one);
}

interface Channels {
  handle(channel: string, listener: Parameters<IpcMain["handle"]>[1]): void;
  on(channel: string, listener: Parameters<IpcMain["on"]>[1]): void;
}

export function registerPluginIpc(ipc: Channels, window: () => BrowserWindow | null): void {
  ipc.handle("plugins:list", () => listed());
  ipc.handle("plugins:refresh", async () => {
    await lookForUpdates();
    return listed();
  });
  ipc.handle("plugins:look", (_e, raw: unknown) => {
    const where = raw as { listed?: unknown; github?: unknown } | null;
    if (typeof where?.github === "string") return store.lookAtPlugin({ kind: "github", place: where.github.slice(0, 400) });
    return store.lookAtPlugin({ kind: "listed", id: idOf(where?.listed) });
  });
  // A folder on this computer, for whoever writes a plugin: only one picked here is ever read.
  ipc.handle("plugins:pick", async () => {
    const parent = window();
    if (!parent) return null;
    const res = await dialog.showOpenDialog(parent, { title: "Choose a plugin's folder", properties: ["openDirectory"] });
    return res.canceled || !res.filePaths.length ? null : store.lookAtPlugin({ kind: "folder", path: res.filePaths[0] });
  });
  ipc.handle("plugins:install", (_e, ticket: unknown) => install(ticket));
  // Looks for a newer version now; one from a folder is loaded again when it asks for nothing new.
  ipc.handle("plugins:update", async (_e, raw: unknown) => {
    const id = idOf(raw);
    if (store.pluginHere(id)?.kept.from.kind !== "folder") await store.refreshList();
    const offer = await store.lookForUpdate(id);
    if (offer && offer.from === "folder" && !offer.more && offer.installed) return { installed: await install(offer.ticket), offer: null };
    if (offer) updates.set(id, offer);
    else updates.delete(id);
    host.changed();
    return { installed: null, offer };
  });
  ipc.handle("plugins:remove", async (_e, raw: unknown) => {
    const id = idOf(raw);
    host.stopPlugin(id);
    updates.delete(id);
    await store.removePlugin(id);
    host.notePlugin(id, "removed");
    host.changed();
  });
  ipc.handle("plugins:on", async (_e, raw: unknown, on: unknown) => {
    const id = idOf(raw);
    await store.setPluginOn(id, on === true);
    if (on === true) host.restartPlugin(id);
    else host.stopPlugin(id);
    host.notePlugin(id, on === true ? "on" : "off");
    host.changed();
  });
  ipc.handle("plugins:value", async (_e, raw: unknown, key: unknown, value: unknown) => {
    const id = idOf(raw);
    await store.setPluginValue(id, String(key), value);
    host.valuesChanged(id);
    host.changed();
  });
  ipc.handle("plugins:button", (_e, raw: unknown, key: unknown) => host.buttonPressed(idOf(raw), key));
  ipc.handle("plugins:notes", () => host.pluginNotes());
  ipc.handle("plugins:clearNotes", () => host.clearPluginNotes());
  ipc.on("plugins:menu", (_e, raw: unknown, key: unknown, song: unknown) => {
    const s = song as Partial<host.PluginSong> | null;
    if (s && typeof s.id === "string") host.menuChosen(idOf(raw), key, s as host.PluginSong);
  });
  ipc.on("plugins:playing", (_e, now: unknown) => host.nowPlaying((now as host.PluginNow | null) ?? null));
  ipc.on("plugins:language", (_e, language: unknown) => host.setPluginLanguage(language));
  ipc.on("plugins:answer", (_e, n: unknown, answer: unknown) => host.pageAnswered(n, answer));
}

/** Once, when the window is there. */
export function startAllPlugins(window: () => BrowserWindow | null): void {
  host.wirePlugins({ window, without: process.argv.includes("--no-plugins") || app.commandLine.hasSwitch("no-plugins") });
  setTimeout(() => {
    void store
      .updateBundled()
      .catch(() => undefined)
      .then(() => host.startPlugins());
  }, START_AFTER_MS);
}

/** After a backup was brought in: read again, and started as it says. */
export function reloadAllPlugins(): void {
  host.stopPlugins(false);
  store.reloadPlugins();
  host.startPlugins();
  host.changed();
}

/** Everything of Songsta's on this computer is erased, theirs too. */
export function forgetAllPlugins(): void {
  host.stopPlugins(false);
  store.reloadPlugins();
  host.dropPluginNotes();
  updates.clear();
  host.changed();
}

export const stopAllPlugins = (): void => host.stopPlugins();
