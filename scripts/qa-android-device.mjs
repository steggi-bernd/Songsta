/** All mutating commands in this driver target only the dedicated QA package, user 0. */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { adbPath, androidDevice, androidSdk } from "./qa-local.mjs";
const adb=adbPath,aapt=path.join(androidSdk,"build-tools","36.0.0","aapt.exe");
const device=androidDevice(),qa="com.bytune.mobile.qa",prod="com.bytune.mobile",out=path.resolve(".test-build/qa-android");assert.notEqual(qa,prod);fs.mkdirSync(out,{recursive:true});
const call=(args,options={})=>execFileSync(adb,["-s",device,...args],{encoding:"utf8",windowsHide:true,timeout:60000,...options});
const shell=(...args)=>call(["shell",...args]);
function production(){const packages=shell("pm","list","packages","--user","0","-U",prod);const uid=packages.split(/\r?\n/).find(line=>line.startsWith(`package:${prod} `));const meta=shell("dumpsys","package",prod).split(/\r?\n/).filter(line=>/versionCode=|versionName=|lastUpdateTime=|codePath=/.test(line)).map(s=>s.trim());return{uid,meta};}
assert.equal(call(["get-state"]).trim(),"device");assert.equal(shell("am","get-current-user").trim(),"0");
const mode=process.argv[2];
if(mode==="install"){
  const build=JSON.parse(fs.readFileSync(path.join(out,"build.json"),"utf8"));assert.equal(build.appId,qa);assert.ok(path.resolve(build.apk).startsWith(out+path.sep));assert.equal(createHash("sha256").update(fs.readFileSync(build.apk)).digest("hex"),build.sha256);
  const info=execFileSync(aapt,["dump","badging",build.apk],{encoding:"utf8",windowsHide:true});assert.equal(info.match(/^package: name='([^']+)'/m)?.[1],qa);assert.ok(info.includes("application-label:'Songsta Test'"));assert.ok(info.includes("application-debuggable"));
  const before=production(),baseline=path.join(out,"production-baseline.json");if(!fs.existsSync(baseline))fs.writeFileSync(baseline,JSON.stringify(before,null,2));else assert.deepEqual(before,JSON.parse(fs.readFileSync(baseline,"utf8")));
  const present=shell("pm","path","--user","0",qa).split(/\r?\n/).find(line=>line.endsWith("/base.apk"));
  const installedHash=present?shell("sha256sum",present.slice("package:".length)).trim().split(/\s+/)[0]:null;
  if(installedHash===build.sha256)console.log("The exact QA APK is already installed");
  else console.log(call(["install","--no-streaming","--user","0","-r","-t",build.apk],{timeout:300000}).trim());
  assert.deepEqual(production(),before);
  const qaUid=shell("pm","list","packages","--user","0","-U",qa).trim();assert.ok(qaUid.startsWith(`package:${qa} `));assert.notEqual(qaUid.match(/uid:(\d+)/)?.[1],before.uid?.match(/uid:(\d+)/)?.[1]);
  const sandbox=shell("run-as",qa,"pwd").trim();assert.ok(sandbox.endsWith("/"+qa));
  fs.writeFileSync(path.join(out,"installed.json"),JSON.stringify({device,qa,qaUid,sandbox,apkSha256:build.sha256,productionUnchanged:true,installedAt:new Date().toISOString()},null,2));console.log(JSON.stringify({installed:qa,distinctUid:true,productionUnchanged:true}));
}else if(mode==="start"){
  assert.equal(qa,"com.bytune.mobile.qa");console.log(shell("am","start","--user","0","-n",`${qa}/.MainActivity`).trim());
}else if(mode==="check"){
  assert.deepEqual(production(),JSON.parse(fs.readFileSync(path.join(out,"production-baseline.json"),"utf8")));console.log(JSON.stringify({productionUnchanged:true,focus:shell("dumpsys","window").split(/\r?\n/).filter(l=>/mCurrentFocus=/.test(l)).map(s=>s.trim())}));
}else if(mode==='finish'){
  assert.equal(qa,'com.bytune.mobile.qa');shell('am','force-stop','--user','0',qa);
  assert.deepEqual(production(),JSON.parse(fs.readFileSync(path.join(out,'production-baseline.json'),'utf8')));
  fs.writeFileSync(path.join(out,'finished.json'),JSON.stringify({qa,stopped:true,productionUnchanged:true,at:new Date().toISOString()},null,2));console.log(JSON.stringify({qa,stopped:true,productionUnchanged:true}));
}else if(mode==="command"){
  const action=process.argv[3],allowed=["seed","state","clear-history","play","pause","resume","seek","next","speed","volume-check","storage-recovery","backup","restore","profile","restart","crash-restore","crash-result","sync-pair","sync-refresh","sync-unlink","recording","sharing","profile-visit","profile-unlock","profile-leave"];assert.ok(allowed.includes(action));
  const args=process.argv[4]?JSON.parse(process.argv[4]):{},id=`${Date.now()}-${Math.random().toString(16).slice(2,8)}`;
  call(["shell","run-as",qa,"sh","-c","'cat > files/qa-command.json'"],{input:JSON.stringify({id,action,args})});
  if(["restart","crash-restore"].includes(action)){console.log(JSON.stringify({id,action,awaitingRestart:true}));process.exit(0);}
  const until=Date.now()+25000;let result;
  while(Date.now()<until){try{const value=JSON.parse(call(["shell","run-as",qa,"cat","files/qa-result.json"],{stdio:["ignore","pipe","ignore"],timeout:5000}));if(value.id===id){result=value;break;}}catch{}await new Promise(r=>setTimeout(r,250));}
  assert.ok(result,"QA command timed out: "+action);fs.mkdirSync(path.join(out,"commands"),{recursive:true});fs.writeFileSync(path.join(out,"commands",`${id}-${action}.json`),JSON.stringify(result,null,2));assert.equal(result.pass,true,result.error);console.log(JSON.stringify(result));
}else if(mode==="native"){
  const op=process.argv[3]??"state",request=`${Date.now()}-${Math.random().toString(16).slice(2,8)}`;assert.ok(["state","play","pause","seek"].includes(op));shell("am","broadcast","--user","0","-n",`${qa}/expo.modules.media3player.QaControlReceiver`,"--es","op",op,"--es","request",request,...(op==="seek"?["--el","ms",String(Number(process.argv[4])||0)]:[]));
  let result;const until=Date.now()+15000;while(Date.now()<until){try{const value=JSON.parse(shell("run-as",qa,"cat","files/qa-native-result.json"));if(value.request===request){result=value;break;}}catch{}await new Promise(r=>setTimeout(r,200));}assert.ok(result,"Native QA command timed out");assert.equal(result.package,qa);assert.ok(!result.error,result.error);fs.writeFileSync(path.join(out,`native-${Date.now()}-${op}.json`),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}else throw Error("Use install, start, check, command, or native");
