import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { createRequire } from "node:module";
import { build } from "esbuild";
const require=createRequire(import.meta.url);
const code=(await build({entryPoints:["src/stores/passageProgress.ts"],bundle:true,format:"cjs",platform:"node",external:["react"],write:false})).outputFiles[0].text;
const status=(indexed=1)=>({total:10,indexed,failed:0,running:true,bytes:0});
const tick=()=>new Promise(setImmediate);
function fixture(){let resolve,reject,listener,off=0;const reply=new Promise((yes,no)=>{resolve=yes;reject=no;});const module={exports:{}};vm.runInNewContext(code,{module,exports:module.exports,require,console,process,window:{bytune:{onPassageProgress(fn){listener=fn;return()=>{off++;};},runningPassageScan:()=>reply}}});return{...module.exports,resolve,reject,event:(...args)=>listener(...args),off:()=>off,running:()=>JSON.parse(JSON.stringify(module.exports.usePassageProgress.getState().running))};}
test("analysis progress adopts a scan already running when the page loads",async()=>{const h=fixture();h.watchPassageProgress();h.resolve({source:"local",status:status(2)});await tick();assert.equal(h.running().local.indexed,2);});
test("new live progress wins over an older startup reply",async()=>{const h=fixture();h.watchPassageProgress();h.event("local",status(5));h.resolve({source:"local",status:status(1)});await tick();assert.equal(h.running().local.indexed,5);});
test("a late startup reply cannot resurrect a completed scan",async()=>{const h=fixture();h.watchPassageProgress();h.event("local",null);h.resolve({source:"local",status:status(1)});await tick();assert.deepEqual(h.running(),{});});
test("a live scan on another source makes the old startup snapshot obsolete",async()=>{const h=fixture();h.watchPassageProgress();h.event("jf",status(5));h.resolve({source:"local",status:status(1)});await tick();assert.deepEqual(Object.keys(h.running()),["jf"]);});
test("a disposed observer ignores its delayed startup reply and unsubscribes once",async()=>{const h=fixture();const stop=h.watchPassageProgress();stop();stop();h.resolve({source:"local",status:status()});await tick();assert.deepEqual(h.running(),{});assert.equal(h.off(),1);});
test("a fresh empty startup snapshot clears an old cached running badge",async()=>{const h=fixture();h.usePassageProgress.setState({running:{local:status()}});h.watchPassageProgress();h.resolve(null);await tick();assert.deepEqual(h.running(),{});});
test("failed startup lookup does not erase subsequent live progress",async()=>{const h=fixture();h.watchPassageProgress();h.event("local",status(4));h.reject(Error("unavailable"));await tick();assert.equal(h.running().local.indexed,4);});
test("an already queued callback cannot update a disposed observer",async()=>{const h=fixture();const stop=h.watchPassageProgress();stop();h.event("local",status());h.resolve(null);await tick();assert.deepEqual(h.running(),{});});
