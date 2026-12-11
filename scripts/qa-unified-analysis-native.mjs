/** Real Electron, worker threads, FFmpeg and SQLite; only the library/settings boundary is seeded. */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = path.join(root, ".test-build", "qa-unified-analysis-native");
fs.mkdirSync(out, { recursive: true });
const profile = fs.mkdtempSync(path.join(out, "profile-"));
const rate = 11025, samples = new Float32Array(rate * 37);
for (let part = 0; part < 4; part++) for (let n = 0; n < rate * 8; n++) {
  let value = 0;
  for (const note of [0, 4, 7]) for (const harmonic of [1, 2, 3]) value += Math.sin(2 * Math.PI * 440 * 2 ** ((48 + [0, 5, 7, 0][part] + note - 69) / 12) * harmonic * n / rate) / harmonic ** 2;
  samples[rate * 3 + part * rate * 8 + n] = value * .07;
}
const bytes = Buffer.from(Int16Array.from(samples, n => Math.round(n * 32767)).buffer), header = Buffer.alloc(44);
header.write("RIFF"); header.writeUInt32LE(36 + bytes.length, 4); header.write("WAVEfmt ", 8); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22); header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write("data", 36); header.writeUInt32LE(bytes.length, 40);
const wav = path.join(profile, "reference.wav"), flac = path.join(profile, "reference.flac");
fs.writeFileSync(wav, Buffer.concat([header, bytes]));
execFileSync("ffmpeg", ["-nostdin", "-hide_banner", "-loglevel", "error", "-i", wav, flac], { windowsHide: true });
const tracks = [wav, flac].map((file, i) => { const stat = fs.statSync(file); return { id: "local:" + String(i + 1).padStart(16, "0"), path: file, title: "Reference " + i, artist: "QA " + i, album: "QA", duration: 37, mtime: stat.mtimeMs, size: stat.size }; });
const stubs = {
  "electron/local-library.ts": "export const readLocalLibrary=()=>globalThis.__library;",
  "electron/persist.ts": "export const readData=()=>({state:{soundAnalysis:true,soundAnalysisStarted:true}});",
  "electron/transcode.ts": "export const ffmpegStatus=()=>({path:globalThis.__ffmpeg});",
  "electron/jellyfin.ts": "export const analysisScope=()=>null,readLibrary=()=>({tracks:[]});",
  "electron/subsonic.ts": "export const analysisScope=()=>null,readLibrary=()=>({tracks:[]});",
  "electron/stream-proxy.ts": "export const proxyUrlForJellyfin=()=>null,proxyUrlForSubsonic=()=>null;",
};
await build({ stdin: { contents: 'export * from "./electron/sound-library";export * from "./electron/passage-library";', resolveDir: root, loader: "ts" }, bundle: true, platform: "node", format: "cjs", external: ["electron"], outfile: path.join(out, "analysis.cjs"), plugins: [{ name: "seed-library-only", setup(b) {
  for (const [file, contents] of Object.entries(stubs)) b.onLoad({ filter: new RegExp(file.replaceAll("/", "[\\\\/]").replaceAll(".", "\\.") + "$") }, () => ({ contents, loader: "ts" }));
} }] });
await build({ entryPoints: [path.join(root, "electron/passage-worker.ts")], bundle: true, platform: "node", format: "cjs", outfile: path.join(out, "passage-worker.js"), plugins: [{ name: "count-real-decoder-starts", setup(b) {
  b.onLoad({ filter: /[\\/]electron[\\/]passage-worker\.ts$/ }, args => ({ contents: fs.readFileSync(args.path, "utf8").replace('import { spawn } from "node:child_process";', 'import {spawn as realSpawn} from "node:child_process";import {appendFileSync} from "node:fs";const spawn:typeof realSpawn=((...args:any[])=>{appendFileSync(workerData.file+".decodes","decode\\n");return (realSpawn as any)(...args);}) as typeof realSpawn;'), loader: "ts" }));
} }] });

const source = String.raw`
const {app}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite');
const out=__OUT__,profile=__PROFILE__,tracks=__TRACKS__,file=path.join(profile,'analysis-cache/passages-v1.sqlite'),checks=[];
app.setPath('userData',profile);global.__library={tracks};global.__ffmpeg='ffmpeg';
const count=()=>fs.existsSync(file+'.decodes')?fs.readFileSync(file+'.decodes','utf8').trim().split(/\r?\n/).length:0;
function load(){delete require.cache[require.resolve('./analysis.cjs')];const api=require('./analysis.cjs');api.configureSoundAnalysis({onUpdate(){}});return api}
function check(name,fn){fn();checks.push({name,pass:true})}
app.whenReady().then(async()=>{try{
let api=load();const [_,scan]=await Promise.all([api.analyseLibrarySound(),api.scanPassages('local')]);api.saveSoundIndexSync();
check('concurrent sound and DNA callers decode each WAV/FLAC exactly once',()=>{assert.equal(count(),2);assert.equal(scan.indexed,2);assert.equal(scan.pendingSound,0)});
check('both formats publish full C-major facts with the real two ends',()=>{const facts=api.soundFacts();for(const t of tracks){assert.equal(facts[t.id].key,0);assert.equal(facts[t.id].minor,false);assert.equal(facts[t.id].analysisVersion,2);assert.equal(facts[t.id].excerpt,undefined);assert.ok(Math.abs(facts[t.id].introSilence-3)<.3);assert.ok(Math.abs(facts[t.id].outroSilence-2)<.3)}});
const db=new DatabaseSync(file);try{check('SQLite contains complete paired results',()=>{const rows=db.prepare('SELECT sections,sound,sound_version FROM songs').all();assert.equal(rows.length,2);for(const row of rows){assert.ok(row.sections.length>0);assert.ok(JSON.parse(row.sound).keyWindows>0);assert.equal(row.sound_version,2)}})}finally{db.close()}
const dna=await api.songDna(tracks[0].id);check('real native DNA query reads the shared index',()=>assert.equal(dna.indexed,true));
fs.unlinkSync(path.join(profile,'analysis-cache/sound.json'));global.__ffmpeg='must-not-start-a-decoder';api=load();await api.analyseLibrarySound();api.saveSoundIndexSync();
check('a fresh module rebuilds the JSON cache from SQLite without decoding',()=>{assert.equal(count(),2);assert.equal(Object.keys(api.soundFacts()).length,2);assert.equal(Object.keys(JSON.parse(fs.readFileSync(path.join(profile,'analysis-cache/sound.json'),'utf8')).songs).length,2)});
global.__ffmpeg='ffmpeg';tracks[0].mtime+=1;await api.analyseLibrarySound();api.saveSoundIndexSync();check('a changed signature reanalyses only the affected file',()=>assert.equal(count(),3));
await api.resetPassages();check('reset removes SQLite only after native jobs finish',()=>assert.equal(fs.existsSync(file),false));
fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({pass:true,silent:true,checks,decodes:count()},null,2));console.log(JSON.stringify({pass:true,silent:true,checks:checks.length,decodes:count()}));app.exit(0);
}catch(error){fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({pass:false,checks,error:error.stack},null,2));console.error(error.stack);app.exit(1)}});
`.replace('__OUT__', JSON.stringify(out)).replace('__PROFILE__', JSON.stringify(profile)).replace('__TRACKS__', JSON.stringify(tracks));
fs.writeFileSync(path.join(out, "main.cjs"), source);
assert.equal(path.dirname(path.resolve(profile)), path.resolve(out));
const executable = path.join(root, "node_modules/electron/dist", process.platform === "win32" ? "electron.exe" : "electron");
const child = spawn(executable, [path.join(out, "main.cjs")], { cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
child.stdout.pipe(process.stdout); child.stderr.pipe(process.stderr);
const deadline = setTimeout(() => { child.kill(); process.exitCode = 1; }, 90_000);
const code = await new Promise(resolve => { child.on("error", error => { console.error(error); resolve(1); }); child.on("exit", code => resolve(code ?? 1)); });
clearTimeout(deadline); process.exitCode = code;
