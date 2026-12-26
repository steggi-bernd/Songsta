import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
import { build } from "esbuild";
const input=process.env.QA_PHONE_STORAGE_BEFORE?{stdin:{contents:execFileSync("git",["show","HEAD:mobile/src/storage.ts"],{encoding:"utf8"}),resolveDir:process.cwd(),loader:"ts"}}:{entryPoints:["mobile/src/storage.ts"]};
const code=(await build({...input,bundle:true,format:"cjs",platform:"node",external:["expo-file-system"],write:false})).outputFiles[0].text;
function fixture(){const dir=fs.mkdtempSync(path.join(os.tmpdir(),"songsta-phone-storage-"));let fail;
  class File{constructor(...parts){this.path=path.join(...parts.map(p=>p instanceof File?p.path:p));}get exists(){return fs.existsSync(this.path);}textSync(){return fs.readFileSync(this.path,"utf8");}async text(){return this.textSync();}writeSync(value){if(fail?.op==="write"&&fail.match(this.path)){fail=null;fs.writeFileSync(this.path,'{"cut":');throw Error("injected partial write");}fs.writeFileSync(this.path,value);}delete(){fs.rmSync(this.path,{force:true});}rename(name){if(fail?.op==="rename"){fail=null;throw Error("injected rename refusal");}const next=path.join(path.dirname(this.path),name);fs.renameSync(this.path,next);this.path=next;}}
  const load=()=>{const module={exports:{}};vm.runInNewContext(code,{module,exports:module.exports,require:n=>{assert.equal(n,"expo-file-system");return{File,Paths:{document:dir}};}});return module.exports;};
  return{dir,load,put:(name,value)=>fs.writeFileSync(path.join(dir,name),JSON.stringify(value)),fault:(op,match=()=>true)=>{fail={op,match};},close(){assert.equal(path.dirname(path.resolve(dir)),path.resolve(os.tmpdir()));fs.rmSync(dir,{recursive:true,force:true});}};
}
test("phone storage keeps its last complete recovery file when a new write fails",async()=>{const h=fixture();try{h.put("replay.json.next",{ms:12345});const s=h.load();h.fault("write");s.writeJson("replay.json",{ms:99999});assert.deepEqual(JSON.parse(JSON.stringify(await s.readJson("replay.json"))),{ms:12345});}finally{h.close();}});
test("phone storage preserves recovery beside a malformed main file through a partial write",async()=>{const h=fixture();try{fs.writeFileSync(path.join(h.dir,"replay.json"),"broken");h.put("replay.json.next",{ms:12345});const s=h.load();h.fault("write");s.writeJson("replay.json",{ms:99999});assert.equal((await s.readJson("replay.json")).ms,12345);}finally{h.close();}});
test("phone storage survives a refused rename followed by another partial write",async()=>{const h=fixture();try{const s=h.load();s.writeJson("replay.json",{ms:100});h.fault("rename");s.writeJson("replay.json",{ms:200});h.fault("write");s.writeJson("replay.json",{ms:300});assert.equal((await s.readJson("replay.json")).ms,200);}finally{h.close();}});
test("phone storage serializes before touching its sole recovery file",async()=>{const h=fixture();try{h.put("replay.json.next",{ms:123});const s=h.load(),circular={};circular.self=circular;s.writeJson("replay.json",circular);assert.equal((await s.readJson("replay.json")).ms,123);}finally{h.close();}});
test("a failed phone restore leaves every existing JSON store unchanged",async()=>{const h=fixture();try{h.put("settings.json",{accent:"pink"});h.put("replay.json",{ms:123});const s=h.load();assert.equal(typeof s.restoreJsonFiles,"function");h.fault("write",n=>n.endsWith("replay.json.restore-next"));assert.throws(()=>s.restoreJsonFiles({"settings.json":{accent:"teal"},"replay.json":{ms:999}}),/injected/);assert.equal((await s.readJson("settings.json")).accent,"pink");assert.equal((await s.readJson("replay.json")).ms,123);}finally{h.close();}});
test("a successful phone restore replaces all stores and blocks stale writers until restart",async()=>{const h=fixture();try{const s=h.load();assert.equal(typeof s.restoreJsonFiles,"function");s.restoreJsonFiles({"settings.json":{accent:"teal"},"replay.json":{ms:999}});s.writeJson("replay.json",{ms:1});s.removeJson("settings.json");assert.equal((await s.readJson("replay.json")).ms,999);assert.equal((await s.readJson("settings.json")).accent,"teal");const restarted=h.load();restarted.writeJson("replay.json",{ms:1000});assert.equal((await restarted.readJson("replay.json")).ms,1000);}finally{h.close();}});
test("phone storage reports a failed write without deleting its committed main file",async()=>{const h=fixture();try{h.put("replay.json",{ms:123});const s=h.load();h.fault("write");assert.equal(s.writeJson("replay.json",{ms:999}),false);assert.equal((await s.readJson("replay.json")).ms,123);}finally{h.close();}});
test("a damaged note about an import doesn't keep the phone from its files", async () => {
  for (const text of ['[{"name":"settings.js', "", '[{"name":"../x.json","before":"1"}]']) {
    const h = fixture();
    try {
      h.put("settings.json", { accent: "pink" });
      fs.writeFileSync(path.join(h.dir, ".restore-rollback.json"), text);
      const s = h.load();
      assert.deepEqual({ ...(await s.readJson("settings.json")) }, { accent: "pink" });
      assert.equal(s.writeJson("replay.json", { ms: 1 }), true);
      assert.equal(fs.existsSync(path.join(h.dir, ".restore-rollback.json")), false);
    } finally {
      h.close();
    }
  }
});
