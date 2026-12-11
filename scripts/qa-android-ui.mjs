/** Observe before tapping; refuse to act outside the QA activity. */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {adbPath,androidDevice} from "./qa-local.mjs";
const adb=adbPath,target=androidDevice(),pkg="com.bytune.mobile.qa",out=path.resolve(".test-build/qa-android");
const ask=(args,options={})=>execFileSync(adb,["-s",target,...args],{encoding:"utf8",windowsHide:true,timeout:20000,...options});
const focus=()=>{const line=ask(["shell","dumpsys","window"]).split(/\r?\n/).find(l=>l.includes("mCurrentFocus="))??"";assert.ok(line.includes(pkg+"/"),"QA is not focused: "+line);};
function state(name){focus();ask(["shell","rm","-f","/data/local/tmp/songsta-qa-window.xml"]);const dumped=ask(["shell","uiautomator","dump","/data/local/tmp/songsta-qa-window.xml"]);assert.ok(dumped.includes('dumped to:'),'No fresh UI hierarchy: '+dumped);const xml=ask(["shell","cat","/data/local/tmp/songsta-qa-window.xml"]);const nodes=[...xml.matchAll(/<node\s+([^>]+)>/g)].map(m=>Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(a=>[a[1],a[2]])));if(name){assert.match(name,/^[a-z0-9-]+$/);fs.writeFileSync(path.join(out,`ui-${name}.xml`),xml);fs.writeFileSync(path.join(out,`screen-${name}.png`),ask(["exec-out","screencap","-p"],{encoding:null,maxBuffer:16000000}));}return nodes;}
const mode=process.argv[2];
if(mode==="state")console.log(JSON.stringify(state(process.argv[3]).filter(n=>n.text||n["content-desc"]).map(n=>({text:n.text,label:n["content-desc"],bounds:n.bounds,clickable:n.clickable})),null,2));
else if(mode==='screenshot'){const name=process.argv[3];assert.match(name,/^[a-z0-9-]+$/);focus();const file=path.join(out,`screen-${name}.png`);fs.writeFileSync(file,ask(['exec-out','screencap','-p'],{encoding:null,maxBuffer:16000000}));console.log(file);}
else if(mode==="tap"){const label=process.argv[3],nodes=state(),node=nodes.find(n=>n.package===pkg&&n["content-desc"]===label&&n.clickable==="true")??nodes.find(n=>n.package===pkg&&n.text===label);assert.ok(node,"Missing visible QA control: "+label);const b=node.bounds.match(/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/);assert.ok(b);assert.ok(+b[3]- +b[1]>20&&+b[4]- +b[2]>20,'Control is clipped: '+label);focus();ask(["shell","input","tap",String(Math.round((+b[1]+ +b[3])/2)),String(Math.round((+b[2]+ +b[4])/2))]);console.log("Tapped QA control: "+label);}
else if(mode==="back"){focus();ask(["shell","input","keyevent","4"]);console.log("Back within QA");}
else if(mode==="scroll"){const direction=process.argv[3]??'up';assert.ok(['up','down'].includes(direction));const nodes=state(),node=nodes.findLast(n=>n.package===pkg&&n.scrollable==='true'&&n.class==='android.widget.ScrollView');assert.ok(node,'No visible QA scroll view');const b=node.bounds.match(/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/);assert.ok(b);const x=Math.round((+b[1]+ +b[3])/2),y1=Math.round(+b[2]+(+b[4]- +b[2])*.78),y2=Math.round(+b[2]+(+b[4]- +b[2])*.25);focus();ask(['shell','input','swipe',String(x),String(direction==='up'?y1:y2),String(x),String(direction==='up'?y2:y1),'500']);console.log('Scrolled QA '+direction);}
else throw Error("Use state [name], tap label, or back");
