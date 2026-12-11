// Run npm run build:electron first. Without filenames, benchmark the same
// three-minute synthesized stereo piece as WAV, FLAC and MP3.
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
const { runIndex } = createRequire(import.meta.url)("../dist-electron/passage-worker.js");
const dir = mkdtempSync(path.join(os.tmpdir(), "songsta-passage-bench-"));
try {
  let files = process.argv.slice(2);
  if (!files.length) {
    const wav = path.join(dir, "three-minutes.wav");
    const signal = "0.2*sin(2*PI*(130+20*mod(floor(t*2),7))*t)*exp(-4*mod(t,0.5))+0.15*sin(2*PI*(440+31*mod(floor(t*4),9))*t)+0.12*sin(2*PI*1530*t)*exp(-12*mod(t,0.25))";
    execFileSync("ffmpeg", ["-v","error","-f","lavfi","-i","aevalsrc=" + signal.replaceAll(",", "\\,") + ":s=44100:d=180","-ac","2",wav], { windowsHide: true });
    files = [wav];
    for (const ext of ["flac", "mp3"]) {
      const out = path.join(dir, "three-minutes." + ext);
      execFileSync("ffmpeg", ["-v","error","-i",wav,out], { windowsHide: true });
      files.push(out);
    }
  }
  console.log(os.cpus()[0].model, os.availableParallelism(), "logical processors", process.version);
  const dbFile = path.join(dir, "index.sqlite");
  const tracks = [];
  for (const file of files) {
    const id = String(tracks.length + 1);
    tracks.push({ id, sig: String(statSync(file).size), path: file });
    const start = performance.now();
    const cpuStart = process.cpuUsage();
    const status = await runIndex(dbFile, tracks, { action: "scan", ffmpeg: "ffmpeg" }, () => {});
    const ms = Math.round(performance.now() - start);
    const cpu = process.cpuUsage(cpuStart);
    const workerCpuMs = Math.round((cpu.user + cpu.system) / 1000);
    if (status.failed) throw new Error("Could not index " + file);
    const db = new DatabaseSync(dbFile);
    const bytes = db.prepare("SELECT length(sections) AS passageBytes,length(prints) AS fingerprintBytes FROM songs WHERE id=?").get(id);
    db.close();
    console.log(JSON.stringify({ file: path.basename(file), ms, workerCpuMs, processPeakRssKiB: process.resourceUsage().maxRSS,
      ...bytes, databaseBytes: statSync(dbFile).size }));
  }
} finally { assert.equal(path.dirname(path.resolve(dir)), path.resolve(os.tmpdir())); rmSync(dir, { recursive: true, force: true }); }
