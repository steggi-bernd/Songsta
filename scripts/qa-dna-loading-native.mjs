/** Real React DNA strand, playback watcher, IPC, SQLite index and native comparison workers. */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
const root = fileURLToPath(new URL("../", import.meta.url));
const out = path.join(root, ".test-build", "qa-dna-loading-native"); fs.mkdirSync(out, { recursive: true });
const profile = fs.mkdtempSync(path.join(out, "profile-"));
const tracks = [1, 2, 3, 4, 5].map(n => ({ id: "local:" + String(n).padStart(16, "0"), title: `Fixture ${n}`, artist: "QA", album: "QA", duration: 64, thumb: "" }));
const stubs = {
  "src/stores/player.ts": 'import {create} from "zustand";export const usePlayer=create(()=>({queue:globalThis.__fixtures,index:0,position:0,playing:true}));',
  "src/stores/catalog.ts": 'import {create} from "zustand";export const useCatalog=create(()=>({tracks:globalThis.__fixtures,byId:new Map(globalThis.__fixtures.map(t=>[t.id,t])),loaded:true}));',
  "src/stores/ui.ts": 'export const useUI={getState:()=>({navigate(){}})};',
  "src/stores/settings.ts": 'import {create} from "zustand";export const useSettings=create(()=>({soundAnalysis:true,soundAnalysisStarted:false}));',
  "src/lib/audio.ts": 'export const getPlaybackPosition=()=>0;',
  "src/lib/songWave.ts": 'export const songWave=async()=>null,waveBars=()=>[];',
  "src/lib/i18n.ts": 'export const T=(text,values={})=>text.replace(/\{(\w+)\}/g,(_,key)=>values[key]??key);',
};
await build({ stdin: { contents: `import React,{useEffect} from "react";import {createRoot} from "react-dom/client";import {__DnaStrand} from "./src/components/RightRail";import {usePlayer} from "./src/stores/player";import {useCatalog} from "./src/stores/catalog";import {useSongDna,watchSongDna} from "./src/stores/songDna";function App(){useEffect(watchSongDna,[]);const track=usePlayer(s=>s.queue[s.index]);return <div data-current={track.id}><__DnaStrand track={track}/></div>}window.__qa={player:usePlayer,catalog:useCatalog,dna:useSongDna};const root=createRoot(document.getElementById("root"));root.render(<App/>);window.__unmount=()=>root.unmount();`, resolveDir: root, loader: "tsx" }, bundle: true, platform: "browser", format: "iife", outfile: path.join(out, "renderer.js"), define: { "process.env.NODE_ENV": '"production"' }, plugins: [{ name: "native-loading-fixture", setup(b) {
  for (const [file, contents] of Object.entries(stubs)) b.onLoad({ filter: new RegExp(file.replaceAll("/", "[\\\\/]").replaceAll(".", "\\.") + "$") }, () => ({ contents, loader: "ts" }));
  b.onLoad({ filter: /[\\/]src[\\/]components[\\/]RightRail\.tsx$/ }, args => {
    const source = fs.readFileSync(args.path, "utf8"); const from = source.indexOf("function DnaStrand("), to = source.indexOf("const CLAMP_5", from);
    if (from < 0 || to < 0) throw Error("DNA strand fixture boundary changed");
    return { contents: 'import {usePlayer} from "../stores/player";import {useUI} from "../stores/ui";import {DNA_COLORS,useSongDna} from "../stores/songDna";import {Strand} from "./SongStrand";import {T} from "../lib/i18n";import type {Track} from "../types";\n' + source.slice(from, to) + '\nexport {DnaStrand as __DnaStrand};', loader: "tsx" };
  });
} }] });
fs.writeFileSync(path.join(out, "index.html"), `<!doctype html><html><body style="background:#111;color:white"><div id="root"></div><script>window.__fixtures=${JSON.stringify(tracks)};</script><script src="renderer.js"></script></body></html>`);
fs.writeFileSync(path.join(out, "preload.cjs"), `const{contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('bytune',{songDna:id=>ipcRenderer.invoke('qa:dna',id)});`);
const main = String.raw`
const {app,BrowserWindow,ipcMain}=require('electron');const {Worker}=require('node:worker_threads');const {DatabaseSync}=require('node:sqlite');const fs=require('fs');const path=require('path');
const out=__OUT__,tracks=__TRACKS__,file=path.join(__PROFILE__,'index.sqlite');app.setPath('userData',__PROFILE__);const delay=ms=>new Promise(r=>setTimeout(r,ms));const calls=[],results=[];let active=0,peak=0;
const db=new DatabaseSync(file);db.exec('CREATE TABLE songs(id TEXT PRIMARY KEY,sig TEXT NOT NULL,sections BLOB NOT NULL,prints BLOB NOT NULL)');const notes=[0,3,7,2,4,8,3,6,7,0,2,9,1,5,10,6],sections=new Uint8Array(16*96);for(let n=0;n<64;n++)sections[Math.floor(n/4)*96+(n%4)*12+notes[n%16]]=255;for(const t of tracks)db.prepare('INSERT INTO songs VALUES(?,?,?,?)').run(t.id,'v1',sections,new Uint8Array());db.close();
ipcMain.handle('qa:dna',async(_event,id)=>{calls.push(id);active++;peak=Math.max(peak,active);try{if(id===tracks[2].id)await delay(400);return await new Promise((resolve,reject)=>{const worker=new Worker(__WORKER__,{workerData:{file,tracks:tracks.map(t=>({id:t.id,sig:'v1'})),request:{action:'dna',id}}});worker.on('message',m=>m.error?reject(Error('worker failed')):m.value&&resolve(m.value));worker.on('error',reject);worker.on('exit',code=>{if(code)reject(Error('worker exit '+code))})})}finally{active--}});
app.whenReady().then(async()=>{const win=new BrowserWindow({show:false,width:900,height:400,webPreferences:{offscreen:true,backgroundThrottling:false,preload:path.join(out,'preload.cjs'),contextIsolation:true,nodeIntegration:false}});win.webContents.setAudioMuted(true);const js=s=>win.webContents.executeJavaScript(s);async function until(s){for(let n=0;n<120;n++){if(await js(s))return;await delay(50)}throw Error('Timed out: '+s)}async function check(name,s){if(!(await js(s)))throw Error(name);results.push({name,pass:true})}
try{await win.loadFile(path.join(out,'index.html'));await until('!!window.__qa?.dna.getState().entries[__fixtures[1].id]');
await check('native workers prepare current and next DNA at position zero','__qa.player.getState().position===0&&__qa.dna.getState().entries[__fixtures[0].id].indexed&&__qa.dna.getState().entries[__fixtures[1].id].indexed');
await until('document.querySelectorAll("[data-current] svg rect").length>1');await check('real DNA strand renders its matched passages before any playback tick','document.querySelectorAll("[data-current] svg rect").length>1&&document.querySelector("[data-current] svg").getBoundingClientRect().width>0&&__qa.player.getState().position===0');
const before=calls.length;await js('__qa.player.setState({index:1})');await delay(20);await check('next song starts with its DNA already cached','__qa.player.getState().position===0&&__qa.dna.getState().entries[__fixtures[1].id].relatives.length>0&&document.querySelector("[data-current]").dataset.current===__fixtures[1].id');if(calls.filter(id=>id===tracks[1].id).length!==1)throw Error('Cached next song compared twice');
await js('__qa.player.setState({index:2});__qa.player.setState({index:4})');await until('!!__qa.dna.getState().entries[__fixtures[4].id]');if(calls.includes(tracks[3].id))throw Error('Obsolete queued comparison started');results.push({name:'rapid skipping drops obsolete native work',pass:true});if(peak!==1)throw Error('Native comparisons overlap');results.push({name:'at most one native comparison at a time',pass:true});
await check('late results cannot replace the selected strand','document.querySelector("[data-current]").dataset.current===__fixtures[4].id&&__qa.player.getState().position===0');
await js('__unmount()');const count=calls.length;await js('__qa.player.setState({index:3});dispatchEvent(new Event("songsta:passage-finished"))');await delay(150);if(calls.length!==count)throw Error('Work continued after unmount');results.push({name:'unmount releases automatic analysis',pass:true});
fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({pass:true,silent:true,results,calls,peak},null,2));console.log(JSON.stringify({pass:true,checks:results.length,silent:true,peak}));app.exit(0)}catch(error){console.error(error.stack);fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({pass:false,results,calls,error:error.message},null,2));app.exit(1)}});
`.replace('__OUT__', JSON.stringify(out)).replaceAll('__PROFILE__', JSON.stringify(profile)).replace('__TRACKS__', JSON.stringify(tracks)).replace('__WORKER__', JSON.stringify(path.join(root, "dist-electron", "passage-worker.js")));
fs.writeFileSync(path.join(out, "main.cjs"), main);
const executable = path.join(root, "node_modules/electron/dist", process.platform === "win32" ? "electron.exe" : "electron");
const child = spawn(executable, [path.join(out, "main.cjs")], { cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }); child.stdout.pipe(process.stdout); child.stderr.pipe(process.stderr);
const deadline = setTimeout(() => { child.kill(); process.exitCode = 1; }, 40_000); const code = await new Promise(resolve => { child.on("error", error => { console.error(error); resolve(1); }); child.on("exit", code => resolve(code ?? 1)); }); clearTimeout(deadline); process.exitCode = code;
