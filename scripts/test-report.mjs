/** Run exactly the normal fixture preparation and tests, with an additional JSON reporter. */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { root, writeCatalog } from "./qa-test-catalog.mjs";
const base = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).scripts.test;
const ending = "node --test tests/*.test.mjs";
if (!base.endsWith(ending)) throw Error("Test command changed; update the report wrapper to preserve its fixture preparation");
const resultFile = path.join(root, ".test-build/qa-test-results.json");
fs.mkdirSync(path.dirname(resultFile), { recursive: true }); fs.rmSync(resultFile, { force: true });
const runner = "node --test --test-reporter=spec --test-reporter-destination=stdout --test-reporter=./scripts/qa-test-reporter.mjs --test-reporter-destination=.test-build/qa-test-results.json tests/*.test.mjs";
const command = base.slice(0, -ending.length) + runner;
// The command is the repository's existing npm script, with a fixed runner suffix, just as npm invokes it.
const shell = process.platform === "win32" ? process.env.ComSpec ?? "cmd.exe" : "/bin/sh";
const args = process.platform === "win32" ? ["/d", "/s", "/c", command] : ["-c", command];
const child = spawn(shell, args, { cwd: root, windowsHide: true, stdio: "inherit" });
const code = await new Promise((resolve, reject) => { child.once("error", reject); child.once("exit", code => resolve(code ?? 1)); });
if (fs.existsSync(resultFile)) {
  const report = JSON.parse(fs.readFileSync(resultFile, "utf8")); writeCatalog(report);
  console.log(`Testkatalog: docs/TESTKATALOG.md; Rohdaten: .test-build/qa-test-results.json`);
  if (!report.summary?.success || report.changedFiles.length) process.exitCode = 1;
} else process.exitCode = 1;
process.exitCode = code || process.exitCode || 0;
