/** Real React HA page in hidden Chromium; only service/store boundaries use synthetic data. */
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {build} from 'esbuild';
const root=process.cwd(),out=path.resolve('.test-build/qa-ha-ui-native');fs.mkdirSync(out,{recursive:true});
const stubs={
  'src/lib/homeSync.ts':`import {create} from 'zustand';export const useHomeSync=create(()=>({home:false,address:'http://first.test',needsUser:false,status:'connected',service:{features:['ha'],version:'2.0.0'}}));export const isAround=()=>true;export const otherDevices=new Proxy({},{get:(_,key)=>(...args)=>{globalThis.qa.actions.push({key,args});return Promise.resolve('done')}});globalThis.qaHome=useHomeSync;`,
  'src/stores/player.ts':`import {create} from 'zustand';export const usePlayer=create(()=>({queue:[],index:0,volume:.2,muted:false}));export const setPlayHook=h=>{globalThis.qa.playHook=h};`,
  'src/stores/catalog.ts':`import {create} from 'zustand';export const useCatalog=create(()=>({tracks:[],loaded:true}));export const songKey=id=>id;`,
  'src/stores/library.ts':`import {create} from 'zustand';export const useLibrary=create(()=>({liked:[],playlists:[]}));`,
  'src/stores/ui.ts':`export const useUI={getState:()=>({navigate:v=>globalThis.qa.navigation.push(v),toast:(...v)=>globalThis.qa.toasts.push(v),openDialog:v=>{globalThis.qa.dialog=v},showMenu:v=>{globalThis.qa.menu=v}})};`,
  'src/lib/mixShare.ts':`export const offeredMixes=()=>[];`,
  'src/lib/persist.ts':`export const storage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};export const coalescedStorage=storage;export const lazyJSONStorage=()=>storage;`,
};
const contents=`import React from 'react';import{createRoot}from'react-dom/client';import{HomeAssistantView}from'./src/views/HomeAssistantView';import{useHomeSync}from'./src/lib/homeSync';
const q=window.qa={mode:'ok',requests:[],actions:[],navigation:[],toasts:[],pending:[],pairs:0,status:null,playHook:null};
const player={entity:'media_player.qa_kitchen',device:'ha.media_player.qa_kitchen',name:'QA speaker',area:'Kitchen',on:true,startVolume:.2,maxVolume:.5,format:'original',state:'idle',playing:false,track:null,volumeLevel:.4,foreign:false};
q.fresh=()=>({linked:true,mine:true,admin:true,connected:true,reachable:true,pairedAt:100,areas:['Kitchen','Bedroom'],players:[{...player}],recent:[]});q.status=q.fresh();
window.bytune={homeSyncRequest:async(method,url,body)=>{q.requests.push({method,url,body});if(method==='GET'){if(q.mode==='defer')return new Promise(resolve=>q.pending.push(resolve));if(q.mode==='missing')return{status:404};if(q.mode==='unauthorized')return{status:401};if(q.mode==='no-login')throw Error('No login to sync with');if(q.mode==='error')throw Error('QA service unavailable');return{status:200,body:structuredClone(q.status)}}return{status:200,body:{players:q.status.players}}},homeSyncHaPair:async()=>{q.pairs++;return{status:200,body:{code:'123456',until:Date.now()+600000}}},homeSyncHaUnlink:async()=>({status:200,body:{ok:true}})};
let instance=0;const app=createRoot(document.getElementById('root'));q.render=(param)=>app.render(React.createElement(HomeAssistantView,{param,key:++instance}));q.unmount=()=>app.render(null);q.home=useHomeSync;`;
await build({stdin:{contents,resolveDir:root,loader:'tsx'},bundle:true,format:'iife',platform:'browser',outfile:path.join(out,'renderer.js'),plugins:[{name:'QA HA boundaries',setup(b){for(const[file,contents]of Object.entries(stubs))b.onLoad({filter:new RegExp(file.replaceAll('/','[\\\\/]').replaceAll('.','\\.')+'$')},()=>({contents,loader:'ts'}));}}],logLevel:'silent'});
fs.writeFileSync(path.join(out,'index.html'),'<!doctype html><meta charset="utf-8"><div id="root"></div><script>localStorage.setItem("songsta.language","en")</script><script src="renderer.js"></script>');
const main=String.raw`
const{app,BrowserWindow}=require('electron');const fs=require('fs');const out=__OUT__;const checks=[],errors=[];const delay=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{const win=new BrowserWindow({show:false,width:1050,height:800,webPreferences:{contextIsolation:false,nodeIntegration:false}});win.webContents.setAudioMuted(true);win.webContents.on('console-message',(...args)=>{const d=args[0],m=d.message??args[2];if((d.level==='error'||args[1]===3)&&m)errors.push(m)});
const js=code=>win.webContents.executeJavaScript(code);const until=async code=>{for(let n=0;n<100;n++){if(await js(code))return;await delay(30)}throw Error('Timed out: '+code)};
const check=async(name,code)=>{const pass=await js('(async()=>{'+code+'})()');checks.push({name,pass:!!pass,...(!pass?{text:await js('document.body.innerText')}: {})})};
const render=async(code,param)=>{await js('qa.unmount()');await delay(30);await js(code+';qa.render('+JSON.stringify(param)+')');await delay(120)};
try{await win.loadFile(out+'/index.html');await until('!!window.qa');
await render('qa.mode="defer"');await check('loading state', 'return document.body.innerText.includes("Asking the sync service")');
await js('qa.pending.splice(0).forEach(r=>r({status:200,body:qa.fresh()}))');await until('document.body.innerText.includes("QA speaker")');await check('linked room and empty area render', 'return document.body.innerText.includes("Kitchen")&&document.body.innerText.includes("Bedroom")');
await render('qa.mode="missing"');await check('older service notice', 'return document.body.innerText.includes("doesn\'t know Home Assistant")');
await render('qa.mode="no-login"');await check('no login notice', 'return document.body.innerText.includes("Sign in to your Jellyfin")');
await render('qa.mode="error"');await check('initial service error', 'return document.body.innerText.includes("QA service unavailable")');
await render('qa.mode="ok";qa.home.setState({home:true})');await check('embedded phone service is not offered HA pairing', 'return document.body.innerText.includes("Home Assistant needs a sync service")');
await render('qa.home.setState({home:false});qa.status=qa.fresh();qa.status.connected=false');await check('disconnected service retains honest connection notice', 'return document.body.innerText.includes("Home Assistant isn\'t answering")');
await render('qa.status=qa.fresh();qa.status.admin=false;qa.status.mine=false');await check('other profiles cannot see private speaker configuration', 'return document.querySelectorAll("[role=switch]").length===0&&document.body.innerText.includes("Another person linked Home Assistant")');
await render('qa.status=qa.fresh();qa.status.admin=false;qa.status.mine=true');await check('a demoted owner cannot configure speakers', 'return document.querySelectorAll("[role=switch]").length===1&&[...document.querySelectorAll("[role=switch]")].every(e=>e.disabled)');
await render('qa.status=qa.fresh();qa.status.linked=false;qa.status.players=[];qa.pairs=0');await check('unlinked admin requests one pairing code', 'return qa.pairs===1&&document.body.textContent.includes("123 456")');
await render('qa.status=qa.fresh();qa.status.linked=false;qa.status.admin=false;qa.pairs=0');await check('non-admin cannot create pairing code', 'return qa.pairs===0');
await render('qa.status=qa.fresh()');await check('admin speaker approval switch sends exact player update', 'const e=document.querySelector("[role=switch]");if(!e||e.disabled)return false;e.click();await new Promise(r=>setTimeout(r,30));return qa.requests.some(r=>r.method==="PUT"&&r.url==="/v1/ha/players/media_player.qa_kitchen"&&r.body.on===false)');
await render('qa.mode="defer";qa.home.setState({address:"http://first.test"})');await js('qa.home.setState({address:"http://second.test"})');await delay(50);await js('const old=qa.fresh();old.players[0].name="PRIVATE OLD SPEAKER";qa.pending.splice(0).forEach((r,i)=>r({status:200,body:i===0?old:qa.fresh()}))');await delay(100);await check('late old-service status cannot populate a new service', 'return !document.body.innerText.includes("PRIVATE OLD SPEAKER")&&document.body.innerText.includes("QA speaker")');
await render('qa.mode="ok";qa.status=qa.fresh()');await js('qa.mode="error"');await delay(2700);await check('temporary network errors preserve current authorized room data', 'return document.body.innerText.includes("QA speaker")');
await js('qa.mode="unauthorized"');await delay(2700);await check('expired authorization clears previously displayed room data', 'return document.body.innerText.includes("Sign in to your Jellyfin")&&!document.body.innerText.includes("QA speaker")');
await render('qa.mode="ok";qa.status=qa.fresh()');await js('qa.unmount()');await delay(50);const count=await js('qa.requests.length');await delay(2700);await check('unmount stops status polling', 'return qa.requests.length==='+count);
if(win.isVisible()||!win.webContents.isAudioMuted())throw Error('UI test isolation failed');if(errors.length)throw Error(errors.join('; '));
fs.writeFileSync(out+'/report.json',JSON.stringify({pass:checks.every(c=>c.pass),checks,errors},null,2));console.log(JSON.stringify({pass:checks.every(c=>c.pass),checks:checks.length,failed:checks.filter(c=>!c.pass)}));app.exit(checks.every(c=>c.pass)?0:1);
}catch(error){fs.writeFileSync(out+'/report.json',JSON.stringify({pass:false,checks,errors,error:error.message},null,2));console.error(error.stack);app.exit(1)}});
`.replace('__OUT__',JSON.stringify(out));
fs.writeFileSync(path.join(out,'main.cjs'),main);const profile=fs.mkdtempSync(path.join(out,'profile-'));
const child=spawn(path.join(root,'node_modules/electron/dist/electron.exe'),[path.join(out,'main.cjs'),'--user-data-dir='+profile],{cwd:root,windowsHide:true,stdio:'inherit'});
const deadline=setTimeout(()=>child.kill(),55000);const code=await new Promise(r=>{child.once('error',()=>r(1));child.once('exit',r)});clearTimeout(deadline);process.exitCode=code??1;
