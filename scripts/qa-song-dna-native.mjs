/** Silent Electron regression: real React Compare component and real media elements, scratch profile. */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = path.join(root, ".test-build", "qa-dna-native");
fs.mkdirSync(out, { recursive: true });
function tone(file, hz) {
  const rate = 8000, frames = rate * 12, buffer = Buffer.alloc(44 + frames * 2);
  buffer.write("RIFF"); buffer.writeUInt32LE(buffer.length - 8, 4); buffer.write("WAVEfmt ", 8); buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22); buffer.writeUInt32LE(rate, 24); buffer.writeUInt32LE(rate * 2, 28); buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34); buffer.write("data", 36); buffer.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++) buffer.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * hz / rate) * 1000), 44 + i * 2);
  fs.writeFileSync(file, buffer);
}
tone(path.join(out, "a.wav"), 220); tone(path.join(out, "b.wav"), 330);
const stubs = {
  "../components/primitives": "export const Artwork=()=>null;",
  "../components/TrackGenreTags": "export const TrackGenreTags=()=>null;",
  "../components/SongStrand": "export const DoubleStrand=()=>null,Strand=()=>null;",
  "../components/PassageIndex": "export const LibraryAudioAnalysis=()=>null;",
  "../lib/autoPassages": "export const passageFinished=()=>true;",
  "../lib/songDna": "export const familyOf=()=>[];",
  "../lib/format": "export const fmtTime=String;",
  "../lib/i18n": "export const T=(s)=>s;",
  "../stores/catalog": "export const useCatalog=()=>new Map();",
  "../stores/player": "export const usePlayer=globalThis.__player;",
  "../stores/settings": "export const useSettings=globalThis.__settings;",
  "../stores/ui": "export const useUI=()=>null;",
  "../stores/songDna": "export const DNA_COLORS=[];export const buildEchoMix=()=>[],changeOver=()=>{},loadDna=()=>{},playEchoMix=()=>{},useSongDna=()=>{};",
};
await build({ stdin: { contents: `import React from "react";import {createRoot} from "react-dom/client";import {__Compare} from "./src/views/SongDnaView";const root=createRoot(document.getElementById("root"));root.render(<__Compare song={{id:"a",title:"A",duration:12,rg:{trackGain:-6}}} other={{id:"b",title:"B",duration:12,rg:{trackGain:-12}}} passage={{a:2,b:6,length:1.2}}/>);window.__unmount=()=>root.unmount();`, resolveDir: root, loader: "tsx" }, bundle: true, platform: "browser", format: "iife", outfile: path.join(out, "renderer.js"), define: { "process.env.NODE_ENV": '"production"' }, plugins: [{ name: "native-preview-fixture", setup(b) {
  b.onLoad({ filter: /[\\/]src[\\/]views[\\/]SongDnaView\.tsx$/ }, (args) => ({ contents: fs.readFileSync(args.path, "utf8") + "\nexport {Compare as __Compare};", loader: "tsx" }));
  b.onResolve({ filter: /^\.\.\// }, (args) => args.importer.endsWith("SongDnaView.tsx") && stubs[args.path] ? { path: args.path, namespace: "qa" } : undefined);
  b.onLoad({ filter: /.*/, namespace: "qa" }, (args) => ({ contents: stubs[args.path] }));
} }] });
fs.writeFileSync(path.join(out, "index.html"), `<!doctype html><html><body style="background:#111;color:white;font:16px sans-serif;padding:30px"><h1>Song DNA · native regression</h1><div id="root"></div><script>
function store(state){const listeners=new Set();return{getState:()=>state,subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn)},set(patch){const before=state;state={...state,...patch};for(const fn of [...listeners])fn(state,before)},size:()=>listeners.size}};
window.__player=store({queue:[{id:'main'}],index:0,playing:true,volume:.2,muted:false});__player.set({setPlaying:playing=>__player.set({playing})});window.__settings=store({replayGainMode:'track',replayGainTarget:-18,audioSinkId:''});
window.__audio=[];const NativeAudio=Audio;window.Audio=function(){const audio=new NativeAudio();const play=audio.play.bind(audio);audio.__starts=[];audio.play=function(){audio.__starts.push({volume:audio.volume,src:audio.src});return play()};__audio.push(audio);return audio};
window.bytune={localTrackUrl:async id=>new URL(id+'.wav',location.href).href};
</script><script src="renderer.js"></script></body></html>`);

const main = `const {app,BrowserWindow}=require('electron');const fs=require('fs');const path=require('path');app.setPath('userData',path.join(${JSON.stringify(out)},'profile'));const results=[];const delay=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{const win=new BrowserWindow({show:false,width:1100,height:420,webPreferences:{offscreen:true,backgroundThrottling:false,autoplayPolicy:'no-user-gesture-required'}});win.webContents.setAudioMuted(true);const js=s=>win.webContents.executeJavaScript(s);async function check(name,code){const ok=await js('(async()=>{'+code+'})()');if(!ok)throw Error(name);results.push({name,pass:true})}
try{await win.loadFile(${JSON.stringify(path.join(out, "index.html"))});await delay(200);
await check('initial volume and real source offset',"document.querySelector('[aria-label=\\\"Compare passages\\\"]').querySelectorAll('button')[0].click();await new Promise(r=>setTimeout(r,350));const a=__audio[0];return a&&!a.paused&&Math.abs(a.__starts[0].volume-(.2**3)*10**(-6/20))<1e-10&&a.currentTime>=2&&a.currentTime<3.2;");
await check('all 101 volume positions',"for(let n=0;n<=100;n++){__player.set({volume:n/100});if(Math.abs(__audio[0].volume-(n/100)**3*10**(-6/20))>1e-10)return false;}return true;");
await check('mute remains active through native A/B switch',"__player.set({muted:true});document.querySelector('[aria-label=\\\"Compare passages\\\"]').querySelectorAll('button')[1].click();await new Promise(r=>setTimeout(r,200));return __audio.length===1&&__audio[0].__starts.at(-1).volume===0&&__audio[0].currentTime>=6&&__audio[0].currentTime<7.2;");
await check('native loop stays inside the passage',"__player.set({muted:false,volume:.25});await new Promise(r=>setTimeout(r,1650));const a=__audio[0];return !a.paused&&a.currentTime>=6&&a.currentTime<7.5&&Math.abs(a.volume-(.25**3)*10**(-12/20))<1e-10;");
await check('main player resumes without overlapping preview',"__player.set({playing:true});await new Promise(r=>setTimeout(r,100));return __audio[0].paused&&__player.getState().playing;");
await check('unmount releases all subscriptions',"__unmount();await new Promise(r=>setTimeout(r,50));return __player.size()===0&&__settings.size()===0&&__audio.every(a=>a.paused);");
fs.writeFileSync(${JSON.stringify(path.join(out, "report.json"))},JSON.stringify({pass:true,silent:true,results},null,2));console.log(JSON.stringify({pass:true,checks:results.length,silent:true}));app.exit(0);
}catch(error){console.error(error.stack);fs.writeFileSync(${JSON.stringify(path.join(out, "report.json"))},JSON.stringify({pass:false,results,error:error.message},null,2));app.exit(1)}});`;
fs.writeFileSync(path.join(out, "main.cjs"), main);
const executable = path.join(root, "node_modules/electron/dist", process.platform === "win32" ? "electron.exe" : "electron");
const child = spawn(executable, [path.join(out, "main.cjs")], { cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
child.stdout.pipe(process.stdout); child.stderr.pipe(process.stderr);
const deadline = setTimeout(() => { child.kill(); process.exitCode = 1; }, 40_000);
const code = await new Promise((resolve) => { child.on("error", (error) => { console.error(error); resolve(1); }); child.on("exit", (code) => resolve(code ?? 1)); });
clearTimeout(deadline); process.exitCode = code;
