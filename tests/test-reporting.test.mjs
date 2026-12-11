import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import reporter from "../scripts/qa-test-reporter.mjs";
import { catalog, root } from "../scripts/qa-test-catalog.mjs";

test("test documentation: structured results distinguish pass, failure, skip and TODO", async () => {
  const file = path.join(root, "tests/test-reporting.test.mjs"), counts = { tests: 4, passed: 1, failed: 1, skipped: 1, todo: 1, cancelled: 0, suites: 0 };
  const events = [{ type: "test:pass", data: { file, line: 1, name: "passed", nesting: 0, details: { duration_ms: 2 } } }, { type: "test:fail", data: { file, name: "failed", details: { duration_ms: 1, error: Error("fixture failure") } } }, { type: "test:pass", data: { file, name: "skipped", skip: "fixture", details: {} } }, { type: "test:pass", data: { file, name: "todo", todo: true, details: {} } }, { type: "test:summary", data: { success: false, counts, duration_ms: 3 } }];
  let text = ""; for await (const chunk of reporter(events)) text += chunk;
  const report = JSON.parse(text); assert.deepEqual(report.cases.map(t => t.status), ["passed", "failed", "skipped", "todo"]); assert.equal(report.cases[0].file, "tests/test-reporting.test.mjs"); assert.equal(report.summary.success, false); assert.deepEqual(report.changedFiles, []); assert.ok(report.sourceHashes["src/lib/audio.ts"]);
});

test("test documentation: the catalog contains every result and escapes Markdown table cells", () => {
  const report = { schemaVersion: 1, finishedAt: "fixture", node: "v24", platform: "win32", arch: "x64", summary: { counts: { tests: 2, passed: 1, failed: 1, skipped: 0, cancelled: 0, todo: 0 } }, changedFiles: [], cases: [{ file: "tests/replay-measured.test.mjs", name: "A | B\nC", status: "passed", line: 1 }, { file: "tests/profiles-lifecycle.test.mjs", name: "late response", status: "failed", line: 2 }] };
  const text = catalog(report); assert.ok(text.includes("1/2 bestanden")); assert.ok(text.includes("A \\| B C")); assert.ok(text.includes("late response")); assert.ok(text.includes("Replay und Hörhistorie")); assert.ok(text.includes("Profile und Haushalt"));
});

test("test documentation: an incomplete report cannot be presented as a completed run", () => {
  for (const value of [{}, { schemaVersion: 1, cases: [] }, { schemaVersion: 2, cases: [], summary: { counts: {} } }]) assert.throws(() => catalog(value), /complete structured/);
});
