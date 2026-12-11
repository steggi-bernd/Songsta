/** Structured companion to Node's spec reporter; does not replace the runner's exit status. */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
function fingerprints() {
  const hashes = {};
  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (/\.(?:ts|tsx|mjs|kt|json|py|yaml)$/.test(entry.name)) hashes[path.relative(root, file).replaceAll("\\", "/")] = createHash("sha256").update(fs.readFileSync(file)).digest("hex");
    }
  }
  for (const dir of ["electron", "src", "mobile/src", "mobile/modules/media3-player", "sync-server", "custom_components", "tests"]) walk(path.join(root, dir));
  return hashes;
}
export default async function* report(source) {
  const startedAt = new Date().toISOString(), before = fingerprints(), cases = [], fileSummaries = []; let summary;
  for await (const event of source) {
    const data = event.data;
    if ((event.type === "test:pass" || event.type === "test:fail") && data.details?.type !== "suite") cases.push({
      file: data.file ? path.relative(root, data.file).replaceAll("\\", "/") : null,
      line: data.line ?? null, name: data.name, nesting: data.nesting,
      status: data.todo ? "todo" : data.skip ? "skipped" : event.type === "test:pass" ? "passed" : "failed",
      durationMs: data.details?.duration_ms ?? 0,
      ...(data.details?.error ? { error: { message: data.details.error.message, cause: data.details.error.cause?.message } } : {}),
    });
    if (event.type === "test:summary") {
      if (data.file) fileSummaries.push({ ...data, file: path.relative(root, data.file).replaceAll("\\", "/") }); else summary = data;
    }
  }
  const after = fingerprints(), changedFiles = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(file => before[file] !== after[file]);
  yield JSON.stringify({ schemaVersion: 1, startedAt, finishedAt: new Date().toISOString(), node: process.version, platform: process.platform, arch: process.arch, summary, fileSummaries, changedFiles, sourceHashes: after, cases }, null, 2) + "\n";
}
