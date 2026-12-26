import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { build } from "esbuild";
const require = createRequire(import.meta.url);
const built = await build({ stdin: { contents: 'export * from "./electron/backup";export * as stats from "./electron/stats";export * as listens from "./electron/listens";export * as persist from "./electron/persist";', resolveDir: process.cwd(), loader: "ts" }, bundle: true, platform: "node", format: "cjs", external: ["electron"], write: false });
const copy = v => JSON.parse(JSON.stringify(v));
const track = { id: "local:qa-backup", title: "Backup reference", artist: "QA", album: "QA", duration: 60, thumb: "localart://qa.jpg" };
async function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "songsta-backup-acceptance-"));
  const file = path.join(dir, "backup.json"), timers = new Set(), instances = [];
  let fault = false;
  const fail = name => { if (fault && /library\.json.*\.tmp$/.test(String(name))) { fault = false; throw Error("Synthetic disk full while staging library"); } };
  const disk = { ...fs, writeFileSync(name, ...args) { fail(name); return fs.writeFileSync(name, ...args); }, promises: { ...fs.promises, async writeFile(name, ...args) { fail(name); return fs.promises.writeFile(name, ...args); } } };
  const load = (name = "first") => {
    const root = path.join(dir, name); fs.mkdirSync(root, { recursive: true }); const module = { exports: {} };
    vm.runInNewContext(built.outputFiles[0].text, { module, exports: module.exports, console: { ...console, warn() {} }, Buffer, setTimeout: fn => { timers.add(fn); return fn; }, clearTimeout: fn => timers.delete(fn), require: name => name === "electron" ? { app: { getPath: () => root }, dialog: { showSaveDialog: async () => ({ filePath: file }), showOpenDialog: async () => ({ filePaths: [file] }) } } : name === "fs" ? disk : require(name) });
    const api = module.exports; api.stats.initStats(); instances.push(api); return { ...api, root };
  };
  return { dir, file, load, failLibrary: () => { fault = true; }, async close() { for (const api of instances) { api.stats.resetStats(); await api.persist.drainWrites(); } assert.equal(path.dirname(path.resolve(dir)), path.resolve(os.tmpdir())); fs.rmSync(dir, { recursive: true, force: true }); } };
}
test("desktop backup restores the individual listening journal after a fresh install", async () => {
  const h = await fixture(); try { const a = h.load(); a.stats.recordListening(track, 30_123); await a.backupExport(null); const b = h.load("fresh"); await b.backupImport(null); const page = await b.listens.readListens(); assert.equal(page.total, 1); assert.equal(page.listens[0].title, track.title); assert.equal(b.stats.summary("all").totalMs, 30_123); } finally { await h.close(); }
});
test("restored historical time stays local; future measured time can still be shared", async () => {
  const h = await fixture(); try { const a = h.load(); a.stats.recordListening(track, 12_345); await a.stats.keepReplayHere("service"); await a.backupExport(null); const b = h.load("fresh"); await b.backupImport(null); const restored = await b.stats.readReplay("service", "PC"); assert.equal(restored.buckets.reduce((s,b)=>s+Object.values(b.days).reduce((a,v)=>a+v,0),0), 0); b.stats.recordListening(track, 2345); const next = await b.stats.readReplay("service", "PC"); assert.equal(next.buckets.reduce((s,b)=>s+Object.values(b.days).reduce((a,v)=>a+v,0),0), 2345); assert.equal(b.stats.summary("all").totalMs, 14_690); } finally { await h.close(); }
});
test("restored journal rows are not uploaded again under a fresh device identity", async () => {
  const h = await fixture(); try { const a = h.load(); a.stats.recordListening(track, 30_000); await a.backupExport(null); const b = h.load("fresh"); await b.backupImport(null); assert.equal((await b.listens.ownListensFrom(0,100)).total, 0); b.stats.noteTrackStart(track.id); b.stats.recordListening(track,30_000); assert.equal((await b.listens.ownListensFrom(0,100)).total,1); assert.equal((await b.listens.readListens()).total,2); } finally { await h.close(); }
});
test("a restored backup retains measured foreign Replay instead of reverting to song-length estimates", async () => {
  const h = await fixture(); try { const a=h.load(); a.stats.recordListening(track,1234); await a.stats.readReplay("service","PC"); const foreign={...track,id:"jf:foreign",at:Date.now()-10000,ms:200000,device:"phone"}; const fresh=await a.listens.noteRemoteListens([foreign],{phone:{name:"Phone",kind:"phone"}}); a.stats.recordRemotePlays(fresh); const own=copy(a.stats.exportAll()); const bucket=copy(own[0]); bucket.tracks={ [foreign.id]:{title:"Phone",artist:"QA",thumb:"",ms:5678,plays:1,lastAt:foreign.at} }; bucket.artists={};bucket.albums={};bucket.days={ [Object.keys(bucket.days)[0]]:5678 };bucket.hours=Array(24).fill(0);bucket.hours[12]=5678;bucket.plays=1; await a.stats.takeReplay("service",{devices:{phone:{at:Date.now(),name:"Phone",buckets:[bucket]}}},"old-pc"); assert.equal(a.stats.summary("all").totalMs,6912);await a.backupExport(null);const b=h.load("fresh");await b.backupImport(null);assert.equal(b.stats.summary("all").totalMs,6912);assert.equal((await b.listens.readListens()).total,1); } finally { await h.close(); }
});
test("a failed multi-store restore leaves every existing setting and library unchanged", async () => {
  const h=await fixture();try{const a=h.load();await a.persist.writeData("settings",{state:{accent:"teal"},version:0});await a.persist.writeData("library",{state:{liked:["backup"]},version:0});await a.backupExport(null);const b=h.load("target");const settings={state:{accent:"pink",audioSinkId:"keep"},version:0},library={state:{liked:["existing"]},version:0};await b.persist.writeData("settings",settings);await b.persist.writeData("library",library);h.failLibrary();await assert.rejects(b.backupImport(null),/disk full/);assert.deepEqual(copy(b.persist.readData("settings")),settings);assert.deepEqual(copy(b.persist.readData("library")),library);}finally{await h.close();}
});
test("backup imports reject a malformed library before changing any data", async () => {
  const h=await fixture();try{const a=h.load();await a.persist.writeData("settings",{state:{accent:"pink"},version:0});fs.writeFileSync(h.file,JSON.stringify({app:"bytune",version:1,settings:{accent:"teal"},library:{state:null,version:0}}));await assert.rejects(a.backupImport(null),/malformed library/);assert.equal(a.persist.readData("settings").state.accent,"pink");}finally{await h.close();}
});
test("the original device returning after a restore cannot double the backed-up public time", async () => {
  const h=await fixture();try{const a=h.load();a.stats.recordListening(track,12000);const original=await a.stats.readReplay("service","Original","original-id");await a.backupExport(null);const b=h.load("fresh");await b.backupImport(null);await b.stats.readReplay("service","Restored","new-id");await b.stats.takeReplay("service",{devices:{"original-id":original}},"new-id");assert.equal(b.stats.summary("all").totalMs,12000);a.stats.recordListening(track,3000);const later=await a.stats.readReplay("service","Original","original-id");await b.stats.takeReplay("service",{devices:{"original-id":later}},"new-id");assert.equal(b.stats.summary("all").totalMs,15000);b.stats.recordListening(track,2345);const fresh=await b.stats.readReplay("service","Restored","new-id");assert.equal(fresh.buckets.reduce((s,b)=>s+Object.values(b.days).reduce((a,v)=>a+v,0),0),2345);assert.equal(b.stats.summary("all").totalMs,17345);}finally{await h.close();}
});
test("restoring again on the same install keeps totals and does not publish history again", async () => {
  const h=await fixture();try{const a=h.load();a.stats.recordListening(track,12345);await a.stats.readReplay("service","Original","original-id");await a.backupExport(null);await a.backupImport(null);assert.equal(a.stats.summary("all").totalMs,12345);assert.equal((await a.stats.readReplay("service","Original","original-id")).buckets.reduce((s,b)=>s+Object.values(b.days).reduce((a,v)=>a+v,0),0),0);await a.backupExport(null);const b=h.load("fresh");await b.backupImport(null);assert.equal(b.stats.summary("all").totalMs,12345);}finally{await h.close();}
});
test("old version-one backups remain usable and retain today's journal without resending it", async () => {
  const h=await fixture();try{const a=h.load();a.stats.recordListening(track,30000);const buckets=copy(a.stats.exportAll());fs.writeFileSync(h.file,JSON.stringify({app:"bytune",version:1,listening:buckets,settings:{accent:"teal"}}));const b=h.load("fresh");b.stats.recordListening({...track,id:"local:newer"},30000);await b.backupImport(null);assert.equal(b.stats.summary("all").totalMs,30000);assert.equal((await b.listens.readListens()).total,1);assert.equal((await b.listens.ownListensFrom(0,100)).total,0);assert.equal((await b.stats.readReplay("new-service","PC")).buckets.reduce((s,b)=>s+Object.values(b.days).reduce((a,v)=>a+v,0),0),0);}finally{await h.close();}
});
test("personal profile, edits and organisation round-trip while account and session data stay outside", async () => {
  const h=await fixture();try{const a=h.load();const values={"own-profile":{state:{own:{name:"QA",color:"#9d8fd6",picture:"data:image/jpeg;base64,QQ==",updatedAt:123}},version:0},"album-edits":{state:{titles:{album:"Edited"},covers:{album:"data:image/jpeg;base64,QQ=="}},version:0},"smart-playlists":{state:{rules:[{name:"Quiet"}]},version:0},"key-edits":{state:{keys:{song:{key:2,minor:true}}},version:1}};for(const [name,value]of Object.entries(values))await a.persist.writeData(name,value);await a.persist.writeData("jellyfin",{token:"synthetic-secret"});await a.persist.writeData("home-link",{token:"synthetic-secret"});await a.backupExport(null);assert.ok(!fs.readFileSync(h.file,"utf8").includes("synthetic-secret"));const b=h.load("fresh");await b.backupImport(null);for(const [name,value]of Object.entries(values))assert.deepEqual(copy(b.persist.readData(name)),value);assert.equal(b.persist.readData("jellyfin"),null);}finally{await h.close();}
});
test("a malformed version-two journal is refused before settings or history change", async () => {
  const h=await fixture();try{const a=h.load();a.stats.recordListening(track,5000);await a.backupExport(null);const doc=JSON.parse(fs.readFileSync(h.file,"utf8"));doc.journal=[{at:"yesterday",id:"bad",title:"Bad"}];fs.writeFileSync(h.file,JSON.stringify(doc));const b=h.load("fresh");await b.persist.writeData("settings",{state:{accent:"pink"},version:0});await assert.rejects(b.backupImport(null),/Malformed listening journal/);assert.equal(b.persist.readData("settings").state.accent,"pink");assert.equal(b.stats.summary("all").totalMs,0);}finally{await h.close();}
});
test("a restored own journal line is not duplicated when its original device syncs it back", async()=>{
  const h=await fixture();try{const a=h.load();a.stats.recordListening(track,30000);await a.stats.readReplay("service","Original","original-id");const line=(await a.listens.readListens()).listens[0];await a.backupExport(null);const b=h.load("fresh");await b.backupImport(null);const fresh=await b.listens.noteRemoteListens([{...line,ms:60000,device:"original-id"}],{"original-id":{name:"Original",kind:"computer"}});assert.equal(fresh.length,0);assert.equal((await b.listens.readListens()).total,1);assert.equal(b.stats.summary("all").totalMs,30000);}finally{await h.close();}
});
test("backup provenance survives making previously published time private",async()=>{
  const h=await fixture();try{const a=h.load();a.stats.recordListening(track,12000);const original=await a.stats.readReplay("service","Original","original-id");await a.stats.keepReplayHere("service");await a.backupExport(null);const b=h.load("fresh");await b.backupImport(null);await b.stats.readReplay("service","Fresh","new-id");await b.stats.takeReplay("service",{devices:{"original-id":original}},"new-id");assert.equal(b.stats.summary("all").totalMs,12000);}finally{await h.close();}
});
test("an old journal privacy cursor cannot hide newly heard time after a restore",async()=>{
  const h=await fixture();try{const a=h.load();a.stats.recordListening(track,12000);await a.backupExport(null);const b=h.load("target");await b.persist.writeData("listen-sync",{state:{byServer:{service:{sent:10,floor:10,readUpTo:20}}},version:0});await b.backupImport(null);b.stats.recordListening(track,2345);const shared=await b.stats.readReplay("service","PC","new-id");assert.equal(shared.buckets.reduce((s,b)=>s+Object.values(b.days).reduce((a,v)=>a+v,0),0),2345);assert.equal(b.stats.summary("all").totalMs,14345);}finally{await h.close();}
});
test("restored public epochs cannot consume private time when an old shared epoch was removed",async()=>{
  const h=await fixture();try{const a=h.load();a.stats.recordListening(track,10000);const old=await a.stats.readReplay("service","Original","original-id");a.stats.recordListening(track,90000);await a.stats.keepReplayHere("service");a.stats.recordListening(track,5000);await a.stats.readReplay("service","Original","original-id");await a.backupExport(null);const b=h.load("target");await b.backupImport(null);await b.stats.readReplay("service","Fresh","new-id");a.stats.recordListening(track,100000);const later=await a.stats.readReplay("service","Original","original-id");later.removedBefore=old.at+1;await b.stats.takeReplay("service",{devices:{"original-id":later}},"new-id");assert.equal(b.stats.summary("all").totalMs,205000);const removed={...later,at:later.at+1,removedBefore:later.at+1,removed:true,buckets:[]};await b.stats.takeReplay("service",{devices:{"original-id":removed}},"new-id");assert.equal(b.stats.summary("all").totalMs,205000,"time already received stays after source removal");}finally{await h.close();}
});
test("corrected keys, skipped songs, genres set by hand and muted songs come back as they were",async()=>{
  const h=await fixture();try{const a=h.load();
    const values={
      "key-edits":{state:{keys:{"local:one":{key:9,minor:true,at:1700000000000}},gone:{"jf:two":1700000001000}},version:1},
      skips:{state:{skips:{"local:one":{n:2.5,at:1700000002000}}},version:1},
      "genre-edits":{state:{songs:{"local:one":{genre:"Dub",at:1700000003000}}},version:1},
      muted:{state:{muted:["local:three"]},version:0},
      "list-dates":{state:{lists:{liked:{"local:one":1700000004000}}},version:0},
    };
    for(const [name,value]of Object.entries(values))await a.persist.writeData(name,value);
    await a.backupExport(null);
    const b=h.load("fresh");
    // What's there already gives way: a backup replaces.
    await b.persist.writeData("skips",{state:{skips:{"local:other":{n:9,at:1}}},version:1});
    await b.backupImport(null);
    for(const [name,value]of Object.entries(values))assert.deepEqual(copy(b.persist.readData(name)),value,name);
  }finally{await h.close();}
});
