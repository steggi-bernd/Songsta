// Songsta's own list of plugins (plugins/index.json): what each one's page in the app starts from, and the sum of
// its files as they were looked through. Run after every change to a plugin in here:
//   node scripts/plugin-index.mjs          writes it
//   node scripts/plugin-index.mjs --check  only says whether it's up to date
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../plugins/", import.meta.url));
const unix = (text) => text.replace(/\r\n/g, "\n");

/** The same as sumOf in electron/plugin-store.ts; tests/plugins.test.mjs holds them together. */
export function sumOf({ manifest, code, icon, picture }) {
  const sum = createHash("sha256");
  const image = picture ? (icon.endsWith(".svg") ? unix(picture.toString("utf8")) : picture.toString("base64")) : "";
  for (const part of [manifest, code, image]) {
    const text = unix(part);
    sum.update(`${Buffer.byteLength(text)}\n`).update(text);
  }
  return sum.digest("hex");
}

function entry(folder) {
  const at = path.join(root, folder);
  const manifest = fs.readFileSync(path.join(at, "plugin.json"), "utf8");
  const m = JSON.parse(manifest);
  if (m.id !== folder) throw new Error(`${folder}: its id is “${m.id}”`);
  const picture = m.icon ? fs.readFileSync(path.join(at, m.icon)) : null;
  const texts = Object.fromEntries(Object.entries(m.texts ?? {}).map(([language, said]) => [language, { [m.description]: said[m.description] ?? m.description }]));
  return {
    id: m.id,
    name: m.name,
    author: m.author,
    description: m.description,
    version: m.version,
    color: m.color,
    icon: picture && picture.length < 16_000 ? `data:image/${m.icon.endsWith(".svg") ? "svg+xml" : "png"};base64,${m.icon.endsWith(".svg") ? Buffer.from(unix(picture.toString("utf8"))).toString("base64") : picture.toString("base64")}` : "",
    source: `https://github.com/steggi-bernd/Songsta/tree/HEAD/plugins/${folder}`,
    sum: sumOf({ manifest, code: fs.readFileSync(path.join(at, m.main ?? "main.js"), "utf8"), icon: m.icon ?? "", picture }),
    texts,
  };
}

const file = path.join(root, "index.json");
const had = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { plugins: [] };
const here = fs
  .readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory() && fs.existsSync(path.join(root, d.name, "plugin.json")))
  .map((d) => entry(d.name));
// Plugins that live elsewhere stand in the list by hand, with the sum of the version looked through.
const elsewhere = had.plugins.filter((p) => !here.some((h) => h.id === p.id) && !p.source.startsWith("https://github.com/steggi-bernd/Songsta/"));
const text = `${JSON.stringify({ v: 1, plugins: [...here, ...elsewhere] }, null, 2)}\n`;

if (process.argv.includes("--check")) {
  if (!fs.existsSync(file) || unix(fs.readFileSync(file, "utf8")) !== text) {
    console.error("plugins/index.json is out of date: node scripts/plugin-index.mjs");
    process.exit(1);
  }
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  fs.writeFileSync(file, text);
  console.log(`plugins/index.json: ${here.length + elsewhere.length} plugin(s)`);
}
