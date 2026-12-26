/**
 * The plugins on this computer (Settings → Extensions): their files in the data folder's plugins/<id>, what
 * was agreed to when they were installed, what was filled in on their page, and where new ones come from:
 * Songsta's own list (plugins/index.json, some of them come with the app), an address on GitHub, or a folder
 * here for whoever writes one. Nothing here runs their code; that's plugin-host.ts.
 *
 * What gets installed is exactly what was shown before: the files looked at are held by a ticket, and the
 * ticket is what's installed. Their sum is kept, and files changed since then are not run.
 */
import { app } from "electron";
import { createHash, randomUUID } from "crypto";
import * as fs from "fs";
import * as path from "path";
import {
  gitHubFile,
  gitHubPage,
  moreRights,
  newerVersion,
  noRights,
  PLUGIN_API,
  readGitHub,
  readManifest,
  readPluginList,
  type ListedPlugin,
  type PluginField,
  type PluginManifest,
  type PluginRights,
  type PluginValues,
} from "../src/lib/plugins";
import * as persist from "./persist";
import { openSecret, sealSecret } from "./secrets";

export type PluginFrom = { kind: "songsta" } | { kind: "github"; place: string } | { kind: "folder"; path: string };

/** What's kept of an installed plugin (data/plugins.json). */
export interface KeptPlugin {
  id: string;
  version: string;
  from: PluginFrom;
  on: boolean;
  /** what was agreed to: a newer version that asks for more waits for a yes */
  rights: PluginRights;
  sum: string;
  /** its files were in Songsta's list as they are */
  checked: boolean;
  /** when it was installed; plays from before it aren't its business */
  at: number;
  /** filled in on its page; secrets sealed by the system */
  values: PluginValues;
}

export interface PluginFiles {
  /** plugin.json, as it is */
  manifest: string;
  code: string;
  /** the picture's file name and content; "" without one */
  icon: string;
  picture: Buffer | null;
}

export interface Installed {
  kept: KeptPlugin;
  /** null when its files are gone or not the ones that were installed (a restored backup, a moved folder) */
  manifest: PluginManifest | null;
  code: string;
  /** the picture as a data address, for an <img> only */
  icon: string;
}

/** A plugin looked at, not installed yet. */
export interface PluginOffer {
  ticket: string;
  manifest: PluginManifest;
  icon: string;
  /** bytes of its files */
  size: number;
  checked: boolean;
  from: PluginFrom["kind"];
  /** the page to read its code on */
  page: string;
  /** the version here now, if there's one */
  installed: string;
  /** what it asks for beyond what the installed version was given */
  more: PluginRights | null;
}

const STORE = "plugins";
const MANIFEST_MAX = 128 * 1024;
const CODE_MAX = 1024 * 1024;
const ICON_MAX = 128 * 1024;
const MAX_INSTALLED = 40;
/** The list on GitHub: read again after this long at the soonest. */
const LIST_FRESH_MS = 6 * 60 * 60_000;
const LIST_AT = gitHubFile({ repo: "steggi-bernd/Songsta", ref: "HEAD", path: "plugins" }, "index.json");

const root = (): string => path.join(app.getPath("userData"), "plugins");
const folderOf = (id: string): string => path.join(root(), id);
/** The plugins that come with the app (package.json build:electron copies plugins/ there). */
const bundled = (): string => path.join(__dirname, "plugins");

let installed: Map<string, Installed> | null = null;

/* ------------------------------------------------------------------ files */

const unix = (text: string): string => text.replace(/\r\n/g, "\n");

/** The sum of a plugin's files, the same whatever line ends a checkout gave them. */
export function sumOf(files: PluginFiles): string {
  const sum = createHash("sha256");
  const picture = files.picture ? (files.icon.endsWith(".svg") ? unix(files.picture.toString("utf8")) : files.picture.toString("base64")) : "";
  for (const part of [files.manifest, files.code, picture]) {
    const text = unix(part);
    sum.update(`${Buffer.byteLength(text)}\n`).update(text);
  }
  return sum.digest("hex");
}

const sizeOf = (files: PluginFiles): number => Buffer.byteLength(files.manifest) + Buffer.byteLength(files.code) + (files.picture?.length ?? 0);

function iconAddress(files: PluginFiles): string {
  if (!files.picture) return "";
  return `data:image/${files.icon.endsWith(".svg") ? "svg+xml" : "png"};base64,${files.picture.toString("base64")}`;
}

function manifestOf(text: string): PluginManifest {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("plugin.json isn't valid JSON");
  }
  const read = readManifest(raw);
  if ("problem" in read) throw new Error(`plugin.json: ${read.problem}`);
  if (read.manifest.api > PLUGIN_API) throw new Error("This plugin needs a newer Songsta");
  return read.manifest;
}

/** A plugin's files out of a folder; `read` gives a file's bytes or null. */
async function gather(read: (file: string, max: number) => Promise<Buffer | null>): Promise<{ manifest: PluginManifest; files: PluginFiles }> {
  const text = (await read("plugin.json", MANIFEST_MAX))?.toString("utf8");
  if (!text) throw new Error("There's no plugin.json there");
  const manifest = manifestOf(text);
  const code = (await read(manifest.main, CODE_MAX))?.toString("utf8");
  if (!code) throw new Error(`${manifest.main} is missing`);
  const picture = manifest.icon ? await read(manifest.icon, ICON_MAX) : null;
  return { manifest, files: { manifest: text, code, icon: picture ? manifest.icon : "", picture } };
}

const fromFolder = (folder: string) => async (file: string, max: number): Promise<Buffer | null> => {
  try {
    const at = path.join(folder, file);
    const stat = await fs.promises.stat(at);
    if (!stat.isFile()) return null;
    if (stat.size > max) throw new Error(`${file} is too large`);
    return await fs.promises.readFile(at);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
};

const fromGitHub = (place: NonNullable<ReturnType<typeof readGitHub>>) => async (file: string, max: number): Promise<Buffer | null> => {
  const res = await fetch(gitHubFile(place, file), { signal: AbortSignal.timeout(15_000), headers: { "Cache-Control": "no-cache" } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  if (Number(res.headers.get("content-length") ?? 0) > max) throw new Error(`${file} is too large`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > max) throw new Error(`${file} is too large`);
  return bytes;
};

/* ------------------------------------------------------------------ what's installed */

function readKept(from: unknown = persist.readData(STORE)): KeptPlugin[] {
  const raw = from as { plugins?: unknown } | null;
  if (!Array.isArray(raw?.plugins)) return [];
  return raw.plugins.slice(0, MAX_INSTALLED).flatMap((p: Partial<KeptPlugin> | null): KeptPlugin[] => {
    // Read as strictly as a manifest: this file can be edited, and a backup may come from anywhere.
    const read = readManifest({ api: PLUGIN_API, id: p?.id, name: "-", author: "-", description: "-", version: p?.version, rights: p?.rights });
    if ("problem" in read || !p) return [];
    const source: PluginFrom =
      p.from?.kind === "github" && typeof p.from.place === "string" && readGitHub(p.from.place)
        ? { kind: "github", place: p.from.place }
        : p.from?.kind === "folder" && typeof p.from.path === "string"
          ? { kind: "folder", path: p.from.path }
          : { kind: "songsta" };
    const values = Object.fromEntries(Object.entries(p.values ?? {}).filter(([k, v]) => /^[a-zA-Z][\w-]{0,31}$/.test(k) && (typeof v === "boolean" || (typeof v === "string" && v.length < 20_000))));
    return [{ id: read.manifest.id, version: read.manifest.version, from: source, on: p.on === true, rights: read.manifest.rights, sum: String(p.sum ?? ""), checked: p.checked === true, at: Number(p.at) || 0, values }];
  });
}

function loadOne(kept: KeptPlugin): Installed {
  const nothing: Installed = { kept, manifest: null, code: "", icon: "" };
  try {
    const at = folderOf(kept.id);
    const text = fs.readFileSync(path.join(at, "plugin.json"), "utf8");
    const manifest = manifestOf(text);
    if (manifest.id !== kept.id) return nothing;
    const code = fs.readFileSync(path.join(at, manifest.main), "utf8");
    const picture = manifest.icon && fs.existsSync(path.join(at, manifest.icon)) ? fs.readFileSync(path.join(at, manifest.icon)) : null;
    const files: PluginFiles = { manifest: text, code, icon: picture ? manifest.icon : "", picture };
    // Changed on the disk since: not what was agreed to. The rights are the ones in these very files.
    if (sumOf(files) !== kept.sum) return nothing;
    return { kept: { ...kept, version: manifest.version, rights: manifest.rights }, manifest, code, icon: iconAddress(files) };
  } catch {
    return nothing;
  }
}

function all(): Map<string, Installed> {
  installed ??= new Map(readKept().map((kept) => [kept.id, loadOne(kept)]));
  return installed;
}

/** Read again from the disk (a restored backup). */
export function reloadPlugins(): void {
  installed = null;
}

export const installedPlugins = (): Installed[] => [...all().values()];
export const pluginHere = (id: string): Installed | undefined => all().get(id);

async function save(): Promise<void> {
  await persist.writeData(STORE, { v: 1, plugins: installedPlugins().map((p) => p.kept) });
}

/** Changes what's kept of one; nothing when it isn't there. */
async function keep(id: string, change: Partial<KeptPlugin>): Promise<void> {
  const one = all().get(id);
  if (!one) return;
  one.kept = { ...one.kept, ...change };
  await save();
}

export const setPluginOn = (id: string, on: boolean): Promise<void> => keep(id, { on });

const fieldsOf = (m: PluginManifest | null): PluginField[] => (m?.setup ?? []).flatMap((s) => (s.field ? [s.field] : []));

/** What was filled in, for the plugin itself: secrets opened, what nobody touched as it starts out. */
export function valuesFor(one: Installed): PluginValues {
  return Object.fromEntries(
    fieldsOf(one.manifest).map((f) => {
      const kept = one.kept.values[f.key];
      if (f.type === "secret") return [f.key, typeof kept === "string" ? openSecret(kept) : ""];
      return [f.key, kept ?? f.start ?? ""];
    })
  );
}

/** The same for the page: of a secret only whether there is one. */
export function valuesShown(one: Installed): PluginValues {
  const values = valuesFor(one);
  for (const f of fieldsOf(one.manifest)) if (f.type === "secret") values[f.key] = !!values[f.key];
  return values;
}

/** Fills in one field, by its kind; anything it can't be is refused. */
export async function setPluginValue(id: string, key: string, value: unknown): Promise<void> {
  const one = all().get(id);
  const field = fieldsOf(one?.manifest ?? null).find((f) => f.key === key);
  if (!one || !field) throw new Error("No such field");
  let kept: string | boolean;
  if (field.type === "switch") kept = value === true;
  else {
    const text = typeof value === "string" ? value.trim().slice(0, 4000) : "";
    if (field.type === "choice" && !field.options?.some((o) => o.value === text)) throw new Error("No such choice");
    kept = field.type === "secret" ? sealSecret(text) : text;
  }
  await keep(id, { values: { ...one.kept.values, [key]: kept } });
}

/* ------------------------------------------------------------------ new ones */

let listed: ListedPlugin[] | null = null;
let listAsked = 0;

/** Songsta's list: the one that came with the app, or the newer one from GitHub once it was read. */
export function knownPlugins(): ListedPlugin[] {
  if (!listed) {
    try {
      listed = readPluginList(JSON.parse(fs.readFileSync(path.join(bundled(), "index.json"), "utf8")));
    } catch {
      listed = [];
    }
  }
  return listed;
}

/** Asks GitHub for the list as it is today, at most every few hours; the one at hand stays when it can't be read. */
export async function refreshList(now = Date.now()): Promise<ListedPlugin[]> {
  const had = knownPlugins();
  if (now - listAsked < LIST_FRESH_MS) return had;
  listAsked = now;
  try {
    const res = await fetch(LIST_AT, { signal: AbortSignal.timeout(10_000) });
    if (res.ok) {
      const text = await res.text();
      if (text.length < 1024 * 1024) {
        const fresh = readPluginList(JSON.parse(text));
        // What came with this app stays listed, whatever a list from elsewhere leaves out.
        if (fresh.length) listed = [...fresh, ...had.filter((h) => !fresh.some((f) => f.id === h.id))];
      }
    }
  } catch {
    /* offline, or switched off in Settings: the list at hand */
  }
  return knownPlugins();
}

const comesAlong = (id: string): boolean => /^[a-z][a-z0-9-]{2,39}$/.test(id) && fs.existsSync(path.join(bundled(), id, "plugin.json"));

const tickets = new Map<string, { manifest: PluginManifest; files: PluginFiles; from: PluginFrom; sum: string; checked: boolean }>();
const MAX_TICKETS = 60;

/**
 * Looks at a plugin without installing it: `where` is an id from Songsta's list, an address on GitHub, or a
 * folder here. What comes back carries a ticket for exactly these files.
 */
export async function lookAtPlugin(where: PluginFrom | { kind: "listed"; id: string }): Promise<PluginOffer> {
  let from: PluginFrom;
  let found: Awaited<ReturnType<typeof gather>>;
  let page = "";
  if (where.kind === "listed" || where.kind === "songsta") {
    const id = "id" in where ? where.id : "";
    const entry = knownPlugins().find((p) => p.id === id);
    const place = entry && readGitHub(entry.source);
    // The copy that came with the app needs no internet; only a newer one is fetched.
    const own = comesAlong(id) ? await gather(fromFolder(path.join(bundled(), id))) : null;
    if (own && (!entry || !place || !newerVersion(entry.version, own.manifest.version))) {
      found = own;
      from = { kind: "songsta" };
    } else if (entry && place) {
      found = await gather(fromGitHub(place));
      from = { kind: "github", place: entry.source };
    } else throw new Error("It isn't in Songsta's list");
    if (place) page = gitHubPage(place);
  } else if (where.kind === "github") {
    const place = readGitHub(where.place);
    if (!place) throw new Error("That isn't an address on GitHub");
    found = await gather(fromGitHub(place));
    from = { kind: "github", place: where.place.trim() };
    page = gitHubPage(place);
  } else {
    found = await gather(fromFolder(where.path));
    from = where;
  }
  const { manifest, files } = found;
  const sum = sumOf(files);
  const checked = from.kind === "songsta" || knownPlugins().some((p) => p.id === manifest.id && p.sum === sum);
  const ticket = randomUUID();
  tickets.set(ticket, { manifest, files, from, sum, checked });
  while (tickets.size > MAX_TICKETS) tickets.delete(tickets.keys().next().value as string);
  const here = all().get(manifest.id);
  const more = here?.manifest ? moreRights(here.kept.rights, manifest.rights) : null;
  return {
    ticket,
    manifest,
    icon: iconAddress(files),
    size: sizeOf(files),
    checked,
    from: from.kind,
    page: manifest.source || page,
    installed: here?.manifest ? here.kept.version : "",
    more: more && !noRights(more) ? more : null,
  };
}

/** Moves a folder. Windows may hold its files a moment longer (a virus scanner looking at what was just written). */
async function moved(from: string, to: string): Promise<void> {
  for (let tries = 0; ; tries++) {
    try {
      return await fs.promises.rename(from, to);
    } catch (err) {
      if (tries >= 20 || !["EPERM", "EACCES", "EBUSY"].includes((err as NodeJS.ErrnoException).code ?? "")) throw err;
      await new Promise((go) => setTimeout(go, 100));
    }
  }
}

/** Installs what a ticket stands for, switched on unless an older version was switched off. What was filled in stays. */
export async function installPlugin(ticket: string, now = Date.now()): Promise<Installed> {
  const offer = tickets.get(ticket);
  if (!offer) throw new Error("Look at the plugin again first");
  const { manifest, files, from, sum, checked } = offer;
  const before = all().get(manifest.id);
  if (!before && all().size >= MAX_INSTALLED) throw new Error(`At most ${MAX_INSTALLED} plugins`);
  const at = folderOf(manifest.id);
  const next = path.join(root(), `.new-${randomUUID()}`);
  const old = path.join(root(), `.old-${randomUUID()}`);
  let had = false;
  await fs.promises.mkdir(next, { recursive: true });
  try {
    await fs.promises.writeFile(path.join(next, "plugin.json"), files.manifest, "utf8");
    await fs.promises.writeFile(path.join(next, manifest.main), files.code, "utf8");
    if (files.picture) await fs.promises.writeFile(path.join(next, files.icon), files.picture);
    // The version that's here goes only once the new one is in its place.
    if (fs.existsSync(at)) {
      await moved(at, old);
      had = true;
    }
    await moved(next, at);
  } catch (err) {
    if (had) await moved(old, at).catch(() => undefined);
    await fs.promises.rm(next, { recursive: true, force: true }).catch(() => undefined);
    throw err;
  }
  await fs.promises.rm(old, { recursive: true, force: true }).catch(() => undefined);
  tickets.delete(ticket);
  const fields = new Set(fieldsOf(manifest).map((f) => f.key));
  const one: Installed = {
    kept: {
      id: manifest.id,
      version: manifest.version,
      from,
      on: before?.kept.on ?? true,
      rights: manifest.rights,
      sum,
      checked,
      at: before?.kept.at || now,
      values: Object.fromEntries(Object.entries(before?.kept.values ?? {}).filter(([k]) => fields.has(k))),
    },
    manifest,
    code: files.code,
    icon: iconAddress(files),
  };
  all().set(manifest.id, one);
  await save();
  return one;
}

/** Takes a plugin off this computer: its files, what was filled in, and what it kept itself. */
export async function removePlugin(id: string): Promise<void> {
  if (!all().delete(id)) return;
  await save();
  await fs.promises.rm(folderOf(id), { recursive: true, force: true });
  await persist.writeData(`plugin-${id}`, {});
}

/**
 * A newer version of an installed one, or null: from where it came from. One that came with the app is taken
 * without asking when it wants nothing new (the app itself was updated); any other waits for a press.
 */
export async function lookForUpdate(id: string): Promise<PluginOffer | null> {
  const one = all().get(id);
  if (!one) return null;
  const { from, version } = one.kept;
  // Without its files there's nothing to compare: the same version again is what's wanted.
  const offer = await lookAtPlugin(from.kind === "songsta" ? { kind: "listed", id } : from);
  if (offer.manifest.id !== id) throw new Error("Another plugin lives there now");
  const wanted = !one.manifest || newerVersion(offer.manifest.version, version) || (from.kind === "folder" && tickets.get(offer.ticket)?.sum !== one.kept.sum);
  return wanted ? offer : null;
}

/** At the start: what came with this version of the app replaces its older copy, if it asks for nothing new. */
export async function updateBundled(): Promise<string[]> {
  const done: string[] = [];
  // What an installation cut off in the middle left behind.
  for (const name of await fs.promises.readdir(root()).catch(() => [] as string[])) {
    if (/^\.(?:new|old)-/.test(name)) await fs.promises.rm(path.join(root(), name), { recursive: true, force: true }).catch(() => undefined);
  }
  for (const one of installedPlugins()) {
    if (one.kept.from.kind !== "songsta" || !comesAlong(one.kept.id)) continue;
    try {
      const offer = await lookForUpdate(one.kept.id);
      if (!offer || offer.more) continue;
      await installPlugin(offer.ticket);
      done.push(one.kept.id);
    } catch (err) {
      console.warn(`[plugins] ${one.kept.id} stays as it is:`, err instanceof Error ? err.message : err);
    }
  }
  return done;
}

/* ------------------------------------------------------------------ what a plugin keeps itself */

const OWN_MAX = 1024 * 1024;

export function readOwn(id: string): Record<string, unknown> {
  const raw = persist.readData(`plugin-${id}`);
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

export async function writeOwn(id: string, own: Record<string, unknown>): Promise<void> {
  if (Buffer.byteLength(JSON.stringify(own)) > OWN_MAX) throw new Error("A plugin can keep 1 MB at most");
  await persist.writeData(`plugin-${id}`, own);
}

/**
 * A backup's plugins beside the ones here, as the file they're kept in: what's here stays as it is, its
 * secrets too; what isn't comes back as an entry without files, to be installed again from its page.
 */
export function pluginsFromBackup(raw: unknown): string | null {
  const had = installedPlugins().map((p) => p.kept);
  const more = readKept(raw).filter((p) => p.from.kind !== "folder" && !had.some((h) => h.id === p.id));
  return more.length ? JSON.stringify({ v: 1, plugins: [...had, ...more].slice(0, MAX_INSTALLED) }) : null;
}

/** For a backup: what's installed and how it's set, without secrets and without the code itself. */
export function pluginsForBackup(): unknown {
  return {
    v: 1,
    plugins: installedPlugins().map((p) => {
      const secrets = new Set(fieldsOf(p.manifest).filter((f) => f.type === "secret").map((f) => f.key));
      const values = p.manifest ? Object.fromEntries(Object.entries(p.kept.values).filter(([k]) => !secrets.has(k))) : {};
      return { ...p.kept, from: p.kept.from.kind === "folder" ? { kind: "folder", path: "" } : p.kept.from, values };
    }),
  };
}
