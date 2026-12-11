import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { build } from "esbuild";
import { root } from "./qa-replay-harness.mjs";

const code = await build({ stdin: { contents: `
import * as stats from "./electron/stats";
import {ownListensFrom,noteRemoteListens} from "./electron/listens";
const song={id:"local:durable",title:"Durable",artist:"QA",album:"QA",duration:60,thumb:""};
stats.initStats();
if(process.argv[2]==="publish") stats.recordListening(song,30_123);
if(process.argv[2]==="remote") {const fresh=await noteRemoteListens([{...song,id:"jf:remote",device:"qa-other",n:1,at:Date.now()-1000,ms:40_456}],{});stats.recordRemotePlays(fresh);}
const snapshot=await stats.readReplay("qa-service","QA");
const journal=process.argv[2]==="publish"?null:await ownListensFrom(0,100);
console.log(JSON.stringify({snapshot,summary:stats.summary("all"),journal}));
// Deliberately skip shutdown hooks and scheduled timers: this is a separate process restart test.
process.exit(0);
`, resolveDir: root, loader: "ts" }, bundle: true, platform: "node", format: "esm", write: false, plugins: [{ name: "app-folder", setup(b) { b.onResolve({ filter: /^electron$/ }, () => ({ path: "electron", namespace: "qa" })); b.onLoad({ filter: /.*/, namespace: "qa" }, () => ({ contents: 'export const app={getPath:()=>process.env.QA_REPLAY_DIR};' })); } }] });
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "songsta-qa-published-")), script = path.join(dir, "child.mjs"); fs.writeFileSync(script, code.outputFiles[0].text);
  t.after(() => { assert.equal(path.dirname(path.resolve(dir)), path.resolve(os.tmpdir())); assert.ok(path.basename(dir).startsWith("songsta-qa-published-")); fs.rmSync(dir, { recursive: true, force: true }); });
  return { dir, run(mode) { return JSON.parse(execFileSync(process.execPath, [script, mode], { env: { ...process.env, QA_REPLAY_DIR: dir }, encoding: "utf8", windowsHide: true, timeout: 10_000 }).trim()); } };
}
const ms = snapshot => snapshot.buckets.reduce((sum, b) => sum + Object.values(b.days).reduce((a, value) => a + value, 0), 0);

test("Replay uses real files: process exits immediately after publication and a second process retains the total", t => {
  const h = fixture(t), first = h.run("publish");
  assert.equal(ms(first.snapshot), 30_123);
  const file = JSON.parse(fs.readFileSync(path.join(h.dir, "data/listening-history.json"), "utf8")); assert.equal(file.state.buckets[0].tracks["local:durable"].ms, 30_123);
  const second = h.run("read"); assert.equal(second.summary.totalMs, 30_123); assert.equal(ms(second.snapshot), 30_123);
});

test("Replay uses real files: the play journal and its credit survive the same process exit", t => {
  const h = fixture(t); h.run("publish");
  const second = h.run("read"); assert.equal(second.summary.plays, 1); assert.equal(second.journal.total, 1); assert.equal(second.journal.listens[0].id, "local:durable");
});

test("Replay uses real files: imported journal estimates survive restart without being republished as own time", t => {
  const h = fixture(t); h.run("publish"); const imported = h.run("remote"), restarted = h.run("read");
  assert.equal(imported.summary.totalMs, 70_579); assert.equal(restarted.summary.totalMs, 70_579);
  assert.equal(ms(imported.snapshot), 30_123); assert.equal(ms(restarted.snapshot), 30_123); assert.equal(restarted.journal.total, 1);
});
