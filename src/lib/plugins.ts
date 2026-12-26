/**
 * Plugins (Settings → Extensions; the user's pick of 2026-12-05): what a plugin says about itself in its
 * plugin.json, the rights it asks for, and which addresses it may reach. Pure, for the main process
 * (electron/plugin-store.ts, plugin-host.ts), the pages and the tests. How to write one: plugins/README.md.
 *
 * A plugin is a folder: plugin.json, one JavaScript file, and a picture if it likes. It runs in a sandbox of
 * its own without files, programs, logins or a network; everything it does goes through Songsta, which looks
 * at its rights each time. What isn't asked for in plugin.json, and agreed to before installing, doesn't work.
 */
import { isHomeHost } from "./netServices";

/** The version of what a plugin can use; a plugin says which one it was written for. */
export const PLUGIN_API = 1;
/** Songsta's own, listed beside the installed ones; no plugin can take their names. */
export const BUILT_IN = ["home-assistant", "discord", "genius"] as const;
export type BuiltIn = (typeof BUILT_IN)[number];

export const PLUGIN_RIGHTS = ["playing", "control", "library", "playlists", "history", "home"] as const;
export type PluginRight = (typeof PLUGIN_RIGHTS)[number];
export type PluginRights = { [K in PluginRight]?: true } & {
  /** names on the internet it may talk to: "api.example.org", or "*.example.org" for all under it */
  internet?: string[];
};

export interface PluginField {
  key: string;
  /** a secret is kept sealed by the system and never leaves for the page again */
  type: "text" | "secret" | "switch" | "choice";
  label: string;
  placeholder?: string;
  options?: { value: string; label: string }[];
  /** a switch's or a choice's value before anyone touched it */
  start?: string | boolean;
}

export interface PluginButton {
  key: string;
  label: string;
  /** a press hands it this many days of plays, once; it needs no right to the history for that */
  plays?: number;
}

/** One step of setting it up, in its order: a sentence, maybe an address to open, and something to fill in or press. */
export interface PluginStep {
  text: string;
  hint?: string;
  link?: string;
  field?: PluginField;
  button?: PluginButton;
}

export interface PluginManifest {
  api: number;
  id: string;
  name: string;
  version: string;
  author: string;
  /** one line, for the lists */
  description: string;
  /** what it does, for its page */
  about: string;
  /** where its code can be read */
  source: string;
  main: string;
  icon: string;
  color: string;
  rights: PluginRights;
  setup: PluginStep[];
  /** commands and other things to know, for its page */
  howto: string[];
  /** entries for a song's menu */
  menu: { key: string; label: string }[];
  changes: { version: string; text: string }[];
  /** its own words in other languages: { de: { "Love this song": "Song lieben" } } */
  texts: Record<string, Record<string, string>>;
}

/** Something in plugin.json that can't be: said to whoever wrote it, in English. */
class Wrong extends Error {}

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
/** Signs that don't show, or turn the reading direction around: a name can't pass for another with them. */
const HIDDEN = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

function words(v: unknown, where: string, max: number, needed: boolean): string {
  if (v === undefined || v === null) {
    if (needed) throw new Wrong(`“${where}” is missing`);
    return "";
  }
  if (typeof v !== "string") throw new Wrong(`“${where}” must be text`);
  const s = v.replace(HIDDEN, "").trim();
  if (needed && !s) throw new Wrong(`“${where}” is empty`);
  if (s.length > max) throw new Wrong(`“${where}” is longer than ${max} characters`);
  return s;
}

function list<T>(v: unknown, where: string, max: number, read: (item: unknown, where: string) => T): T[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new Wrong(`“${where}” must be a list`);
  if (v.length > max) throw new Wrong(`“${where}” has more than ${max} entries`);
  return v.map((item, i) => read(item, `${where}[${i}]`));
}

function object(v: unknown, where: string): Raw {
  if (!isObject(v)) throw new Wrong(`“${where}” must be an object`);
  return v;
}

const KEY = /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/;
function keyOf(v: unknown, where: string): string {
  if (typeof v !== "string" || !KEY.test(v)) throw new Wrong(`“${where}” must be a short name of letters and digits`);
  return v;
}

function httpsAddress(v: unknown, where: string): string {
  const s = words(v, where, 300, false);
  if (!s) return "";
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    throw new Wrong(`“${where}” must be an https address`);
  }
  if (url.protocol !== "https:" || url.username || url.password) throw new Wrong(`“${where}” must be an https address`);
  return url.href;
}

const HOST = /^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,22}[a-z0-9]$/;
const MAX_HOSTS = 10;

function readRights(v: unknown): PluginRights {
  if (v === undefined || v === null) return {};
  const raw = object(v, "rights");
  const out: PluginRights = {};
  for (const [name, value] of Object.entries(raw)) {
    if (name === "internet") {
      const hosts = list(value, "rights.internet", MAX_HOSTS, (h, where) => {
        const host = typeof h === "string" ? h.trim().toLowerCase() : "";
        if (!HOST.test(host) || isHomeHost(host.replace(/^\*\./, ""))) throw new Wrong(`“${where}” must be a name like api.example.org`);
        return host;
      });
      if (hosts.length) out.internet = [...new Set(hosts)];
    } else if ((PLUGIN_RIGHTS as readonly string[]).includes(name)) {
      if (value === true) out[name as PluginRight] = true;
      else if (value !== false) throw new Wrong(`“rights.${name}” must be true or false`);
    } else throw new Wrong(`There is no right called “${name}”`);
  }
  return out;
}

const MAX_CHOICES = 12;
function readField(v: unknown, where: string): PluginField {
  const raw = object(v, where);
  const type = raw.type;
  if (type !== "text" && type !== "secret" && type !== "switch" && type !== "choice") throw new Wrong(`“${where}.type” must be text, secret, switch or choice`);
  const field: PluginField = { key: keyOf(raw.key, `${where}.key`), type, label: words(raw.label, `${where}.label`, 80, true) };
  const placeholder = words(raw.placeholder, `${where}.placeholder`, 80, false);
  if (placeholder) field.placeholder = placeholder;
  if (type === "choice") {
    field.options = list(raw.options, `${where}.options`, MAX_CHOICES, (o, at) => {
      const option = object(o, at);
      return { value: words(option.value, `${at}.value`, 80, true), label: words(option.label, `${at}.label`, 80, true) };
    });
    if (field.options.length < 2) throw new Wrong(`“${where}.options” needs two at least`);
    field.start = field.options.some((o) => o.value === raw.start) ? (raw.start as string) : field.options[0].value;
  } else if (type === "switch") field.start = raw.start === true;
  return field;
}

function readStep(v: unknown, where: string): PluginStep {
  const raw = object(v, where);
  const step: PluginStep = { text: words(raw.text, `${where}.text`, 300, true) };
  const hint = words(raw.hint, `${where}.hint`, 200, false);
  if (hint) step.hint = hint;
  const link = httpsAddress(raw.link, `${where}.link`);
  if (link) step.link = link;
  if (raw.field !== undefined) step.field = readField(raw.field, `${where}.field`);
  if (raw.button !== undefined) {
    const button = object(raw.button, `${where}.button`);
    step.button = { key: keyOf(button.key, `${where}.button.key`), label: words(button.label, `${where}.button.label`, 60, true) };
    if (button.plays !== undefined) {
      if (!Number.isInteger(button.plays) || (button.plays as number) < 1 || (button.plays as number) > 3660) throw new Wrong(`“${where}.button.plays” must be a number of days`);
      step.button.plays = button.plays as number;
    }
  }
  return step;
}

const VERSION = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/;
const FILE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,60}$/;

/** What plugin.json says, checked line by line; or what's wrong with it. */
export function readManifest(raw: unknown): { manifest: PluginManifest } | { problem: string } {
  try {
    const m = object(raw, "plugin.json");
    const id = m.id;
    if (typeof id !== "string" || !/^[a-z][a-z0-9-]{2,39}$/.test(id)) throw new Wrong("“id” must be 3 to 40 small letters, digits or dashes");
    if ((BUILT_IN as readonly string[]).includes(id) || id.startsWith("songsta")) throw new Wrong(`“${id}” is Songsta's own name`);
    const version = typeof m.version === "string" ? m.version : "";
    if (!VERSION.test(version)) throw new Wrong("“version” must look like 1.2.0");
    if (!Number.isInteger(m.api) || (m.api as number) < 1) throw new Wrong(`“api” must be ${PLUGIN_API}`);
    const main = typeof m.main === "string" ? m.main : "main.js";
    if (!FILE.test(main) || !main.endsWith(".js")) throw new Wrong("“main” must be the name of a .js file beside plugin.json");
    const icon = m.icon === undefined ? "" : typeof m.icon === "string" ? m.icon : "?";
    if (icon && (!FILE.test(icon) || !/\.(?:svg|png)$/.test(icon))) throw new Wrong("“icon” must be the name of an .svg or .png file beside plugin.json");
    const color = m.color === undefined ? "#a78bfa" : m.color;
    if (typeof color !== "string" || !/^#[0-9a-fA-F]{6}$/.test(color)) throw new Wrong("“color” must look like #a78bfa");
    const setup = list(m.setup, "setup", 10, readStep);
    const keys = setup.flatMap((s) => [s.field?.key, s.button?.key]).filter(Boolean);
    if (new Set(keys).size !== keys.length) throw new Wrong("Two steps of “setup” use the same key");
    const texts: PluginManifest["texts"] = {};
    if (m.texts !== undefined) {
      const languages = Object.entries(object(m.texts, "texts"));
      if (languages.length > 20) throw new Wrong("“texts” has too many languages");
      for (const [language, said] of languages) {
        if (!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(language)) throw new Wrong(`“texts.${language}” is no language`);
        const entries = Object.entries(object(said, `texts.${language}`));
        if (entries.length > 120) throw new Wrong(`“texts.${language}” has too many texts`);
        texts[language] = Object.fromEntries(entries.map(([en, text]) => [en, words(text, `texts.${language}`, 1500, true)]));
      }
    }
    return {
      manifest: {
        api: m.api as number,
        id,
        name: words(m.name, "name", 40, true),
        version,
        author: words(m.author, "author", 40, true),
        description: words(m.description, "description", 140, true),
        about: words(m.about, "about", 1500, false),
        source: httpsAddress(m.source, "source"),
        main,
        icon,
        color: color.toLowerCase(),
        rights: readRights(m.rights),
        setup,
        howto: list(m.howto, "howto", 10, (v, where) => words(v, where, 300, true)),
        menu: list(m.menu, "menu", 3, (v, where) => {
          const entry = object(v, where);
          return { key: keyOf(entry.key, `${where}.key`), label: words(entry.label, `${where}.label`, 50, true) };
        }),
        changes: list(m.changes, "changes", 20, (v, where) => {
          const change = object(v, where);
          return { version: words(change.version, `${where}.version`, 20, true), text: words(change.text, `${where}.text`, 300, true) };
        }),
        texts,
      },
    };
  } catch (err) {
    if (err instanceof Wrong) return { problem: err.message };
    throw err;
  }
}

/** Its own words in a language ("pt-BR" before "pt"), the English ones where it has none. */
export function pluginWords(texts: PluginManifest["texts"], language: string): (text: string) => string {
  const own = texts[language] ?? texts[language.split("-")[0]] ?? {};
  return (text) => (Object.hasOwn(own, text) ? own[text] : text);
}

/** 1.10.0 is newer than 1.9.3. */
export function newerVersion(a: string, than: string): boolean {
  const [x, y] = [a, than].map((v) => v.split(".").map((n) => Number(n) || 0));
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

/** Whether an address name is among the ones a plugin may talk to. */
export function hostAllowed(host: string, names: readonly string[]): boolean {
  const h = host.toLowerCase().replace(/\.+$/, "");
  return names.some((n) => (n.startsWith("*.") ? h.endsWith(n.slice(1)) && h.length > n.length - 1 : h === n));
}

/** What a newer version asks for beyond what was agreed to. */
export function moreRights(agreed: PluginRights, asked: PluginRights): PluginRights {
  const more: PluginRights = {};
  for (const right of PLUGIN_RIGHTS) if (asked[right] && !agreed[right]) more[right] = true;
  const hosts = (asked.internet ?? []).filter((h) => !(agreed.internet ?? []).some((had) => had === h || (had.startsWith("*.") && h.replace(/^\*/, "").endsWith(had.slice(1)))));
  if (hosts.length) more.internet = hosts;
  return more;
}

export const noRights = (rights: PluginRights): boolean => !Object.keys(rights).length;

/** A right as a line for people: an English text for T(), and whether it deserves a second look. */
export interface RightLine {
  id: PluginRight | "internet" | "menu";
  text: string;
  host?: string;
  careful: boolean;
}

const RIGHT_TEXTS: Record<PluginRight, { text: string; careful: boolean }> = {
  playing: { text: "Sees what's playing", careful: false },
  control: { text: "Controls playback", careful: false },
  library: { text: "Reads your library", careful: false },
  playlists: { text: "Changes your playlists and likes", careful: true },
  history: { text: "Reads your listening history", careful: true },
  home: { text: "Talks to devices in your home network", careful: true },
};

/** The rights as lines, in the order they're always shown in. */
export function rightLines(rights: PluginRights, menu = false): RightLine[] {
  return [
    ...PLUGIN_RIGHTS.filter((r) => rights[r]).map((r) => ({ id: r, ...RIGHT_TEXTS[r] })),
    ...(rights.internet ?? []).map((host) => ({ id: "internet" as const, text: "Talks to {host}", host: host.replace(/^\*\./, ""), careful: false })),
    ...(menu ? [{ id: "menu" as const, text: "Adds to a song's menu", careful: false }] : []),
  ];
}

export type PluginValues = Record<string, string | boolean>;

/**
 * Which steps of setting up are done: one to fill in once it's filled in, one that only says something once
 * a later one is. A switch or a button is never "done"; it's there to be used.
 */
export function stepsDone(setup: readonly PluginStep[], values: PluginValues): boolean[] {
  const filled = setup.map((s) => !!s.field && (s.field.type === "text" || s.field.type === "secret") && !!values[s.field.key]);
  const last = filled.lastIndexOf(true);
  return setup.map((s, i) => filled[i] || (!s.field && !s.button && i < last));
}

/* ------------------------------------------------------------------ where it comes from */

/** A plugin's folder on GitHub: "owner/name", with a branch and a folder in it if it isn't at the top. */
export interface GitHubPlace {
  repo: string;
  ref: string;
  path: string;
}

/** "owner/name", "https://github.com/owner/name" or a link to a folder in it; null for anything else. */
export function readGitHub(input: string): GitHubPlace | null {
  const s = input.trim().replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
  const parts = s.split("/");
  const [owner, name, tree, ref, ...path] = parts;
  if (!owner || !name || !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(owner)) return null;
  const repo = name.replace(/\.git$/, "");
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(repo) || repo === "." || repo === "..") return null;
  if (tree === undefined) return { repo: `${owner}/${repo}`, ref: "HEAD", path: "" };
  if ((tree !== "tree" && tree !== "blob") || !ref || !/^[A-Za-z0-9._-]{1,100}$/.test(ref)) return null;
  const folder = path.filter(Boolean);
  if (folder.at(-1) === "plugin.json") folder.pop();
  if (folder.some((p) => !/^[A-Za-z0-9._ -]{1,80}$/.test(p) || p === "." || p === "..")) return null;
  return { repo: `${owner}/${repo}`, ref, path: folder.join("/") };
}

/** Where a file of it is read from, and the page to look at it on. */
export const gitHubFile = (p: GitHubPlace, file: string): string =>
  `https://raw.githubusercontent.com/${p.repo}/${p.ref}/${[...p.path.split("/").filter(Boolean), file].map(encodeURIComponent).join("/")}`;
export const gitHubPage = (p: GitHubPlace): string =>
  `https://github.com/${p.repo}${p.ref !== "HEAD" || p.path ? `/tree/${[p.ref, ...p.path.split("/").filter(Boolean)].map(encodeURIComponent).join("/")}` : ""}`;

/** One line of Songsta's own list of plugins (plugins/index.json). */
export interface ListedPlugin {
  id: string;
  name: string;
  author: string;
  description: string;
  version: string;
  color: string;
  /** its picture as a data address, or "" */
  icon: string;
  /** its folder on GitHub, as readGitHub reads it */
  source: string;
  /** the sum of its files as they were looked through (plugin-store.ts sumOf) */
  sum: string;
  texts: PluginManifest["texts"];
}

/** Songsta's list, with anything odd in it left out. */
export function readPluginList(raw: unknown): ListedPlugin[] {
  const items = isObject(raw) && Array.isArray(raw.plugins) ? raw.plugins.slice(0, 500) : [];
  return items.flatMap((item): ListedPlugin[] => {
    if (!isObject(item) || typeof item.source !== "string" || !readGitHub(item.source) || typeof item.sum !== "string" || !/^[0-9a-f]{64}$/.test(item.sum)) return [];
    // The same rules as for the plugin itself, for the parts the list repeats.
    const read = readManifest({ api: PLUGIN_API, id: item.id, name: item.name, author: item.author, description: item.description, version: item.version, color: item.color, texts: item.texts });
    if ("problem" in read) return [];
    const { id, name, author, description, version, color, texts } = read.manifest;
    const icon = typeof item.icon === "string" && /^data:image\/(?:svg\+xml|png);base64,[A-Za-z0-9+/=]{1,24000}$/.test(item.icon) ? item.icon : "";
    return [{ id, name, author, description, version, color, icon, texts, source: item.source, sum: item.sum }];
  });
}
