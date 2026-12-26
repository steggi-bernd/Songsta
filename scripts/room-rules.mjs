// Makes sync-server/queue-rules.mjs, the queue's rules as the sync service runs them, from the apps' own
// (src/lib/roomRules.ts): one set of rules for the computer, the phone and Home Assistant's rooms.
//   node scripts/room-rules.mjs          writes the file
//   node scripts/room-rules.mjs --check  only says whether it's as it should be
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const from = fileURLToPath(new URL("../src/lib/roomRules.ts", import.meta.url));
const to = fileURLToPath(new URL("../sync-server/queue-rules.mjs", import.meta.url));
const HEAD = "// Made by scripts/room-rules.mjs from src/lib/roomRules.ts: change the rules there, not here.\n";

export async function roomRules() {
  const out = await build({ entryPoints: [from], bundle: true, platform: "neutral", format: "esm", target: "node20", charset: "utf8", legalComments: "none", write: false });
  // The notes naming each source file hold how the folder is called here.
  return HEAD + out.outputFiles[0].text.replace(/^\/\/ (?:.*\/)?src\//gm, "// src/").replace(/\r\n/g, "\n");
}
export const written = () => readFileSync(to, "utf8").replace(/\r\n/g, "\n");

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const now = await roomRules();
  if (process.argv.includes("--check")) {
    const same = written() === now;
    console.log(same ? "queue-rules.mjs is up to date" : "queue-rules.mjs is old: node scripts/room-rules.mjs");
    process.exitCode = same ? 0 : 1;
  } else {
    writeFileSync(to, now);
    console.log(`queue-rules.mjs written, ${(now.length / 1024).toFixed(1)} KB`);
  }
}
