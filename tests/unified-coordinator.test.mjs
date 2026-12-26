import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import { vmBundle, settle } from "./qa-analysis-harness.mjs";
const facts = { bpm: 120, key: 0, minor: false, energy: .5, loudness: -12, introSilence: 0, outroSilence: 1, headDb: -12, tailDb: -120, analysisVersion: 2, keyConfidence: .8, keyAgreement: 1, keyWindows: 8, keyStatus: "known" };
async function harness() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "songsta-shared-coordinator-")), localPath = path.join(dir, "audio.wav"); fs.writeFileSync(localPath, "fixture");
  const local = { id: "local:0000000000000001", path: localPath, mtime: 1000, size: 7, duration: 100, title: "Local", artist: "QA", album: "QA" };
  const globals = { __dirname: dir, __library: { tracks: [local], folders: [] }, __server: { scope: "one" }, __servers: [{ id: "ss:a", title: "Server", artist: "QA", album: "QA", duration: 100, fileSize: 10 }] };
  const jobs = [];
  class Worker extends EventEmitter {
    constructor(_file, { workerData }) { super(); this.data = workerData; this.stopped = false; jobs.push(this); if (workerData.request.action === "status") setImmediate(() => this.complete()); }
    sound(track = this.data.tracks[0], value = facts) { this.emit("message", { sounds: [{ id: track.id, sig: track.sig, facts: value }] }); }
    complete() { this.emit("message", { value: { total: 1, indexed: this.stopped ? 0 : 1, failed: 0, running: false, bytes: 0, pendingSound: this.stopped ? 1 : 0 } }); this.emit("exit", 0); }
    postMessage() { this.stopped = true; this.complete(); }
  }
  const stubs = { "electron/local-library.ts": "export const readLocalLibrary=()=>globalThis.__library;", "electron/transcode.ts": 'export const ffmpegStatus=()=>({path:"ffmpeg"});', "electron/jellyfin.ts": "export const analysisScope=()=>null;export const readLibrary=()=>({tracks:[]});", "electron/subsonic.ts": "export const analysisScope=()=>globalThis.__server.scope;export const readLibrary=()=>({tracks:globalThis.__servers});", "electron/stream-proxy.ts": 'export const proxyUrlForJellyfin=()=>null,proxyUrlForSubsonic=()=>"http://127.0.0.1:123/stream?id=a";' };
  const api = await vmBundle('export * from "./electron/sound-library";export * from "./electron/passage-library";', stubs, globals, { electron: { app: { getPath: () => dir, isPackaged: false } }, "node:worker_threads": { Worker } });
  let updates = 0; api.configureSoundAnalysis({ onUpdate() { updates++; } });
  return { api, local, jobs, globals, updates: () => updates, async close() { for (const job of jobs) job.complete(); await settle(); api.saveSoundIndexSync(); await settle(); assert.equal(path.dirname(path.resolve(dir)), path.resolve(os.tmpdir())); fs.rmSync(dir, { recursive: true, force: true }); } };
}
test("shared coordinator: simultaneous sound and DNA starts use one worker and publish both consumers", async () => {
  const h = await harness(); try { h.api.setSoundAnalysisEnabled(true); const sound = h.api.analyseLibrarySound(), dna = h.api.scanPassages("local"); await settle(); assert.equal(h.jobs.filter(j => j.data.request.action === "scan").length, 1); const job = h.jobs[0]; job.sound(job.data.tracks.find(t => t.id === h.local.id)); job.complete(); await Promise.all([sound, dna]); assert.equal(h.api.soundFacts()[h.local.id].analysisVersion, 2); assert.equal(h.api.soundFacts()[h.local.id].key, 0); assert.ok(h.updates()); } finally { await h.close(); }
});
test("shared coordinator: sources queue behind one another and duplicate starts join the same task", async () => {
  const h = await harness(); try { const a = h.api.scanPassages("local"), b = h.api.scanPassages("ss"), c = h.api.scanPassages("ss"); await settle(); assert.equal(h.jobs.length, 1); h.jobs[0].complete(); await a; await settle(); assert.equal(h.jobs.length, 2); assert.equal(h.jobs[1].data.request.source, "ss"); h.jobs[1].complete(); await Promise.all([b, c]); } finally { await h.close(); }
});
test("shared coordinator: cancelling a queued source cannot start its decoder after another source finishes", async () => {
  const h = await harness(); try { const a = h.api.scanPassages("local"), b = h.api.scanPassages("ss"); await settle(); h.api.cancelPassageScan("ss"); h.jobs[0].complete(); await Promise.all([a, b]); assert.equal(h.jobs.filter(j => j.data.request.action === "scan").length, 1); } finally { await h.close(); }
});
test("shared coordinator: reset before worker creation prevents late background work", async () => {
  const h = await harness(); try { const pending = h.api.scanPassages("local"); const caught = pending.catch(() => null); await h.api.resetPassages(); await caught; assert.equal(h.jobs.length, 0); } finally { await h.close(); }
});
test("shared coordinator: a worker failure releases the queue and a later source can recover", async () => {
  const h = await harness(); try { const a = h.api.scanPassages("local"), caught = a.catch(() => null), b = h.api.scanPassages("ss"); await settle(); h.jobs[0].emit("error", Error("injected decoder failure")); h.jobs[0].emit("exit", 1); await caught; await settle(); assert.equal(h.jobs.length, 2); h.jobs[1].complete(); await b; } finally { await h.close(); }
});
test("shared coordinator: a full server result replaces a provisional excerpt and rejects its late replacement", async () => {
  const h = await harness(); try { assert.equal(h.api.keepServerSound("ss:a", { ...facts, key: 9 }), true); const pending = h.api.scanPassages("ss"); await settle(); const job = h.jobs[0]; job.sound(job.data.tracks.find(t => t.id === "ss:a")); job.complete(); await pending; assert.equal(h.api.soundFacts()["ss:a"].key, 0); assert.equal(h.api.soundFacts()["ss:a"].excerpt, undefined); assert.equal(h.api.keepServerSound("ss:a", { ...facts, key: 7 }), false); assert.equal(h.api.soundFacts()["ss:a"].key, 0); } finally { await h.close(); }
});

test("shared coordinator: a synced versioned excerpt still schedules full analysis of the local recording", async () => {
  const h = await harness(); try {
    assert.equal(h.api.adoptSounds([{ id: h.local.id, facts: { ...facts, excerpt: true } }]), 1);
    h.api.setSoundAnalysisEnabled(true);
    const pending = h.api.analyseLibrarySound(); await settle(); assert.equal(h.jobs.length, 1); const job = h.jobs[0]; job.sound(job.data.tracks.find(t => t.id === h.local.id)); job.complete(); await pending;
    assert.equal(h.api.soundFacts()[h.local.id].excerpt, undefined);
  } finally { await h.close(); }
});
test("shared coordinator: an obsolete server scope cannot publish its completed analysis into a new login", async () => {
  const h = await harness(); try { const pending = h.api.scanPassages("ss"); await settle(); h.globals.__server.scope = "two"; const job = h.jobs[0]; job.sound(job.data.tracks.find(t => t.id === "ss:a")); job.complete(); await pending; assert.equal(h.api.soundFacts()["ss:a"], undefined); } finally { await h.close(); }
});
