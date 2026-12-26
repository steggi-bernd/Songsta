import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: 'import "./tests/all-languages"; export { errorWords } from "./src/lib/errorWords"; export { setLanguage } from "./src/lib/i18n";',
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  write: false,
  logLevel: "silent",
});
const { errorWords, setLanguage } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const german = (said, fallback) => {
  setLanguage("de");
  try {
    return errorWords(said, fallback);
  } finally {
    setLanguage("en");
  }
};

test("an error from the computer's other half comes unwrapped and in the interface's language", () => {
  const err = new Error("Error invoking remote method 'jellyfin:connect': Error: Jellyfin rejected the login — check the user name and password");
  assert.equal(errorWords(err), "Jellyfin rejected the login — check the user name and password");
  assert.equal(german(err), "Jellyfin hat die Anmeldung abgelehnt – prüf Benutzername und Passwort");
});

test("numbers and names keep their place in the sentence", () => {
  assert.equal(german(new Error("Jellyfin answered HTTP 503")), "Jellyfin antwortete mit HTTP 503");
  assert.equal(german("The server answered 500"), "Der Server antwortete mit HTTP 500");
  assert.equal(german(new Error("The sync service answered 502")), "Der Sync-Dienst antwortete mit 502");
  assert.equal(german(new Error("Kitchen can only be reached over Bluetooth")), "Kitchen ist nur über Bluetooth erreichbar");
  assert.match(german(new Error("Error invoking remote method 'autoeq:list': TypeError: Switched off in Settings → Network & privacy: raw.githubusercontent.com")), /^Unter Einstellungen → Netzwerk/);
});

test("what a system or a dead connection says turns into a sentence", () => {
  assert.equal(german(new Error("ENOSPC: no space left on device, write")), "Auf dem Laufwerk ist kein Platz mehr");
  assert.equal(german(new Error("EACCES: permission denied, mkdir 'X:\\Music'")), "Songsta darf dort nicht schreiben");
  for (const said of ["fetch failed", "Failed to fetch", "Network request failed", "connect ECONNREFUSED 10.0.0.2:8096"]) assert.equal(german(new TypeError(said)), "Der Server hat nicht geantwortet", said);
  assert.equal(german(new Error("This operation was aborted")), "Der Server hat nicht rechtzeitig geantwortet");
});

test("without words of its own the fallback is said; unknown words stay as they are", () => {
  assert.equal(errorWords(undefined, "Couldn't connect"), "Couldn't connect");
  assert.equal(errorWords(new Error(""), "Couldn't connect"), "Couldn't connect");
  assert.equal(errorWords({ odd: true }, "Couldn't connect"), "Couldn't connect");
  assert.equal(errorWords(null), "");
  assert.equal(german(new Error("Something nobody has seen before")), "Something nobody has seen before");
});

/** Errors that only a broken build or a stranger's page would meet, or that are handled before anyone reads them. */
const NEVER_SHOWN = new Set([
  "Not casting", "Unknown cast command", "Downloads reset in progress", "cancelled", "Not a request for the sync service", "No such key", "No login to sync with",
  "No Jellyfin user to sync with", "Not a Jellyfin item", "Not connected to the Jellyfin server", "Not connected to a Navidrome/Subsonic server",
  "Not connected to the Navidrome server", "Not a song on this server", "Unsafe path in the archive", "Malformed Replay section in backup", "Malformed personal stores in backup",
]);

test("every sentence the servers, archives, backups and devices can answer with is in the dictionaries", () => {
  const de = readFileSync("src/locales/de.ts", "utf8");
  const files = ["electron/archive-import.ts", "electron/autoeq.ts", "electron/backup.ts", "electron/cast.ts", "electron/device-player.ts", "electron/downloads.ts",
    "electron/home-sync.ts", "electron/jellyfin.ts", "electron/subsonic.ts", "electron/tv-remote.ts", "src/lib/spotifyImport.ts", "mobile/src/jellyfin.ts", "mobile/src/stores/session.ts"];
  const missing = [];
  for (const file of files) {
    for (const [, text] of readFileSync(file, "utf8").matchAll(/new (?:\w*Error)\(\s*"((?:[^"\\]|\\.)*)"/g)) {
      if (!NEVER_SHOWN.has(text) && !de.includes(`  "${text}": `)) missing.push(`${file}: ${text}`);
    }
  }
  assert.deepEqual(missing, []);
});
