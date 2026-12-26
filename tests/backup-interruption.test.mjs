import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { build } from "esbuild";
const code=(await build({entryPoints:["electron/persist.ts"],bundle:true,platform:"node",format:"cjs",external:["electron"],write:false})).outputFiles[0].text;
for(const boundary of ["a.json","b.json","listens.jsonl"]) test(`a process killed after committing ${boundary} recovers every old file before a read`,()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"songsta-backup-kill-"));try{
    const data=path.join(dir,"data");fs.mkdirSync(data);fs.writeFileSync(path.join(data,"a.json"),'{"old":"a"}');fs.writeFileSync(path.join(data,"listens.jsonl"),"old journal\n");
    const runner=path.join(dir,"run.cjs"), bundle=path.join(dir,"persist.cjs");fs.writeFileSync(bundle,code);
    fs.writeFileSync(runner,`const Module=require('node:module'),fs=require('node:fs'),path=require('node:path');const real=Module._load,rename=fs.renameSync;Module._load=function(name,...args){if(name==='electron')return{app:{getPath:()=>__dirname}};return real.call(this,name,...args)};const api=require('./persist.cjs');if(process.argv[2]==='write'){fs.renameSync=function(from,to){const r=rename(from,to);if(String(from).endsWith('.restore.tmp')&&path.basename(to)===process.argv[3])process.exit(19);return r};api.replaceDataFiles({'a.json':'{"new":"a"}','b.json':'{"new":"b"}','listens.jsonl':'new journal\\n'}).then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)})}else{console.log(JSON.stringify({a:api.readData('a'),b:api.readData('b'),journal:fs.readFileSync(path.join(__dirname,'data/listens.jsonl'),'utf8')}))}`);
    const killed=spawnSync(process.execPath,[runner,"write",boundary],{encoding:"utf8",windowsHide:true,timeout:10000});assert.equal(killed.status,19,killed.stderr);assert.ok(fs.existsSync(path.join(data,".restore-rollback.json")));
    const restarted=spawnSync(process.execPath,[runner,"read"],{encoding:"utf8",windowsHide:true,timeout:10000});assert.equal(restarted.status,0,restarted.stderr);assert.deepEqual(JSON.parse(restarted.stdout),{a:{old:"a"},b:null,journal:"old journal\n"});assert.ok(!fs.existsSync(path.join(data,".restore-rollback.json")));
  }finally{assert.equal(path.dirname(path.resolve(dir)),path.resolve(os.tmpdir()));fs.rmSync(dir,{recursive:true,force:true});}
});
for (const [what, text] of [["half written", '[{"name":"a.js'], ["empty", ""], ["for no file of the app's", '[{"name":"../../x.json","before":"1"}]']]) test(`an import's note that is ${what} is set aside, and the app reads its files`, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "songsta-backup-note-"));
  try {
    const data = path.join(dir, "data"), bundle = path.join(dir, "persist.cjs"), runner = path.join(dir, "run.cjs");
    fs.mkdirSync(data);
    fs.writeFileSync(path.join(data, "a.json"), '{"kept":1}');
    fs.writeFileSync(path.join(data, ".restore-rollback.json"), text);
    fs.writeFileSync(bundle, code);
    fs.writeFileSync(runner, `const Module=require('node:module');const real=Module._load;Module._load=function(name,...args){if(name==='electron')return{app:{getPath:()=>__dirname}};return real.call(this,name,...args)};const p=require('./persist.cjs');process.stdout.write(JSON.stringify([p.readData('a'),p.readData('b')]));p.writeData('b',{now:2}).then(()=>process.stdout.write(JSON.stringify(p.readData('b'))))`);
    const run = spawnSync(process.execPath, [runner], { encoding: "utf8", windowsHide: true, timeout: 10000 });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout, '[{"kept":1},null]{"now":2}');
    assert.equal(fs.existsSync(path.join(data, ".restore-rollback.json")), false);
    assert.equal(fs.readFileSync(path.join(data, ".restore-rollback.json.damaged"), "utf8"), text);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
