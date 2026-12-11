/** Two real NSIS installs, an isolated packaged app/profile, migration and uninstall. Never the production app ID. */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { build, Platform, Arch } from "electron-builder";
const root=process.cwd(),out=path.join(root,".test-build/qa-windows-install");fs.mkdirSync(out,{recursive:true});
const run=fs.mkdtempSync(path.join(out,"run-")),install=path.join(run,"installed"),profile=path.join(run,"profile"),appData=path.join(profile,"appData"),legacy=path.join(appData,"ByTune Local"),data=path.join(legacy,"data"),checks=[];
const report={startedAt:new Date().toISOString(),isolatedAppId:"com.songsta.qa.acceptance."+path.basename(run).toLowerCase(),productionInstallChanged:false,checks,run,scriptHash:createHash("sha256").update(fs.readFileSync("scripts/qa-windows-install.mjs")).digest("hex")};
const pkg=JSON.parse(fs.readFileSync("package.json","utf8"));
const registry=()=>{try{return createHash("sha256").update(execFileSync("reg",["query","HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run","/v","Songsta"],{encoding:"utf8",windowsHide:true,stdio:["ignore","pipe","ignore"]})).digest("hex");}catch{return "absent";}};
const startupBefore=registry();
const launcher=path.join(run,"launcher.cjs");
fs.writeFileSync(launcher,String.raw`
const {app,BrowserWindow,ipcMain}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const profile=process.env.SONGSTA_QA_INSTALL_PROFILE;if(!profile||!path.resolve(profile).includes(path.join('.test-build','qa-windows-install'))){app.exit(2);return;}
const data=path.join(profile,'appData');for(const [name,dir]of Object.entries({appData:data,userData:path.join(data,'Songsta'),sessionData:path.join(profile,'session'),downloads:path.join(profile,'downloads'),music:path.join(profile,'music')})){fs.mkdirSync(dir,{recursive:true});app.setPath(name,dir)}
app.setAsDefaultProtocolClient=()=>false;app.setLoginItemSettings=()=>{throw Error('QA cannot change startup entries')};
BrowserWindow.prototype.show=function(){};BrowserWindow.prototype.showInactive=function(){};BrowserWindow.prototype.maximize=function(){};
const handlers=new Map(),realHandle=ipcMain.handle.bind(ipcMain);ipcMain.handle=(name,fn)=>{handlers.set(name,fn);return realHandle(name,fn)};
const errors=[];app.on('browser-window-created',(_,win)=>win.webContents.setAudioMuted(true));app.on('web-contents-created',(_,web)=>{web.on('render-process-gone',(_,d)=>errors.push(d.reason));web.on('preload-error',(_,f,e)=>errors.push(e.message))});
require('./dist-electron/main.js');
app.whenReady().then(async()=>{try{let win,ready=false;for(let i=0;i<200;i++){win=BrowserWindow.getAllWindows()[0];if(win&&!win.webContents.isLoading()){try{if(await win.webContents.executeJavaScript('!!window.bytune&&(document.querySelector("#view-scroll")?.innerText.length??0)>10&&!document.body.innerText.includes("Something went wrong")')){ready=true;break}}catch{}}await new Promise(r=>setTimeout(r,50))}
assert.ok(win);assert.equal(ready,true,'the packaged renderer must finish loading');
const summary=await win.webContents.executeJavaScript('window.bytune.statsSummary("all")');assert.equal(summary.totalMs,12345);assert.equal(app.getPath('userData'),path.join(data,'Songsta'));assert.equal(fs.existsSync(path.join(data,'ByTune Local','data')),false);
assert.equal(JSON.parse(fs.readFileSync(path.join(data,'Songsta/data/own-profile.json'),'utf8')).state.own.name,'QA person');
assert.ok(!win.isVisible());assert.ok(win.webContents.isAudioMuted());assert.deepEqual(errors,[]);
let update;
if(process.env.SONGSTA_QA_UPDATE_BASE){
const updater=require('electron-updater').autoUpdater;updater.setFeedURL({provider:'generic',url:process.env.SONGSTA_QA_UPDATE_BASE});
await win.webContents.executeJavaScript('window.bytune.setPrivacy({ownOnly:false,off:[],recordListening:true})');
await win.webContents.executeJavaScript('window.bytune.startUpdate()');const failed=await win.webContents.executeJavaScript('window.bytune.updateState()');assert.equal(failed.phase,'failed','a checksum mismatch must fail');
await fetch(process.env.SONGSTA_QA_UPDATE_BASE+'/__good',{method:'POST'});
await win.webContents.executeJavaScript('window.bytune.startUpdate()');const ready=await win.webContents.executeJavaScript('window.bytune.updateState()');assert.equal(ready.phase,'ready',JSON.stringify(ready));assert.equal(ready.percent,100);assert.equal(app.getVersion(),'2.0.0','no install while app is running');update={rejectedBadChecksum:true,retryReady:true,waitedForQuit:true};
}
fs.writeFileSync(process.env.SONGSTA_QA_INSTALL_RESULT,JSON.stringify({pass:true,version:app.getVersion(),packaged:app.isPackaged,rendererReady:ready,totalMs:summary.totalMs,userData:app.getPath('userData'),errors,update}));app.quit();
}catch(error){fs.writeFileSync(process.env.SONGSTA_QA_INSTALL_RESULT,JSON.stringify({pass:false,error:error.stack,errors}));app.exit(1)}});
`);
fs.mkdirSync(data,{recursive:true});
const month="2026-11",bucket={month,tracks:{qa:{title:"QA",artist:"QA",thumb:"",ms:12345,plays:0,lastAt:1}},artists:{qa:{name:"QA",ms:12345,plays:0}},albums:{},hours:Array(24).fill(0),days:{"2026-11-15":12345},plays:0};bucket.hours[12]=12345;
fs.writeFileSync(path.join(data,"settings.json"),JSON.stringify({state:{setupDone:true,lastVersion:"2.0.0",checkNewVersion:false,autoUpdate:false,netOwnOnly:true,discordPresence:false,soundAnalysis:false,albumGenresOnline:false},version:0}));
fs.writeFileSync(path.join(data,"listening-history.json"),JSON.stringify({state:{buckets:[bucket]},version:1}));
fs.writeFileSync(path.join(data,"own-profile.json"),JSON.stringify({state:{own:{name:"QA person",color:"#9d8fd6",updatedAt:123}},version:0}));
async function child(exe,args,env={}){const p=spawn(exe,args,{cwd:root,windowsHide:true,env:{...process.env,...env},stdio:["ignore","pipe","pipe"]});let text="";p.stdout.on("data",b=>text+=b);p.stderr.on("data",b=>text+=b);const timer=setTimeout(()=>p.kill(),180000);const code=await new Promise((resolve,reject)=>{p.once("error",reject);p.once("exit",resolve)});clearTimeout(timer);assert.equal(code,0,text.slice(-2000));return text;}
const check=(name,fn)=>{fn();checks.push({name,pass:true});console.log("PASS "+name);};
try{
  for(const [turn,version]of [[1,"2.0.0"],[2,"2.0.1"]]){
    const output=path.join(run,`build-${turn}`);
    await build({targets:Platform.WINDOWS.createTarget(["nsis"],Arch.x64),publish:"never",config:{appId:report.isolatedAppId,productName:"Songsta QA Acceptance",executableName:"Songsta QA Acceptance",directories:{output},files:[...pkg.build.files,{from:run,to:".",filter:["launcher.cjs"]}],extraMetadata:{main:"launcher.cjs",name:"songsta-qa-acceptance",version},win:{...pkg.build.win,artifactName:`Songsta-QA-${turn}.$`+"{ext}"},nsis:{...pkg.build.nsis,shortcutName:"Songsta QA Acceptance",createDesktopShortcut:false,createStartMenuShortcut:false,runAfterFinish:false,deleteAppDataOnUninstall:false},afterSign:undefined}});
    const setup=path.join(output,`Songsta-QA-${turn}.exe`);assert.ok(fs.existsSync(setup));
    if(turn===1) await child(setup,["/S",`/D=${install}`]);
    else {
      let good=false;const requests=[];
      const feed=createServer((req,res)=>{
        const name=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname).slice(1);
        if(name==="__good"&&req.method==="POST"){good=true;res.end("ok");return;}
        if(!["latest.yml","Songsta-QA-2.exe","Songsta-QA-2.exe.blockmap"].includes(name)){res.writeHead(404);res.end();return;}
        requests.push({name,good});const file=path.join(output,name);res.writeHead(200,{"Content-Length":fs.statSync(file).size,"Content-Type":name.endsWith("yml")?"text/yaml":"application/octet-stream"});const stream=fs.createReadStream(file);let first=true;
        stream.on("data",part=>{if(first&&!good&&name.endsWith(".exe")){part=Buffer.from(part);part[100]^=1;}first=false;if(!res.write(part))stream.pause();});res.on("drain",()=>stream.resume());stream.on("end",()=>res.end());res.on("close",()=>stream.destroy());
      });await new Promise(resolve=>feed.listen(0,"127.0.0.1",resolve));
      try{
        const result=path.join(run,"auto-update.json");
        await child(path.join(install,"Songsta QA Acceptance.exe"),[],{SONGSTA_QA_INSTALL_PROFILE:profile,SONGSTA_QA_INSTALL_RESULT:result,SONGSTA_QA_UPDATE_BASE:`http://127.0.0.1:${feed.address().port}`,BYTUNE_ALLOW_MULTI:"1",LOCALAPPDATA:path.join(profile,"local")});
        const update=JSON.parse(fs.readFileSync(result,"utf8"));assert.equal(update.pass,true,update.error);assert.deepEqual(update.update,{rejectedBadChecksum:true,retryReady:true,waitedForQuit:true});
        report.updateRequests=requests;
        check("real updater rejects corrupted bytes, retries and waits until quit",()=>{assert.ok(requests.some(r=>r.name.endsWith(".exe")&&!r.good));assert.ok(requests.some(r=>r.name.endsWith(".exe")&&r.good));});
        const expected=createHash("sha256").update(fs.readFileSync(path.join(output,"win-unpacked/resources/app.asar"))).digest("hex"),installed=path.join(install,"resources/app.asar");
        let matched=false;for(let n=0;n<600;n++){try{matched=createHash("sha256").update(fs.readFileSync(installed)).digest("hex")===expected;}catch{}if(matched)break;await new Promise(r=>setTimeout(r,100));}assert.equal(matched,true,"the real updater must apply the new package after quit");await new Promise(r=>setTimeout(r,1000));
      }finally{feed.closeAllConnections();await new Promise(resolve=>feed.close(resolve));}
    }
    check(`isolated NSIS ${turn===1?"installation":"update"} succeeds`,()=>assert.ok(fs.existsSync(path.join(install,"Songsta QA Acceptance.exe"))));
    const result=path.join(run,`app-${turn}.json`);
    await child(path.join(install,"Songsta QA Acceptance.exe"),[],{SONGSTA_QA_INSTALL_PROFILE:profile,SONGSTA_QA_INSTALL_RESULT:result,BYTUNE_ALLOW_MULTI:"1"});
    const app=JSON.parse(fs.readFileSync(result,"utf8"));assert.equal(app.pass,true,app.error);assert.equal(app.version,version);assert.equal(app.packaged,true);
    check(`packaged build ${turn} keeps Replay and own profile through migration/restart`,()=>assert.equal(app.totalMs,12345));
  }
  const uninstall=fs.readdirSync(install).find(f=>/^Uninstall.*\.exe$/i.test(f));assert.ok(uninstall);
  await child(path.join(install,uninstall),["/S"]);
  for(let n=0;n<100&&fs.existsSync(path.join(install,"Songsta QA Acceptance.exe"));n++)await new Promise(r=>setTimeout(r,100));
  check("test uninstall removes the program and retains the isolated user data",()=>{assert.equal(fs.existsSync(path.join(install,"Songsta QA Acceptance.exe")),false);assert.ok(fs.existsSync(path.join(appData,"Songsta/data/listening-history.json")));});
  check("production Songsta startup entry is unchanged",()=>assert.equal(registry(),startupBefore));
  report.pass=true;
}catch(error){report.pass=false;report.error=error.stack;console.error(error.stack);process.exitCode=1;}
finally{const leftover=fs.existsSync(install)?fs.readdirSync(install).find(f=>/^Uninstall.*\.exe$/i.test(f)):null;if(leftover&&fs.existsSync(path.join(install,"Songsta QA Acceptance.exe"))){try{await child(path.join(install,leftover),["/S"]);report.failureCleanup=true}catch(error){report.cleanupError=error.message}}report.finishedAt=new Date().toISOString();report.startupEntryUnchanged=registry()===startupBefore;fs.writeFileSync(path.join(out,"report.json"),JSON.stringify(report,null,2));console.log(JSON.stringify({pass:report.pass,checks:checks.length,run}));}
